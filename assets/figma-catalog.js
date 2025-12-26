(() => {
  const $$ = (root, sel) => Array.from(root.querySelectorAll(sel));

  const normalizeList = (v) => {
    if (Array.isArray(v)) return v.filter(Boolean).map(String);
    if (v === null || v === undefined) return [];
    return String(v)
      .replace(/\\n/g, "\n")
      .split(/[,\n|]/)
      .map((s) => s.trim())
      .filter(Boolean);
  };

  const parseJson = (el, fallback = []) => {
    if (!el) return fallback;
    try {
      const txt = el.textContent || el.innerText || "";
      return JSON.parse(txt);
    } catch (_) {
      return fallback;
    }
  };

  const cleanText = (v) => {
    if (typeof v !== "string") return "";
    const s = v.trim();
    if (!s) return "";
    const lower = s.toLowerCase();
    if (lower === "null" || lower === "undefined") return "";
    return s;
  };

  const isProbablyPlaceholderImage = (url) => {
    if (!url) return false;
    const u = String(url).toLowerCase();
    if (u.startsWith("data:")) return u.includes("no%20image") || /no[-_]?image/.test(u);
    if (/no[-_]?image/.test(u)) return true;
    if (u.includes("placeholder")) return true;
    if (u.includes("/s/images/admin/") && u.includes("no") && u.includes("image")) return true;
    return false;
  };

  // handleize-like (close enough for Shopify handles + URL params)
  const toSlug = (s) =>
    String(s || "")
      .toLowerCase()
      .trim()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "");

  const escapeHtml = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  const escapeAttr = escapeHtml;

  const matchesFilterValue = (product, value) => {
    const needle = String(value || "").toLowerCase();
    if (!needle) return false;
    const tags = (product.tags || []).map((t) => String(t).toLowerCase());
    const shapes = normalizeList(product.shapes).map((s) => s.toLowerCase());
    const materials = normalizeList(product.materials).map((s) => s.toLowerCase());
    const applications = normalizeList(product.applications).map((s) => s.toLowerCase());
    const industries = normalizeList(product.industries).map((s) => s.toLowerCase());
    const props = normalizeList(product.properties).map((s) => s.toLowerCase());
    const productType = normalizeList(product.product_type).map((s) => s.toLowerCase());
    const subcategories = normalizeList(product.subcategories || product.subcategory).map((s) => s.toLowerCase());
    if (tags.includes(needle) || tags.includes(toSlug(value))) return true;
    if ([shapes, materials, applications, industries, props, productType, subcategories].some((arr) => arr.includes(needle))) return true;

    const metaFields = [product.category, product.subcategory, product.categorySlug, product.subcategorySlug, product.provider, product.bar_label]
      .filter(Boolean)
      .map((v) => String(v).toLowerCase());
    if (metaFields.includes(needle)) return true;

    const attrs = (product.attributes || []).map((a) => String(a).toLowerCase());
    return attrs.some((a) => a.includes(needle));
  };

  function initCatalog(root) {
    const products = parseJson(root.querySelector("[data-figma-products]"), [])
      .filter((p) => p && typeof p === "object")
      .map((p) => {
        const tags = Array.isArray(p.tags) ? p.tags : normalizeList(p.tags);
        return {
          ...p,
          tags,
          tagSlugs: tags.map(toSlug),
          subcategories: normalizeList(p.subcategories || p.subcategory),
          subcategorySlugs: normalizeList(p.subcategories || p.subcategory).map(toSlug),
          shapes: normalizeList(p.shapes),
          materials: normalizeList(p.materials),
          applications: normalizeList(p.applications),
          industries: normalizeList(p.industries),
          properties: normalizeList(p.properties),
          product_type: normalizeList(p.product_type),
          categorySlug: toSlug(p.category),
          subcategorySlug: toSlug(p.subcategory),
        };
      })
      .filter((p) => cleanText(p.title) && cleanText(p.url));
    const categories = parseJson(root.querySelector("[data-figma-categories]"), []);
    const filterGroups = parseJson(root.querySelector("[data-figma-filters]"), []);
    const rawSortOptions = parseJson(root.querySelector("[data-figma-sorts]"), []);

    const DEFAULT_SORT_OPTIONS = [
      { key: "featured", label: "Featured", mode: "featured", rank_metafield: "custom.featured_rank" },
      { key: "popular", label: "Popular", mode: "rank_asc", rank_metafield: "custom.popular_rank" },
      { key: "newest", label: "Newest", mode: "created_desc", rank_metafield: "" },
      { key: "price-asc", label: "Price: Low to high", mode: "price_asc", rank_metafield: "" },
      { key: "price-desc", label: "Price: High to low", mode: "price_desc", rank_metafield: "" },
      { key: "title-asc", label: "Name: A–Z", mode: "title_asc", rank_metafield: "" },
    ];

    const sortOptions = (Array.isArray(rawSortOptions) ? rawSortOptions : [])
      .filter((s) => s && typeof s === "object")
      .map((s) => ({
        key: toSlug(s.key),
        label: cleanText(s.label) || cleanText(s.key),
        mode: cleanText(s.mode) || "featured",
        rank_metafield: cleanText(s.rank_metafield),
      }))
      .filter((s) => s.key && s.label);

    // Deduplicate (by key), and fallback to defaults when none are configured.
    const sortOptionsUniq = [];
    const sortKeySet = new Set();
    (sortOptions.length ? sortOptions : DEFAULT_SORT_OPTIONS).forEach((s) => {
      const key = toSlug(s.key);
      if (!key || sortKeySet.has(key)) return;
      sortKeySet.add(key);
      sortOptionsUniq.push({ ...s, key });
    });

    const pageSize = Math.max(1, parseInt(root.dataset.pageSize || "", 10) || 12);
    const normalizeView = (v) => (String(v || "").toLowerCase() === "list" ? "list" : "grid");
    const configuredDefaultSort = toSlug(cleanText(root.dataset.defaultSort));
    const defaultSortKey = sortOptionsUniq.find((s) => s.key === configuredDefaultSort)?.key || sortOptionsUniq[0]?.key || "featured";
    const defaultView = normalizeView(cleanText(root.dataset.defaultView) || "grid");

    const SOURCE_ALIASES = {
      "product-type": "product_type",
      producttype: "product_type",
      product_type: "product_type",
      type: "product_type",
      shape: "shapes",
      shapes: "shapes",
      material: "materials",
      "material-feature": "materials",
      materials: "materials",
      application: "applications",
      applications: "applications",
      "use-case": "applications",
      "use-case-1": "applications",
      industry: "industries",
      industries: "industries",
      property: "properties",
      properties: "properties",
      provider: "provider",
      vendor: "provider",
    };

    const PREFERRED_ORDER = {
      product_type: ["Large Stickers", "Small Stickers", "Stickers on Roll", "Sticker Sheets", "Sticker Packs", "Labels"],
      shapes: ["Round", "Square", "Oval", "Rectangular", "Custom / Contour Cut", "Hexagon"],
      materials: [
        "Vinyl",
        "Paper",
        "Eco-Friendly",
        "Neon",
        "Reflective/Luminescent",
        "Removable",
        "3D",
        "Sticky Lettering",
        "Double-Sided",
        "Large Adhesive Film",
      ],
      applications: [
        "Indoor",
        "Outdoor",
        "Car/Vehicle",
        "Walls/Interior",
        "Windows/Glass",
        "Floors/Asphalt",
        "Industrial",
        "Promotional/Marketing",
      ],
      industries: ["Retail & Shops", "Food & Beverage", "Automotive/Motorcycles", "Office/Corporate", "Event & Promotion"],
      properties: [
        "Impact-Resistant",
        "Magnetic",
        "Whiteboard",
        "Reusable/Removable",
        "Waterproof/Weatherproof",
        "Eco-Friendly/Vegan",
      ],
    };

    const resolveSource = (group) => {
      const raw = String(group?.source || group?.id || group?.label || "")
        .trim()
        .toLowerCase();
      return SOURCE_ALIASES[raw] || raw;
    };

    const valuesForSource = (product, source) => {
      if (!product || !source) return [];
      if (source === "product_type") return normalizeList(product.product_type);
      if (source === "shapes") return normalizeList(product.shapes);
      if (source === "materials") return normalizeList(product.materials);
      if (source === "applications") return normalizeList(product.applications);
      if (source === "industries") return normalizeList(product.industries);
      if (source === "properties") return normalizeList(product.properties);
      if (source === "provider") return [cleanText(product.bar_label) || cleanText(product.provider)].filter(Boolean);
      return [];
    };

    const sortWithPreference = (values, source) => {
      const order = PREFERRED_ORDER[source];
      if (!order) return values.sort((a, b) => a.localeCompare(b));
      const orderMap = new Map(order.map((v, i) => [String(v).toLowerCase(), i]));
      return values.sort((a, b) => {
        const ia = orderMap.has(String(a).toLowerCase()) ? orderMap.get(String(a).toLowerCase()) : 9999;
        const ib = orderMap.has(String(b).toLowerCase()) ? orderMap.get(String(b).toLowerCase()) : 9999;
        if (ia !== ib) return ia - ib;
        return String(a).localeCompare(String(b));
      });
    };

    // Always derive options from products and merge with any configured options,
    // so adding new products auto-updates the filter dropdowns.
    filterGroups.forEach((group) => {
      if (!group || typeof group !== "object") return;
      const source = resolveSource(group);

      const existing = Array.isArray(group.options) ? group.options.filter(Boolean) : [];
      const existingKeySet = new Set(
        existing
          .map((o) => cleanText(o?.id) || cleanText(o?.label))
          .filter(Boolean)
          .map((v) => String(v).toLowerCase())
      );

      const derivedSet = new Set();
      products.forEach((p) => valuesForSource(p, source).forEach((v) => derivedSet.add(v)));
      const derived = sortWithPreference(Array.from(derivedSet).filter(Boolean), source).filter(
        (v) => !existingKeySet.has(String(v).toLowerCase())
      );

      if (!existing.length) {
        group.options = derived.map((v) => ({ id: v, label: v }));
        return;
      }
      if (derived.length) {
        group.options = existing.concat(derived.map((v) => ({ id: v, label: v })));
      }
    });

    const SUBCATEGORY_GROUP_ID = "subcategory";
    const productTypeGroup =
      filterGroups.find((g) => resolveSource(g) === "product_type") || filterGroups.find((g) => g?.id === "product-type");
    const PRODUCT_TYPE_GROUP_ID = productTypeGroup?.id || "product-type";

    const categoryOptionBySlug = new Map();
    (productTypeGroup?.options || []).forEach((opt) => {
      const slug = toSlug(opt?.id || opt?.label);
      if (slug) categoryOptionBySlug.set(slug, opt);
    });

    const subcatsByCatSlug = new Map(); // catSlug -> Map(subSlug -> label)
    const catsBySubSlug = new Map(); // subSlug -> Set(catSlug)
    const labelBySubSlug = new Map(); // subSlug -> label

    const ensureCatSubMap = (catSlug) => {
      if (!catSlug) return null;
      if (!subcatsByCatSlug.has(catSlug)) subcatsByCatSlug.set(catSlug, new Map());
      return subcatsByCatSlug.get(catSlug);
    };

    // Seed known category/subcategory sets (from section blocks) for ordering + stability.
    (categories || []).forEach((cat) => {
      const catSlug = toSlug(cat?.slug || cat?.id || cat?.name);
      const m = ensureCatSubMap(catSlug);
      (cat?.subcategories || []).forEach((sc) => {
        const label = cleanText(sc?.name || sc?.label || sc?.id || sc?.slug);
        if (!label) return;
        const subSlug = toSlug(sc?.slug || sc?.id || label);
        if (!subSlug) return;
        if (!m.has(subSlug)) m.set(subSlug, label);
        if (!labelBySubSlug.has(subSlug)) labelBySubSlug.set(subSlug, label);
        if (!catsBySubSlug.has(subSlug)) catsBySubSlug.set(subSlug, new Set());
        catsBySubSlug.get(subSlug).add(catSlug);
      });
    });

    // Derive from products (metafield-based subcategories). Supports multiple subcategories per product.
    products.forEach((p) => {
      const catLabel = cleanText((p.product_type || [])[0]) || cleanText(p.category);
      const catSlug = toSlug(catLabel);
      const m = ensureCatSubMap(catSlug);
      const subs = Array.isArray(p.subcategories) ? p.subcategories : normalizeList(p.subcategories);
      subs.forEach((rawLabel) => {
        const label = cleanText(rawLabel);
        if (!label) return;
        const subSlug = toSlug(label);
        if (!subSlug) return;
        if (m && !m.has(subSlug)) m.set(subSlug, label);
        if (!labelBySubSlug.has(subSlug)) labelBySubSlug.set(subSlug, label);
        if (!catsBySubSlug.has(subSlug)) catsBySubSlug.set(subSlug, new Set());
        catsBySubSlug.get(subSlug).add(catSlug);
      });
    });

    const state = { filters: {}, sortKey: defaultSortKey, view: defaultView, page: 1 };

    const ensureSelected = (groupId, optionId) => {
      if (!groupId || !optionId) return;
      const current = state.filters[groupId] || [];
      if (!current.includes(optionId)) current.push(optionId);
      if (current.length) state.filters[groupId] = current;
    };

    const removeSelected = (groupId, optionId) => {
      const current = state.filters[groupId] || [];
      const idx = current.indexOf(optionId);
      if (idx >= 0) current.splice(idx, 1);
      if (!current.length) delete state.filters[groupId];
      else state.filters[groupId] = current;
    };

    const selectAllSubcategoriesForCategory = (categoryOptionId) => {
      const catSlug = toSlug(categoryOptionId);
      if (!catSlug) return;
      const m = subcatsByCatSlug.get(catSlug);
      if (!m) return;
      const labels = Array.from(m.values()).filter(Boolean);
      if (!labels.length) return;
      labels.forEach((label) => ensureSelected(SUBCATEGORY_GROUP_ID, label));
    };

    const purgeOrphanSubcategories = () => {
      const selectedCats = state.filters[PRODUCT_TYPE_GROUP_ID] || [];
      const selectedCatSlugs = selectedCats.map(toSlug).filter(Boolean);
      const allowedSubSlugs = new Set();
      selectedCatSlugs.forEach((catSlug) => {
        const m = subcatsByCatSlug.get(catSlug);
        if (!m) return;
        Array.from(m.keys()).forEach((subSlug) => allowedSubSlugs.add(subSlug));
      });

      const selectedSubLabels = state.filters[SUBCATEGORY_GROUP_ID] || [];
      if (!selectedCatSlugs.length || !selectedSubLabels.length) {
        if (!selectedCatSlugs.length) delete state.filters[SUBCATEGORY_GROUP_ID];
        return;
      }
      const kept = selectedSubLabels.filter((label) => allowedSubSlugs.has(toSlug(label)));
      if (!kept.length) delete state.filters[SUBCATEGORY_GROUP_ID];
      else state.filters[SUBCATEGORY_GROUP_ID] = kept;
    };

    // Initial selection via URL params and/or the section setting default category.
    try {
      const params = new URL(window.location.href).searchParams;
      const catParam =
        params.get("category") ||
        params.get("cat") ||
        params.get("product_type") ||
        params.get("product-type") ||
        params.get("type") ||
        root.dataset.defaultCategory;
      const subParam = params.get("subcategory") || params.get("sub") || params.get("subcat") || params.get("tag");

      if (catParam) {
        const catSlug = toSlug(catParam);
        const opt = categoryOptionBySlug.get(catSlug);
        if (opt?.id) {
          ensureSelected(PRODUCT_TYPE_GROUP_ID, opt.id);
          if (!subParam) selectAllSubcategoriesForCategory(opt.id);
        }
      }

      if (subParam) {
        const subSlug = toSlug(subParam);
        const label = labelBySubSlug.get(subSlug);
        if (label) ensureSelected(SUBCATEGORY_GROUP_ID, label);

        // Auto-select parent category/categories for this subcategory.
        const parents = catsBySubSlug.get(subSlug);
        if (parents && parents.size) {
          parents.forEach((catSlug) => {
            const opt = categoryOptionBySlug.get(catSlug);
            if (opt?.id) ensureSelected(PRODUCT_TYPE_GROUP_ID, opt.id);
          });
        }
      }

      const groupBySource = new Map();
      (filterGroups || []).forEach((g) => {
        if (!g || typeof g !== "object") return;
        const src = resolveSource(g);
        if (src) groupBySource.set(src, g);
      });

      const optionSlugMapByGroupId = new Map();
      (filterGroups || []).forEach((g) => {
        if (!g || typeof g !== "object") return;
        const map = new Map();
        (g.options || []).forEach((opt) => {
          const id = cleanText(opt?.id) || cleanText(opt?.label);
          const label = cleanText(opt?.label);
          if (id) {
            const slug = toSlug(id);
            if (slug && !map.has(slug)) map.set(slug, id);
          }
          if (label) {
            const slug = toSlug(label);
            if (slug && !map.has(slug)) map.set(slug, id || label);
          }
        });
        if (g.id) optionSlugMapByGroupId.set(g.id, map);
      });

      const collectParamValues = (keys) => {
        const raw = keys.flatMap((k) => params.getAll(k));
        if (!raw.length) return [];
        const out = [];
        raw.forEach((v) => out.push(...normalizeList(v)));
        return out.map(cleanText).filter(Boolean);
      };

      const applyParamToSource = (source, keys) => {
        const group = groupBySource.get(source);
        if (!group?.id) return;
        const values = collectParamValues(keys);
        if (!values.length) return;

        const optMap = optionSlugMapByGroupId.get(group.id) || new Map();
        values.forEach((rawValue) => {
          const slug = toSlug(rawValue);
          const optionId = optMap.get(slug) || "";
          ensureSelected(group.id, optionId || rawValue);
        });
      };

      applyParamToSource("shapes", ["shape", "shapes"]);
      applyParamToSource("materials", ["material", "materials", "material-feature", "feature"]);
      applyParamToSource("applications", ["application", "applications", "use-case", "use_case"]);
      applyParamToSource("industries", ["industry", "industries"]);
      applyParamToSource("properties", ["property", "properties"]);
      applyParamToSource("provider", ["provider", "vendor"]);

      const sortParam = cleanText(params.get("sort") || params.get("sort_by") || params.get("order"));
      if (sortParam) {
        const slug = toSlug(sortParam);
        const match = sortOptionsUniq.find((s) => s.key === slug);
        if (match?.key) state.sortKey = match.key;
      }
      const viewParam = cleanText(params.get("view"));
      if (viewParam) state.view = normalizeView(viewParam);
      const pageParam = parseInt(String(params.get("page") || "").trim(), 10);
      if (Number.isFinite(pageParam) && pageParam > 0) state.page = pageParam;
    } catch (_) {}

    purgeOrphanSubcategories();

    const el = {
      filters: root.querySelector("[data-figma-filters-mount]"),
      filtersPanel: root.querySelector(".figma-filterswrap"),
      grid: root.querySelector("[data-figma-grid]"),
      breadcrumbs: root.querySelector("[data-figma-breadcrumbs]"),
      count: root.querySelector("[data-figma-count]"),
      chips: root.querySelector("[data-figma-selected]"),
      activeWrap: root.querySelector("[data-figma-active]"),
      activeCount: root.querySelector("[data-figma-active-count]"),
      filterCount: root.querySelector("[data-figma-filter-count]"),
      toolbar: root.querySelector("[data-figma-toolbar]"),
      viewToggle: root.querySelector("[data-figma-view-toggle]"),
      sortWrap: root.querySelector("[data-figma-sort-wrap]"),
      sortSelect: root.querySelector("[data-figma-sort]"),
      summary: root.querySelector("[data-figma-summary]"),
      pagination: root.querySelector("[data-figma-pagination]"),
      clearButtons: $$(root, "[data-figma-clear]"),
    };

    const openGroups = new Set();
    if (filterGroups[0]?.id) openGroups.add(filterGroups[0].id);
    if (PRODUCT_TYPE_GROUP_ID) openGroups.add(PRODUCT_TYPE_GROUP_ID);

    const compareText = (a, b) =>
      String(a || "").localeCompare(String(b || ""), undefined, {
        sensitivity: "base",
        numeric: true,
      });

    const toNumber = (v) => {
      if (v === null || v === undefined || v === "") return null;
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    };

    const getSortOption = () => sortOptionsUniq.find((s) => s.key === state.sortKey) || sortOptionsUniq[0] || DEFAULT_SORT_OPTIONS[0];

    const getRank = (p, sortKey) => {
      const key = toSlug(sortKey);
      return toNumber(p?.sort_rank?.[key]);
    };

    function applyViewUi() {
      const view = normalizeView(state.view);
      state.view = view;
      root.dataset.view = view;
      if (el.viewToggle) {
        $$(el.viewToggle, "[data-figma-view]").forEach((btn) => {
          const v = btn.getAttribute("data-figma-view");
          const isActive = v === view;
          btn.setAttribute("aria-pressed", isActive ? "true" : "false");
          btn.classList.toggle("is-active", isActive);
        });
      }
    }

    function setView(view) {
      state.view = normalizeView(view);
      applyViewUi();
    }

    function setSort(sortKey) {
      const key = toSlug(sortKey);
      const match = sortOptionsUniq.find((s) => s.key === key);
      if (!match) return;
      state.sortKey = match.key;
      state.page = 1;
      if (el.sortSelect) el.sortSelect.value = match.key;
      renderProducts();
    }

    function setPage(page) {
      const total = Math.max(1, parseInt(page, 10) || 1);
      state.page = total;
      renderProducts();
    }

    function sortProducts(list) {
      const sortOpt = getSortOption();
      const mode = cleanText(sortOpt?.mode) || "featured";
      const key = sortOpt?.key || state.sortKey;

      const byTitle = (a, b) => compareText(cleanText(a?.title), cleanText(b?.title));
      const byId = (a, b) => compareText(String(a?.id ?? ""), String(b?.id ?? ""));

      const byRankAsc = (a, b) => {
        const ra = getRank(a, key);
        const rb = getRank(b, key);
        const aMissing = ra === null;
        const bMissing = rb === null;
        if (aMissing && bMissing) return byTitle(a, b) || byId(a, b);
        if (aMissing) return 1;
        if (bMissing) return -1;
        if (ra !== rb) return ra - rb;
        return byTitle(a, b) || byId(a, b);
      };

      const byRankDesc = (a, b) => {
        const ra = getRank(a, key);
        const rb = getRank(b, key);
        const aMissing = ra === null;
        const bMissing = rb === null;
        if (aMissing && bMissing) return byTitle(a, b) || byId(a, b);
        if (aMissing) return 1;
        if (bMissing) return -1;
        if (ra !== rb) return rb - ra;
        return byTitle(a, b) || byId(a, b);
      };

      const byCreatedDesc = (a, b) => {
        const ca = toNumber(a?.created_at) ?? -1;
        const cb = toNumber(b?.created_at) ?? -1;
        if (ca !== cb) return cb - ca;
        return byTitle(a, b) || byId(a, b);
      };

      const byPriceAsc = (a, b) => {
        const pa = toNumber(a?.price_cents);
        const pb = toNumber(b?.price_cents);
        const aMissing = pa === null;
        const bMissing = pb === null;
        if (aMissing && bMissing) return byTitle(a, b) || byId(a, b);
        if (aMissing) return 1;
        if (bMissing) return -1;
        if (pa !== pb) return pa - pb;
        return byTitle(a, b) || byId(a, b);
      };

      const byPriceDesc = (a, b) => {
        const pa = toNumber(a?.price_cents);
        const pb = toNumber(b?.price_cents);
        const aMissing = pa === null;
        const bMissing = pb === null;
        if (aMissing && bMissing) return byTitle(a, b) || byId(a, b);
        if (aMissing) return 1;
        if (bMissing) return -1;
        if (pa !== pb) return pb - pa;
        return byTitle(a, b) || byId(a, b);
      };

      const byProviderAsc = (a, b) => {
        const pa = cleanText(a?.provider) || cleanText(a?.bar_label) || "";
        const pb = cleanText(b?.provider) || cleanText(b?.bar_label) || "";
        const c = compareText(pa, pb);
        if (c) return c;
        return byTitle(a, b) || byId(a, b);
      };

      const byProviderDesc = (a, b) => -byProviderAsc(a, b);

      const arr = list.slice();
      switch (mode) {
        case "rank_asc":
          return arr.sort(byRankAsc);
        case "rank_desc":
          return arr.sort(byRankDesc);
        case "created_desc":
          return arr.sort(byCreatedDesc);
        case "price_asc":
          return arr.sort(byPriceAsc);
        case "price_desc":
          return arr.sort(byPriceDesc);
        case "title_desc":
          return arr.sort((a, b) => -compareText(cleanText(a?.title), cleanText(b?.title)) || byId(a, b));
        case "title_asc":
          return arr.sort(byTitle);
        case "provider_asc":
          return arr.sort(byProviderAsc);
        case "provider_desc":
          return arr.sort(byProviderDesc);
        case "featured":
        default:
          return arr.sort(byRankAsc);
      }
    }

    function initToolbar() {
      if (el.viewToggle) el.viewToggle.hidden = root.dataset.showViewToggle !== "true";

      if (el.sortWrap && el.sortSelect) {
        const shouldShow = root.dataset.showSort === "true" && sortOptionsUniq.length > 0;
        el.sortWrap.hidden = !shouldShow;
        if (shouldShow) {
          el.sortSelect.innerHTML = sortOptionsUniq.map((s) => `<option value="${escapeAttr(s.key)}">${escapeHtml(s.label)}</option>`).join("");
          el.sortSelect.value = state.sortKey;
          el.sortSelect.addEventListener("change", (e) => setSort(e.currentTarget.value));
        }
      }

      if (el.toolbar) {
        const hideToolbar = Boolean(el.viewToggle?.hidden) && Boolean(el.sortWrap?.hidden);
        el.toolbar.hidden = hideToolbar;
      }

      if (el.viewToggle) {
        $$(el.viewToggle, "[data-figma-view]").forEach((btn) =>
          btn.addEventListener("click", (e) => {
            const view = e.currentTarget.getAttribute("data-figma-view");
            if (!view) return;
            setView(view);
            renderProducts();
          })
        );
      }

      applyViewUi();
    }

    function toggleFilter(groupId, optionId) {
      if (!groupId || !optionId) return;
      const current = state.filters[groupId] || [];
      const idx = current.indexOf(optionId);
      const isAdding = idx < 0;
      if (idx >= 0) current.splice(idx, 1);
      else current.push(optionId);
      if (!current.length) delete state.filters[groupId];
      else state.filters[groupId] = current;
      state.page = 1;

      if (groupId === PRODUCT_TYPE_GROUP_ID) {
        if (isAdding) selectAllSubcategoriesForCategory(optionId);
        purgeOrphanSubcategories();
      }
      renderFilters();
      renderChips();
      renderProducts();
    }

    function toggleSubcategory(subLabel, parentCategoryId) {
      const label = cleanText(subLabel);
      if (!label) return;

      const current = state.filters[SUBCATEGORY_GROUP_ID] || [];
      const idx = current.indexOf(label);
      if (idx >= 0) current.splice(idx, 1);
      else current.push(label);
      if (!current.length) delete state.filters[SUBCATEGORY_GROUP_ID];
      else state.filters[SUBCATEGORY_GROUP_ID] = current;
      state.page = 1;

      if (idx < 0) {
        // Added: ensure parent category is selected.
        if (parentCategoryId) {
          ensureSelected(PRODUCT_TYPE_GROUP_ID, parentCategoryId);
        } else {
          const parents = catsBySubSlug.get(toSlug(label));
          if (parents && parents.size) {
            parents.forEach((catSlug) => {
              const opt = categoryOptionBySlug.get(catSlug);
              if (opt?.id) ensureSelected(PRODUCT_TYPE_GROUP_ID, opt.id);
            });
          }
        }
      }

      purgeOrphanSubcategories();
      renderFilters();
      renderChips();
      renderProducts();
    }

    function productMatchesFilters(p) {
      const entries = Object.entries(state.filters);
      for (const [groupId, values] of entries) {
        if (!values.length) continue;
        if (groupId === SUBCATEGORY_GROUP_ID) {
          const selected = values.map(toSlug).filter(Boolean);
          if (!selected.length) continue;

          // If all subcategories for this product's category are selected,
          // treat subcategories as "not narrowing" (so products without a subcategory still show up).
          const productCategoryLabel = cleanText((p.product_type || [])[0]) || cleanText(p.category);
          const productCategorySlug = toSlug(productCategoryLabel);
          const categorySubcats = subcatsByCatSlug.get(productCategorySlug);
          if (categorySubcats && categorySubcats.size) {
            const selectedSet = new Set(selected);
            const categoryIsFullySelected = Array.from(categorySubcats.keys()).every((subSlug) => selectedSet.has(subSlug));
            if (categoryIsFullySelected) continue;
          } else {
            // No known subcategories for this category -> don't apply this filter.
            continue;
          }

          const prod =
            (p.subcategorySlugs || []).length ? p.subcategorySlugs : normalizeList(p.subcategories || p.subcategory).map(toSlug).filter(Boolean);
          const selectedSet = new Set(selected);
          const ok = prod.some((s) => selectedSet.has(s));
          if (!ok) return false;
        } else {
          const matches = values.some((v) => matchesFilterValue(p, v));
          if (!matches) return false;
        }
      }
      return true;
    }

    function renderFilters() {
      const mount = el.filters;
      if (!mount) return;
      mount.innerHTML = filterGroups
        .map((group) => {
          const isOpen = openGroups.has(group.id);
          const selectedCount = (state.filters[group.id] || []).length;
          const countBadge = selectedCount
            ? `<span class="figma-filters__count" aria-label="${selectedCount} selected">${selectedCount}</span>`
            : "";

          const isProductType = group.id === PRODUCT_TYPE_GROUP_ID;
          const selectedSubcats = state.filters[SUBCATEGORY_GROUP_ID] || [];

          const options = (group.options || [])
            .map((opt) => {
              const optId = cleanText(opt?.id) || cleanText(opt?.label);
              const optLabel = cleanText(opt?.label) || optId;
              const checked = (state.filters[group.id] || []).includes(optId);

              const catOption = `<label class="figma-filter-option ${checked ? "is-active" : ""}">
                <input type="checkbox" data-filter-group="${escapeAttr(group.id)}" data-filter-id="${escapeAttr(optId)}" ${checked ? "checked" : ""}/>
                <span class="figma-filter-option__text">${escapeHtml(optLabel)}</span>
              </label>`;

              if (!isProductType) return catOption;

              const catSlug = toSlug(optId || optLabel);
              const m = subcatsByCatSlug.get(catSlug);
              const subcats = m ? Array.from(m.entries()).map(([slug, label]) => ({ slug, label })) : [];
              if (!subcats.length) return catOption;

              const nested = subcats
                .map((sc) => {
                  const subChecked = selectedSubcats.some((v) => toSlug(v) === sc.slug);
                  return `<label class="figma-filter-option figma-filter-option--sub ${subChecked ? "is-active" : ""}">
                    <input type="checkbox" data-filter-group="${SUBCATEGORY_GROUP_ID}" data-filter-id="${escapeAttr(sc.label)}" data-filter-parent="${escapeAttr(optId)}" ${subChecked ? "checked" : ""} />
                    <span class="figma-filter-option__text">${escapeHtml(sc.label)}</span>
                  </label>`;
                })
                .join("");

              return `<div class="figma-filter-optionwrap">
                ${catOption}
                <div class="figma-filter-subcats" style="display:${checked && isOpen ? "grid" : "none"};">${nested}</div>
              </div>`;
            })
            .join("");
          return `<div class="figma-filters__group ${isOpen ? "is-open" : "is-closed"}" data-group="${group.id}">
            <button type="button" class="figma-filters__accordion" data-accordion="${group.id}">
              <span class="figma-filters__label">${escapeHtml(group.label)}${countBadge}</span>
              <span class="figma-filters__chevron" aria-hidden="true">${isOpen ? "▾" : "▸"}</span>
            </button>
            <div class="figma-filters__options" style="display:${isOpen ? "grid" : "none"};">${options}</div>
          </div>`;
        })
        .join("");

      $$(mount, "input[type='checkbox'][data-filter-group]").forEach((input) =>
        input.addEventListener("change", (e) => {
          const g = e.currentTarget.getAttribute("data-filter-group");
          const id = e.currentTarget.getAttribute("data-filter-id");
          const parent = e.currentTarget.getAttribute("data-filter-parent");
          if (g === SUBCATEGORY_GROUP_ID) toggleSubcategory(id, parent);
          else toggleFilter(g, id);
        })
      );

      $$(mount, "[data-accordion]").forEach((btn) =>
        btn.addEventListener("click", (e) => {
          const gid = e.currentTarget.getAttribute("data-accordion");
          if (openGroups.has(gid)) openGroups.delete(gid);
          else openGroups.add(gid);
          renderFilters();
        })
      );
    }

    function renderChips() {
      if (!el.chips) return;
      const chips = [];

      const selectedCategories = state.filters[PRODUCT_TYPE_GROUP_ID] || [];
      const selectedSubLabels = state.filters[SUBCATEGORY_GROUP_ID] || [];
      const selectedSubSlugSet = new Set(selectedSubLabels.map(toSlug).filter(Boolean));

      // Product Type / Subcategory chips:
      // - If all subcategories under a selected category are selected => show only the category chip.
      // - If partially selected => show only the selected subcategory chips (not the parent category chip).
      selectedCategories.forEach((catId) => {
        const catSlug = toSlug(catId);
        const m = subcatsByCatSlug.get(catSlug);
        const catLabel =
          cleanText(productTypeGroup?.options?.find((o) => (cleanText(o?.id) || cleanText(o?.label)) === catId)?.label) || catId;

        if (!m || !m.size) {
          chips.push({ groupId: PRODUCT_TYPE_GROUP_ID, optionId: catId, label: catLabel });
          return;
        }

        const subEntries = Array.from(m.entries()); // [subSlug, subLabel]
        const selectedChildLabels = subEntries.filter(([subSlug]) => selectedSubSlugSet.has(subSlug)).map(([, label]) => label);

        if (!selectedChildLabels.length) {
          chips.push({ groupId: PRODUCT_TYPE_GROUP_ID, optionId: catId, label: catLabel });
          return;
        }

        const allChildrenSelected = subEntries.every(([subSlug]) => selectedSubSlugSet.has(subSlug));
        if (allChildrenSelected) {
          chips.push({ groupId: PRODUCT_TYPE_GROUP_ID, optionId: catId, label: catLabel });
        } else {
          selectedChildLabels.forEach((label) => {
            const clean = cleanText(label);
            if (clean) chips.push({ groupId: SUBCATEGORY_GROUP_ID, optionId: clean, label: clean });
          });
        }
      });

      // Any non-hierarchical groups.
      Object.entries(state.filters).forEach(([groupId, values]) => {
        if (groupId === PRODUCT_TYPE_GROUP_ID || groupId === SUBCATEGORY_GROUP_ID) return;
        const group = filterGroups.find((g) => g.id === groupId);
        values.forEach((val) => {
          const opt = group?.options?.find((o) => o.id === val);
          chips.push({ groupId, optionId: val, label: opt?.label || val });
        });
      });

      // Rare edge-case: subcategory selected but no category selected (should not happen, but be safe).
      if (!selectedCategories.length && selectedSubLabels.length) {
        selectedSubLabels.forEach((label) => {
          const clean = cleanText(label);
          if (clean) chips.push({ groupId: SUBCATEGORY_GROUP_ID, optionId: clean, label: clean });
        });
      }

      // De-duplicate (can happen if the same subcategory label exists under multiple categories).
      const seen = new Set();
      const uniqChips = chips.filter((c) => {
        const key = `${c.groupId}::${String(c.optionId)}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });

      if (el.activeCount) el.activeCount.textContent = String(uniqChips.length);
      if (el.filterCount) {
        if (uniqChips.length) {
          el.filterCount.hidden = false;
          el.filterCount.textContent = String(uniqChips.length);
        } else {
          el.filterCount.hidden = true;
          el.filterCount.textContent = "0";
        }
      }
      if (el.activeWrap) el.activeWrap.hidden = uniqChips.length === 0;

      if (!uniqChips.length) {
        el.chips.innerHTML = "";
        return;
      }
      const chipButtons = uniqChips
        .map(
          (c) =>
            `<button type="button" class="figma-chip figma-chip--selected" data-chip-group="${escapeAttr(c.groupId)}" data-chip-id="${escapeAttr(c.optionId)}">${escapeHtml(c.label)}<span aria-hidden="true">×</span></button>`
        )
        .join("");
      el.chips.innerHTML = `<div class="figma-chips__list">${chipButtons}</div>`;

      $$(el.chips, "[data-chip-group]").forEach((btn) =>
        btn.addEventListener("click", (e) => {
          const g = e.currentTarget.getAttribute("data-chip-group");
          const id = e.currentTarget.getAttribute("data-chip-id");
          if (g === SUBCATEGORY_GROUP_ID) toggleSubcategory(id);
          else toggleFilter(g, id);
        })
      );
    }

    function renderFooter({ total, startIndex, endIndex, totalPages }) {
      if (!total) {
        if (el.summary) el.summary.textContent = "";
        if (el.pagination) el.pagination.innerHTML = "";
        return;
      }
      if (el.summary) {
        el.summary.textContent = `Showing ${startIndex + 1}-${endIndex} of ${total} product${total === 1 ? "" : "s"}`;
      }
      if (el.pagination) {
        const current = Math.min(Math.max(1, state.page), totalPages);
        const prevDisabled = current <= 1;
        const nextDisabled = current >= totalPages;

        const range = (() => {
          if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i + 1);
          const out = new Set([1, totalPages, current - 1, current, current + 1]);
          return Array.from(out)
            .filter((n) => n >= 1 && n <= totalPages)
            .sort((a, b) => a - b);
        })();

        const pageBtns = [];
        let last = 0;
        range.forEach((n) => {
          if (last && n - last > 1) pageBtns.push(`<span class="figma-pagebtn figma-pagebtn--ellipsis" aria-hidden="true">…</span>`);
          const isCurrent = n === current;
          pageBtns.push(
            `<button type="button" class="figma-pagebtn ${isCurrent ? "is-current" : ""}" data-page="${n}" ${isCurrent ? 'aria-current="page"' : ""}>${n}</button>`
          );
          last = n;
        });

        el.pagination.innerHTML = `
          <button type="button" class="figma-pagebtn figma-pagebtn--nav" data-page="prev" ${prevDisabled ? "disabled" : ""}>Previous</button>
          ${pageBtns.join("")}
          <button type="button" class="figma-pagebtn figma-pagebtn--nav" data-page="next" ${nextDisabled ? "disabled" : ""}>Next</button>
        `;

        $$(el.pagination, "[data-page]").forEach((btn) =>
          btn.addEventListener("click", (e) => {
            const v = e.currentTarget.getAttribute("data-page");
            if (!v) return;
            if (v === "prev") setPage(state.page - 1);
            else if (v === "next") setPage(state.page + 1);
            else setPage(parseInt(v, 10));
          })
        );
      }
    }

    function renderProducts() {
      const mount = el.grid;
      if (!mount) return;
      const filtered = products.filter((p) => productMatchesFilters(p));
      const sorted = sortProducts(filtered);
      const total = sorted.length;

      if (el.count && root.dataset.showCount === "true") {
        el.count.textContent = `${total} product${total === 1 ? "" : "s"} found`;
      }

      if (products.length === 0) {
        mount.innerHTML = `<div class="figma-empty">No products yet. Add published products to the selected collection (and ensure they’re available to the Online Store) to populate this page.</div>`;
        renderFooter({ total: 0, startIndex: 0, endIndex: 0, totalPages: 1 });
        return;
      }

      if (total === 0) {
        mount.innerHTML = `<div class="figma-empty">No products match your filters.</div>`;
        renderFooter({ total: 0, startIndex: 0, endIndex: 0, totalPages: 1 });
        return;
      }

      const ctaLabel = cleanText(root.dataset.productCta) || "View details";

      const totalPages = Math.max(1, Math.ceil(total / pageSize));
      if (state.page > totalPages) state.page = totalPages;
      if (state.page < 1) state.page = 1;
      const startIndex = (state.page - 1) * pageSize;
      const endIndex = Math.min(startIndex + pageSize, total);
      const pageItems = sorted.slice(startIndex, endIndex);

      mount.innerHTML = pageItems
        .map((p) => {
          const title = cleanText(p.title);
          const titleHtml = escapeHtml(title);
          const price = cleanText(typeof p.price === "string" ? p.price : p.priceMin != null ? String(p.priceMin) : "");
          const desc = cleanText(p.description);
          const provider = cleanText(p.provider);

          const imageUrl = cleanText(p.image);
          const hasRealImage = Boolean(imageUrl) && !isProbablyPlaceholderImage(imageUrl);

          const badge = cleanText(p.bar_label) || provider || cleanText(p.subcategory) || cleanText(p.category);
          const badgeHtml = badge ? `<span class="figma-card__topbadge">${escapeHtml(badge)}</span>` : "";
          const metaLeft = price ? `<span class="figma-card__price">From ${escapeHtml(price)}</span>` : `<span></span>`;
          const placeholder = !hasRealImage ? `<span class="figma-card__placeholder" aria-hidden="true"></span>` : "";
          return `<a class="figma-card" href="${escapeAttr(p.url)}">
            <div class="figma-card__media">
              ${badgeHtml}
              <div class="figma-card__imgframe">
                ${hasRealImage ? `<img src="${escapeAttr(imageUrl)}" alt="${escapeAttr(title)}" loading="lazy" />` : ""}${placeholder}
              </div>
            </div>
            <div class="figma-card__body">
              <p class="figma-card__title">${titleHtml}</p>
              ${desc ? `<p class="figma-card__desc">${escapeHtml(desc)}</p>` : ""}
              <div class="figma-card__meta">
                ${metaLeft}
                <span class="figma-card__cta">${escapeHtml(ctaLabel)}</span>
              </div>
            </div>
          </a>`;
        })
        .join("");

      renderFooter({ total, startIndex, endIndex, totalPages });

      if (el.breadcrumbs && root.dataset.showBreadcrumbs === "true") {
        const selectedCats = state.filters[PRODUCT_TYPE_GROUP_ID] || [];
        const selectedSubs = state.filters[SUBCATEGORY_GROUP_ID] || [];
        const parts = [`<button type="button" data-bc-home>All products</button>`];
        if (selectedCats.length) parts.push(`<span>${escapeHtml(selectedCats[0])}</span>`);
        if (selectedSubs.length) parts.push(`<span>${escapeHtml(selectedSubs[0])}</span>`);
        el.breadcrumbs.innerHTML = parts.join('<span class="figma-breadcrumbs__sep" aria-hidden="true">›</span>');
        el.breadcrumbs.hidden = false;
        const bcHome = el.breadcrumbs.querySelector("[data-bc-home]");
        if (bcHome)
          bcHome.addEventListener("click", () => {
            state.filters = {};
            state.page = 1;
            renderFilters();
            renderChips();
            renderProducts();
          });
      }
    }

    initToolbar();
    renderFilters();
    renderChips();
    renderProducts();

    if (el.filtersPanel) {
      el.filtersPanel.classList.add("is-open");
    }
    if (el.clearButtons && el.clearButtons.length) {
      el.clearButtons.forEach((btn) =>
        btn.addEventListener("click", () => {
        state.filters = {};
        state.page = 1;
        renderFilters();
        renderChips();
        renderProducts();
        })
      );
    }
  }

  function initAll() {
    $$(
      document,
      "[data-figma-catalog]"
    ).forEach((root) => {
      try {
        initCatalog(root);
      } catch (e) {
        console.error("catalog init failed", e);
      }
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initAll);
  } else {
    initAll();
  }
})();
