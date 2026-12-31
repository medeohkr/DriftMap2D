export type ToastKind = "info" | "success" | "error";

export interface Toast {
    message: string;
    kind: ToastKind;
    visible: boolean;
    timeoutId: ReturnType<typeof setTimeout> | null;
}

export const toast: Toast = $state({
    message: "",
    kind: "info",
    visible: false,
    timeoutId: null,
});

let remaining: number | null = null;
let startedAt = 0;
const pausedBy = new Set<"hover" | "focus">();

function clearTimer() {
    if (toast.timeoutId !== null) clearTimeout(toast.timeoutId);
    toast.timeoutId = null;
}

function startTimer() {
    if (!toast.visible || remaining === null || pausedBy.size > 0) return;
    startedAt = performance.now();
    toast.timeoutId = setTimeout(dismissToast, remaining);
}

export function dismissToast() {
    clearTimer();
    toast.visible = false;
    pausedBy.clear();
}

export function pauseToast(reason: "hover" | "focus") {
    if (toast.timeoutId !== null && remaining !== null) {
        remaining = Math.max(0, remaining - (performance.now() - startedAt));
        clearTimer();
    }
    pausedBy.add(reason);
}

export function resumeToast(reason: "hover" | "focus") {
    if (pausedBy.delete(reason) && pausedBy.size === 0) startTimer();
}

export function showToast(message: string, duration: number | null = 3500, kind: ToastKind = "info") {
    clearTimer();
    toast.message = message;
    toast.kind = kind;
    toast.visible = true;
    remaining = duration;
    startTimer();
}
