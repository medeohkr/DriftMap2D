<script lang="ts">
    import { onMount } from "svelte";
    import { sidebarState, simulation } from "$lib/stores/index.svelte";
    import UtilityBar from "./UtilityBar.svelte";
    import ModuleSelection from "./config/ModuleSelection.svelte";
    import SimulationTime from "./config/SimulationTime.svelte";
    import ReleaseSettings from "./config/ReleaseSettings.svelte";
    import ActionBar from "./ActionBar.svelte";
    import AdvancedConfig from "./config/AdvancedConfig.svelte";
    import TracerConfig from "./config/TracerConfig.svelte";
    import VisualizationConfig from "./config/VisualizationConfig.svelte";
    import ForcingSelection from "./config/ForcingSelection.svelte";

    const tabs = ["Setup", "Physics", "Display"] as const;
    let selectedTab = $state<(typeof tabs)[number]>("Setup");
    let viewportWidth = $state(0);
    let sidebarWidth = $state(320);
    let sidebarElement: HTMLElement;
    const mobileScale = $derived(
        viewportWidth > 0 && viewportWidth <= 768
            ? Math.min(1, viewportWidth * 0.55 / sidebarWidth)
            : 1,
    );
    onMount(() => {
        const observer = new ResizeObserver(() => {
            sidebarWidth = sidebarElement.offsetWidth;
        });
        observer.observe(sidebarElement);
        return () => observer.disconnect();
    });
    const collapsed = $derived(sidebarState.collapseStage !== 0);
    function toggleSidebar() {
        sidebarState.collapseStage = collapsed ? 0 : 2;
    }
    function navigateTabs(event: KeyboardEvent) {
        const index = tabs.indexOf(selectedTab);
        const next =
            event.key === "ArrowRight"
                ? (index + 1) % tabs.length
                : event.key === "ArrowLeft"
                  ? (index + tabs.length - 1) % tabs.length
                  : event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? tabs.length - 1
                      : null;
        if (next === null) return;
        event.preventDefault();
        selectedTab = tabs[next];
        document.getElementById(`inspector-tab-${selectedTab}`)?.focus();
    }
</script>

<svelte:window bind:innerWidth={viewportWidth} />

<aside
    class="sidebar"
    class:collapsed
    bind:this={sidebarElement}
    style:--sidebar-scale={mobileScale}
    aria-label="Simulation inspector"
