import type { TrajectorySegments } from "$lib/visualization/trajectory";

// Keep the GPU attribute layout checked against the CPU buffer layout.
const TRAJECTORY_STRIDE = 13 satisfies TrajectorySegments["stride"];

interface TrajectoryMap {
    triggerRepaint(): void;
    getBounds(): { getWest(): number; getEast(): number };
    getZoom(): number;
    getPitch(): number;
    getRenderWorldCopies(): boolean;
    getCanvas(): HTMLCanvasElement;
    getLayer(id: string): unknown;
    isStyleLoaded(): boolean;
    addLayer(layer: TrajectoryLayer): void;
    on(event: string, listener: () => void): void;
    off(event: string, listener: () => void): void;
}

const VERTEX = `#version 300 es
precision highp float;
layout(location=0) in vec2 a_corner;
layout(location=1) in vec4 a_endpoints;
layout(location=2) in vec3 a_times;
layout(location=3) in vec4 a_neighbors;
layout(location=4) in vec2 a_next_times;
uniform mat4 u_matrix;
uniform vec2 u_pixel_scale;
uniform float u_time;
uniform float u_width;
uniform float u_antialias;
flat out vec4 v_endpoints;
flat out vec4 v_neighbors;
flat out vec2 v_joined;
out float v_age;
out float v_world_x;
flat out float v_visible;
void main() {
    float dt = a_times.y-a_times.x;
    float fraction = clamp((u_time-a_times.x)/max(dt, 1e-9), 0.0, 1.0);
    vec2 end = mix(a_endpoints.xy, a_endpoints.zw, fraction);
    vec4 p = u_matrix*vec4(a_endpoints.xy, 0.0, 1.0);
    vec4 q = u_matrix*vec4(end, 0.0, 1.0);
    vec4 previous = u_matrix*vec4(a_neighbors.xy, 0.0, 1.0);
    float nextFraction = clamp((u_time-a_next_times.x)/max(a_next_times.y-a_next_times.x,1e-9),0.0,1.0);
    vec4 next = u_matrix*vec4(mix(a_endpoints.zw,a_neighbors.zw,nextFraction),0.0,1.0);
    // Flat, shared screen coordinates give both sides exactly the same join boundary.
    v_endpoints = vec4(p.xy/p.w, q.xy/q.w)/u_pixel_scale.xyxy;
    v_neighbors = vec4(previous.xy/previous.w,next.xy/next.w)/u_pixel_scale.xyxy;
    v_joined = vec2(float(any(notEqual(a_neighbors.xy,a_endpoints.xy))),
        float(u_time>a_next_times.x && any(notEqual(a_neighbors.zw,a_endpoints.zw))));
    vec2 delta = (q.xy/q.w-p.xy/p.w)/u_pixel_scale;
    float len = length(delta);
    vec2 tangent = delta/max(len, 1e-9);
    vec2 normal = vec2(-tangent.y, tangent.x);
    float extent = u_width*0.5+u_antialias;
    float extension = mix(-extent, extent, a_corner.x);
    gl_Position = mix(p, q, a_corner.x);
    gl_Position.xy += (tangent*extension+normal*a_corner.y*extent)*u_pixel_scale*gl_Position.w;
    v_age = max(0.0, mix(a_times.x, mix(a_times.x, a_times.y, fraction), a_corner.x)-a_times.z);
    v_world_x = mix(a_endpoints.x, end.x, a_corner.x);
    v_visible = float(u_time>a_times.x && dt>0.0 && len>0.001 && p.w>0.0 && q.w>0.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform float u_width;
uniform float u_antialias;
uniform float u_opacity;
uniform float u_duration;
uniform vec3 u_palette0;
uniform vec3 u_palette1;
uniform vec3 u_palette2;
uniform vec3 u_palette3;
uniform vec2 u_world_limits;
uniform float u_pixel_ratio;
uniform vec2 u_viewport;
in float v_age;
in float v_world_x;
flat in vec4 v_endpoints;
flat in vec4 v_neighbors;
flat in vec2 v_joined;
flat in float v_visible;
out vec4 frag_color;
float segmentDistance(vec2 point, vec2 start, vec2 end) {
    vec2 delta = end-start;
    float t = clamp(dot(point-start,delta)/max(dot(delta,delta),1e-12),0.0,1.0);
    return length(point-mix(start,end,t));
}
void main() {
    if (v_visible<0.5 || v_world_x<u_world_limits.x || v_world_x>u_world_limits.y) discard;
    vec2 point = (gl_FragCoord.xy-u_viewport*0.5)/u_pixel_ratio;
    float distance = segmentDistance(point,v_endpoints.xy,v_endpoints.zw);
    // Neighboring capsules own disjoint pixels. Equal distances belong to the earlier
    // segment, preserving round joins without blending their opacity twice.
    if (v_joined.x>0.5 && segmentDistance(point,v_neighbors.xy,v_endpoints.xy)<=distance) discard;
    if (v_joined.y>0.5 && segmentDistance(point,v_endpoints.zw,v_neighbors.zw)<distance) discard;
    float radius = u_width*0.5;
    float alpha = u_opacity*(1.0-smoothstep(max(0.0,radius-u_antialias), radius+u_antialias, distance));
    float age = clamp(v_age/max(u_duration,1e-9),0.0,1.0)*3.0;
    vec3 color = age<1.0 ? mix(u_palette0,u_palette1,age) :
        (age<2.0 ? mix(u_palette1,u_palette2,age-1.0) : mix(u_palette2,u_palette3,age-2.0));
    frag_color=vec4(color*alpha,alpha);
}`;

