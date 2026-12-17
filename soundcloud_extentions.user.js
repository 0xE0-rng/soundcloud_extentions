// ==UserScript==
// @name         SoundCloud Extentions
// @namespace    http://tampermonkey.net/
// @version      0.29
// @description  Sorts loaded SoundCloud search results (tracks, albums, playlists) by likes or reposts
// @author       0xE0-rng
// @match        https://soundcloud.com/*
// @grant        none
// ==/UserScript==
/* jshint esversion: 8 */

(function() {
    'use strict';

    const FILTERBOX_ID = 'filterbox';
    const SELECT_ID = 'sc-sort-select';
    const GO_TOGGLE_INPUT_ID = 'sc-go-toggle-input';
    const AUTOSCROLL_ID = 'autoscroll';
    const ITEM_SELECTOR = 'li div.searchItem__trackItem';
    const GO_INDICATOR_SELECTOR = '[class*="tierIndicator__go"]:not(.sc-hidden)';
    const GO_HIDDEN_ATTR = 'data-sc-go-hidden';
    const SORT_DEFAULT = 'default';
    const SUPPORTED_SEARCH_PATHS = new Set([
        '/search',
        '/search/sounds',
        '/search/albums',
        '/search/sets',
    ]);

    let observer = null;
    let scrollTimer = null;
    let originalOrder = new WeakMap();
    let nextOrderIndex = 0;
    let showGoEntries = true;

    // https://stackoverflow.com/a/52809105
    history.pushState = (f => function pushState() {
        const ret = f.apply(this, arguments);
        window.dispatchEvent(new Event('pushstate'));
        window.dispatchEvent(new Event('locationchange'));
        return ret;
    })(history.pushState);

    history.replaceState = (f => function replaceState() {
        const ret = f.apply(this, arguments);
        window.dispatchEvent(new Event('replacestate'));
        window.dispatchEvent(new Event('locationchange'));
        return ret;
    })(history.replaceState);

    window.addEventListener('popstate', () => {
        window.dispatchEvent(new Event('locationchange'));
    });

    function isSupportedSearchPage() {
        const path = window.location.pathname.replace(/\/+$/, '');
        return SUPPORTED_SEARCH_PATHS.has(path);
    }

    function parseNumber(raw) {
        if (!raw) return 0;
        const text = String(raw).trim();
        const match = text.match(/^([\d.,\s]+)\s*([KMB])?$/i);
        if (!match) return 0;

        const numPart = match[1].replace(/\s+/g, '');
        const suffix = match[2] ? match[2].toUpperCase() : '';

        if (suffix) {
            const multipliers = { K: 1e3, M: 1e6, B: 1e9 };
            const normalized = numPart.replace(',', '.');
            const value = parseFloat(normalized);
            return Number.isNaN(value) ? 0 : Math.round(value * multipliers[suffix]);
        }

        const digitsOnly = numPart.replace(/[.,]/g, '');
        const value = parseInt(digitsOnly, 10);
        return Number.isNaN(value) ? 0 : value;
    }

    function getCount(item, sortKey) {
        const actions = item.querySelector('.sound__soundActions') || item;
        const button = actions.querySelector(sortKey);
        if (!button) return 0;

        const label = button.querySelector('.sc-button-label') || button;
        if (label.style && label.style.display === 'none') return 0;

        return parseNumber(label.textContent);
    }

    function getOriginalIndex(node) {
        if (!originalOrder.has(node)) {
            originalOrder.set(node, nextOrderIndex++);
        }
        return originalOrder.get(node);
    }

    function reorder(itemSel, sortKey) {
        if (!sortKey) return;

        const items = Array.from(document.querySelectorAll(itemSel));
        if (items.length < 2) return;

        const entries = items
            .map((item) => {
                const node = item.closest('li.searchList__item') || item.closest('li') || item;
                return {
                    node,
                    originalIndex: getOriginalIndex(node),
                    count: sortKey === SORT_DEFAULT ? 0 : getCount(item, sortKey),
                };
            })
            .filter(entry => entry.node && entry.node.parentNode);

        if (entries.length < 2) return;

        const sorted = [...entries].sort((a, b) => {
            if (sortKey === SORT_DEFAULT) {
                return a.originalIndex - b.originalIndex;
            }
            return (b.count - a.count) || (a.originalIndex - b.originalIndex);
        });

        // Use temporary comment anchors so non-track siblings (e.g. user cards or spinners) stay in place
        const placeholders = entries.map(({ node }) => {
            const anchor = document.createComment('sc-sort-slot');
            node.parentNode.insertBefore(anchor, node);
            return anchor;
        });

        for (let i = 0; i < placeholders.length; i++) {
            placeholders[i].parentNode.replaceChild(sorted[i].node, placeholders[i]);
        }
    }

    function isGoEntry(item) {
        if (item.querySelector(`.sound__artwork ${GO_INDICATOR_SELECTOR}`)) {
            return true;
        }

        const trackRows = item.querySelectorAll('.compactTrackList__item');
        if (trackRows.length > 0) {
            return Array.from(trackRows).every(row => Boolean(row.querySelector(GO_INDICATOR_SELECTOR)));
        }

        return Boolean(item.querySelector(`.sound__tierIndicator${GO_INDICATOR_SELECTOR}`));
    }

    function setHiddenByGoFilter(el, shouldHide) {
        if (shouldHide) {
            if (el.getAttribute(GO_HIDDEN_ATTR) !== '1') {
                el.setAttribute(GO_HIDDEN_ATTR, '1');
                el.style.display = 'none';
            }
        } else if (el.getAttribute(GO_HIDDEN_ATTR) === '1') {
            el.removeAttribute(GO_HIDDEN_ATTR);
            el.style.display = '';
        }
    }

    function applyGoFilter() {
        const items = document.querySelectorAll(ITEM_SELECTOR);
        for (const item of items) {
            const containerNode = item.closest('li.searchList__item') || item.closest('li') || item;
            const hideWholeItem = !showGoEntries && isGoEntry(item);
            setHiddenByGoFilter(containerNode, hideWholeItem);

            if (!hideWholeItem) {
                const trackRows = item.querySelectorAll('.compactTrackList__item');
                for (const row of trackRows) {
                    const hideRow = !showGoEntries && Boolean(row.querySelector(GO_INDICATOR_SELECTOR));
                    setHiddenByGoFilter(row, hideRow);
                }
            }
        }
    }

    function updateGoToggleVisual(toggleLabel, isOn) {
        toggleLabel.classList.toggle('sc-toggle-active', isOn);
        toggleLabel.classList.toggle('sc-toggle-on', isOn);
        toggleLabel.classList.toggle('sc-toggle-off', !isOn);
    }

    function stopScroll() {
        if (scrollTimer !== null) {
            clearInterval(scrollTimer);
            scrollTimer = null;
        }
    }

    function scroll() {
        if (scrollTimer !== null) return;

        let i = 0;
        scrollTimer = setInterval(function() {
            window.scrollBy(0, 20000);
            i += 1;
            if (i >= 8) {
                stopScroll();
                window.scrollTo(0, 0);
                const select = document.getElementById(SELECT_ID);
                if (select && select.value && select.value !== SORT_DEFAULT) {
                    reorder(ITEM_SELECTOR, select.value);
                }
            }
        }, 400);
    }

    function createGoFilterToggle() {
        const wrapper = document.createElement('div');
        wrapper.className = 'stream__filter';
        wrapper.style.cssText = 'position: static; display: inline-flex; align-items: center; margin-right: 8px;';

        const item = document.createElement('div');
        item.className = 'streamFilter__item';
        item.style.cssText = 'position: static; display: inline-flex; align-items: center;';

        const textLabel = document.createElement('label');
        textLabel.className = 'streamFilter__label sc-type-light sc-text-secondary sc-type-small sc-text-body sc-mr-1x';
        textLabel.htmlFor = GO_TOGGLE_INPUT_ID;
        textLabel.style.cursor = 'pointer';
        textLabel.textContent = 'Go+';

        const toggleLabel = document.createElement('label');
        toggleLabel.className = 'toggle sc-toggle sc-toggle-small';
        toggleLabel.title = 'Show/hide SoundCloud Go+ entries';
        updateGoToggleVisual(toggleLabel, showGoEntries);

        const handle = document.createElement('span');
        handle.className = 'sc-toggle-handle';

        const srText = document.createElement('span');
        srText.className = 'sc-visuallyhidden';
        srText.textContent = 'Go+';
        handle.appendChild(srText);

        const input = document.createElement('input');
        input.id = GO_TOGGLE_INPUT_ID;
        input.className = 'sc-toggle-input sc-visuallyhidden';
        input.type = 'checkbox';
        input.checked = showGoEntries;

        input.addEventListener('change', (e) => {
            e.stopPropagation();
            showGoEntries = input.checked;
            updateGoToggleVisual(toggleLabel, showGoEntries);
            applyGoFilter();
        });

        toggleLabel.appendChild(handle);
        toggleLabel.appendChild(input);

        item.appendChild(textLabel);
        item.appendChild(toggleLabel);
        wrapper.appendChild(item);

        return wrapper;
    }

    function createFilterbox() {
        const container = document.createElement('div');
        container.id = FILTERBOX_ID;
        container.style.cssText = 'float: right; display: inline-flex; align-items: center; gap: 4px;';

        const select = document.createElement('select');
        select.id = SELECT_ID;
        select.style.appearance = 'none';
        select.className = 'sc-button sc-button-small';

        const defaultOption = document.createElement('option');
        defaultOption.value = SORT_DEFAULT;
        defaultOption.textContent = '▼ default order';
        defaultOption.selected = true;

        const likesOption = document.createElement('option');
        likesOption.value = '.sc-button-like';
        likesOption.textContent = '▼ order by likes';

        const repostsOption = document.createElement('option');
        repostsOption.value = '.sc-button-repost';
        repostsOption.textContent = '▼ order by reposts';

        select.appendChild(defaultOption);
        select.appendChild(likesOption);
        select.appendChild(repostsOption);

        select.addEventListener('change', (e) => {
            e.stopPropagation();
            if (select.value) {
                reorder(ITEM_SELECTOR, select.value);
            }
        });

        const autoscrollBtn = document.createElement('button');
        autoscrollBtn.id = AUTOSCROLL_ID;
        autoscrollBtn.type = 'button';
        autoscrollBtn.tabIndex = 0;
        autoscrollBtn.className = 'sc-button-secondary sc-button sc-button-small sc-button-responsive';
        autoscrollBtn.title = 'Autoscroll To Preload Results';
        autoscrollBtn.textContent = '🚗';
        autoscrollBtn.addEventListener('click', scroll);

        container.appendChild(createGoFilterToggle());
        container.appendChild(select);
        container.appendChild(autoscrollBtn);

        return container;
    }

    function removeFilterbox() {
        const existing = document.getElementById(FILTERBOX_ID);
        if (existing) {
            existing.remove();
        }
    }

    function ensureFilterbox() {
        if (!isSupportedSearchPage()) {
            removeFilterbox();
            return;
        }
        if (document.getElementById(FILTERBOX_ID)) {
            return;
        }
        const titleEl = document.querySelector('.searchTitle__text');
        if (!titleEl) {
            return;
        }
        titleEl.appendChild(createFilterbox());
    }

    function startObserver() {
        if (observer) return;
        const target = document.body || document.documentElement;
        if (!target) return;

        observer = new MutationObserver(() => {
            ensureFilterbox();
            if (!showGoEntries) {
                applyGoFilter();
            }
        });
        observer.observe(target, { childList: true, subtree: true });
    }

    function stopObserver() {
        if (observer) {
            observer.disconnect();
            observer = null;
        }
    }

    function handleRouteChange() {
        stopScroll();
        originalOrder = new WeakMap();
        nextOrderIndex = 0;

        if (!isSupportedSearchPage()) {
            stopObserver();
            removeFilterbox();
            return;
        }

        const existingSelect = document.getElementById(SELECT_ID);
        if (existingSelect) {
            existingSelect.selectedIndex = 0;
        }

        ensureFilterbox();
        if (!showGoEntries) {
            applyGoFilter();
        }
        startObserver();
    }

    window.addEventListener('load', handleRouteChange);
    window.addEventListener('locationchange', handleRouteChange);
    handleRouteChange();
})();
