/**
 * OP Connect size landing (auto-render).
 *
 * Reads a size-map JSON (same shape as `data-opconnect-size-map`) and renders
 * grouped tiles that deep-link into the Shopify PDP via `?size=<ARTICLE_NUMBER>`.
 */

(() => {
  if (window.__opcSizeLandingLoaded) return;
  window.__opcSizeLandingLoaded = true;

  function $(root, sel) {
    return root.querySelector(sel);
  }

  function setText(el, value) {
    if (!el) return;
    el.textContent = String(value ?? "");
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function escapeHtmlAttr(str) {
    return escapeHtml(str).replace(/`/g, "&#96;");
  }

  function normalizeWhitespace(str) {
    return String(str ?? "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function stripBom(str) {
    return String(str ?? "").replace(/^\uFEFF/, "");
  }

  function tryParseJson(raw) {
    const original = stripBom(String(raw ?? ""));
    const trimmed = original.trim();

    const candidates = [];
    if (original) candidates.push(original);
    if (trimmed && trimmed !== original) candidates.push(trimmed);

    // Rich text metafields (or accidental HTML) can leak wrapper tags into the script.
    // If we can find the outermost JSON object braces, try parsing just that segment.
    const firstBrace = trimmed.indexOf("{");
    const lastBrace = trimmed.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
      const extracted = trimmed.slice(firstBrace, lastBrace + 1);
      if (extracted && extracted !== trimmed) candidates.push(extracted);
    }

    let lastErr;
    for (const candidate of candidates) {
      if (!normalizeWhitespace(candidate)) continue;
      try {
        let parsed = JSON.parse(candidate);
        // If the JSON contains a *stringified* JSON blob (common when using `| json`),
        // parse it again.
        if (typeof parsed === "string") {
          const inner = stripBom(parsed).trim();
          if (inner) parsed = JSON.parse(inner);
        }
        return parsed;
      } catch (err) {
        lastErr = err;
      }
    }

    throw lastErr || new Error("Invalid JSON.");
  }

  function slugifyId(str) {
    const base = normalizeWhitespace(str)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    return base || "group";
  }

  function normalizeSizesToList(sizesRaw) {
    if (!sizesRaw) return [];

    // Allow [{ key, label, ...}] or { KEY: { label, ... } }
    if (Array.isArray(sizesRaw)) {
      return sizesRaw
        .map((it) => {
          const key = normalizeWhitespace(it?.key || it?.articleNumber || it?.sizeKey || "").toUpperCase();
          return key ? { key, entry: it } : null;
        })
        .filter(Boolean);
    }

    if (typeof sizesRaw === "object") {
      return Object.entries(sizesRaw).map(([k, v]) => ({
        key: normalizeWhitespace(k).toUpperCase(),
        entry: v,
      }));
    }

    return [];
  }

  function parseSizeMap(raw) {
    const txt = normalizeWhitespace(raw);
    if (!txt) return null;

    let map;
    try {
      map = tryParseJson(raw);
    } catch (_) {
      throw new Error("Invalid size map JSON.");
    }

    if (!map || typeof map !== "object") throw new Error("Invalid size map JSON.");

    const sizesList = normalizeSizesToList(map?.sizes);
    return { ...map, _sizesList: sizesList };
  }

  function normalizeGroupLabel(group) {
    const g = normalizeWhitespace(group);
    if (!g) return "";

    const lower = g.toLowerCase();
    if (lower === "rond" || lower === "round") return "Rond";
    if (lower === "ovaal" || lower === "oval") return "Ovaal";
    if (lower === "vierkant" || lower === "square") return "Vierkant";
    if (lower === "din" || lower === "din-formaten" || lower === "din formaten" || lower === "din-formats") return "DIN-formaten";

    // Preserve acronyms like "DL"
    if (g.toUpperCase() === g) return g;

    return g.slice(0, 1).toUpperCase() + g.slice(1);
  }

  function labelSplitByDelimiter(label, delimiter) {
    const l = normalizeWhitespace(label);
    const d = normalizeWhitespace(delimiter);
    if (!l || !d) return null;
    if (!l.includes(d)) return null;

    const parts = l
      .split(d)
      .map((p) => normalizeWhitespace(p))
      .filter(Boolean);

    if (parts.length < 2) return null;
    return { group: parts[0], tileLabel: parts.slice(1).join(" ") };
  }

  function labelSplitByComma(label) {
    const l = String(label ?? "");
    const idx = l.indexOf(",");
    if (idx === -1) return null;

    const group = normalizeWhitespace(l.slice(0, idx));
    const tileLabel = normalizeWhitespace(l.slice(idx + 1));
    // Avoid treating decimal commas (e.g. "5,0 × 5,0 cm") as a group separator.
    if (!/[A-Za-z]/.test(group)) return null;
    if (!group || !tileLabel) return null;
    return { group, tileLabel };
  }

  function deriveGrouping(entry, map) {
    const label = normalizeWhitespace(entry?.label || "");
    const lower = label.toLowerCase();

    const explicitGroup = normalizeWhitespace(entry?.group || "");
    if (explicitGroup) {
      return { group: normalizeGroupLabel(explicitGroup), tileLabel: label || "" };
    }

    const labelDelimiter = normalizeWhitespace(map?.labelDelimiter || "");
    const mapDelimiter = normalizeWhitespace(map?.delimiter || "...");
    const split =
      labelSplitByDelimiter(label, labelDelimiter) ||
      labelSplitByDelimiter(label, mapDelimiter) ||
      labelSplitByDelimiter(label, "...");
    if (split) {
      return { group: normalizeGroupLabel(split.group), tileLabel: split.tileLabel || label };
    }

    const commaSplit = labelSplitByComma(label);
    if (commaSplit) {
      return { group: normalizeGroupLabel(commaSplit.group), tileLabel: commaSplit.tileLabel || label };
    }

    // Shape keywords at start (e.g. "Ovaal 4,8×7,0 cm")
    if (lower.startsWith("ovaal ")) return { group: "Ovaal", tileLabel: normalizeWhitespace(label.slice(5)) || label };
    if (lower.startsWith("oval ")) return { group: "Ovaal", tileLabel: normalizeWhitespace(label.slice(4)) || label };
    if (lower.startsWith("rond ")) return { group: "Rond", tileLabel: normalizeWhitespace(label.slice(4)) || label };
    if (lower.startsWith("round ")) return { group: "Rond", tileLabel: normalizeWhitespace(label.slice(5)) || label };

    // A-series and common OP formats
    const isASeries = /^a\d+/i.test(label);
    const isDL = label.toUpperCase() === "DL";
    const isSquare = lower.includes("vierkant") || lower.includes("square");
    const isSpecial = lower.includes("half") || lower.includes("vrij") || lower.includes("custom") || lower.includes("formaat");
    const looksLikeDims = /[0-9]\s*(×|x)\s*[0-9]/i.test(label) || /[0-9]\s*(×|x)\s*[0-9]/i.test(entry?.dimensions || "");

    if (isSquare) return { group: "Vierkant", tileLabel: label || "" };
    if (isASeries || isDL) {
      if (lower.includes("half")) return { group: "Speciale formaten", tileLabel: label || "" };
      return { group: "DIN-formaten", tileLabel: label || "" };
    }

    if (isSpecial || looksLikeDims) return { group: "Speciale formaten", tileLabel: label || "" };

    return { group: "Speciale formaten", tileLabel: label || "" };
  }

  function buildGroupedTiles(map) {
    const list = Array.isArray(map?._sizesList) ? map._sizesList : [];
    const groups = [];
    const byKey = new Map();

    for (const item of list) {
      const key = normalizeWhitespace(item?.key || "").toUpperCase();
      if (!key) continue;

      const entry = item?.entry || {};
      const dims = normalizeWhitespace(entry?.dimensions || "");
      const { group, tileLabel } = deriveGrouping(entry, map);

      const groupTitle = normalizeWhitespace(group) || "Sizes";
      let grp = byKey.get(groupTitle);
      if (!grp) {
        const id = slugifyId(groupTitle);
        grp = { title: groupTitle, id, tiles: [] };
        byKey.set(groupTitle, grp);
        groups.push(grp);
      }

      grp.tiles.push({
        key,
        label: normalizeWhitespace(tileLabel || entry?.label || key),
        dimensions: dims,
      });
    }

    // Ensure unique ids in-case of collisions after slugify.
    const used = new Map();
    for (const g of groups) {
      const base = g.id;
      const n = used.get(base) || 0;
      used.set(base, n + 1);
      if (n > 0) g.id = `${base}-${n + 1}`;
    }

    return groups;
  }

  function withSizeParam(productUrl, sizeKey) {
    const base = normalizeWhitespace(productUrl || "");
    if (!base) return "";

    try {
      const u = new URL(base, window.location.origin);
      u.searchParams.set("size", sizeKey);
      // Keep it relative if original was relative.
      if (base.startsWith("/")) return `${u.pathname}${u.search}${u.hash}`;
      return u.toString();
    } catch (_) {
      // Fallback: naive concat
      const joiner = base.includes("?") ? "&" : "?";
      return `${base}${joiner}size=${encodeURIComponent(sizeKey)}`;
    }
  }

  async function fetchSizeMapText(src) {
    const url = normalizeWhitespace(src || "");
    if (!url) return "";

    try {
      const res = await fetch(url, { credentials: "omit" });
      if (!res.ok) throw new Error(`Failed to load size map (${res.status}).`);
      return await res.text();
    } catch (err) {
      const msg = err?.message || "Failed to load size map.";
      throw new Error(msg);
    }
  }

  async function loadSizeMapText(mapEl) {
    const inlineRaw = mapEl?.textContent || "";
    const inline = normalizeWhitespace(inlineRaw);
    const src = normalizeWhitespace(mapEl?.getAttribute("data-opc-size-map-src") || "");

    if (inline) return { text: inlineRaw, source: "inline", src };
    if (!src) return { text: "", source: "none", src: "" };

    const fetched = await fetchSizeMapText(src);
    return { text: fetched, source: "asset", src };
  }

  async function renderLanding(root) {
    if (!root || root.nodeType !== 1) return;
    if (root.dataset.opcRendering === "1") return;
    root.dataset.opcRendering = "1";

    const productUrl = root.dataset.productUrl || "";
    const showGroupNav = String(root.dataset.showGroupNav || "true") === "true";

    const mapEl = $((root), "[data-opc-size-map]");
    const errorEl = $((root), "[data-opc-error]");
    const statusEl = $((root), "[data-opc-status]");
    const jsStatusEl = $((root), "[data-opc-js-status]");
    const jsSourceEl = $((root), "[data-opc-js-source]");
    const jsInlineLenEl = $((root), "[data-opc-js-inline-len]");
    const jsAssetLenEl = $((root), "[data-opc-js-asset-len]");
    const jsErrorEl = $((root), "[data-opc-js-error]");
    const groupNavEl = $((root), "[data-opc-group-nav]");
    const groupsEl = $((root), "[data-opc-groups]");

    try {
      if (!mapEl || !groupsEl) return;

      setText(statusEl, "JS status: starting…");
      setText(jsStatusEl, "starting");
      setText(jsErrorEl, "—");
      setText(jsSourceEl, "—");
      setText(jsInlineLenEl, String(stripBom(mapEl.textContent || "").trim().length));
      setText(jsAssetLenEl, normalizeWhitespace(mapEl.getAttribute("data-opc-size-map-src") || "") ? "pending" : "—");

      if (!normalizeWhitespace(productUrl)) {
        if (errorEl) {
          errorEl.hidden = false;
          errorEl.textContent = "Missing product URL (set product_url or use a page handle that matches the product handle).";
        }
        return;
      }

      if (errorEl) {
        errorEl.hidden = true;
        errorEl.textContent = "";
      }

      let loaded;
      try {
        setText(statusEl, "JS status: loading size map…");
        setText(jsStatusEl, "loading");
        loaded = await loadSizeMapText(mapEl);
        setText(jsSourceEl, loaded?.source || "—");
        if (loaded?.source && String(loaded.source).startsWith("asset")) {
          setText(jsAssetLenEl, String(stripBom(loaded.text || "").trim().length));
        }
      } catch (err) {
        setText(jsStatusEl, "error");
        setText(jsErrorEl, err?.message || "Failed to load sizes.");
        setText(statusEl, `JS status: error — ${err?.message || "Failed to load sizes."}`);
        if (errorEl) {
          errorEl.hidden = false;
          errorEl.textContent = err?.message || "Failed to load sizes.";
        }
        return;
      }

      let map;
      try {
        setText(statusEl, "JS status: parsing size map…");
        setText(jsStatusEl, "parsing");
        map = parseSizeMap(loaded?.text || "");
      } catch (err) {
        // If inline content exists but can't be parsed (metafield type mismatch / richtext / BOM),
        // attempt a fallback fetch from the theme asset URL.
        if (loaded?.source === "inline" && loaded?.src) {
          try {
            const fallbackText = await fetchSizeMapText(loaded.src);
            map = parseSizeMap(fallbackText || "");
            loaded = { ...loaded, source: "asset-fallback", text: fallbackText };
            setText(jsSourceEl, "asset-fallback");
            setText(jsAssetLenEl, String(stripBom(fallbackText || "").trim().length));
          } catch (_) {
            // keep original error
          }
        }

        if (!map) {
          setText(jsStatusEl, "error");
          setText(jsErrorEl, err?.message || "Failed to load sizes.");
          setText(statusEl, `JS status: error — ${err?.message || "Failed to load sizes."}`);
          if (errorEl) {
            errorEl.hidden = false;
            errorEl.textContent = err?.message || "Failed to load sizes.";
          }
          return;
        }
      }

      let groups = buildGroupedTiles(map);
      if (!groups.length && loaded?.source === "inline" && loaded?.src) {
        // Inline JSON can be valid but not in expected shape; try asset fallback.
        try {
          const fallbackText = await fetchSizeMapText(loaded.src);
          const fallbackMap = parseSizeMap(fallbackText || "");
          groups = buildGroupedTiles(fallbackMap);
        } catch (_) {
          // ignore
        }
      }

      if (!groups.length) {
        setText(jsStatusEl, "error");
        setText(jsErrorEl, "No sizes found in the size map.");
        setText(statusEl, "JS status: error — no sizes found.");
        if (errorEl) {
          errorEl.hidden = false;
          errorEl.textContent = "No sizes found in the size map.";
        }
        return;
      }

      // Group nav
      if (groupNavEl) {
        if (showGroupNav && groups.length > 1) {
          groupNavEl.hidden = false;
          groupNavEl.innerHTML = groups
            .map((g) => `<a href="#${escapeHtmlAttr(g.id)}" class="opc-landing__group-nav-link">${escapeHtml(g.title)}</a>`)
            .join("");
        } else {
          groupNavEl.hidden = true;
          groupNavEl.innerHTML = "";
        }
      }

      const tileSvg = `
        <svg width="110" height="110" viewBox="0 0 110 110" aria-hidden="true" focusable="false">
          <rect x="18" y="10" width="60" height="90" fill="none" stroke="rgba(0,0,0,0.35)" stroke-width="2"></rect>
          <rect x="58" y="60" width="24" height="34" fill="none" stroke="orange" stroke-width="2"></rect>
        </svg>
      `;

      groupsEl.innerHTML = groups
        .map((g) => {
          const tiles = g.tiles
            .map((t) => {
              const href = withSizeParam(productUrl, t.key);
              const dimsHtml = t.dimensions ? `<div class="opc-tile__dims">${escapeHtml(t.dimensions)}</div>` : "";
              return `
                <a class="opc-tile" href="${escapeHtmlAttr(href)}">
                  <div class="opc-tile__img">${tileSvg}</div>
                  <div class="opc-tile__label">${escapeHtml(t.label)}</div>
                  ${dimsHtml}
                  <div class="opc-tile__cta">Select size →</div>
                </a>
              `;
            })
            .join("");

          return `
            <h2 class="opc-landing__group" id="${escapeHtmlAttr(g.id)}">${escapeHtml(g.title)}</h2>
            <div class="opc-landing__grid">${tiles}</div>
          `;
        })
        .join("");

      const tileCount = groups.reduce((acc, g) => acc + (Array.isArray(g?.tiles) ? g.tiles.length : 0), 0);
      setText(jsStatusEl, `rendered (${groups.length} groups, ${tileCount} sizes)`);
      setText(jsErrorEl, "—");
      setText(statusEl, `JS status: rendered ${tileCount} sizes (${loaded?.source || "unknown source"})`);
    } finally {
      delete root.dataset.opcRendering;
    }
  }

  function init() {
    document.querySelectorAll("[data-opc-size-landing]").forEach((el) => void renderLanding(el));
  }

  // Expose for section-level lazy loader / theme editor.
  window.opcSizeLandingInit = init;

  function initFromShopifySectionEvent(evt) {
    const target = evt?.target;
    if (target && target.querySelectorAll) {
      target.querySelectorAll("[data-opc-size-landing]").forEach((el) => void renderLanding(el));
      return;
    }
    init();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }

  // Shopify theme editor: sections can be injected/re-rendered without a full page reload.
  document.addEventListener("shopify:section:load", initFromShopifySectionEvent);
  document.addEventListener("shopify:section:reorder", initFromShopifySectionEvent);

  // bfcache support (Safari/Firefox): ensure tiles render when coming back.
  window.addEventListener("pageshow", (e) => {
    if (e?.persisted) init();
  });

  // Page transitions / dynamic inserts: render when the section is added to the DOM.
  const obs = new MutationObserver((mutations) => {
    for (const m of mutations) {
      for (const node of m.addedNodes || []) {
        if (!node || node.nodeType !== 1) continue;
        if (node.matches?.("[data-opc-size-landing]")) void renderLanding(node);
        node.querySelectorAll?.("[data-opc-size-landing]").forEach((el) => void renderLanding(el));
      }
    }
  });
  obs.observe(document.documentElement, { childList: true, subtree: true });
})();