class SegmentBatch {
    source: TrajectorySegments | null = null;
    buffer: WebGLBuffer | null = null;
    vao: WebGLVertexArrayObject | null = null;
    capacity = 0;
    uploaded = 0;
    version = -1;
    boundSource: TrajectorySegments | null = null;

    upload(gl: WebGL2RenderingContext) {
        const source = this.source;
        if (
            !source ||
            (source === this.boundSource && source.version === this.version)
        )
            return;
        let from =
            source.appendOnly && source === this.boundSource
                ? Math.min(this.uploaded, source.dirtyFrom)
                : 0;
        gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
        if (this.capacity < source.data.byteLength) {
            this.capacity = source.data.byteLength;
            gl.bufferData(gl.ARRAY_BUFFER, this.capacity, gl.DYNAMIC_DRAW);
            from = 0;
        }
        if (source.count < from) from = 0;
        if (source.count > from)
            gl.bufferSubData(
                gl.ARRAY_BUFFER,
                from * TRAJECTORY_STRIDE * 4,
                source.data,
                from * TRAJECTORY_STRIDE,
                (source.count - from) * TRAJECTORY_STRIDE,
            );
        source.dirtyFrom = source.count;
        this.boundSource = source;
        this.uploaded = source.count;
        this.version = source.version;
    }
}

/** Persistent instanced segment buffers; time, palette and width are shader uniforms. */
export class TrajectoryLayer {
    readonly id = "trajectory-lines";
    readonly type = "custom";
    readonly renderingMode = "2d";
    private map?: TrajectoryMap;
    private program: WebGLProgram | null = null;
    private corners: WebGLBuffer | null = null;
    private batches = [new SegmentBatch(), new SegmentBatch()];
    private uniforms: Record<string, WebGLUniformLocation | null> = {};
    private matrix = new Float32Array(16);
    private visible = false;
    private recovering = false;
    private time = 0;
    private width = 2;
    private opacity = 0.5;
    private duration = 2;
    private colors = [
        [1, 1, 1],
        [1, 224 / 255, 163 / 255],
        [1, 180 / 255, 79 / 255],
        [237 / 255, 132 / 255, 36 / 255],
    ];

    private contextLost = () => {
        this.recovering = true;
        this.program = null;
        this.corners = null;
        for (const batch of this.batches) {
            batch.buffer = null;
            batch.vao = null;
            batch.capacity = 0;
            batch.uploaded = 0;
            batch.version = -1;
            batch.boundSource = null;
        }
    };
    private styleLoaded = () => {
        if (this.recovering && this.map && !this.map.getLayer(this.id))
            this.map.addLayer(this);
    };
    private contextRestored = () => {
        if (this.map?.isStyleLoaded()) this.styleLoaded();
        this.map?.triggerRepaint();
    };
    private mapRemoved = () => this.detach();

