<script lang="ts">
    import ColorPicker from "svelte-awesome-color-picker";
    let { label, value = $bindable() }: { label: string; value: string } = $props();
    let open = $state(false);
    let trigger: HTMLButtonElement;
    let picker = $state<HTMLDivElement>();
    function closeOutside(event: PointerEvent) {
        const path = event.composedPath();
        if (open && !path.includes(trigger) && (!picker || !path.includes(picker))) open = false;
    }
    const swatches = ["#ffffff", "#111827", "#ff3b14", "#ffe066", "#22d3ee", "#a3e635", "#c084fc"];
</script>

<svelte:window onpointerdowncapture={closeOutside} onkeydown={event => {
    if (open && event.key === "Escape") { open = false; trigger?.focus(); }
}} />

<div class="container-secondary">
    <span>{label}</span>
    <button bind:this={trigger} type="button" class="swatch" style:--color={value} aria-label={`Choose ${label.toLowerCase()}`}
        aria-expanded={open} onclick={() => open = !open}></button>
</div>
{#if open}
    <div class="picker" bind:this={picker}>
        <ColorPicker hex={value} isDialog={false} isAlpha={false} {swatches} textInputModes={["hex"]}
            onInput={event => { if (event.hex && /^#[\da-f]{6}$/i.test(event.hex)) value = event.hex; }} />
    </div>
{/if}

<style>
    .swatch {
        width: var(--height-control); height: var(--height-control); padding: 4px;
        border: var(--border-sm) solid var(--border-color); border-radius: var(--border-md);
        background: var(--color); background-clip: content-box; cursor: pointer;
    }
    .swatch:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    .picker {
        --picker-width: 160px; --picker-height: 120px; --slider-width: 12px;
        --picker-indicator-size: 14px; --cp-bg-color: var(--bg-primary);
        --cp-border-color: var(--border-color); --cp-text-color: var(--text-primary);
        --cp-input-color: var(--bg-secondary); --cp-button-hover-color: var(--bg-hover);
        text-align: right;
    }
    .picker :global(.wrapper) { margin: 0; border-radius: var(--border-md); }
</style>
