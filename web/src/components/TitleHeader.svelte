<script lang="ts">
    import { config } from "$lib/stores/index.svelte";
    const tracerName = $derived(
        config.tracerType === "oil"
            ? "Oil weathering"
            : config.tracerType === "sar"
              ? "Search & rescue"
              : "Generic drift",
    );
    const forcingName = $derived(
        config.forcingModel === "norkyst" ? "NorKyst 800 m" : "CMEMS global",
    );
</script>

<header class="workspace-header">
    <div class="identity">
        <span class="wordmark">DriftMap2D</span><span class="version">0.1</span>
    </div>
    <div class="workspace-context">
        <span>Lagrangian transport</span><span class="separator">/</span><strong
            >{tracerName}</strong
        >
    </div>
    <div class="model-context">
        <span>{forcingName}</span><span class="separator">/</span><span
            >Surface transport</span
        >
    </div>
</header>

<style>
    .workspace-header {
        position: absolute;
        inset: 0 0 auto;
        height: var(--workspace-header-height);
        display: flex;
        align-items: center;
        background: #1b1e22;
        border-bottom: 1px solid var(--border-color);
        color: var(--text-secondary);
        font: 12px var(--font-family);
    }
    .identity {
        display: flex;
        align-items: center;
        gap: 10px;
        width: var(--width-sidebar);
        height: 100%;
        padding: 0 18px;
        flex-shrink: 0;
        border-right: 1px solid var(--border-color);
    }
    .wordmark {
        color: var(--text-primary);
        font-size: 16px;
        font-weight: 600;
        letter-spacing: -0.03em;
    }
    .version {
        font: 10px var(--font-mono);
        color: var(--text-muted);
    }
    .workspace-context,
    .model-context {
        display: flex;
        align-items: center;
        gap: 14px;
        padding: 0 20px;
        white-space: nowrap;
    }
    .workspace-context strong {
        color: var(--text-primary);
        font-weight: 500;
    }
    .model-context {
        margin-left: auto;
        font-size: 11px;
    }
    .separator {
        color: #59616a;
    }
    @media (max-width: 1050px) {
        .model-context {
            display: none;
        }
    }
    @media (max-width: 768px) {
        .identity {
            width: auto;
            border: 0;
        }
        .workspace-context {
            margin-left: auto;
            font-size: 11px;
        }
        .workspace-context > span {
            display: none;
        }
    }
</style>