    onAdd(map: TrajectoryMap, gl: WebGL2RenderingContext) {
        this.removeListeners();
        this.map = map;
        this.recovering = false;
        this.createResources(gl);
        map.on("webglcontextlost", this.contextLost);
        map.on("webglcontextrestored", this.contextRestored);
        map.on("style.load", this.styleLoaded);
        map.on("remove", this.mapRemoved);
    }

    setData(
        segments: TrajectorySegments,
        tips: TrajectorySegments,
        time: number,
    ) {
        this.batches[0].source = segments;
        this.batches[1].source = tips;
        this.time = time;
        this.map?.triggerRepaint();
    }

    setAppearance(
        colors: string[],
        width: number,
        opacity: number,
        duration: number,
    ) {
        this.colors = colors.map((color) => {
            const channels = color.match(/[\d.]+/g);
            if (!channels || channels.length < 3)
                throw new Error("Invalid trajectory palette color");
            return channels
                .slice(0, 3)
                .map(Number)
                .map((value) => value / 255);
        });
        this.width = Math.max(0, width);
        this.opacity = Math.max(0, Math.min(1, opacity));
        this.duration =
            Number.isFinite(duration) && duration > 0 ? duration : 1;
        this.map?.triggerRepaint();
    }

    setVisible(visible: boolean) {
        this.visible = visible;
        this.map?.triggerRepaint();
    }

    clear() {
        for (const batch of this.batches) batch.source = null;
        this.map?.triggerRepaint();
    }