>
    <div class="utility-bar"><UtilityBar /></div>
    <div
        class="inspector-tabs"
        role="tablist"
        tabindex="-1"
        aria-label="Configuration sections"
        onkeydown={navigateTabs}
    >
        {#each tabs as tab}
            <button
                type="button"
                role="tab"
                id={`inspector-tab-${tab}`}
                aria-selected={selectedTab === tab}
                aria-controls={`inspector-panel-${tab}`}
                tabindex={selectedTab === tab ? 0 : -1}
                onclick={() => (selectedTab = tab)}>{tab}</button
            >
        {/each}
    </div>
    <fieldset disabled={simulation.simulationActive}>
        <div class="sidebar-content">
            <div
                class="inspector-panel"
                id="inspector-panel-Setup"
                role="tabpanel"
                aria-labelledby="inspector-tab-Setup"
                hidden={selectedTab !== "Setup"}
                tabindex="0"
            >
                <section
                    class="parameter-group"
                    aria-labelledby="model-heading"
                >
                    <h2 id="model-heading">Model & forcing</h2>
                    <ModuleSelection />
                    <ForcingSelection />
                </section>
                <section class="parameter-group" aria-labelledby="time-heading">
                    <h2 id="time-heading">
                        Simulation interval <span>UTC</span>
                    </h2>
                    <SimulationTime />
                </section>
                <section
                    class="parameter-group"
                    aria-labelledby="release-heading"
                >
                    <h2 id="release-heading">Release conditions</h2>
                    <ReleaseSettings />
                </section>
            </div>
            <div
                class="inspector-panel"
                id="inspector-panel-Physics"
                role="tabpanel"
                aria-labelledby="inspector-tab-Physics"
                hidden={selectedTab !== "Physics"}
                tabindex="0"
            >
                <section class="parameter-group">
                    <details open class="floating-container">
                        <TracerConfig />
                    </details>
                </section>
                <section class="parameter-group">
                    <details open class="floating-container">
                        <AdvancedConfig />
                    </details>
                </section>
            </div>
            <div
                class="inspector-panel"
                id="inspector-panel-Display"
                role="tabpanel"
                aria-labelledby="inspector-tab-Display"
                hidden={selectedTab !== "Display"}
                tabindex="0"
            >
                <section class="parameter-group">
                    <details open class="floating-container">
                        <VisualizationConfig />
                    </details>
                </section>
            </div>
        </div>
    </fieldset>
    <div class="action-bar"><ActionBar {toggleSidebar} /></div>
</aside>

<style>
    .sidebar {
        position: absolute;
        inset: var(--height-header) auto 0 0;
        width: var(--width-sidebar);
        display: flex;
        flex-direction: column;
        overflow: hidden;
        background: var(--bg-primary);
        border-right: var(--border-sm) solid var(--border-color);
        color: var(--text-secondary);
        font: var(--font-size-xs)/1.45 var(--font-family);
    }
    .utility-bar {
        display: flex;
        justify-content: space-between;
        gap: var(--spacing-compact);
        padding: var(--spacing-primary) var(--spacing-primary) var(--spacing-sm);
        flex-shrink: 0;
    }
    .inspector-tabs {
        display: flex;
        border-bottom: var(--border-sm) solid var(--border-color);
        flex-shrink: 0;
        padding: 0 var(--spacing-sm);
    }
    .inspector-tabs button {
        flex: 1;
        padding: var(--spacing-tight) var(--spacing-xs);;
        border: 0;
        border-bottom: 2px solid transparent;
        background: transparent;
        color: var(--text-muted);
        font: var(--font-size-xs) var(--font-family);
        cursor: pointer;
    }
    .inspector-tabs button:hover {
        color: var(--text-primary);
        background: var(--bg-secondary);
    }
    .inspector-tabs button[aria-selected="true"] {
        color: var(--text-primary);
        border-bottom-color: var(--accent);
    }
    fieldset {
        border: 0;
        margin: 0;
        padding: 0;
        min-width: 0;
        min-height: 0;
        display: flex;
        flex: 1;
    }
    .sidebar-content {
        flex: 1;
        min-height: 0;
        overflow: auto;
        padding: 0;
        scrollbar-width: thin;
        scrollbar-color: var(--border-color) transparent;
    }
    .inspector-panel {
        display: flex;
        flex-direction: column;
        outline-offset: -3px;
    }
    .inspector-panel[hidden] {
        display: none;
    }
    .parameter-group {
        display: flex;
        flex-direction: column;
        gap: var(--spacing-sm);
        padding: var(--spacing-primary);
        border-bottom: var(--border-sm) solid var(--border-subtle);
    }
    h2 {
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: var(--font-size-xxs);
        font-weight: var(--weight-bold);
        color: var(--text-primary);
        letter-spacing: var(--letter-spacing-heading);
        text-transform: uppercase;
    }
    h2 span {
        color: var(--text-muted);
        font: var(--font-size-caption) var(--font-mono);
        letter-spacing: 0;
    }
    .action-bar {
        flex-shrink: 0;
        padding: var(--spacing-primary);
        border-top: var(--border-sm) solid var(--border-color);
        border-bottom: var(--border-sm) solid var(--border-color);
        background: var(--bg-secondary);
    }
    .sidebar.collapsed {
        bottom: auto;
    }

    .collapsed .utility-bar,
    .collapsed .inspector-tabs,
    .collapsed fieldset {
        display: none;
    }
    .collapsed .action-bar {
        border-top: 0;
    }
    @media (max-width: 768px) {
        .sidebar {
            left: 12px;
            top: var(--mobile-sidebar-top, 102px);
            bottom: auto;
            height: min(
                calc(var(--mobile-sidebar-height, 620px) / var(--sidebar-scale)),
                calc(72dvh / var(--sidebar-scale))
            );
            transform: scale(var(--sidebar-scale));
            transform-origin: top left;
            border: var(--border-sm) solid var(--border-color);
        }
        .sidebar.collapsed {
            height: auto;
        }
    }
</style>
