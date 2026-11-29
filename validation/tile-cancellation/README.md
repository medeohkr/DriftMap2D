# Tile cancellation browser checks

Rebuild the WebAssembly package after Rust changes, then run the browser fixture:

```sh
wasm-pack build crates/proteus-wasm --target web --out-dir ../../web/src/pkg --release
cd web
npm run test:tile-cancellation
```

The fixture uses headless Chrome (set `CHROME_PATH` to override its location) and
mocked tile responses. It checks real AbortSignals from the WASM/Gloo transport,
marker replacement, starting downloads at the new location, reset cancellation,
preserving active simulation demand during marker cancellation, and releasing the
Rust engine borrow after cancellation. No production tiles are downloaded.

Core request sharing, completed-tile reuse, stale completion isolation, and scoped
operation cancellation are also tested with:

```sh
cargo test -p proteus-core preloader
cargo test -p proteus-wasm cancellation
```
