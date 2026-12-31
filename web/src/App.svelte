<script lang="ts">
    import "./app.css";
    import { onMount, untrack, tick } from "svelte";
    import { initialize } from "$lib/app/initialize";
    import Sidebar from "./components/Sidebar.svelte";
    import TitleHeader from "./components/TitleHeader.svelte";
    import MapView from "./components/MapView.svelte";
    import VisualizationToggles from "./components/VisualizationToggles.svelte";
    import Stats from "./components/Stats.svelte";
    import Legend from "./components/Legend.svelte";
    import Timeline from "./components/Timeline.svelte";
    import CurrentDay from "./components/CurrentDay.svelte";
    import Toast from "./components/Toast.svelte";
    import {
        simulation,
        visualization,
        config,
        sidebarState,
        mapUi,
    } from "$lib/stores/index.svelte";
    import { setMarkerVisible, updateForcingCoverage } from "$lib/map";
    import { pickDisplayPreferences, DISPLAY_STORAGE_KEY } from "$lib/visualization/displaySettings";
    import { updateMapStyle, refreshReleaseFootprints, updateMarkerAppearance } from "$lib/map";
    import { updateParticleAppearance, updateConcentrationLayer, updateHeatmapVisualization,
        updateTrajectoryAppearance, updateTrajectoryVisualization, toggleVisualizationMode, updateSnapshotVisualization } from "$lib/visualization";

    $effect(() => {
        const preferences = pickDisplayPreferences(visualization);
        try { localStorage.setItem(DISPLAY_STORAGE_KEY, JSON.stringify(preferences)); } catch { /* Storage may be unavailable. */ }
    });
    $effect(() => {
        const style = visualization.mapStyle;
        untrack(() => updateMapStyle(style));
    });
    $effect(() => {
        const appearance = { markerOpacity: visualization.markerOpacity, markerSize: visualization.markerSize };
        untrack(() => updateMarkerAppearance(appearance));
    });
    $effect(() => {
        const appearance = {
            mapStyle: visualization.mapStyle, particleColorMode: visualization.particleColorMode,
            particleColor: visualization.particleColor, strandedColor: visualization.strandedColor,
            particleRadius: visualization.particleRadius, particleOpacityMode: visualization.particleOpacityMode,
            particleOpacity: visualization.particleOpacity };
        untrack(() => updateParticleAppearance(appearance));
    });
    $effect(() => {
        const show = visualization.showReleaseFootprints;
        visualization.releaseFilter;
        untrack(() => refreshReleaseFootprints(show));
    });
    $effect(() => {
        visualization.maxTrajectoryLines;
        visualization.trajectoryPalette;
        visualization.trajectoryThickness;
        visualization.trajectoryOpacity;
        config.startDate;
        config.startTime;
        config.endDate;
        config.endTime;
        untrack(() => {
            updateTrajectoryAppearance();
            if (simulation.simulationActive && visualization.visualizationMode === "trajectory") updateTrajectoryVisualization();
        });
    });
    $effect(() => {
        visualization.visualizationMode;
        visualization.releaseFilter;
        simulation.simulationActive;
        untrack(() => {
            toggleVisualizationMode();
            updateSnapshotVisualization();
        });
    });
    $effect(() => {
        const settings = pickDisplayPreferences(visualization);
        const tracer = config.tracerType;
        visualization.releaseFilter;
        untrack(() => {
            updateConcentrationLayer(settings, tracer);
            if (simulation.simulationActive && visualization.visualizationMode === "heatmap") updateHeatmapVisualization();
        });
    });
    let appElement: HTMLDivElement;
    let uiWidth = $state(0);
    let uiHeight = $state(0);
    let sidebarTop = $state<number | null>(null);
    let sidebarHeight = $state<number | null>(null);
    let sidebarBottom = $state<number | null>(null);
    const mobileSidebarScale = $derived(
        uiWidth > 0 && uiWidth <= 768
            ? Math.min(1, uiWidth * 0.45 / 320)
            : 1,
    );

    $effect(() => {
        simulation.simulationActive;
        mapUi.showStats;
        const observer = new ResizeObserver(measureSidebar);
        let cancelled = false;
        async function measureSidebar() {
            if (!appElement) return;
            const viewport = appElement.getBoundingClientRect();
            uiWidth = viewport.width;
            uiHeight = viewport.height;
            await tick();
            if (cancelled) return;
            const sidebar = document.querySelector(".sidebar");
            const playback = document.getElementById("timeline-container");
            const header = document.querySelector(".workspace-header");
            if (viewport.width > 768 || !sidebar || !playback || !header) {
                sidebarTop = null;
                sidebarHeight = null;
                sidebarBottom = null;
                return;
            }
            const stats = document.querySelector(".stats-container");
            const top = stats
                ? stats.getBoundingClientRect().bottom + 16
                : header.getBoundingClientRect().bottom + 14;
            const bottom = playback.getBoundingClientRect().top - 24;
            sidebarTop = Math.max(0, top - viewport.top);
            sidebarHeight = Math.max(0, bottom - top);
            sidebarBottom = Math.max(0, viewport.bottom - bottom);
        }
        tick().then(() => {
            if (cancelled) return;
            for (const selector of [".app", "#timeline-container", ".stats-container"]) {
                const element = document.querySelector(selector);
                if (element) observer.observe(element);
            }
            measureSidebar();
        });
        window.addEventListener("resize", measureSidebar);
        return () => {
            cancelled = true;
            observer.disconnect();
            window.removeEventListener("resize", measureSidebar);
        };
    });

    $effect(() => {
        config.forcingModel;
        simulation.simulationActive;
        untrack(updateForcingCoverage);
    });

    $effect(() => {
        const active = simulation.simulationActive;
        const marker = visualization.currentMarker;
        if (marker) {
            setMarkerVisible(!active);
        }
    });
    onMount(async () => {
        await initialize();
    });
</script>

<div
    class="app"
    bind:this={appElement}
    style:--map-controls-left={sidebarState.collapseStage === 0
        ? "var(--width-sidebar)"
        : "0px"}
>
    <MapView />
    <div
        class="map-ui"
        style:--ui-height={uiHeight ? `${uiHeight}px` : undefined}
        style:--sidebar-scale={mobileSidebarScale}
        style:--mobile-sidebar-top={sidebarTop === null
            ? undefined
            : `${sidebarTop}px`}
        style:--mobile-sidebar-height={sidebarHeight === null
            ? undefined
            : `${sidebarHeight}px`}
        style:--mobile-sidebar-bottom={sidebarBottom === null
            ? undefined
            : `${sidebarBottom}px`}
    >
        <TitleHeader />
        <Sidebar />
        <VisualizationToggles />
        <Stats />
        <Legend />
        <Timeline />
        <CurrentDay />
        <Toast />
    </div>
</div>

<style>
    .app {
        display: flex;
        height: 100vh;
        height: 100dvh;
        width: 100vw;
        overflow: hidden;
        position: relative;
        background: var(--bg-primary);
    }

    .map-ui {
        position: absolute;
        inset: 0;
        width: 100%;
        height: var(--ui-height, 100%);
        pointer-events: none;
        -webkit-text-size-adjust: 100%;
        text-size-adjust: 100%;
    }

    .map-ui > :global(*) {
        pointer-events: auto;
    }

    @media (max-width: 768px) {
        .map-ui {
            --ui-width: 100vw;
            --width-sidebar: 320px;
            width: 100%;
        }
    }
</style>