    render(
        gl: WebGL2RenderingContext,
        input: { defaultProjectionData: { mainMatrix: ArrayLike<number> } },
    ) {
        const map = this.map;
        if (!map || !this.visible || this.width <= 0 || gl.isContextLost())
            return;
        if (!this.program) this.createResources(gl);
        const ratio =
            gl.drawingBufferWidth / Math.max(1, map.getCanvas().clientWidth);
        gl.useProgram(this.program);
        gl.uniform2f(
            this.uniforms.u_pixel_scale,
            (2 * ratio) / gl.drawingBufferWidth,
            (2 * ratio) / gl.drawingBufferHeight,
        );
        gl.uniform1f(this.uniforms.u_pixel_ratio, ratio);
        gl.uniform2f(
            this.uniforms.u_viewport,
            gl.drawingBufferWidth,
            gl.drawingBufferHeight,
        );
        for (const [key, value] of Object.entries({
            u_time: this.time,
            u_width: this.width,
            u_opacity: this.opacity,
            u_duration: this.duration,
            u_antialias: 1 / ratio,
        }))
            gl.uniform1f(this.uniforms[key], value);
        this.colors.forEach((color, i) =>
            gl.uniform3f(
                this.uniforms[`u_palette${i}`],
                color[0],
                color[1],
                color[2],
            ),
        );
        gl.enable(gl.BLEND);
        gl.blendEquation(gl.FUNC_ADD);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        const bounds = map.getBounds();
        const padding =
            (this.width + 2) /
            (512 * 2 ** map.getZoom()) /
            Math.max(0.01, Math.cos((map.getPitch() * Math.PI) / 180));
        const west = (bounds.getWest() + 180) / 360 - padding;
        const east = (bounds.getEast() + 180) / 360 + padding;
        const repeats = map.getRenderWorldCopies();
        const source = input.defaultProjectionData.mainMatrix;
        for (const batch of this.batches) {
            const data = batch.source;
            if (!data || !data.count) continue;
            batch.upload(gl);
            gl.bindVertexArray(batch.vao);
            const first = Math.ceil(
                (repeats ? west : Math.max(0, west)) - data.maxX,
            );
            const last = Math.floor(
                (repeats ? east : Math.min(1, east)) - data.minX,
            );
            for (let wrap = first; wrap <= last; wrap++) {
                const x = data.originX + wrap;
                for (let i = 0; i < 12; i++) this.matrix[i] = source[i];
                for (let i = 0; i < 4; i++)
                    this.matrix[12 + i] =
                        source[i] * x +
                        source[4 + i] * data.originY +
                        source[12 + i];
                gl.uniformMatrix4fv(this.uniforms.u_matrix, false, this.matrix);
                gl.uniform2f(
                    this.uniforms.u_world_limits,
                    repeats ? -2 : -x,
                    repeats ? 2 : 1 - x,
                );
                gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, data.count);
            }
        }
        gl.bindVertexArray(null);
        gl.bindBuffer(gl.ARRAY_BUFFER, null);
    }

    onRemove(_map: TrajectoryMap, gl: WebGL2RenderingContext) {
        if (gl.isContextLost()) {
            this.contextLost();
            return;
        }
        gl.deleteProgram(this.program);
        gl.deleteBuffer(this.corners);
        for (const batch of this.batches) {
            gl.deleteBuffer(batch.buffer);
            gl.deleteVertexArray(batch.vao);
        }
        this.contextLost();
        this.detach();
    }

    private removeListeners() {
        this.map?.off("webglcontextlost", this.contextLost);
        this.map?.off("webglcontextrestored", this.contextRestored);
        this.map?.off("style.load", this.styleLoaded);
        this.map?.off("remove", this.mapRemoved);
    }
    private detach() {
        this.removeListeners();
        this.map = undefined;
        this.recovering = false;
    }

    private createResources(gl: WebGL2RenderingContext) {
        const compile = (type: number, source: string) => {
            const shader = gl.createShader(type);
            if (!shader) throw new Error("Could not create trajectory shader");
            gl.shaderSource(shader, source);
            gl.compileShader(shader);
            if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
                const info = gl.getShaderInfoLog(shader);
                gl.deleteShader(shader);
                throw new Error(`Could not compile trajectory shader: ${info}`);
            }
            return shader;
        };
        const vertex = compile(gl.VERTEX_SHADER, VERTEX),
            fragment = compile(gl.FRAGMENT_SHADER, FRAGMENT);
        const program = gl.createProgram();
        if (!program) throw new Error("Could not create trajectory program");
        gl.attachShader(program, vertex);
        gl.attachShader(program, fragment);
        gl.linkProgram(program);
        gl.deleteShader(vertex);
        gl.deleteShader(fragment);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
            const info = gl.getProgramInfoLog(program);
            gl.deleteProgram(program);
            throw new Error(`Could not link trajectory shaders: ${info}`);
        }
        this.program = program;
        for (const name of [
            "u_matrix",
            "u_pixel_scale",
            "u_time",
            "u_width",
            "u_opacity",
            "u_duration",
            "u_antialias",
            "u_world_limits",
            "u_pixel_ratio",
            "u_viewport",
            "u_palette0",
            "u_palette1",
            "u_palette2",
            "u_palette3",
        ])
            this.uniforms[name] = gl.getUniformLocation(program, name);
        this.corners = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, this.corners);
        gl.bufferData(
            gl.ARRAY_BUFFER,
            new Float32Array([0, -1, 1, -1, 0, 1, 1, 1]),
            gl.STATIC_DRAW,
        );
        for (const batch of this.batches) {
            batch.buffer = gl.createBuffer();
            batch.vao = gl.createVertexArray();
            batch.capacity = 0;
            batch.uploaded = 0;
            batch.version = -1;
            batch.boundSource = null;
            gl.bindVertexArray(batch.vao);
            gl.bindBuffer(gl.ARRAY_BUFFER, this.corners);
            gl.enableVertexAttribArray(0);
            gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
            gl.bindBuffer(gl.ARRAY_BUFFER, batch.buffer);
            const stride = TRAJECTORY_STRIDE * 4;
            gl.enableVertexAttribArray(1);
            gl.vertexAttribPointer(1, 4, gl.FLOAT, false, stride, 0);
            gl.vertexAttribDivisor(1, 1);
            gl.enableVertexAttribArray(2);
            gl.vertexAttribPointer(2, 3, gl.FLOAT, false, stride, 16);
            gl.vertexAttribDivisor(2, 1);
            gl.enableVertexAttribArray(3);
            gl.vertexAttribPointer(3, 4, gl.FLOAT, false, stride, 28);
            gl.vertexAttribDivisor(3, 1);
            gl.enableVertexAttribArray(4);
            gl.vertexAttribPointer(4, 2, gl.FLOAT, false, stride, 44);
            gl.vertexAttribDivisor(4, 1);
        }
        gl.bindVertexArray(null);
        gl.bindBuffer(gl.ARRAY_BUFFER, null);
    }
}
