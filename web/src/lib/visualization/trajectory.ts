import type {
    FeatureCollection,
    MultiLineString,
    LineString,
    Point as GeoPoint,
} from "geojson";

export interface TrajectoryFrame {
    day?: number;
    activeBirthDays?: Float32Array | null;
    strandedBirthDays?: Float32Array | null;
    activePositions: Float32Array;
    strandedPositions: Float32Array;
    activeIds: Uint32Array | null;
    strandedIds: Uint32Array | null;
}

type Point = [number, number];
type Sample = { point: Point; index: number; day: number };
type Track = { samples: Sample[]; ended: boolean; birthDay: number | null };
type Trajectories = FeatureCollection<MultiLineString, { particleId: number }>;
type AgeProperties = { particleId: number; ageDays: number };
type TrajectoryDisplay = {
    lines: FeatureCollection<LineString, AgeProperties>;
    points: FeatureCollection<GeoPoint, AgeProperties & { stranded: boolean }>;
};

/** IDs are sorted within each group, allowing sampled tracks to avoid scanning every particle. */
function locate(
    frame: TrajectoryFrame,
    id: number,
): { point: Point; stranded: boolean; birthDay: number | null } | null {
    for (const stranded of [false, true]) {
        const ids = stranded ? frame.strandedIds : frame.activeIds;
        if (!ids) continue;
        let lo = 0,
            hi = ids.length;
        while (lo < hi) {
            const mid = (lo + hi) >>> 1;
            if (ids[mid] < id) lo = mid + 1;
            else hi = mid;
        }
        if (ids[lo] === id) {
            const positions = stranded
                ? frame.strandedPositions
                : frame.activePositions;
            const births = stranded
                ? frame.strandedBirthDays
                : frame.activeBirthDays;
            return {
                point: [positions[lo * 2], positions[lo * 2 + 1]],
                stranded,
                birthDay: births?.[lo] ?? null,
            };
        }
    }
    return null;
}

export const TRAJECTORY_STRIDE = 13;

/** Endpoints/times plus neighboring endpoints for seamless translucent joins. */
export class TrajectorySegments {
    readonly stride = TRAJECTORY_STRIDE;
    data = new Float32Array();
    count = 0;
    version = 0;
    originX = 0;
    originY = 0;
    minX = Infinity;
    maxX = -Infinity;
    dirtyFrom = 0;
    readonly appendOnly: boolean;

    constructor(appendOnly = true) {
        this.appendOnly = appendOnly;
    }

    reset(originX: number, originY: number) {
        this.count = 0;
        this.dirtyFrom = 0;
        this.originX = originX;
        this.originY = originY;
        this.minX = Infinity;
        this.maxX = -Infinity;
        this.version++;
    }

    append(
        start: Point,
        end: Point,
        startDay: number,
        endDay: number,
        birthDay: number,
    ) {
        if (endDay <= startDay || (start[0] === end[0] && start[1] === end[1]))
            return;
        const project = ([lon, lat]: Point) => {
            const latitude = Math.max(
                -85.0511287798066,
                Math.min(85.0511287798066, lat),
            );
            return [
                (lon + 180) / 360,
                (1 -
                    Math.log(
                        Math.tan(Math.PI / 4 + (latitude * Math.PI) / 360),
                    ) /
                        Math.PI) /
                    2,
            ];
        };
        const a = project(start),
            b = project(end);
        a[0] -= Math.round(a[0] - this.originX);
        // Unwrap each segment along its short path, including crossings of the dateline.
        b[0] -= Math.round(b[0] - a[0]);
        const required = (this.count + 1) * TRAJECTORY_STRIDE;
        if (this.data.length < required) {
            const grown = new Float32Array(
                Math.max(256, 2 ** Math.ceil(Math.log2(required))),
            );
            grown.set(this.data);
            this.data = grown;
        }
        this.data.set(
            [
                a[0] - this.originX,
                a[1] - this.originY,
                b[0] - this.originX,
                b[1] - this.originY,
                startDay,
                endDay,
                birthDay,
                a[0] - this.originX,
                a[1] - this.originY,
                b[0] - this.originX,
                b[1] - this.originY,
                endDay,
                endDay,
            ],
            this.count * TRAJECTORY_STRIDE,
        );
        this.dirtyFrom = Math.min(this.dirtyFrom, this.count);
        this.minX = Math.min(this.minX, a[0], b[0]);
        this.maxX = Math.max(this.maxX, a[0], b[0]);
        this.count++;
        this.version++;
        return this.count - 1;
    }

