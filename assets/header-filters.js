(() => {
  const ROOT_SELECTOR = "[data-sf-hf-root]";
  const GROUP_SELECTOR = "[data-sf-hf-group]";
  // Native <details open> gives us robust click toggling even if other theme
  // scripts interfere with click event propagation.
  const OPEN_ATTR = "open";
  const JS_ATTR = "data-sf-hf-js";
  const TRIGGER_SELECTOR = ".sf-hf-trigger";

  const stateByRoot = new WeakMap();

  function supportsPointerEvents() {
    return typeof window !== "undefined" && "PointerEvent" in window;
  }

  function isHoverCapable() {
    try {
      return window.matchMedia && window.matchMedia("(hover: hover)").matches;
    } catch (_) {
      return true;
    }
  }

  function initHeaderFilters(root) {
    if (!(root instanceof HTMLElement)) return;
    let state = stateByRoot.get(root);
    const firstInit = !state;
    if (!state) {
      state = {
        root,
        hoverCapable: isHoverCapable(),
        lastInteraction: "pointer",
        groups: [],
        activeGroup: null,
        initializedGroups: new WeakSet(),
      };
      stateByRoot.set(root, state);
      root.setAttribute(JS_ATTR, "");
    }

    const syncGroups = () => {
      const groups = Array.from(root.querySelectorAll(GROUP_SELECTOR));
      state.groups = groups;

      for (const group of groups) {
        if (!(group instanceof HTMLElement)) continue;
        const trigger = group.querySelector(TRIGGER_SELECTOR);
        const panel = group.querySelector(".sf-hf-panel");
        if (trigger instanceof HTMLElement) {
          // Bind panel relationship for accessibility (id can change across theme-editor rerenders).
          if (panel instanceof HTMLElement && !panel.id) panel.id = `sf-hf-panel-${Date.now()}-${Math.random().toString(16).slice(2)}`;
          if (panel?.id) trigger.setAttribute("aria-controls", panel.id);
          const isOpen = typeof HTMLDetailsElement !== "undefined" && group instanceof HTMLDetailsElement ? group.open : group.hasAttribute(OPEN_ATTR);
          trigger.setAttribute("aria-expanded", isOpen ? "true" : "false");
        }

        // Keep only one dropdown open at a time for click-driven toggles (<details>/<summary>).
        if (typeof HTMLDetailsElement !== "undefined" && group instanceof HTMLDetailsElement && !state.initializedGroups.has(group)) {
          state.initializedGroups.add(group);
          group.addEventListener("toggle", () => {
            // Always re-sync first (theme editor can replace nodes).
            syncGroups();

            if (!group.open) {
              if (state.activeGroup === group) state.activeGroup = null;
              const t = group.querySelector(TRIGGER_SELECTOR);
              if (t instanceof HTMLElement) t.setAttribute("aria-expanded", "false");
              return;
            }

            // Close every other open group.
            for (const g of state.groups) {
              if (g === group) continue;
              if (typeof HTMLDetailsElement !== "undefined" && g instanceof HTMLDetailsElement) g.open = false;
              else g.removeAttribute(OPEN_ATTR);
              const t = g.querySelector(TRIGGER_SELECTOR);
              if (t instanceof HTMLElement) t.setAttribute("aria-expanded", "false");
            }

            state.activeGroup = group;
            const t = group.querySelector(TRIGGER_SELECTOR);
            if (t instanceof HTMLElement) t.setAttribute("aria-expanded", "true");
          });
        }
      }

      // If the active group got removed/replaced, clear state.
      if (state.activeGroup && !root.contains(state.activeGroup)) state.activeGroup = null;
    };

    const setOpen = (group, open) => {
      if (!(group instanceof HTMLElement)) return;
      if (typeof HTMLDetailsElement !== "undefined" && group instanceof HTMLDetailsElement) {
        group.open = open;
      } else if (open) {
        group.setAttribute(OPEN_ATTR, "");
      } else {
        group.removeAttribute(OPEN_ATTR);
      }

      const trigger = group.querySelector(TRIGGER_SELECTOR);
      if (trigger instanceof HTMLElement) trigger.setAttribute("aria-expanded", open ? "true" : "false");
    };

    const closeAll = () => {
      // Theme editor can re-render blocks without a full reload; keep group references fresh.
      syncGroups();
      for (const g of state.groups) setOpen(g, false);
      state.activeGroup = null;
    };

    const openOnly = (targetGroup) => {
      if (!(targetGroup instanceof HTMLElement)) return;
      // If the theme editor re-rendered, our cached group nodes may be stale.
      if (!state.groups.includes(targetGroup)) syncGroups();
      const isOpen =
        typeof HTMLDetailsElement !== "undefined" && targetGroup instanceof HTMLDetailsElement
          ? targetGroup.open
          : targetGroup.hasAttribute(OPEN_ATTR);
      if (state.activeGroup === targetGroup && isOpen) return;

      for (const g of state.groups) setOpen(g, g === targetGroup);
      state.activeGroup = targetGroup;
    };

    const toggle = (targetGroup) => {
      if (!(targetGroup instanceof HTMLElement)) return;
      if (!state.groups.includes(targetGroup)) syncGroups();
      const isOpen =
        typeof HTMLDetailsElement !== "undefined" && targetGroup instanceof HTMLDetailsElement
          ? targetGroup.open
          : targetGroup.hasAttribute(OPEN_ATTR);
      if (isOpen) closeAll();
      else openOnly(targetGroup);
    };

    // Always sync on init (handles theme-editor re-renders where blocks are replaced).
    syncGroups();

    if (firstInit) {
      // Track whether focus was triggered by keyboard vs. pointer.
      // We only auto-open on focus when the user is navigating with a keyboard.
      root.addEventListener(
        supportsPointerEvents() ? "pointerdown" : "mousedown",
        () => {
          state.lastInteraction = "pointer";
        },
        { passive: true }
      );

      root.addEventListener(
        "keydown",
        (event) => {
          const k = event.key;
          if (k === "Tab" || k === "Enter" || k === " " || (k && k.startsWith("Arrow"))) {
            state.lastInteraction = "keyboard";
          }
        },
        { passive: true }
      );

      // Hover-to-open (premium nav behavior) — use delegation so it survives DOM replacements.
      // Attach BOTH pointer + mouse listeners (capture phase) because the theme editor can interfere with bubbling hover events.
      const openOnHover = (event) => {
        if (!(event.target instanceof Element)) return;

        // Only react to hover-capable pointers. Touch users should use click.
        if ("pointerType" in event && event.pointerType && event.pointerType !== "mouse" && event.pointerType !== "pen") return;

        const group = event.target.closest(GROUP_SELECTOR);
        if (!(group instanceof HTMLElement)) return;
        if (!root.contains(group)) return;
        openOnly(group);
      };

      const closeOnLeave = (event) => {
        // For pointerleave/mouseleave, the target is the root. Just close everything.
        closeAll();
      };

      // Always attach mouseover/mouseleave on desktop; they won't fire on touch-only devices.
      root.addEventListener("mouseover", openOnHover, { passive: true, capture: true });
      root.addEventListener("mouseleave", closeOnLeave, { passive: true, capture: true });

      // Pointer Events path (more reliable pointerType). Safe even if redundant.
      if (supportsPointerEvents()) {
        root.addEventListener("pointerover", openOnHover, { passive: true, capture: true });
        root.addEventListener("pointerleave", closeOnLeave, { passive: true, capture: true });
      }

      // Click toggling is handled natively by <details>/<summary>.

      // Keyboard focus should open the active menu.
      root.addEventListener("focusin", (event) => {
        if (state.lastInteraction !== "keyboard") return;
        const target = event.target;
        if (!(target instanceof Element)) return;
        const trigger = target.closest(TRIGGER_SELECTOR);
        if (!(trigger instanceof HTMLElement)) return;
        if (!root.contains(trigger)) return;
        const group = trigger.closest(GROUP_SELECTOR);
        if (!(group instanceof HTMLElement)) return;
        openOnly(group);
      });

      // Esc closes.
      root.addEventListener("keydown", (event) => {
        if (event.key !== "Escape") return;
        closeAll();
        const active = document.activeElement;
        if (active instanceof HTMLElement) active.blur();
      });

      // Click outside closes (works even when menus are opened via hover).
      document.addEventListener("click", (event) => {
        const target = event.target;
        if (!(target instanceof Node)) return;
        if (root.contains(target)) return;
        closeAll();
      });
    }
  }

  function initAll() {
    for (const root of document.querySelectorAll(ROOT_SELECTOR)) initHeaderFilters(root);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initAll);
  } else {
    initAll();
  }

  // Some themes hydrate/replace the header after initial DOMContentLoaded.
  // Re-run once on full load to ensure we bind to the final DOM.
  window.addEventListener("load", initAll, { once: true });

  // If the header is re-rendered (e.g. view transitions / section hydration),
  // re-initialize any newly inserted roots so click handlers don't "disappear".
  if (typeof MutationObserver !== "undefined") {
    let queued = false;
    const queueInit = () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        initAll();
      });
    };

    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        for (const node of m.addedNodes) {
          if (!(node instanceof Element)) continue;
          if (node.matches?.(ROOT_SELECTOR) || node.querySelector?.(ROOT_SELECTOR)) {
            queueInit();
            return;
          }
        }
      }
    });

    observer.observe(document.documentElement, { childList: true, subtree: true });
  }

  // Theme editor / section rendering hooks
  document.addEventListener("shopify:section:load", initAll);
  document.addEventListener("shopify:section:reorder", initAll);
  document.addEventListener("shopify:block:select", initAll);
})();
