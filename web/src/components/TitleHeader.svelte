<script lang="ts">
    import { config, mapUi } from "$lib/stores/index.svelte";
    import { setGraticuleVisible } from "$lib/map";
    import logo from "$lib/assets/images/DriftMap2D.webp";
    const tracerName = $derived(
        config.tracerType === "oil"
            ? "Oil Weathering"
            : config.tracerType === "sar"
              ? "Search & Rescue"
              : "Generic Drift",
    );
    const forcingName = $derived(
        config.forcingModel === "norkyst" ? "NorKyst 800m" : "CMEMS 1/12°",
    );

    const pointerCoordinates = $derived.by(() => {
        const position = mapUi.pointerCoordinates;
        if (!position) return "—";
        const { lat, lon } = position;
        return `${Math.abs(lat).toFixed(4)}° ${lat < 0 ? "S" : "N"}  ${Math.abs(lon).toFixed(4)}° ${lon < 0 ? "W" : "E"}`;
    });
</script>

<header class="workspace-header">
    <div class="identity">
        <img class="logo" src={logo} alt="" width="24" height="24" />
        <span class="wordmark">DriftMap2D</span><span class="version">v1.0.0</span>
    </div>
    <div class="header-content">
        <div class="workspace-context">
            <span>{forcingName}</span><span class="separator">/</span><strong
                >{tracerName}</strong
            >
        </div>
        <output aria-label="Pointer coordinates">{pointerCoordinates}</output>
        <div class="map-toggles" role="group" aria-label="Map overlays">
            <button
                type="button"
                aria-label="Simulation statistics"
                aria-pressed={mapUi.showStats}
                title={mapUi.showStats ? "Hide statistics" : "Show statistics"}
                onclick={() => (mapUi.statsVisibility = mapUi.showStats ? "hidden" : "shown")}
            >
                <svg viewBox="0 0 20 20" aria-hidden="true">
                    <path d="M3 3v14h14M7 13V9M11 13V5M15 13V7" />
                </svg>
            </button>
            <button
                type="button"
                aria-label="Heatmap legend"
                aria-pressed={mapUi.showLegend}
                title={mapUi.showLegend ? "Hide legend" : "Show legend"}
                onclick={() => (mapUi.legendVisibility = mapUi.showLegend ? "hidden" : "shown")}
            >
                <svg viewBox="0 0 20 20" aria-hidden="true">
                    <rect x="3" y="3" width="5" height="14" rx="1" />
                    <path d="M3 8h5M3 12h5M11 4h6M11 10h4M11 16h6" />
                </svg>
            </button>
            <button
                type="button"
                aria-label="Graticule"
                aria-pressed={mapUi.showGraticule}
                title={mapUi.showGraticule ? "Hide graticule" : "Show graticule"}
                onclick={() => setGraticuleVisible(!mapUi.showGraticule)}
            >
                <svg viewBox="0 0 20 20" aria-hidden="true">
                    <rect x="3" y="3" width="14" height="14" rx="1" />
                    <path d="M3 8h14M3 12h14M8 3v14M12 3v14" />
                </svg>
            </button>
        </div>
    </div>
</header>

<style>
    .workspace-header {
        position: absolute;
        inset: 0 0 auto;
        height: var(--workspace-header-height);
        display: flex;
        align-items: center;
        background: var(--bg-header);
        border-bottom: var(--border-sm) solid var(--border-color);
        color: var(--text-secondary);
        font: var(--font-size-xs) var(--font-family);
    }
    .identity {
        display: flex;
        align-items: center;
        gap: var(--spacing-control-x);
        width: var(--width-sidebar);
        height: 100%;
        padding: 0 var(--spacing-primary);
        flex-shrink: 0;
        border-right: var(--border-sm) solid var(--border-color);
    }
    .logo {
        display: block;
        flex-shrink: 0;
        object-fit: contain;
    }
    .wordmark {
        color: var(--text-primary);
        font-size: var(--font-size-lg);
        font-weight: var(--weight-bold);
        letter-spacing: -0.03em;
    }
    .version {
        font: var(--font-size-caption) var(--font-mono);
        color: var(--text-muted);
    }
    .header-content {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        flex: 1;
        min-width: 0;
        gap: var(--spacing-md);
        padding: 0 var(--spacing-primary);
        white-space: nowrap;
    }
    .workspace-context {
        display: flex;
        align-items: center;
        margin-right: auto;
        gap: var(--spacing-overlay);
        white-space: nowrap;
    }
    .workspace-context strong {
        color: var(--text-primary);
        font-weight: var(--weight-primary);
    }

    .separator {
        color: var(--text-separator);
        user-select: none;
    }

    output {
        min-width: 215px;
        flex-shrink: 0;
        text-align: right;
        font: var(--font-size-xxs) var(--font-mono);
        color: var(--text-secondary);
    }
    .map-toggles {
        display: flex;
        flex-shrink: 0;
        gap: var(--spacing-xxs);
    }
    button {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 30px;
        border: var(--border-sm) solid transparent;
        border-radius: var(--border-md);
        color: var(--text-muted);
        background: transparent;
        cursor: pointer;
        transition: background var(--transition-fast), color var(--transition-fast);
    }
    button:hover {
        color: var(--text-primary);
        background: var(--bg-hover);
    }
    button[aria-pressed="true"] {
        color: var(--accent);
        border-color: var(--border-color);
        background: var(--bg-tertiary);
    }
    svg {
        width: var(--spacing-primary);
        height: var(--spacing-primary);
        fill: none;
        stroke: currentColor;
        stroke-width: 1.4;
        stroke-linecap: round;
        stroke-linejoin: round;
    }
    @media (max-width: 1050px) {
        output {
            display: none;
        }
    }
    @media (max-width: 768px) {
        .header-content {
            padding: 0 var(--spacing-xs);
        }
        .identity {
            width: auto;
            border: 0;
        }
        .workspace-context {
            font-size: var(--font-size-xxs);
        }
        .workspace-context > span {
            display: none;
        }
    }
    @media (max-width: 600px) {
        .workspace-context {
            display: none;
        }
    }
</style>
