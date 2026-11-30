<script lang="ts">
    import { onDestroy } from "svelte";
    import { toast, dismissToast, pauseToast, resumeToast } from "$lib/stores/toast.svelte";

    function handleFocusOut(event: FocusEvent) {
        if (!(event.relatedTarget instanceof Node) ||
            !(event.currentTarget as HTMLElement).contains(event.relatedTarget)) {
            resumeToast("focus");
        }
    }

    onDestroy(dismissToast);
</script>

<!-- Keep live regions mounted so changes are announced without moving focus. -->
<div class="announcement" role="status" aria-atomic="true">
    {toast.visible && toast.kind !== "error" ? toast.message : ""}
</div>
<div class="announcement" role="alert" aria-atomic="true">
    {toast.visible && toast.kind === "error" ? toast.message : ""}
</div>

{#if toast.visible}
    <section
        class="toast"
        class:success={toast.kind === "success"}
        class:error={toast.kind === "error"}
        aria-label="Notification"
        onpointerenter={() => pauseToast("hover")}
        onpointerleave={() => resumeToast("hover")}
        onfocusin={() => pauseToast("focus")}
        onfocusout={handleFocusOut}
    >
        <svg class="status-icon" viewBox="0 0 20 20" aria-hidden="true">
            <circle cx="10" cy="10" r="8" />
            {#if toast.kind === "success"}
                <path d="m6 10 2.5 2.5L14 7" />
            {:else if toast.kind === "error"}
                <path d="m7 7 6 6m0-6-6 6" />
            {:else}
                <path d="M10 9v5M10 6v.1" />
            {/if}
        </svg>
        <p class="message">{toast.message}</p>
        <button type="button" class="dismiss" aria-label="Dismiss notification" onclick={dismissToast}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m6 6 8 8m0-8-8 8" /></svg>
        </button>
    </section>
{/if}

<style>
    .announcement {
        position: absolute;
        width: 1px;
        height: 1px;
        padding: 0;
        overflow: hidden;
        clip-path: inset(50%);
        white-space: nowrap;
        pointer-events: none;
    }
    .toast {
        --status-color: var(--accent);
        --toast-bottom: calc(var(--spacing-primary) + env(safe-area-inset-bottom, 0px));
        position: absolute;
        z-index: 10;
        bottom: var(--toast-bottom);
        left: calc(50% + var(--map-controls-left, var(--width-sidebar)) / 3);
        transform: translateX(-50%);
        display: flex;
        align-items: flex-start;
        gap: var(--spacing-control-x);
        width: max-content;
        max-width: min(480px, calc(100% - var(--map-controls-left, var(--width-sidebar)) - 2 * var(--spacing-sm)));
        max-height: calc(100% - var(--toast-bottom) - var(--height-header) - var(--spacing-sm));
        overflow-y: auto;
        padding: var(--spacing-sm);
        background: var(--bg-tertiary);
        color: var(--text-primary);
        border: var(--border-sm) solid var(--border-color);
        border-radius: var(--border-xl);
        box-shadow: var(--shadow-toast);
        font: var(--font-size-sm)/var(--line-height-body) var(--font-family);
        animation: toast-in 0.2s ease;
    }
    .success { --status-color: var(--status-success); }
    .error { --status-color: var(--status-error); }
    svg {
        width: 20px;
        height: 20px;
        fill: none;
        stroke: currentColor;
        stroke-width: 1.5;
        stroke-linecap: round;
        stroke-linejoin: round;
    }
    .status-icon {
        flex-shrink: 0;
        color: var(--status-color);
    }
    .message {
        min-width: 0;
        padding-top: var(--spacing-xxxs);
        white-space: pre-line;
        overflow-wrap: anywhere;
    }
    .dismiss {
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        width: var(--height-control);
        height: var(--height-control);
        margin: calc(0px - var(--spacing-tight)) calc(0px - var(--spacing-xxs)) calc(0px - var(--spacing-tight)) 0;
        border: 0;
        border-radius: var(--border-md);
        color: var(--text-muted);
        background: transparent;
        cursor: pointer;
        transition: background var(--transition-fast), color var(--transition-fast);
    }
    .dismiss:hover {
        color: var(--text-primary);
        background: var(--bg-hover);
    }
    @keyframes toast-in {
        from {
            opacity: 0;
            transform: translateX(-50%) translateY(6px);
        }
        to {
            opacity: 1;
            transform: translateX(-50%) translateY(0);
        }
    }
    @media (max-width: 768px) {
        .toast {
            left: 50%;
            max-width: calc(100% - 2 * var(--spacing-sm));
        }
        .dismiss { min-width: 36px; }
    }
</style>
