<script lang="ts">
    let { label, text }: { label: string; text: string } = $props();
    const id = $props.id();
    let trigger: HTMLButtonElement;
    let tooltip: HTMLSpanElement;
    let open = $state(false);
    let focused = false;
    let closeTimer: ReturnType<typeof setTimeout>;

    function position() {
        const anchor = trigger.getBoundingClientRect();
        const { width, height } = tooltip.getBoundingClientRect();
        const gap = 6;
        tooltip.style.left = `${Math.max(gap, Math.min(anchor.left, window.innerWidth - width - gap))}px`;
        tooltip.style.top = `${anchor.bottom + gap + height <= window.innerHeight
            ? anchor.bottom + gap
            : Math.max(gap, anchor.top - height - gap)}px`;
    }

    function show() {
        clearTimeout(closeTimer);
        if (!open) {
            tooltip.showPopover();
            open = true;
        }
        position();
    }

    function hide() {
        clearTimeout(closeTimer);
        if (open) tooltip.hidePopover();
        open = false;
    }

    function leave() {
        if (!focused) closeTimer = setTimeout(hide, 120);
    }

    $effect(() => {
        if (!open) return;
        function escape(event: KeyboardEvent) {
            if (event.key === "Escape") hide();
        }
        window.addEventListener("keydown", escape);
        window.addEventListener("scroll", position, true);
        window.addEventListener("resize", position);
        return () => {
            clearTimeout(closeTimer);
            window.removeEventListener("keydown", escape);
            window.removeEventListener("scroll", position, true);
            window.removeEventListener("resize", position);
        };
    });
</script>

<span class="parameter-label">
    <span>{label}</span>
    <button
        type="button"
        class="help-icon"
        aria-label={`About ${label}`}
        aria-describedby={id}
        bind:this={trigger}
        onpointerenter={show}
        onpointerleave={leave}
        onfocus={() => { focused = true; show(); }}
        onblur={() => { focused = false; hide(); }}
        onclick={show}
    >i</button>
</span>
<span
    class="parameter-tooltip"
    id={id}
    role="tooltip"
    popover="manual"
    bind:this={tooltip}
    onpointerenter={() => clearTimeout(closeTimer)}
    onpointerleave={leave}
>{text}</span>

<style>
    .parameter-label {
        display: inline-flex;
        align-items: center;
        gap: var(--spacing-xs);
    }
    .help-icon {
        flex: 0 0 auto;
        width: 12px;
        height: 12px;
        padding: 0;
        border: var(--border-sm) solid currentColor;
        border-radius: 50%;
        background: transparent;
        color: var(--text-muted);
        font: var(--weight-primary) 9px/1 var(--font-family);
        cursor: help;
    }
    .help-icon:hover,
    .help-icon:focus-visible {
        color: var(--text-primary);
    }
    .parameter-tooltip {
        position: fixed;
        inset: auto;
        width: max-content;
        max-width: min(270px, calc(100vw - 12px));
        margin: 0;
        padding: var(--spacing-sm);
        border: var(--border-sm) solid var(--border-color);
        border-radius: var(--border-md);
        background: var(--bg-tertiary);
        box-shadow: var(--shadow-panel);
        color: var(--text-primary);
        font: var(--font-size-xs)/var(--line-height-body) var(--font-family);
    }
</style>