    /** Connect only successive segments of the same particle, including a live tip. */
    connect(previous: number, next: number, nextSource = this) {
        const a = previous * TRAJECTORY_STRIDE,
            b = next * TRAJECTORY_STRIDE;
        // World copies must share the same local coordinate system at the join.
        const wrap = Math.round(this.data[a + 2] - nextSource.data[b]);
        nextSource.data[b + 7] = this.data[a] - wrap;
        nextSource.data[b + 8] = this.data[a + 1];
        this.data[a + 9] = nextSource.data[b + 2] + wrap;
        this.data[a + 10] = nextSource.data[b + 3];
        this.data[a + 11] = nextSource.data[b + 4];
        this.data[a + 12] = nextSource.data[b + 5];
        this.dirtyFrom = Math.min(this.dirtyFrom, previous);
        nextSource.dirtyFrom = Math.min(nextSource.dirtyFrom, next);
        this.version++;
        if (nextSource !== this) nextSource.version++;
    }

    disconnectNext(index: number) {
        const offset = index * TRAJECTORY_STRIDE;
        this.data.copyWithin(offset + 9, offset + 2, offset + 4);
        this.data[offset + 11] = this.data[offset + 5];
        this.data[offset + 12] = this.data[offset + 5];
        this.dirtyFrom = Math.min(this.dirtyFrom, index);
        this.version++;
    }
}

export interface TrajectoryRenderData {
    segments: TrajectorySegments;
    tips: TrajectorySegments;
    activePositions: Float32Array;
    strandedPositions: Float32Array;
    time: number;
}

/** Build each saved segment once. Playback only changes the time uniform and sampled dots. */
export class TrajectoryBufferCache {
    private frames: readonly TrajectoryFrame[] | null = null;
    private processed = 0;
    private maxPlots = -1;
    private total = -1;
    private candidateIds: readonly number[] | undefined;
    private originSet = false;
    private tracks = new Map<
        number,
        {
            previous: Sample | null;
            birthDay: number | null;
            ended: boolean;
            segment: number | undefined;
        }
    >();
    private liveJoins: number[] = [];
    private segments = new TrajectorySegments();
    private tips = new TrajectorySegments(false);
    private current: TrajectoryFrame | null = null;
    private result: TrajectoryRenderData | null = null;

    clear() {
        this.frames = null;
        this.processed = 0;
        this.originSet = false;
        this.tracks.clear();
        this.candidateIds = undefined;
        this.liveJoins = [];
        this.segments = new TrajectorySegments();
        this.tips = new TrajectorySegments(false);
        this.current = null;
        this.result = null;
    }

