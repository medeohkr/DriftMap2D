<script module lang="ts">
    export type DropdownValue = string | number | boolean | null;

    export interface DropdownOption<T extends DropdownValue> {
        value: T;
        label: string;
        detail?: string;
    }
</script>

<script lang="ts" generics="T extends DropdownValue">
    let {
        value = $bindable(),
        options = [],
        search,
        placeholder = "",
        label,
        id,
        title,
        disabled = false,
        wide = false,
        onselect,
    }: {
        value: T;
        options?: readonly DropdownOption<T>[];
        search?: (query: string) => readonly DropdownOption<T>[];
        placeholder?: string;
        label: string;
        id?: string;
        title?: string;
        disabled?: boolean;
        wide?: boolean;
        onselect?: (value: T, option: DropdownOption<T>) => void;
    } = $props();

    const listId = $props.id();
    let trigger = $state<HTMLButtonElement | HTMLInputElement>();
    let list = $state<HTMLUListElement>();
    let open = $state(false);
    let active = $state(-1);
    let query = $state("");
    const results = $derived(search && open ? search(query) : options);
    const expanded = $derived(open && !disabled && results.length > 0);
    const selected = $derived(results.findIndex(option => option.value === value));

    function close() {
        open = false;
        active = -1;
        query = "";
    }

    function show(index = selected) {
        if (disabled) return;
        open = true;
        active = index;
    }

    function choose(index: number) {
        const option = results[index];
        if (disabled || !option) return;
        if (onselect) onselect(option.value, option);
        else value = option.value;
        close();
    }

    function keydown(event: KeyboardEvent) {
        switch (event.key) {
            case "Escape":
                if (!open) return;
                event.preventDefault();
                event.stopPropagation();
                close();
                return;
            case "ArrowDown":
            case "ArrowUp": {
                event.preventDefault();
                if (!open) {
                    show(selected >= 0 ? selected : event.key === "ArrowDown" ? 0 : results.length - 1);
                } else {
                    active = event.key === "ArrowDown"
                        ? Math.min(active + 1, results.length - 1)
                        : active < 0 ? results.length - 1 : Math.max(active - 1, 0);
                }
                return;
            }
            case "Home":
            case "End":
                if (search || !open) return;
                event.preventDefault();
                active = event.key === "Home" ? 0 : results.length - 1;
                return;
            case "Enter":
            case " ":
                if (search && (event.key === " " || !expanded || active < 0)) return;
                event.preventDefault();
                if (expanded) choose(active >= 0 ? active : Math.max(selected, 0));
                else show();
                return;
        }
        if (search || event.key.length !== 1 || event.ctrlKey || event.metaKey || event.altKey) return;
        const start = open ? active : selected;
        for (let offset = 1; offset <= results.length; offset++) {
            const index = (start + offset) % results.length;
            if (results[index].label.toLocaleLowerCase().startsWith(event.key.toLocaleLowerCase())) {
                event.preventDefault();
                show(index);
                return;
            }
        }
    }

    function positionList() {
        if (!trigger || !list) return;
        const box = trigger.getBoundingClientRect();
        const viewport = window.visualViewport;
        const viewportTop = viewport?.offsetTop ?? 0;
        const viewportLeft = viewport?.offsetLeft ?? 0;
        const viewportBottom = viewportTop + (viewport?.height ?? window.innerHeight);
        const viewportRight = viewportLeft + (viewport?.width ?? document.documentElement.clientWidth);
        if (box.bottom <= viewportTop || box.top >= viewportBottom || box.width === 0) {
            close();
            return;
        }

        const edge = 8;
        const gap = parseFloat(getComputedStyle(list).getPropertyValue("--search-results-offset")) || 0;
        const below = viewportBottom - box.bottom - gap - edge;
        const above = box.top - viewportTop - gap - edge;
        const desired = Math.min(list.scrollHeight + 2,
            parseFloat(getComputedStyle(list).getPropertyValue("--search-results-height")) || 160);
        const flip = below < desired && above > below;
        list.style.setProperty("--dropdown-space", Math.max(0, flip ? above : below) + "px");
        list.style.maxWidth = Math.max(0, viewportRight - viewportLeft - edge * 2) + "px";
        list.style.minWidth = Math.min(box.width, viewportRight - viewportLeft - edge * 2) + "px";
        const width = list.offsetWidth;
        list.style.left = Math.max(viewportLeft + edge, Math.min(box.left, viewportRight - edge - width)) + "px";
        list.style.top = (flip ? box.top - gap - list.offsetHeight : box.bottom + gap) + "px";
    }

    $effect(() => {
        if (disabled && open) close();
    });

    $effect(() => {
        if (!expanded || !list) return;
        const popup = list;
        popup.showPopover();
        function outside(event: PointerEvent) {
            if (!event.composedPath().includes(popup) && (!trigger || !event.composedPath().includes(trigger))) close();
        }
        positionList();
        window.addEventListener("pointerdown", outside);
        window.addEventListener("scroll", positionList, true);
        window.addEventListener("resize", positionList);
        const viewport = window.visualViewport;
        viewport?.addEventListener("resize", positionList);
        viewport?.addEventListener("scroll", positionList);
        return () => {
            popup.hidePopover();
            window.removeEventListener("pointerdown", outside);
            window.removeEventListener("scroll", positionList, true);
            window.removeEventListener("resize", positionList);
            viewport?.removeEventListener("resize", positionList);
            viewport?.removeEventListener("scroll", positionList);
        };
    });

    $effect(() => {
        results.length;
        if (expanded) positionList();
    });

    $effect(() => {
        if (!expanded || !list || active < 0) return;
        const option = document.getElementById(listId + "-" + active);
        if (!option) return;
        const item = option.getBoundingClientRect();
        const menu = list.getBoundingClientRect();
        if (item.top < menu.top) list.scrollTop += item.top - menu.top;
        else if (item.bottom > menu.bottom) list.scrollTop += item.bottom - menu.bottom;
    });

    function blur(event: FocusEvent) {
        if (!(event.relatedTarget instanceof Node && list?.contains(event.relatedTarget))) close();
    }
