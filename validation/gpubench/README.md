# WebGPU advection benchmark

This experiment compares equivalent Rust/WASM and WGSL kernels for
particle advection on one synthetic, resident 256 × 256 velocity grid.
It uses bilinear sampling with Euler or RK4, a seeded 32 × 32-cell
particle cloud, and particle counts from 10,000 to 100,000.

## Run

Install Node 24, Chrome, and Rust's `wasm32-unknown-unknown` target.
The benchmark harness is on the `gpubench` branch. From the root of a checkout of that branch, run:

```sh
node validation/gpubench/run.mjs
```

Set `CHROME_PATH` to override Chrome's executable. Add `--interactive`
to run in a visible browser or `--swiftshader` to request a software
adapter for debugging. Check the reported adapter before interpreting
the timings. The runner compiles the SIMD-enabled WASM kernel with
`rustc -C opt-level=3`, serves only the benchmark assets on localhost,
and prints the adapter, parity errors, and raw wall-clock samples as JSON.

Each scenario uses 24 consecutive steps, two warmup trials, and seven
timed trials with rotated execution order. The three snapshot cadences
copy positions to a JS-owned array every step, every four steps, or at
the end of the batch. WebGPU timings include command encoding,
submission, buffer mapping, and that JS copy. WASM timings include the
calls and the same JS snapshot copy. Field uploads, particle reset
between trials, and pipeline compilation happen outside the timed runs.
Every trial checks the final coordinates against WASM within 0.001 grid cells.

This isolates the sampling-and-integration kernel. Production Proteus
also prepares tiles, projects coordinates, handles land and stranding,
applies tracer physics and diffusion, and drives rendering and
playback. See the [production WASM benchmark](../performance/README.md)
for the existing cached engine measurements.

## Hardware run

Measured December 12, 2026 in Headless Chrome 158 on Windows, with
Rust 1.94.0 and a hardware AMD RDNA 3 adapter. Each cell shows the
WASM / WebGPU median wall time in milliseconds per 24-step trial.

| Integrator | Particles | Read once | Read every 4 steps | Read every step |
| --- | ---: | ---: | ---: | ---: |
| Euler | 10,000 | 1.8 / 5.5 | 2.1 / 40.7 | 2.6 / 188.7 |
| Euler | 25,000 | 4.9 / 5.1 | 4.8 / 45.3 | 6.7 / 197.7 |
| Euler | 50,000 | 8.9 / 6.4 | 10.0 / 48.9 | 12.7 / 193.3 |
| Euler | 100,000 | 17.6 / 5.8 | 19.3 / 50.0 | 24.7 / 194.6 |
| RK4 | 10,000 | 14.9 / 7.6 | 15.0 / 46.3 | 14.7 / 196.8 |
| RK4 | 25,000 | 35.5 / 8.7 | 35.9 / 48.9 | 37.1 / 189.9 |
| RK4 | 50,000 | 70.5 / 6.6 | 69.2 / 45.5 | 72.6 / 195.8 |
| RK4 | 100,000 | 137.7 / 6.0 | 139.5 / 45.8 | 146.0 / 187.9 |

Euler final coordinates matched exactly. RK4 differed by at most
0.000016 grid cells on either axis.

With one readback per batch at 100,000 particles, WebGPU was roughly
3× faster for Euler and 23× faster for RK4. With a readback every four
steps, RK4 still had an advantage at 50,000 and 100,000. A readback
after each step made WebGPU slower in all eight cases. The GPU
read-once time for 100,000-particle RK4 ranged from 3.5 to 10.7 ms
across the seven trials, so the speedup is approximate and specific
to this setup.

These results support prototyping a batched, high-particle RK4 mode
with resident particle state and less frequent snapshots. The existing
live simulation consumes state each step, so the read-once result
does not establish an end-to-end speedup for that workflow.