    update(
        frames: readonly TrajectoryFrame[],
        maxPlots: number,
        total: number,
        end = frames.length - 1,
        live: TrajectoryFrame | null = null,
        candidateIds?: readonly number[],
    ): TrajectoryRenderData {
        total = candidateIds?.length ?? total;
        const limit = Math.max(
            0,
            Math.min(Math.floor(maxPlots), Math.floor(total)),
        );
        if (
            this.frames !== frames ||
            this.processed > frames.length ||
            this.maxPlots !== limit ||
            this.total !== total ||
            this.candidateIds !== candidateIds
        ) {
            this.clear();
            this.frames = frames;
            this.maxPlots = limit;
            this.total = total;
            this.candidateIds = candidateIds;
            for (let i = 0; i < limit; i++) {
                const index = Math.floor((i * total) / limit);
                this.tracks.set(candidateIds?.[index] ?? index, {
                    previous: null,
                    birthDay: null,
                    ended: false,
                    segment: undefined,
                });
            }
        }
        const current =
            live ?? frames[Math.min(end, frames.length - 1)] ?? null;
        if (
            this.processed === frames.length &&
            current === this.current &&
            this.result
        )
            return this.result;
        for (const index of this.liveJoins) this.segments.disconnectNext(index);
        this.liveJoins = [];
        for (; this.processed < frames.length; this.processed++) {
            const frame = frames[this.processed];
            for (const [id, track] of this.tracks) {
                if (track.ended) continue;
                const particle = locate(frame, id);
                if (!particle) {
                    track.previous = null;
                    track.segment = undefined;
                    continue;
                }
                this.setOrigin(particle.point);
                track.birthDay ??= particle.birthDay ?? frame.day ?? 0;
                const day = frame.day ?? this.processed;
                if (track.previous) {
                    const segment = this.segments.append(
                        track.previous.point,
                        particle.point,
                        track.previous.day,
                        day,
                        track.birthDay,
                    );
                    if (segment !== undefined) {
                        if (track.segment !== undefined)
                            this.segments.connect(track.segment, segment);
                        track.segment = segment;
                    }
                }
                track.previous = {
                    point: particle.point,
                    index: this.processed,
                    day,
                };
                track.ended = particle.stranded;
            }
        }
        this.current = current;
        this.tips.reset(this.segments.originX, this.segments.originY);
        const active: number[] = [],
            stranded: number[] = [];
        if (current)
            for (const [id, track] of this.tracks) {
                const particle = locate(current, id);
                if (!particle) continue;
                this.setOrigin(particle.point);
                (particle.stranded ? stranded : active).push(...particle.point);
                if (
                    live &&
                    !track.ended &&
                    track.previous &&
                    live !== frames[frames.length - 1] &&
                    live.activePositions !==
                        frames[frames.length - 1]?.activePositions
                ) {
                    const tip = this.tips.append(
                        track.previous.point,
                        particle.point,
                        track.previous.day,
                        live.day ?? track.previous.day,
                        track.birthDay ?? particle.birthDay ?? 0,
                    );
                    if (tip !== undefined && track.segment !== undefined) {
                        this.segments.connect(track.segment, tip, this.tips);
                        this.liveJoins.push(track.segment);
                    }
                }
            }
        this.result = {
            segments: this.segments,
            tips: this.tips,
            activePositions: new Float32Array(active),
            strandedPositions: new Float32Array(stranded),
            time: current?.day ?? Math.max(0, end),
        };
        return this.result;
    }

    private setOrigin(point: Point) {
        if (this.originSet) return;
        this.originSet = true;
        const x = (point[0] + 180) / 360;
        const lat = Math.max(
            -85.0511287798066,
            Math.min(85.0511287798066, point[1]),
        );
        const y =
            (1 -
                Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) /
                    Math.PI) /
            2;
        this.segments.reset(x, y);
        this.tips.reset(x, y);
    }
}

/** Split at the dateline so map renderers never draw a segment across the world. */
export function splitTrajectory(points: Point[]): Point[][] {
    const segments: Point[][] = [];
    let path: Point[] = [];
    const push = (point: Point) => {
        const last = path[path.length - 1];
        if (!last || last[0] !== point[0] || last[1] !== point[1])
            path.push(point);
    };
    const flush = () => {
        if (path.length > 1) segments.push(path);
        path = [];
    };
    for (const point of points) {
        const previous = path[path.length - 1];
        if (previous && Math.abs(point[0] - previous[0]) > 180) {
            const lon = point[0] + (point[0] < previous[0] ? 360 : -360);
            const boundary = point[0] < previous[0] ? 180 : -180;
            const fraction =
                lon === previous[0]
                    ? 0
                    : (boundary - previous[0]) / (lon - previous[0]);
            const lat = previous[1] + fraction * (point[1] - previous[1]);
            push([boundary, lat]);
            flush();
            push([-boundary, lat]);
        }
        push(point);
    }
    flush();
    return segments;
}

/** Incrementally index saved frames; derive only the selected time range and current live tip. */
export class TrajectoryCache {
    private source: readonly TrajectoryFrame[] | null = null;
    private tracks = new Map<number, Track>();
    private processed = 0;
    private limit = 0;
    private total = 0;
    private cached: {
        end: number;
        live: TrajectoryFrame | null;
        processed: number;
        geojson: Trajectories;
        display: TrajectoryDisplay;
    } | null = null;

    clear() {
        this.source = null;
        this.tracks.clear();
        this.processed = 0;
        this.cached = null;
    }