</script>

{#if search}
    <input
        bind:this={trigger}
        {id}
        {title}
        {disabled}
        class="selector-primary search"
        type="text"
        role="combobox"
        aria-label={label}
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-activedescendant={expanded && active >= 0 ? listId + "-" + active : undefined}
        autocomplete="off"
        value={query}
        placeholder={open ? placeholder : (options.find(option => option.value === value)?.label ?? placeholder)}
        oninput={(event) => { query = event.currentTarget.value; show(-1); }}
        onfocus={() => show(-1)}
        onclick={() => { if (!open) show(-1); }}
        onblur={blur}
        onkeydown={keydown}
    />
{:else}
    <button
        bind:this={trigger}
        {id}
        {title}
        {disabled}
        class={wide ? "selector-primary trigger" : "scheme-selector trigger"}
        type="button"
        role="combobox"
        aria-label={label}
        aria-expanded={expanded}
        aria-controls={listId}
        aria-activedescendant={expanded && active >= 0 ? listId + "-" + active : undefined}
        value={String(value)}
        onclick={() => { if (open) close(); else show(); }}
        onblur={blur}
        onkeydown={keydown}
    >
        <span>{results[selected]?.label ?? placeholder}</span>
        <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
            <path d="m3 4 3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.5" />
        </svg>
    </button>
{/if}

<ul id={listId} bind:this={list} class="results" popover="manual" role="listbox" aria-label={label}>
    {#if expanded}
        {#each results as option, index}
            <li role="presentation">
                <button
                    id={listId + "-" + index}
                    type="button"
                    role="option"
                    tabindex="-1"
                    value={String(option.value)}
                    aria-selected={option.value === value}
                    class:active={index === active}
                    onpointerdown={(event) => event.preventDefault()}
                    onclick={() => choose(index)}
                >
                    <span>{option.label}</span>
                    {#if option.detail}<span class="detail">{option.detail}</span>{/if}
                    {#if !search && option.value === value}<span class="check" aria-hidden="true">✓</span>{/if}
                </button>
            </li>
        {/each}
    {/if}
</ul>

<style>
    .trigger {
        display: inline-flex;
        justify-content: space-between;
        align-items: center;
        gap: var(--spacing-xs);
        max-width: 100%;
        min-width: 0;
        text-align: left;
        cursor: pointer;
    }
    .trigger span,
    .results button > span:first-child {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .trigger svg {
        flex-shrink: 0;
        color: var(--text-muted);
    }
    .search::placeholder {
        opacity: 1;
        color: var(--text-muted);
    }
    .results {
        position: fixed;
        inset: auto;
        width: max-content;
        height: auto;
        max-height: min(var(--search-results-height), var(--dropdown-space, 100vh));
        margin: 0;
        padding: 0;
        overflow: auto;
        overscroll-behavior: contain;
        scrollbar-width: thin;
        list-style: none;
        color: var(--text-primary);
        background: var(--bg-header);
        border: var(--border-sm) solid var(--border-color);
        border-radius: var(--border-md);
        box-shadow: var(--shadow-popup);
        box-sizing: border-box;
    }
    .results button {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--spacing-sm);
        width: 100%;
        padding: var(--spacing-xs) var(--spacing-sm);
        border: none;
        background: none;
        font: var(--weight-primary) var(--font-size-xxs) var(--font-family);
        text-align: left;
        cursor: pointer;
    }
    .results button[aria-selected="true"] { background: var(--bg-selected); }
    .results button.active,
    .results button:hover { background: var(--bg-hover); }
    .detail { flex-shrink: 0; }
    .check { color: var(--accent); }
</style>
