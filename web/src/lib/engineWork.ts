/** Tracks async WASM borrows independently of the simulation's run/reset state. */
export class EngineWork {
    private pending = new Map<object, Promise<void>>();

    get busy() {
        return this.pending.size > 0;
    }

    isBusy(engine: object) {
        return this.pending.has(engine);
    }

    waitForIdle(engine: object): Promise<void> {
        return this.pending.get(engine) ?? Promise.resolve();
    }

    async run<T>(engine: object, operation: () => Promise<T>): Promise<T> {
        if (this.isBusy(engine))
            throw new Error("The simulation engine is still loading");
        let release!: () => void;
        this.pending.set(
            engine,
            new Promise<void>((resolve) => {
                release = resolve;
            }),
        );
        try {
            return await operation();
        } finally {
            this.pending.delete(engine);
            release();
        }
    }
}

export const engineWork = new EngineWork();