    getDisplay(
        frames: readonly TrajectoryFrame[],
        maxLines: number,
        particleCount: number,
        end = frames.length - 1,
        live: TrajectoryFrame | null = null,
    ): TrajectoryDisplay {
        this.get(frames, maxLines, particleCount, end, live);
        return this.cached!.display;
    }

    get(
        frames: readonly TrajectoryFrame[],
        maxLines: number,
        particleCount: number,
        end = frames.length - 1,
        live: TrajectoryFrame | null = null,
    ): Trajectories {
        const total = Math.max(0, Math.floor(particleCount));
        const limit = Math.max(0, Math.min(Math.floor(maxLines), total));
        if (
            this.source !== frames ||
            this.processed > frames.length ||
            this.limit !== limit ||
            this.total !== total
        ) {
            this.clear();
            this.source = frames;
            this.limit = limit;
            this.total = total;
            // A stable, evenly distributed sample includes later scheduled releases.
            for (let i = 0; i < limit; i++)
                this.tracks.set(Math.floor((i * total) / limit), {
                    samples: [],
                    ended: false,
                    birthDay: null,
                });
        }
        for (; this.processed < frames.length; this.processed++) {
            const frame = frames[this.processed];
            for (const [id, track] of this.tracks) {
                if (track.ended) continue;
                const located = locate(frame, id);
                if (!located) continue;
                track.birthDay ??= located.birthDay ?? frame.day ?? 0;
                track.samples.push({
                    point: located.point,
                    index: this.processed,
                    day: frame.day ?? 0,
                });
                track.ended = located.stranded;
            }
        }
        end = Math.min(end, frames.length - 1);
        if (
            live?.activePositions === frames[frames.length - 1]?.activePositions
        )
            live = null;
        const cached = this.cached;
        if (
            cached &&
            cached.end === end &&
            cached.live === live &&
            cached.processed === this.processed
        )
            return cached.geojson;
        const geojson: Trajectories = {
            type: "FeatureCollection",
            features: [],
        };
        const display: TrajectoryDisplay = {
            lines: { type: "FeatureCollection", features: [] },
            points: { type: "FeatureCollection", features: [] },
        };
        const currentFrame = live ?? frames[end];
        for (const [id, track] of this.tracks) {
            const segments: Point[][] = [];
            let path: Point[] = [];
            let lastIndex = -1;
            let previous: Sample | null = null;
            const current = currentFrame ? locate(currentFrame, id) : null;
            const birthDay =
                track.birthDay ?? current?.birthDay ?? currentFrame?.day ?? 0;
            const flush = () => {
                segments.push(...splitTrajectory(path));
                path = [];
            };
            const append = (sample: Sample) => {
                if (lastIndex >= 0 && sample.index !== lastIndex + 1) flush();
                path.push(sample.point);
                if (previous && sample.index === previous.index + 1) {
                    for (const coordinates of splitTrajectory([
                        previous.point,
                        sample.point,
                    ])) {
                        display.lines.features.push({
                            type: "Feature",
                            properties: {
                                particleId: id,
                                ageDays: Math.max(0, sample.day - birthDay),
                            },
                            geometry: { type: "LineString", coordinates },
                        });
                    }
                }
                previous = sample;
                lastIndex = sample.index;
            };
            for (const sample of track.samples) {
                if (sample.index > end) break;
                append(sample);
            }
            if (live && !track.ended && end === frames.length - 1) {
                const located = locate(live, id);
                if (located)
                    append({
                        point: located.point,
                        index: frames.length,
                        day: live.day ?? 0,
                    });
            }
            flush();
            if (segments.length)
                geojson.features.push({
                    type: "Feature",
                    properties: { particleId: id },
                    geometry: {
                        type: "MultiLineString",
                        coordinates: segments,
                    },
                });
            if (current)
                display.points.features.push({
                    type: "Feature",
                    properties: {
                        particleId: id,
                        ageDays: Math.max(
                            0,
                            (currentFrame.day ?? 0) - birthDay,
                        ),
                        stranded: current.stranded,
                    },
                    geometry: { type: "Point", coordinates: current.point },
                });
        }
        this.cached = {
            end,
            live,
            processed: this.processed,
            geojson,
            display,
        };
        return geojson;
    }
}
