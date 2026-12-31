import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import test, { type TestContext } from "node:test";

function fixture(t: TestContext) {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    let now = 0;
    const source = stripTypeScriptTypes(readFileSync(
        new URL("../src/lib/stores/toast.svelte.ts", import.meta.url), "utf8",
    )).replace(/^export /gm, "");
    const api = new Function("$state", "performance", source +
        "\nreturn { toast, showToast, pauseToast, resumeToast, dismissToast };")(
        (value: unknown) => value, { now: () => now },
    );
    return {
        ...api,
        tick(ms: number) { now += ms; t.mock.timers.tick(ms); },
    };
}

test("a replacement message gets its own duration and status", t => {
    const app = fixture(t);
    app.showToast("Starting");
    assert.equal(app.toast.kind, "info");
    app.tick(3000);
    app.showToast("Loaded", 3500, "success");
    app.tick(500);
    assert.equal(app.toast.message, "Loaded");
    assert.equal(app.toast.kind, "success");
    assert.equal(app.toast.visible, true);
    app.tick(3000);
    assert.equal(app.toast.visible, false);
    assert.equal(app.toast.timeoutId, null);
});

test("hover and focus both pause dismissal until both end, preserving remaining time", t => {
    const app = fixture(t);
    app.showToast("Read this", 3500);
    app.tick(1000);
    app.pauseToast("hover");
    app.pauseToast("focus");
    app.tick(10000);
    app.resumeToast("hover");
    app.tick(10000);
    assert.equal(app.toast.visible, true);
    app.resumeToast("focus");
    app.tick(2499);
    assert.equal(app.toast.visible, true);
    app.tick(1);
    assert.equal(app.toast.visible, false);
});

test("replacement while paused waits for interaction to end, and dismissal clears pauses", t => {
    const app = fixture(t);
    app.showToast("First");
    app.pauseToast("focus");
    app.showToast("Failed", 7000, "error");
    app.tick(10000);
    assert.equal(app.toast.visible, true);
    assert.equal(app.toast.kind, "error");
    app.resumeToast("focus");
    app.tick(6999);
    assert.equal(app.toast.visible, true);
    app.pauseToast("hover");
    app.dismissToast();
    assert.equal(app.toast.visible, false);
    assert.equal(app.toast.timeoutId, null);
    app.showToast("Next", 1000);
    app.tick(1000);
    assert.equal(app.toast.visible, false);
});

test("a persistent error stays visible until dismissed", t => {
    const app = fixture(t);
    app.showToast("Loading");
    app.showToast("WebGL2 is required", null, "error");
    app.tick(30000);
    app.pauseToast("hover");
    app.resumeToast("hover");
    app.tick(30000);
    assert.equal(app.toast.visible, true);
    assert.equal(app.toast.timeoutId, null);
    app.dismissToast();
    assert.equal(app.toast.visible, false);
});
