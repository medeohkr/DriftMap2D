const FAST_BATCH_BUDGET_MS = 32;
const FAST_BATCH_STEP_LIMIT = 64;

interface LoopOptions {
    mode?: "live" | "fast";
    advance(): Promise<boolean>;
    isCurrent(): boolean;
    render(force: boolean): void;
    complete(): void;
    error(error: unknown): void;
    yieldTask?: () => Promise<void>;
}

export class SimulationLoop {
    private running = false;
    private cancelled = false;
    private task: Promise<void> | null = null;
    private yieldTask: () => Promise<void>;
    private options: LoopOptions;
    private cancelScheduledYield: (() => void) | null = null;
    private wake: (() => void) | null = null;

    constructor(options: LoopOptions) {
        this.options = options;
        this.yieldTask = options.yieldTask ?? (() => this.waitForTurn());
    }

    /** resume an existing task so a pending WASM step can never be started twice */
    start(): Promise<void> {
        if (this.cancelled) return Promise.resolve();
        this.running = true;
        if (!this.task)
            this.task = this.run().finally(() => {
                this.task = null;
                this.cancelYield();
            });
        return this.task;
    }

    pause() {
        this.running = false;
    }

    cancel() {
        this.running = false;
        this.cancelled = true;
        this.cancelYield();
    }

    private waitForTurn(): Promise<void> {
        return new Promise((resolve) => {
            this.wake = resolve;
            const resume = () => {
                this.cancelScheduledYield = null;
                this.wake = null;
                resolve();
            };
            if (this.options.mode === "fast") {
                const timer = setTimeout(resume, 0);
                this.cancelScheduledYield = () => clearTimeout(timer);
            } else {
                const frame = requestAnimationFrame(resume);
                this.cancelScheduledYield = () => cancelAnimationFrame(frame);
            }
        });
    }

    private cancelYield() {
        this.cancelScheduledYield?.();
        this.cancelScheduledYield = null;
        const wake = this.wake;
        this.wake = null;
        wake?.();
    }

    private current() {
        return !this.cancelled && this.options.isCurrent();
    }

    private async run() {
        const fast = this.options.mode === "fast";
        let batchStarted = fast ? performance.now() : 0;
        let batchSteps = 0;
        try {
            while (this.running && this.current()) {
                const finished = await this.options.advance();
                if (!this.current()) return;
                if (finished) {
                    this.running = false;
                    this.options.render(true);
                    this.options.complete();
                    return;
                }
                if (!this.running) break;
                if (fast && ++batchSteps < FAST_BATCH_STEP_LIMIT &&
                    performance.now() - batchStarted < FAST_BATCH_BUDGET_MS)
                    continue;

                this.options.render(false);
                await this.yieldTask();
                batchSteps = 0;
                if (fast) batchStarted = performance.now();
            }
            if (this.current()) this.options.render(true);
        } catch (error) {
            this.running = false;
            if (this.current()) this.options.error(error);
        }
    }
}
