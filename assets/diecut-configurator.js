/* diecut-configurator.js (StickerIt + Probo + OnlinePrinters op.connect) */
(() => {
  const $$ = (root, sel) => Array.from(root.querySelectorAll(sel));
  const fmt2 = (n) => (Number.isFinite(n) ? n.toFixed(2) : "—");
  const fmtWeight = (grams) => {
    const g = typeof grams === "number" ? grams : parseFloat(String(grams ?? ""));
    if (!Number.isFinite(g) || g <= 0) return "";
    if (g >= 1000) return `${(g / 1000).toFixed(2)} kg`;
    return `${Math.round(g)} g`;
  };
  const fmtWeightPerUnit = (grams) => {
    const g = typeof grams === "number" ? grams : parseFloat(String(grams ?? ""));
    if (!Number.isFinite(g) || g <= 0) return "";
    if (g >= 1000) return `${(g / 1000).toFixed(2)} kg`;
    const decimals = g < 10 ? 2 : 1;
    const fixed = g.toFixed(decimals);
    const cleaned = fixed.replace(/\.0+$/, "").replace(/(\.\d*[1-9])0+$/, "$1");
    return `${cleaned} g`;
  };

  const parseMoney = (x) => {
    if (x === null || x === undefined) return NaN;
    if (typeof x === "number") return x;
    const s = String(x).trim().replace(",", ".").replace(/[^0-9.-]/g, "");
    const n = parseFloat(s);
    return Number.isFinite(n) ? n : NaN;
  };

  // StickerIt responses are inconsistent:
  // - Quote API returns totals in major units (e.g. 10.5 EUR, sometimes "18" without decimals).
  // - Shipping config often returns prices in minor units (e.g. 699 => 6.99 EUR).
  //
  // Keep two normalizers so we don't accidentally divide quote totals by 100.
  const normalizeStickeritQuoteMoney = (x) => parseMoney(x);

  const normalizeStickeritShippingMoney = (x) => {
    if (x === null || x === undefined) return NaN;
    if (typeof x === "number") {
      if (!Number.isFinite(x)) return NaN;
      return Number.isInteger(x) ? x / 100 : x;
    }
    const s = String(x).trim();
    if (!s) return NaN;
    // If the value contains a decimal separator, assume it is already in major units.
    if (/[.,]/.test(s)) return parseMoney(s);
    const n = parseMoney(s);
    return Number.isFinite(n) ? n / 100 : NaN;
  };

  const formatEta = (x) => {
    if (x === null || x === undefined) return "";
    if (typeof x === "number" && Number.isFinite(x)) return `${x} ${x === 1 ? "day" : "days"}`;
    const s = String(x).trim();
    if (!s) return "";
    // If it's only digits, treat as number of days.
    if (/^\d+$/.test(s)) return `${s} ${s === "1" ? "day" : "days"}`;
    return s;
  };

  const humanizeShippingName = (x) => {
    const raw = String(x || "").trim();
    if (!raw) return "";
    const lower = raw.toLowerCase();
    if (lower === "dhl") return "DHL";
    if (lower === "dpd") return "DPD";
    if (lower === "ups") return "UPS";
    return raw
      .split(/[_-]+/)
      .filter(Boolean)
      .map((w) => (w ? w.charAt(0).toUpperCase() + w.slice(1) : ""))
      .join(" ");
  };

	  const parseNumber = (x, fallback = 0) => {
	    const n = typeof x === "number" ? x : parseFloat(String(x ?? "").trim());
	    return Number.isFinite(n) ? n : fallback;
	  };

	  const formatFileSizeMb = (bytes) => {
	    const b = Number(bytes);
	    if (!Number.isFinite(b) || b <= 0) return "0.0";
	    return (b / (1024 * 1024)).toFixed(1);
	  };

	  const currencySymbolFromCode = (code, fallback) => {
	    const c = String(code || "").toUpperCase();
	    if (c === "EUR") return "€";
	    if (c === "GBP") return "£";
    if (c === "USD") return "$";
    return fallback || "";
  };

  // StickerIt quote API supports: in | cm | mm
  const unitToApiUnit = (u) => (u === "in" ? "in" : u === "cm" ? "cm" : u === "mm" ? "mm" : "mm");

  const normalizeUrlish = (raw) => {
    const s = String(raw || "").trim();
    if (!s) return "";
    if (/^https?:\/\//i.test(s)) return s;
    if (s.startsWith("//")) return `https:${s}`;
    if (/^www\./i.test(s)) return `https://${s}`;
    return s;
  };

  const getQueryParam = (name) => {
    try {
      return new URLSearchParams(window.location.search).get(name);
    } catch (_) {
      return null;
    }
  };

  const inferProductHandleFromPath = () => {
    try {
      const path = String(window.location.pathname || "");
      const m = path.match(/(?:^|\/)products\/([^/?#]+)/i);
      if (!m || !m[1]) return "";
      try {
        return decodeURIComponent(m[1]);
      } catch (_) {
        return m[1];
      }
    } catch (_) {
      return "";
    }
  };

  // ISO2 -> ISO3 (op.connect pricing expects ISO-3166-1 alpha-3)
  const ISO2_TO_ISO3 = {
    NL: "NLD",
    DE: "DEU",
    BE: "BEL",
    FR: "FRA",
    ES: "ESP",
    IT: "ITA",
    GB: "GBR",
    IE: "IRL",
    US: "USA",
    CA: "CAN",
    AU: "AUS",
    AT: "AUT",
    CH: "CHE",
    DK: "DNK",
    SE: "SWE",
    NO: "NOR",
    FI: "FIN",
    PL: "POL",
    PT: "PRT",
    CZ: "CZE",
    HU: "HUN",
    RO: "ROU",
    BG: "BGR",
    GR: "GRC",
  };

  // NOTE: Probo requires a Web Component. You can self-host it.
  const PROBO_COMPONENT_SRC = "https://cdn.jsdelivr.net/npm/@probo/print-product-component@latest/dist/index.js";
  const loadScriptOnce = (() => {
    const seen = new Set();
    return (src) =>
      new Promise((resolve, reject) => {
        if (seen.has(src)) return resolve();
        const s = document.createElement("script");
        s.src = src;
        s.type = "module";
        s.onload = () => {
          seen.add(src);
          resolve();
        };
        s.onerror = reject;
        document.head.appendChild(s);
      });
  })();

  const debounce = (fn, ms = 250) => {
    let t;
    return (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...args), ms);
    };
  };

  const normalizeProvider = (raw) => {
    const s = String(raw ?? "").trim().toLowerCase();
    if (!s) return "stickerit";
    if (s === "opconnect" || s.includes("opconnect") || s.includes("op.connect")) return "opconnect";
    if (s.includes("onlineprinters") || s.includes("online printers") || s.includes("onlineprinter")) return "opconnect";
    if (s.includes("probo")) return "probo";
    if (s === "stickerit" || s.includes("sticker")) return "stickerit";
    return s;
  };

	  // Backwards-compatible aliases from legacy UI values -> StickerIt materialSku.
	  // New dynamic rendering uses StickerIt SKUs directly (e.g. "holographic", "mirror-gold").
	  const STICKERIT_MATERIAL_SKU_ALIASES = {
	    "vinyl-holographic": "holographic",
	    "vinyl-glitter": "glitter",
	    "vinyl-mirror-silver": "mirror-silver",
	    "vinyl-mirror-gold": "mirror-gold",
	  };


		  class Configurator {
		    constructor(root) {
      this.root = root;

      this.proxyBase = String(root.dataset.proxyBase || "").trim();
      this.provider = normalizeProvider(root.dataset.provider || "stickerit");
      this.providerCode = (root.dataset.providerCode || "").trim(); // StickerIt: productSku
      this.cartAddUrl = root.dataset.cartAddUrl || "/cart/add.js";
		      this.currencySymbol = root.dataset.currencySymbol || "€";
		      this.currencyCode = (root.dataset.currencyCode || "").trim().toUpperCase();
		      this.shipToCountry = (root.dataset.shipToCountry || "NL").toUpperCase(); // StickerIt expects ISO2
	      this.stickeritStoreHash = (root.dataset.stickeritStoreHash || "").trim();
	      this.stickeritApplyMaterialDiscount = String(root.dataset.stickeritApplyMaterialDiscount || "").toLowerCase() === "true";
	      this.proxyWriteToken = root.dataset.proxyWriteToken || "";
	      this.opLandingUrl = root.dataset.opconnectLandingUrl || "";

		      // Elements
			      this.el = {
	        // StickerIt steps
	        sizeTiles: root.querySelector("[data-si-sizes]"),
	        materialTiles: root.querySelector("[data-si-materials]"),
		        shapeTiles: root.querySelector("[data-si-shapes]"),
		        formatTiles: root.querySelector("[data-si-formats]"),
			        qtyList: root.querySelector("[data-si-qtylist]"),
			        qtyGrid: root.querySelector("[data-si-qtygrid]"),
			        sizeW: root.querySelector("[data-si-w]"),
			        sizeH: root.querySelector("[data-si-h]"),
			        sizeUnit: root.querySelector("[data-si-unit]"),
			        sizeHelpW: root.querySelector("[data-si-size-help-w]"),
			        sizeHelpH: root.querySelector("[data-si-size-help-h]"),
			        optionOverrides: root.querySelector("[data-si-option-overrides]"),

		        // Common
		        fileInput: root.querySelector("[data-si-file]"),
		        fileName: root.querySelector("[data-si-filename]"),
		        fileList: root.querySelector("[data-si-filelist]"),
		        uploadUi: root.querySelector("[data-si-upload-ui]"),
		        uploadName: root.querySelector("[data-si-upload-name]"),
		        uploadSize: root.querySelector("[data-si-upload-size]"),
		        uploadStatus: root.querySelector("[data-si-upload-status]"),
		        uploadPercent: root.querySelector("[data-si-upload-percent]"),
		        uploadBytes: root.querySelector("[data-si-upload-bytes]"),
		        uploadBar: root.querySelector("[data-si-upload-bar]"),
	        cta: root.querySelector("[data-action='add-to-cart']"),
	        ctaLabel: root.querySelector("[data-cta-label]"),
	        err: root.querySelector("[data-si-error]"),
        sizeErr: root.querySelector("[data-si-size-error]"),
        qtyErr: root.querySelector("[data-si-qty-error]"),
        shipList: root.querySelector("[data-si-shiplist]"),
        shipErr: root.querySelector("[data-si-ship-error]"),
        historyList: root.querySelector("[data-si-history-list]"),
        historyEmpty: root.querySelector("[data-si-history-empty]"),
        payload: root.querySelector("[data-si-payload]"),
        priceDisplay: root.querySelector("[data-si-price-display]"),

        // Probo
        proboMount: root.querySelector("[data-probo-mount]"),

        // op.connect
        opconnectMount: root.querySelector("[data-opconnect-mount]"),
        opconnectErr: root.querySelector("[data-opc-err]"),
	        opconnectSizeText: root.querySelector("[data-opc-current-size]"),
	        opconnectSizeChangeLink: root.querySelector("[data-opc-change-size]"),
	        opconnectSizeMapEl: root.querySelector("[data-opconnect-size-map]"),
	      };

	      // StickerIt product config (loaded from API)
	      this.stickeritProduct = null; // /v1/products entry for providerCode
	      this.stickeritMaterials = []; // product.materials enriched with /v1/materials details
	      this.stickeritMaterialsBySku = {}; // sku -> merged material
	      this.stickeritSelectedMaterial = null; // merged material for current selection
	      this.stickeritMedia = []; // /v1/products/<sku>/media list
	      this.optionOverrides = this.readOptionOverrides();

      this.steps = {
        size: root.querySelector("[data-step='size']"),
        material: root.querySelector("[data-step='material']"),
        shape: root.querySelector("[data-step='shape']"),
        format: root.querySelector("[data-step='format']"),
        options: root.querySelector("[data-step='options']"),
        qty: root.querySelector("[data-step='qty']"),
        shipping: root.querySelector("[data-step='shipping']"),
        artwork: root.querySelector("[data-step='artwork']"),
      };

      this.qtyRows = $$((this.el.qtyList || root), "[data-si-qty]");

	      this.state = {
	        // Common
	        qty: null,
	        file: null,
	        artworkSkipped: false,
	        shipping: {
	          options: [],
          selected: null,
          loading: false,
          lastFetched: null,
        },

        // StickerIt
        size: null, // {w,h,unit}
        material: null, // materialSku
        shape: null, // UI selection
        format: null, // UI selection
        lastQuoteByQty: {},

        // Probo
        proboPayload: null,
        proboPrice: null,

        // op.connect
	        opconnect: {
	          // resolved per ?size=... OR provider_code fallback
	          sizeKey: null,
	          sizeLabel: null,
	          articleNumber: null,
	          deepLinkBase: null,
	          customFormat: null,
	          materialText: "",

	          // setparent pieces
	          parentToken: null, // e.g. "NEO"
	          parentTokenOptions: [],
	          delimiter: "...", // usually "..."
	          language: null,

          // API-driven variations + selections
          variations: [],
          selectionsByParam: {},
          lastOptionsQty: null,
          lastPricingByQty: {},
          priceLoading: true,
          lastError: null,
        },

        orderHistory: [],
      };

      this.margins = {
        productPct: parseNumber(root.dataset.productMarginPct, 0),
        productFixed: parseNumber(root.dataset.productMarginFixed, 0),
        shippingPct: parseNumber(root.dataset.shippingMarginPct, 0),
        shippingFixed: parseNumber(root.dataset.shippingMarginFixed, 0),
      };

      this.dbg = (...args) => console.log("[DIECUT]", ...args);

      // Step order + required steps
      if (this.provider === "probo") {
        this.order = ["options", "shipping", "artwork"];
        this.required = ["options", "shipping"];
      } else if (this.provider === "opconnect") {
        // IMPORTANT: qty first, then options; artwork optional
        this.order = ["qty", "options", "shipping", "artwork"];
        this.required = ["qty", "options", "shipping"];
      } else {
        this.order = ["size", "material", "shape", "format", "qty", "shipping", "artwork"];
        this.required = ["size", "material", "shape", "format", "qty", "shipping"];
      }

      this.bind();

      // Enable first step
      this.order.forEach((k) => this.setEnabled(k, k === this.order[0]));
      this.open(this.order[0]);

      // Provider init
      if (this.provider === "stickerit") {
        this.initStickerit().catch((e) => this.showError(e));
      } else if (this.provider === "probo") {
        this.initProbo().catch((e) => this.showError(e));
      } else if (this.provider === "opconnect") {
        this.initOpconnect().catch((e) => this.showError(e));
      }

      this.updateCTA();
      this.updatePayload();
      this.loadOrderHistory();
      this.renderOrderHistory();
    }

	    bind() {
	      const scheduleQuote = debounce(() => {
	        if (this.provider === "stickerit") this.updateStickeritQuotes();
	        if (this.provider === "opconnect") this.updateOpconnectQuotes();
	      }, 350);

	      const scheduleOpconnectCompletion = debounce(() => {
	        if (this.provider === "opconnect") this.updateOpconnectOptionsCompletion();
	      }, 350);

		      // StickerIt size changes (quotes update after confirm; we keep your existing confirm flow)
		      if (this.el.sizeW) this.el.sizeW.addEventListener("input", scheduleQuote);
		      if (this.el.sizeH) this.el.sizeH.addEventListener("input", scheduleQuote);
		      if (this.el.sizeUnit)
		        this.el.sizeUnit.addEventListener("change", () => {
		          if (this.provider === "stickerit") this.updateStickeritSizeUiConstraints();
		          scheduleQuote();
		        });

	      this.root.addEventListener("click", (e) => {
	        const action = e.target.closest("[data-action]");
	        if (action) {
	          const a = action.dataset.action;
	          if (a === "confirm-size") this.confirmSize();
	          if (a === "skip-artwork") this.skipArtwork();
	          if (a === "add-to-cart") this.addToCart();
	          if (a === "refresh-shipping") this.fetchShippingConfig(true);
	          if (a === "create-order") this.createOrder();
          if (a === "refresh-history") this.refreshOrderHistory();
          return;
        }

        // StickerIt tile selections
        const opt = e.target.closest("[data-si-select]");
        if (opt) return this.select(opt.dataset.step, opt.dataset.value, opt);

        // Quantity row
        const q = e.target.closest("[data-si-qty]");
        if (q) return this.selectQty(parseInt(q.dataset.siQty, 10), q);

	        // Shipping option
	        const ship = e.target.closest("[data-si-ship]");
	        if (ship) return this.selectShipping(ship.dataset.siShip);

	        // op.connect base variant (parentToken) choice
	        const pt = e.target.closest("[data-opc-parent-token]");
	        if (pt) return this.selectOpconnectParentToken(pt.dataset.opcParentToken, pt);

	        // op.connect option button
	        const opc = e.target.closest("[data-opc-select]");
	        if (opc) return this.selectOpconnectOption(opc);
		      });

			      this.root.addEventListener("change", (e) => {
			        const ptSel = e.target.closest("[data-opc-parent-token-select]");
			        if (ptSel) return this.selectOpconnectParentToken(ptSel.value, ptSel);

			        // op.connect <select>
			        const sel = e.target.closest("[data-opc-select-field]");
			        if (sel) return this.selectOpconnectSelect(sel);

	        // Artwork upload
	        if (e.target === this.el.fileInput) {
	          const file = e.target.files && e.target.files[0];
	          if (file) this.setArtwork(file);
	        }
	      });

	      this.root.addEventListener("input", (e) => {
	        if (this.provider !== "opconnect") return;
	        const input = e.target.closest("[data-opc-custom-width], [data-opc-custom-length]");
	        if (!input) return;
	        this.handleOpconnectCustomFormatInput(input);
	        scheduleOpconnectCompletion();
	      });
	    }

    setEnabled(step, on) {
      const d = this.steps[step];
      if (!d) return;
      d.toggleAttribute("data-disabled", !on);
      const sum = d.querySelector("summary");
      if (sum) sum.setAttribute("aria-disabled", on ? "false" : "true");
      if (!on) d.removeAttribute("data-complete");
    }

	    setComplete(step, on) {
	      const d = this.steps[step];
	      if (!d) return;
	      d.toggleAttribute("data-complete", !!on);
	      if (!on) this.setStepPicked(step, "");
	    }

	    setStepPicked(step, text) {
	      const d = this.steps[step];
	      if (!d) return;
	      const el = d.querySelector("[data-si-step-picked]");
	      if (!el) return;
	      const t = String(text || "").trim();
	      el.textContent = t ? ` — ${t}` : "";
	    }

	    formatQtyForHeader(qty) {
	      const n = Number(qty);
	      if (!Number.isFinite(n) || n <= 0) return String(qty ?? "");
	      if (this.provider === "opconnect") return this.opconnectFormatQty(n);
	      try {
	        return n.toLocaleString();
	      } catch (_) {
	        return String(n);
	      }
	    }

	    open(step) {
	      const d = this.steps[step];
	      if (!d) return;
	      d.open = true;
	      d.scrollIntoView({ behavior: "smooth", block: "start" });
	    }

	    close(step) {
	      const d = this.steps[step];
	      if (!d) return;
	      d.open = false;
	    }

	    opconnectFinalizeInitialLoad() {
	      if (this.provider !== "opconnect") return;
	      if (!this._opcInitialLoad) return;
	      this.close("qty");
	      this.close("options");
	      this._opcInitialLoad = false;
	    }

    showError(err) {
      console.error(err);
      const msg = err?.message || String(err);
      if (this.el.err) {
        this.el.err.textContent = msg;
        this.el.err.hidden = false;
      } else {
        alert(msg);
      }
    }

    /* ---------------- Artwork (optional) ---------------- */
		    skipArtwork() {
		      this.state.artworkSkipped = true;
		      this.state.file = null;
		      this._artworkProgressRunId = (this._artworkProgressRunId || 0) + 1;
		      if (this.el.fileName) this.el.fileName.textContent = "Upload later";
		      if (this.el.uploadUi) this.el.uploadUi.hidden = true;
		      if (this.el.fileList) this.el.fileList.hidden = false;
	      if (this.el.uploadBar) this.el.uploadBar.style.width = "0%";
	      if (this.el.uploadPercent) this.el.uploadPercent.textContent = "0%";
	      if (this.el.uploadBytes) this.el.uploadBytes.textContent = "";
		      if (this.el.uploadStatus) this.el.uploadStatus.textContent = "Ready";
		      if (this.el.uploadName) this.el.uploadName.textContent = "";
		      if (this.el.uploadSize) this.el.uploadSize.textContent = "";
		      this.setComplete("artwork", true); // purely UI
		      this.setStepPicked("artwork", "Upload later");
		      this.updateCTA();
		      this.updatePayload();
		    }

		    setArtwork(file) {
		      this.state.file = file;
		      this.state.artworkSkipped = false;
		      this._artworkProgressRunId = (this._artworkProgressRunId || 0) + 1;
		      if (this.el.fileName) this.el.fileName.textContent = file.name;
		      this.setStepPicked("artwork", String(file?.name || "").trim());

		      if (this.el.uploadUi) {
		        const totalMb = formatFileSizeMb(file?.size || 0);
		        if (this.el.fileList) this.el.fileList.hidden = true;
	        this.el.uploadUi.hidden = false;
	        if (this.el.uploadName) this.el.uploadName.textContent = String(file?.name || "").trim();
	        if (this.el.uploadSize) this.el.uploadSize.textContent = `${totalMb} MB`;
	        if (this.el.uploadStatus) this.el.uploadStatus.textContent = "Preparing…";
	        if (this.el.uploadPercent) this.el.uploadPercent.textContent = "0%";
	        if (this.el.uploadBytes) this.el.uploadBytes.textContent = totalMb !== "0.0" ? `0.0 MB of ${totalMb} MB` : "";
	        if (this.el.uploadBar) this.el.uploadBar.style.width = "0%";

	        const runId = this._artworkProgressRunId;
	        const durationMs = Math.max(900, Math.min(2200, parseFloat(totalMb || "0") * 180 + 900));
	        const start = performance.now();

	        const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);

	        const tick = (now) => {
	          if (runId !== this._artworkProgressRunId) return;
	          const t = Math.min(1, (now - start) / durationMs);
	          const eased = easeOutCubic(t);
	          const pct = Math.max(0, Math.min(100, Math.round(eased * 100)));

	          if (this.el.uploadPercent) this.el.uploadPercent.textContent = `${pct}%`;
	          if (this.el.uploadBar) this.el.uploadBar.style.width = `${pct}%`;

	          if (this.el.uploadBytes && totalMb !== "0.0") {
	            const loadedMb = (parseFloat(totalMb || "0") * eased).toFixed(1);
	            this.el.uploadBytes.textContent = `${loadedMb} MB of ${totalMb} MB`;
	          }

	          if (t < 1) {
	            requestAnimationFrame(tick);
	          } else if (this.el.uploadStatus) {
	            this.el.uploadStatus.textContent = "Ready";
	          }
	        };

	        requestAnimationFrame(tick);
	      } else if (this.el.fileList) {
	        this.el.fileList.hidden = false;
	      }

	      this.setComplete("artwork", true); // UI only (optional step)
	      this.updateCTA();
	      this.updatePayload();
	    }

	    /* ---------------- StickerIt selection flow ---------------- */
		    select(step, value, el) {
		      if (this.provider !== "stickerit") return;
		      if (!step) return;
		      const prevValue = this.state[step];

		      $$((this.root), `[data-step='${step}'] [data-si-select]`).forEach((b) => b.classList.remove("is-selected"));
		      el.classList.add("is-selected");

		      let normalizedValue = value;
		      if (step === "material") {
		        normalizedValue = this.resolveStickeritMaterialSku(value);
		        this.stickeritSelectedMaterial = this.stickeritMaterialsBySku[normalizedValue] || null;
		        if (!this.state.size) {
		          if (this.el.sizeErr) {
		            this.el.sizeErr.textContent = "Confirm your size first.";
		            this.el.sizeErr.hidden = false;
		          }
		          this.open("size");
		          // Revert UI selection
		          $$((this.root), `[data-step='${step}'] [data-si-select]`).forEach((b) => b.classList.remove("is-selected"));
			          if (prevValue) {
			            const prevBtn = Array.from(this.root.querySelectorAll(`[data-si-select][data-step="material"]`)).find(
			              (b) => String(b?.dataset?.value || "") === String(prevValue)
			            );
			            if (prevBtn) prevBtn.classList.add("is-selected");
			          }
			          this.stickeritSelectedMaterial = prevValue ? this.stickeritMaterialsBySku[String(prevValue)] || null : null;
			          return;
			        }
		        const msg = this.validateStickeritSize(this.state.size, normalizedValue);
		        if (msg) {
		          if (this.el.sizeErr) {
		            this.el.sizeErr.textContent = msg;
		            this.el.sizeErr.hidden = false;
		          }
		          this.open("size");
		          // Revert selection + state
		          $$((this.root), `[data-step='${step}'] [data-si-select]`).forEach((b) => b.classList.remove("is-selected"));
		          if (prevValue) {
		            const prevBtn = Array.from(this.root.querySelectorAll(`[data-si-select][data-step="material"]`)).find(
		              (b) => String(b?.dataset?.value || "") === String(prevValue)
		            );
		            if (prevBtn) prevBtn.classList.add("is-selected");
		          }
		          this.state[step] = prevValue || null;
		          this.stickeritSelectedMaterial = prevValue ? this.stickeritMaterialsBySku[String(prevValue)] || null : null;
		          this.setComplete(step, Boolean(prevValue));
		          this.updateCTA();
		          this.updatePayload();
		          return;
		        }
		        if (this.el.sizeErr) this.el.sizeErr.hidden = true;
			      }
			      this.state[step] = normalizedValue;
			      this.setComplete(step, true);
			      let pickedLabel = "";
			      if (step === "material") pickedLabel = String(this.stickeritSelectedMaterial?.name || "").trim();
			      if (!pickedLabel) {
			        const labelEl = el?.querySelector(".si-tilecard__label");
			        pickedLabel = String(labelEl?.textContent || "").trim();
			      }
			      if (!pickedLabel) pickedLabel = String(value || normalizedValue || "").trim();
			      this.setStepPicked(step, pickedLabel ? `${pickedLabel} selected` : "");

	      const idx = this.order.indexOf(step);
	      if (idx >= 0 && idx < this.order.length - 1) {
	        const next = this.order[idx + 1];
	        this.setEnabled(next, true);
	        this.close(step);
	        this.open(next);
	      }

      // StickerIt: refresh quotes whenever a selection changes (material/shape/format)
      this.updateCTA();
      this.updatePayload();
      this.updateStickeritQuotes().catch((e) => this.showError(e));
      this.maybeFetchShipping();
    }

	    confirmSize() {
	      if (this.provider !== "stickerit") return;

	      const w = parseFloat(this.el.sizeW?.value || "");
	      const h = parseFloat(this.el.sizeH?.value || "");
	      const unit = this.el.sizeUnit?.value || "cm";

	      const nextSize = { w, h, unit };
	      const msg = this.validateStickeritSize(nextSize, this.state.material);
	      if (msg) {
	        if (this.el.sizeErr) {
	          this.el.sizeErr.textContent = msg;
	          this.el.sizeErr.hidden = false;
	        }
	        return;
	      }
	      if (this.el.sizeErr) this.el.sizeErr.hidden = true;

			      this.state.size = nextSize;
			      this.setComplete("size", true);
			      const wLabel = String(this.el.sizeW?.value ?? w).trim();
			      const hLabel = String(this.el.sizeH?.value ?? h).trim();
			      const uLabel = String(unit || "").trim();
			      const dimLabel = wLabel && hLabel ? `${wLabel} × ${hLabel} ${uLabel}`.trim() : "";
			      this.setStepPicked("size", dimLabel ? `${dimLabel} selected` : "");
			      this.setEnabled("material", true);
			      this.close("size");
			      const autoSku = this.maybeAutoSelectStickeritSingleMaterial();
			      if (autoSku) {
			        this.setEnabled("shape", true);
			        this.open("shape");
		      } else {
		        this.open("material");
		      }

	      this.updateCTA();
	      this.updatePayload();
	      this.updateStickeritQuotes().catch((e) => this.showError(e));
      this.maybeFetchShipping();
    }

	    /* ---------------- Quantity (all providers) ---------------- */
		    selectQty(qty, el) {
		      if (!Number.isFinite(qty) || qty <= 0) return;
		      if (this.el.qtyErr) {
		        this.el.qtyErr.textContent = "";
		        this.el.qtyErr.hidden = true;
		      }

		      this.state.qty = qty;

	      this.qtyRows.forEach((r) => r.classList.remove("is-selected"));
		      if (el) el.classList.add("is-selected");

		      this.setComplete("qty", true);
		      this.setStepPicked("qty", `${this.formatQtyForHeader(qty)} pcs selected`);

	      if (this.provider === "opconnect") {
	        // qty FIRST -> enable options, then fetch options for qty
	        this.setEnabled("options", true);
	        this.close("qty");
	        this.open("options");
	        this.opconnectFetchOptionsForQty(qty).catch((e) => this.showOpconnectError(e));
	      } else {
	        // StickerIt + Probo: unlock shipping then artwork (artwork still optional)
	        this.setEnabled("shipping", true);
	        this.close("qty");
	        this.open("shipping");
	        this.maybeFetchShipping();
	        this.setEnabled("artwork", true);

        // StickerIt: ensure selected qty has a quote (covers fast-click before list finishes)
        if (this.provider === "stickerit" && !this.state.lastQuoteByQty[String(qty)]) {
          this.stickeritQuoteForQty(qty)
            .then((q) => {
              if (!q) return;
              this.state.lastQuoteByQty[String(qty)] = q;
              this.updateCTA();
              this.updatePayload();
            })
            .catch((e) => this.showError(e));
        }
      }

	      this.updateCTA();
	      this.updatePayload();
	    }

	    refreshQtyRows() {
	      this.qtyRows = $$((this.el.qtyList || this.root), "[data-si-qty]");
	    }

    /* ---------------- Shipping config (shared) ---------------- */
    shippingPrereqsMet() {
      if (!this.state.qty) return false;
      if (this.provider === "opconnect") {
        return this.steps.qty?.hasAttribute("data-complete") && this.steps.options?.hasAttribute("data-complete");
      }
      if (this.provider === "probo") {
        return this.steps.options?.hasAttribute("data-complete");
      }
      // stickerit
      return (
        this.steps.size?.hasAttribute("data-complete") &&
        this.steps.material?.hasAttribute("data-complete") &&
        this.steps.shape?.hasAttribute("data-complete") &&
        this.steps.format?.hasAttribute("data-complete") &&
        this.steps.qty?.hasAttribute("data-complete")
      );
    }

    clearShippingError() {
      if (this.el.shipErr) {
        this.el.shipErr.textContent = "";
        this.el.shipErr.hidden = true;
      }
    }

    showShippingError(err) {
      console.error(err);
      const msg = err?.message || String(err);
      if (this.el.shipErr) {
        this.el.shipErr.textContent = msg;
        this.el.shipErr.hidden = false;
      }
    }

	    renderShippingOptions() {
	      const mount = this.el.shipList;
	      if (!mount) return;

	      const opts = this.state.shipping.options || [];
	      if (this.state.shipping.loading) {
	        mount.innerHTML = `
	          <div class="si-shipskeleton">
	            <div class="si-shimmer si-shipskeleton__row"></div>
	            <div class="si-shimmer si-shipskeleton__row"></div>
	            <div class="si-shimmer si-shipskeleton__row"></div>
	            <div class="si-shipskeleton__msg">
	              <span class="si-spinner" aria-hidden="true"></span>
	              <span>Loading shipping options…</span>
	            </div>
	          </div>
	        `;
	        return;
	      }
	      if (!opts.length) {
	        if (this.provider === "opconnect" && this.state.qty && this.opconnectIsOptionsComplete()) {
	          mount.innerHTML = `<div class="si-muted">No shipping services were returned for this configuration. Standard shipping will be used.</div>`;
        } else {
          mount.innerHTML = `<div class="si-muted">Select configuration to load shipping.</div>`;
        }
        this.setComplete("shipping", false);
        return;
      }

      const selectedCode = this.state.shipping.selected?.code;
      mount.innerHTML = opts
        .map((o) => {
          const sel = selectedCode === o.code;
          const sym = currencySymbolFromCode(o.currency, this.currencySymbol);
          const raw = Number.isFinite(o.priceIncTax) ? o.priceIncTax : o.priceExTax;
          const shown = this.applyShippingMargin(raw);
          const priceLabel = Number.isFinite(shown) ? `${sym}${fmt2(shown)}` : "Calculated at checkout";
          const eta = o.eta ? `<span class="si-ship__eta" title="Estimated delivery time">Est. delivery: ${escapeHtml(o.eta)}</span>` : "";
          return `
            <button type="button" class="si-shiprow ${sel ? "is-selected" : ""}" data-si-ship="${escapeHtmlAttr(o.code)}">
              <span class="si-ship__name">${escapeHtml(o.name || o.code)}</span>
              ${eta}
              <span class="si-ship__price">${priceLabel}</span>
            </button>
          `;
        })
        .join("");
    }

	    selectShipping(code) {
	      const opts = this.state.shipping.options || [];
	      const pick = opts.find((o) => o.code === code) || opts.find((o) => String(o.code) === String(code));
	      if (!pick) return;
	      this.state.shipping.selected = pick;
	      this.setComplete("shipping", true);
	      const name = String(pick?.name || pick?.code || "").trim();
	      const eta = String(pick?.eta || "").trim();
	      const detail = eta ? `${name} (${eta})` : name;
	      this.setStepPicked("shipping", detail ? `${detail} selected` : "");
	      this.renderShippingOptions();
	      this.updateCTA();
	      this.updatePayload();

	      if (this.steps.artwork && !this.steps.artwork.hasAttribute("data-disabled")) {
	        this.close("shipping");
	        this.open("artwork");
	      }
	    }

    applyMargin(amount, pct, fixed) {
      const a = parseMoney(amount);
      if (!Number.isFinite(a)) return NaN;
      const p = parseNumber(pct, 0);
      const f = parseNumber(fixed, 0);
      return a + a * (p / 100) + f;
    }

    applyProductMargin(amount) {
      return this.applyMargin(amount, this.margins.productPct, this.margins.productFixed);
    }

    applyShippingMargin(amount) {
      return this.applyMargin(amount, this.margins.shippingPct, this.margins.shippingFixed);
    }

    async fetchShippingConfig(force = false) {
      if (!this.el.shipList) return;
      if (!this.shippingPrereqsMet()) return;
      if (this.state.shipping.loading && !force) return;

      this.state.shipping.loading = true;
      this.state.shipping.options = [];
      // Keep previous selection if possible (e.g. for op.connect where shipping is derived from pricing)
      const prevSelectedCode = this.state.shipping.selected?.code || null;
      this.state.shipping.selected = null;
      this.renderShippingOptions();
      this.clearShippingError();

      const params = new URLSearchParams({ countryCode: this.shipToCountry, qty: String(this.state.qty || "") });
      if (this.provider === "stickerit") {
        params.set("productSku", String(this.stickeritProductSku || this.providerCode || ""));
        if (this.state.material) params.set("materialSku", String(this.state.material));
        if (this.stickeritStoreHash) params.set("storeHash", this.stickeritStoreHash);
      } else if (this.provider === "opconnect") {
        // no-op: op.connect shipping is returned from the Pricing API (shippingCosts[])
      } else if (this.provider === "probo") {
        params.set("articleCode", String(this.providerCode || ""));
      }

      try {
        if (this.provider === "opconnect") {
          const qty = this.state.qty;
          if (!qty) throw new Error("Select a quantity first to load shipping.");
          if (!this.opconnectIsOptionsComplete()) throw new Error("Select required options to load shipping.");

          const cached = force ? null : this.state.opconnect.lastPricingByQty[String(qty)];
          const summary = cached || (await this.opconnectPricingForQty(qty));
          this.opconnectStorePricingSummary(qty, summary, { updateMaterial: true });

          const shippingCosts = Array.isArray(summary?.shippingCosts) ? summary.shippingCosts : [];
          this.state.shipping.options = shippingCosts
            .map((s, idx) => ({
              code: String(s.id || s.code || s.carrierCode || idx),
              name: String(s.label || s.name || s.id || `Option ${idx + 1}`),
              eta: "",
              priceIncTax: parseMoney(s?.cost?.amount),
              priceExTax: NaN,
              currency: s?.cost?.currency || summary?.currency || this.currencyCode || "EUR",
              carrierCode: s?.carrierCode || "",
            }))
            .filter((o) => o.code);

          // Some shops/countries return no shippingCosts at all; allow checkout anyway.
          if (!this.state.shipping.options.length) {
            this.state.shipping.options = [
              {
                code: "standard",
                name: "Standard shipping",
                eta: "",
                priceIncTax: NaN,
                priceExTax: NaN,
                currency: summary?.currency || this.currencyCode || "EUR",
                carrierCode: "",
              },
            ];
          }
        } else {
          const url = `${this.proxyBase}/stickers/shipping-config?${params.toString()}`;
          const r = await fetch(url, { headers: { Accept: "application/json" } });
          const json = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(json?.error || json?.message || `Shipping config failed (${r.status})`);

          const arr = Array.isArray(json)
            ? json
            : Array.isArray(json?.options)
              ? json.options
              : Array.isArray(json?.methods)
                ? json.methods
                : Array.isArray(json?.shippingOptions)
                  ? json.shippingOptions
                  : json && typeof json === "object"
                    ? [json]
                    : [];

          const isStickerit = this.provider === "stickerit";
          this.state.shipping.options = arr
            .map((m, idx) => {
              const code = String(m?.code || m?.id || m?.courier || m?.carrier || idx);
              const currency = m?.currency || m?.currencyCode || this.currencyCode || "EUR";

              let name = m?.name || m?.label || m?.service || m?.courier || `Option ${idx + 1}`;
              if (isStickerit) {
                const nameStr = String(name || "").trim();
                if (nameStr && (nameStr.includes("_") || nameStr === nameStr.toLowerCase())) {
                  name = humanizeShippingName(nameStr);
                }
              }

              const etaRaw =
                m?.eta ||
                m?.deliveryDays ||
                m?.delivery_days ||
                m?.estimated_delivery ||
                m?.deliveryWindow ||
                "";
              const eta = isStickerit ? formatEta(etaRaw) : String(etaRaw || "").trim();

              const priceIncRaw = m?.priceIncTax ?? m?.price_inc_tax ?? m?.priceIncVat ?? m?.price_inc_vat ?? m?.price;
              const priceExRaw = m?.priceExTax ?? m?.price_ex_tax ?? m?.priceExVat ?? m?.price_ex_vat;
              const priceIncTax = isStickerit ? normalizeStickeritShippingMoney(priceIncRaw) : parseMoney(priceIncRaw);
              const priceExTax = isStickerit ? normalizeStickeritShippingMoney(priceExRaw) : parseMoney(priceExRaw);

              return { code, name, eta, priceIncTax, priceExTax, currency };
            })
            .filter((o) => o.code);
        }

        // Keep previous selection if still available
        const stillThere = prevSelectedCode
          ? this.state.shipping.options.find((o) => String(o.code) === String(prevSelectedCode))
          : null;
        if (stillThere) this.state.shipping.selected = stillThere;

        // Auto-select single option
        if (!this.state.shipping.selected && this.state.shipping.options.length === 1) {
          this.state.shipping.selected = this.state.shipping.options[0];
        }

        this.setComplete("shipping", Boolean(this.state.shipping.selected));
      } catch (e) {
        if (this.provider === "opconnect") this.state.opconnect.priceLoading = false;
        this.showShippingError(e);
      } finally {
        this.state.shipping.loading = false;
        this.renderShippingOptions();
        this.updateCTA();
        this.updatePayload();
      }
    }

	    maybeFetchShipping() {
	      if (this.shippingPrereqsMet()) {
	        this.fetchShippingConfig().catch(() => {});
	      }
	    }

		    readOptionOverrides() {
		      const out = { material: {}, shape: {}, format: {} };
		      const el = this.el.optionOverrides;
		      if (!el) return out;
	      let parsed = null;
	      try {
	        parsed = JSON.parse(String(el.textContent || "").trim() || "[]");
	      } catch (_) {
	        return out;
	      }
	      if (!Array.isArray(parsed)) return out;
	      for (const raw of parsed) {
	        if (!raw || typeof raw !== "object") continue;
	        const step = String(raw.step || "").trim();
	        const value = String(raw.value || "").trim();
	        if (!step || !value) continue;
	        if (!out[step]) continue;
	        out[step][value] = {
	          step,
	          value,
	          title: String(raw.title || "").trim(),
	          description: String(raw.description || "").trim(),
	          badge: String(raw.badge || "").trim(),
	          iconUrl: normalizeUrlish(raw.icon_url || raw.iconUrl || ""),
	          hidden: Boolean(raw.hidden),
	        };
		      }
		      return out;
		    }

		    getStickeritVisibleMaterials() {
		      const mats = Array.isArray(this.stickeritMaterials) ? this.stickeritMaterials : [];
		      const overrides = this.optionOverrides?.material || {};
		      return mats.filter((m) => {
		        const sku = String(m?.sku || "").trim();
		        if (!sku) return false;
		        const ov = overrides[sku];
		        return !(ov && ov.hidden);
		      });
		    }

		    maybeAutoSelectStickeritSingleMaterial() {
		      if (this.provider !== "stickerit") return "";
		      const visible = this.getStickeritVisibleMaterials();
		      if (visible.length !== 1) return "";
		      const sku = String(visible[0]?.sku || "").trim();
		      if (!sku) return "";

		      this.state.material = sku;
		      this.stickeritSelectedMaterial = this.stickeritMaterialsBySku[sku] || visible[0] || null;
		      this.setComplete("material", true);

		      // Update selection styling if material tiles are rendered.
		      const btns = this.root.querySelectorAll(`[data-si-select][data-step="material"]`);
		      btns.forEach((b) => b.classList.toggle("is-selected", String(b?.dataset?.value || "") === sku));

		      return sku;
		    }

		    updateStickeritMaterialStepVisibility() {
		      if (this.provider !== "stickerit") return;
		      const stepEl = this.steps?.material;
		      if (!stepEl) return;

		      const visibleCount = this.getStickeritVisibleMaterials().length;
		      // If the product has exactly one selectable material, auto-select it and hide the step.
		      if (visibleCount === 1) {
		        this.maybeAutoSelectStickeritSingleMaterial();
		        stepEl.hidden = true;
		        return;
		      }

		      // 0 materials is an error state (keep visible so the user sees the message).
		      stepEl.hidden = false;
		    }

		    resolveStickeritMaterialSku(raw) {
		      const key = String(raw || "").trim();
		      if (!key) return "";
		      return STICKERIT_MATERIAL_SKU_ALIASES[key] || key;
	    }

	    stickeritDiscountPct() {
	      const pct = this.stickeritSelectedMaterial?.discountPercentage;
	      const n = parseNumber(pct, 0);
	      if (!Number.isFinite(n) || n <= 0) return 0;
	      return Math.min(99, Math.max(0, n));
	    }

	    applyStickeritMaterialDiscount(amount) {
	      const a = parseMoney(amount);
	      if (!Number.isFinite(a)) return NaN;
	      if (!this.stickeritApplyMaterialDiscount) return a;
	      const pct = this.stickeritDiscountPct();
	      if (!pct) return a;
	      return a * (1 - pct / 100);
	    }

	    async stickeritGetJson(path) {
	      if (!this.proxyBase) throw new Error("Missing data-proxy-base");
	      const safePath = path.startsWith("/") ? path : `/${path}`;
	      const url = `${this.proxyBase}/stickers${safePath}`;
	      const r = await fetch(url, { headers: { Accept: "application/json" } });
	      const json = await r.json().catch(() => ({}));
	      if (!r.ok) {
	        const msg = json?.error || json?.message || `StickerIt request failed (${r.status})`;
	        throw new Error(msg);
	      }
	      return json;
	    }

	    stickeritMediaUrlFromApiPath(apiPath) {
	      const raw = String(apiPath || "").trim();
	      if (!raw) return "";
	      // Accept full URLs
	      if (/^https?:\/\//i.test(raw)) return raw;
	      // Convert /v1/... -> /stickers/...
	      const p = raw.replace(/^\/v1/i, "");
	      if (!p.startsWith("/")) return "";
	      if (!this.proxyBase) return "";
	      return `${this.proxyBase}/stickers${p}`;
	    }

		    updateStickeritSizeUiConstraints() {
		      if (!this.stickeritProduct) return;
	      const minWmm = parseNumber(this.stickeritProduct?.minDimensions?.width, NaN);
	      const maxWmm = parseNumber(this.stickeritProduct?.maxDimensions?.width, NaN);
	      const minHmm = parseNumber(this.stickeritProduct?.minDimensions?.height, NaN);
	      const maxHmm = parseNumber(this.stickeritProduct?.maxDimensions?.height, NaN);

	      const unit = String(this.el.sizeUnit?.value || "cm").toLowerCase();
	      const toUnit = (mm) => {
	        if (!Number.isFinite(mm)) return null;
	        if (unit === "mm") return mm;
	        return mm / 10;
	      };

	      const minW = toUnit(minWmm);
	      const maxW = toUnit(maxWmm);
	      const minH = toUnit(minHmm);
	      const maxH = toUnit(maxHmm);

	      if (this.el.sizeW) {
	        if (minW != null) this.el.sizeW.min = String(minW);
	        if (maxW != null) this.el.sizeW.max = String(maxW);
	      }
	      if (this.el.sizeH) {
	        if (minH != null) this.el.sizeH.min = String(minH);
	        if (maxH != null) this.el.sizeH.max = String(maxH);
	      }

	      const fmtRange = (min, max) => {
	        if (min == null && max == null) return "";
	        const suffix = unit === "mm" ? "mm" : "cm";
	        const minPart = min == null ? "" : `Min ${min}${suffix}`;
	        const maxPart = max == null ? "" : `Max ${max}${suffix}`;
	        return [minPart, maxPart].filter(Boolean).join(", ");
	      };

	      const wLabel = fmtRange(minW, maxW);
	      const hLabel = fmtRange(minH, maxH);
	      if (this.el.sizeHelpW && wLabel) this.el.sizeHelpW.textContent = wLabel;
	      if (this.el.sizeHelpH && hLabel) this.el.sizeHelpH.textContent = hLabel;

	      // Pre-fill defaults if inputs are empty.
	      const defWmm = parseNumber(this.stickeritProduct?.defaultDimensions?.width, NaN);
	      const defHmm = parseNumber(this.stickeritProduct?.defaultDimensions?.height, NaN);
	      const defW = toUnit(defWmm);
	      const defH = toUnit(defHmm);
		      if (this.el.sizeW && !String(this.el.sizeW.value || "").trim() && defW != null) this.el.sizeW.value = String(defW);
		      if (this.el.sizeH && !String(this.el.sizeH.value || "").trim() && defH != null) this.el.sizeH.value = String(defH);
		    }

		    validateStickeritSize(size, materialSku = "") {
		      if (!this.stickeritProduct) return "";
		      if (!size || typeof size !== "object") return "Enter a valid size.";

		      const w = parseNumber(size.w, NaN);
		      const h = parseNumber(size.h, NaN);
		      const unit = String(size.unit || "cm").toLowerCase();
		      if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return "Enter valid width/height.";

		      const toMm = (v) => (unit === "cm" ? v * 10 : unit === "mm" ? v : v);
		      const wMm = toMm(w);
		      const hMm = toMm(h);

		      const minWmm = parseNumber(this.stickeritProduct?.minDimensions?.width, NaN);
		      const maxWmm = parseNumber(this.stickeritProduct?.maxDimensions?.width, NaN);
		      const minHmm = parseNumber(this.stickeritProduct?.minDimensions?.height, NaN);
		      const maxHmm = parseNumber(this.stickeritProduct?.maxDimensions?.height, NaN);

		      const fromMmToUnit = (mm) => (unit === "mm" ? mm : mm / 10);
		      const unitLabel = unit === "mm" ? "mm" : "cm";
		      const fmt = (n) => {
		        if (!Number.isFinite(n)) return "";
		        return unit === "mm" ? String(Math.round(n)) : String(Math.round(n * 10) / 10);
		      };

		      if (Number.isFinite(minWmm) && wMm < minWmm) return `Width must be at least ${fmt(fromMmToUnit(minWmm))}${unitLabel}.`;
		      if (Number.isFinite(maxWmm) && wMm > maxWmm) return `Width must be at most ${fmt(fromMmToUnit(maxWmm))}${unitLabel}.`;
		      if (Number.isFinite(minHmm) && hMm < minHmm) return `Height must be at least ${fmt(fromMmToUnit(minHmm))}${unitLabel}.`;
		      if (Number.isFinite(maxHmm) && hMm > maxHmm) return `Height must be at most ${fmt(fromMmToUnit(maxHmm))}${unitLabel}.`;

		      // Area constraints are in cm² in the API.
		      const areaCm2 = (wMm / 10) * (hMm / 10);
		      const productMinArea = parseNumber(this.stickeritProduct?.minOrderArea?.area, NaN);
		      const productMaxArea = parseNumber(this.stickeritProduct?.maxOrderArea?.area, NaN);
		      let minArea = productMinArea;
		      let maxArea = productMaxArea;

		      const matSku = this.resolveStickeritMaterialSku(materialSku);
		      const mat = matSku ? this.stickeritMaterialsBySku[matSku] : null;
		      const matMinArea = parseNumber(mat?.minOrderArea?.area, NaN);
		      const matMaxArea = parseNumber(mat?.maxOrderArea?.area, NaN);
		      if (Number.isFinite(matMinArea)) minArea = Number.isFinite(minArea) ? Math.max(minArea, matMinArea) : matMinArea;
		      if (Number.isFinite(matMaxArea)) maxArea = Number.isFinite(maxArea) ? Math.min(maxArea, matMaxArea) : matMaxArea;

		      if (Number.isFinite(minArea) && areaCm2 < minArea) return `Size area must be at least ${Math.round(minArea)} cm².`;
		      if (Number.isFinite(maxArea) && areaCm2 > maxArea) return `Size area must be at most ${Math.round(maxArea)} cm².`;

		      return "";
		    }

		    applyStickeritOptionOverridesToStaticTiles() {
		      for (const step of ["shape", "format"]) {
		        const map = this.optionOverrides?.[step] || {};
	        const btns = this.root.querySelectorAll(`[data-si-select][data-step="${step}"]`);
	        btns.forEach((btn) => {
	          const value = String(btn?.dataset?.value || "").trim();
	          if (!value) return;
	          const ov = map[value];
	          if (!ov) return;
	          if (ov.hidden) btn.hidden = true;
	          if (ov.title) {
	            const label = btn.querySelector(".si-tilecard__label");
	            if (label) label.textContent = ov.title;
	          }
	          if (ov.iconUrl) {
	            const icon = btn.querySelector(".si-tilecard__icon");
	            if (icon) {
	              icon.innerHTML = "";
	              const img = document.createElement("img");
	              img.alt = "";
	              img.loading = "lazy";
	              img.decoding = "async";
	              img.src = ov.iconUrl;
	              icon.appendChild(img);
	            }
	          }
	        });
	      }
		    }

			    async loadStickeritProductConfig() {
			      const productSku = String(this.stickeritProductSku || "").trim();
			      if (!productSku) throw new Error("Missing StickerIt productSku.");

		      const [productsJson, materialsJson, mediaJson] = await Promise.all([
		        this.stickeritGetJson("/products"),
		        this.stickeritGetJson("/materials"),
		        this.stickeritGetJson(`/products/${encodeURIComponent(productSku)}/media`),
		      ]);

	      const products = Array.isArray(productsJson?.data) ? productsJson.data : [];
	      const product = products.find((p) => String(p?.sku || "").trim() === productSku) || null;
	      if (!product) throw new Error(`StickerIt product not found: ${productSku}`);
	      this.stickeritProduct = product;

		      const allMaterials = Array.isArray(materialsJson?.data) ? materialsJson.data : [];
		      const bySku = {};
		      for (const m of allMaterials) {
		        const sku = String(m?.sku || "").trim();
		        if (sku) bySku[sku] = m;
		      }

		      this.stickeritMedia = Array.isArray(mediaJson?.data) ? mediaJson.data : [];

		      // For the PDP we only show materials that are explicitly attached to this product.
		      // We still fetch /materials to enrich product.materials with discount + min/max order area.
		      const productMats = Array.isArray(product?.materials) ? product.materials : [];
		      const order = [];
		      const baseBySku = {};

		      for (const pm of productMats) {
		        const sku = String(pm?.sku || "").trim();
		        if (!sku || baseBySku[sku]) continue;
		        baseBySku[sku] = pm;
		        order.push(sku);
		      }

		      const merged = order
		        .map((sku) => {
		          const pm = baseBySku[sku] || {};
		          const detail = bySku[sku] || null;
		          const discountPercentage = parseNumber(detail?.discountPercentage, 0);
		          return {
		            ...pm,
		            ...detail,
		            sku,
		            name: String(pm?.name || detail?.name || sku || "").trim(),
		            discountPercentage,
		            minOrderArea: detail?.minOrderArea || product?.minOrderArea || null,
		            maxOrderArea: detail?.maxOrderArea || product?.maxOrderArea || null,
		          };
		        })
		        .filter((m) => m?.sku);

		      this.stickeritMaterials = merged;
		      this.stickeritMaterialsBySku = {};
		      for (const m of merged) this.stickeritMaterialsBySku[String(m.sku)] = m;

			      this.hydrateStickeritGalleryFromMedia();
			      this.applyStickeritOptionOverridesToStaticTiles();
			      this.updateStickeritSizeUiConstraints();
			      this.renderStickeritMaterials();
			      this.updateStickeritMaterialStepVisibility();
			    }

		    hydrateStickeritGalleryFromMedia() {
		      // Only auto-inject StickerIt media when Shopify has no real gallery images.
		      const galleryEl = this.root.querySelector("[data-si-gallery]");
		      if (!galleryEl) return;
		      if (galleryEl.dataset.siGalleryStickerit === "1") return;

		      const hasRealImg = Boolean(galleryEl.querySelector("[data-si-gallery-panel] img"));
		      if (hasRealImg) return;

		      const main = galleryEl.querySelector(".si-gallery__main");
		      const track = galleryEl.querySelector("[data-si-gallery-track]");
		      if (!main || !track) return;

		      const media = Array.isArray(this.stickeritMedia) ? this.stickeritMedia : [];
		      const images = media
		        .map((m) => ({
		          name: String(m?.name || "").trim(),
		          url: this.stickeritMediaUrlFromApiPath(m?.path),
		        }))
		        .filter((m) => m.url && m.name && !m.name.toLowerCase().endsWith(".psd"))
		        .slice(0, 8);

		      if (!images.length) return;

		      // Replace placeholder-only gallery with StickerIt images.
		      main.innerHTML = "";
		      track.innerHTML = "";

		      images.forEach((img, idx) => {
		        const panel = document.createElement("div");
		        panel.className = `si-gallery__panel${idx === 0 ? " is-active" : ""}`;
		        panel.dataset.siGalleryPanel = "";
		        panel.dataset.siGalleryIndex = String(idx);
		        if (idx !== 0) panel.hidden = true;

		        const imageEl = document.createElement("img");
		        imageEl.className = "si-gallery__img";
		        imageEl.alt = "";
		        imageEl.loading = idx === 0 ? "eager" : "lazy";
		        imageEl.decoding = "async";
		        imageEl.src = img.url;
		        panel.appendChild(imageEl);
		        main.appendChild(panel);

		        const thumbBtn = document.createElement("button");
		        thumbBtn.type = "button";
		        thumbBtn.className = `si-gallery__thumb${idx === 0 ? " is-active" : ""}`;
		        thumbBtn.dataset.siGalleryThumb = "";
		        thumbBtn.dataset.siGalleryIndex = String(idx);
		        thumbBtn.setAttribute("aria-label", `View image ${idx + 1}`);

		        const thumbImg = document.createElement("img");
		        thumbImg.className = "si-gallery__thumbImg";
		        thumbImg.alt = "";
		        thumbImg.loading = "lazy";
		        thumbImg.decoding = "async";
		        thumbImg.src = img.url;
		        thumbBtn.appendChild(thumbImg);
		        track.appendChild(thumbBtn);
		      });

		      galleryEl.dataset.siGalleryStickerit = "1";
		    }

	    renderStickeritMaterials() {
	      const mount = this.el.materialTiles;
	      if (!mount) return;

	      const overrides = this.optionOverrides?.material || {};
	      const mats = Array.isArray(this.stickeritMaterials) ? this.stickeritMaterials : [];

	      // Filter hidden materials
	      const visible = mats.filter((m) => {
	        const sku = String(m?.sku || "").trim();
	        const ov = overrides[sku];
	        return !(ov && ov.hidden);
	      });

	      mount.innerHTML = "";
	      if (!visible.length) {
	        mount.innerHTML = `<div class="si-muted">No materials available.</div>`;
	        return;
	      }

	      for (const m of visible) {
	        const sku = String(m?.sku || "").trim();
	        const ov = overrides[sku] || null;
	        const title = (ov?.title || m?.name || sku || "").trim();
	        const description = (ov?.description || "").trim();
	        // NOTE: discountPercentage is used internally for pricing logic, but we do not surface it in the UI.
	        const badge = String(ov?.badge || "").trim();

	        const btn = document.createElement("button");
	        btn.type = "button";
	        btn.className = "si-material";
	        btn.dataset.siSelect = "";
	        btn.dataset.step = "material";
	        btn.dataset.value = sku;

	        const thumb = document.createElement("span");
	        thumb.className = "si-material__thumb";
	        // Keep existing CSS swatches for legacy ids where possible.
		        const swatchId =
		          sku === "holographic"
		            ? "vinyl-holographic"
		            : sku === "glitter"
		              ? "vinyl-glitter"
		              : sku === "mirror-silver"
		                ? "vinyl-mirror-silver"
		                : sku === "mirror-gold"
		                  ? "vinyl-mirror-gold"
		                  : sku;
		        thumb.dataset.mat = swatchId;

		        const iconUrl = ov?.iconUrl || "";
		        if (iconUrl) {
		          thumb.style.backgroundImage = `url("${iconUrl}")`;
		        }

	        const content = document.createElement("span");
	        content.className = "si-material__content";

	        const top = document.createElement("span");
	        top.className = "si-material__top";

	        const titleEl = document.createElement("span");
	        titleEl.className = "si-material__title";
	        titleEl.textContent = title || sku;
	        top.appendChild(titleEl);

	        if (badge) {
	          const badgeEl = document.createElement("span");
	          badgeEl.className = "si-badge";
	          badgeEl.textContent = badge;
	          top.appendChild(badgeEl);
	        }

	        content.appendChild(top);

	        if (description) {
	          const descEl = document.createElement("span");
	          descEl.className = "si-material__desc";
	          descEl.textContent = description;
	          content.appendChild(descEl);
	        }

	        btn.appendChild(thumb);
	        btn.appendChild(content);
	        mount.appendChild(btn);
	      }
	    }

		    /* ---------------- StickerIt API (matches provided /v1/quote spec) ---------------- */
		    async initStickerit() {
		      if (!this.proxyBase) throw new Error("Missing data-proxy-base");
		      if (!this.providerCode) {
		        // Fetch products to provide a helpful error message (also confirms proxy connectivity).
		        let productSkus = [];
		        try {
		          const products = await this.stickeritGetJson("/products");
		          const list = Array.isArray(products?.data) ? products.data : [];
		          productSkus = list
		            .map((p) => String(p?.sku || "").trim())
		            .filter(Boolean);
		        } catch (_) {}

		        const hint = productSkus.length
		          ? ` Available product SKUs: ${productSkus.slice(0, 20).join(", ")}${productSkus.length > 20 ? "…" : ""}`
		          : "";
		        throw new Error(
		          `Missing StickerIt productSku (provider code). Set the product metafield “Provider product code” (e.g. STICKER-CUSTOM-DIE) or set the section setting “Provider code”.${hint}`
		        );
		      }

		      // Treat providerCode as productSku (example: STICKER-CUSTOM-DIE)
		      this.stickeritProductSku = this.providerCode;
		      await this.loadStickeritProductConfig();
		    }

    stickeritCurrencyCode() {
      const c = String(this.currencyCode || "").toUpperCase();
      if (c === "EUR" || c === "GBP" || c === "USD") return c;

      // Fallback based on symbol (only if currencyCode not provided)
      const sym = String(this.currencySymbol || "");
      if (sym === "€") return "EUR";
      if (sym === "£") return "GBP";
      if (sym === "$") return "USD";
      return "EUR";
    }

	    currentStickeritQuoteParams(qty) {
	      if (!Number.isFinite(qty) || qty <= 0) return null;
	      if (!this.state.size || !this.state.material) return null;

	      const sku = this.resolveStickeritMaterialSku(this.state.material);
	      if (!sku) return null;

	      return {
	        productSku: String(this.stickeritProductSku || ""),
	        materialSku: sku,
        w: String(this.state.size.w),
        h: String(this.state.size.h),
        u: unitToApiUnit(this.state.size.unit),
        qty: String(qty),
        currencyCode: this.stickeritCurrencyCode(),
        shipToCountryCode: this.shipToCountry, // ISO2
      };
    }

    async stickeritQuoteForQty(qty) {
      if (this.provider !== "stickerit") return null;
      const paramsObj = this.currentStickeritQuoteParams(qty);
      if (!paramsObj) return null;

      const params = new URLSearchParams(paramsObj);
      const url = `${this.proxyBase}/stickers/quote?${params.toString()}`;

      const r = await fetch(url, { headers: { Accept: "application/json" } });
      const json = await r.json().catch(() => ({}));

      if (!r.ok) {
        const msg = json?.error || json?.message || `StickerIt quote failed (${r.status})`;
        throw new Error(msg);
      }

      return json;
    }

    async updateStickeritQuotes() {
      if (this.provider !== "stickerit") return;
      if (!this.state.size || !this.state.material) return;

      const runId = (this._quoteRunId = (this._quoteRunId || 0) + 1);

      const tasks = this.qtyRows.map(async (row) => {
        const qty = parseInt(row.dataset.siQty, 10);
        if (!Number.isFinite(qty) || qty <= 0) return;

        row.classList.add("is-loading");
        try {
          const q = await this.stickeritQuoteForQty(qty);
          if (runId !== this._quoteRunId) return;
          if (!q) return;

	          this.state.lastQuoteByQty[String(qty)] = q;

	          // Use priceIncTax (your API response field; “Prices include tax”)
	          const totalRaw = normalizeStickeritQuoteMoney(q?.priceIncTax ?? q?.priceExTax);
	          const vendorTotal = this.applyStickeritMaterialDiscount(totalRaw);
	          const shownTotal = this.applyProductMargin(vendorTotal);
	          const code = q?.currencyCode || this.stickeritCurrencyCode();
	          const sym = currencySymbolFromCode(code, this.currencySymbol);

          const priceEl = row.querySelector("[data-si-qtyprice]");
          if (priceEl) priceEl.textContent = Number.isFinite(shownTotal) ? `${sym}${fmt2(shownTotal)}` : "—";

          const unitEl = row.querySelector("[data-si-qtyunit]");
          if (unitEl) {
            unitEl.textContent = Number.isFinite(shownTotal) ? `${sym}${fmt2(shownTotal / qty)}/unit` : "—/unit";
          }
        } finally {
          row.classList.remove("is-loading");
        }
      });

      await Promise.allSettled(tasks);
      this.updateCTA();
      this.updatePayload();
    }

    /* ---------------- op.connect (OnlinePrinters) ---------------- */
    clearOpconnectError() {
      this.state.opconnect.lastError = null;
      if (this.el.opconnectErr) {
        this.el.opconnectErr.textContent = "";
        this.el.opconnectErr.hidden = true;
      }
    }

    showOpconnectError(err) {
      console.error(err);
      const msg = err?.message || String(err);
      this.state.opconnect.lastError = msg;
      if (this.el.opconnectErr) {
        this.el.opconnectErr.textContent = msg;
        this.el.opconnectErr.hidden = false;
      } else {
        this.showError(err);
      }
      this.updatePayload();
    }

    opconnectCountryIso3() {
      const c = (this.shipToCountry || "").toUpperCase();
      if (c.length === 3) return c;
      return ISO2_TO_ISO3[c] || c;
    }

    async opconnectGetJson(path, accept = "application/json") {
      if (!this.proxyBase) throw new Error("Missing data-proxy-base");
      const url = `${this.proxyBase}/opconnect${path.startsWith("/") ? path : `/${path}`}`;
      const r = await fetch(url, { headers: { Accept: accept } });

      const text = await r.text();
      let json = {};
      try {
        json = text ? JSON.parse(text) : {};
      } catch (_) {
        json = { raw: text };
      }

      if (!r.ok) {
        const detail = json?.detail || json?.message || json?.error || text || `HTTP ${r.status}`;
        throw new Error(`op.connect: ${detail}`);
      }
      return json;
    }

	    parseOpconnectSizeMap() {
	      const el = this.el.opconnectSizeMapEl;
	      if (!el) return null;

	      const raw = String(el.textContent || "").trim();
	      if (!raw) return null;

	      try {
	        let map = JSON.parse(raw);

	        // Allow metafield to be either a full map object or just the sizes object.
	        if (map && typeof map === "object" && !map.sizes) {
	          const hasMeta = "landingUrl" in map || "parentToken" in map || "delimiter" in map || "defaultSize" in map;
	          if (!hasMeta) map = { sizes: map };
	        }

	        // Normalize sizes into an object keyed by sizeKey/articleNumber
	        let sizes = map?.sizes ?? null;

	        if (Array.isArray(sizes)) {
          const obj = {};
          for (const it of sizes) {
            const key = String(it?.key || it?.articleNumber || "").trim().toUpperCase();
            if (!key) continue;
            obj[key] = it;
          }
          sizes = obj;
        }

        if (sizes && typeof sizes === "object") {
          const norm = {};
          for (const [k, v] of Object.entries(sizes)) {
            norm[String(k).trim().toUpperCase()] = v;
          }
          map.sizes = norm;
        }

	        return map;
	      } catch (e) {
	        throw new Error("op.connect: Invalid size map JSON.");
	      }
	    }

	    resolveOpconnectConfigFromQuery() {
	      const map = this.parseOpconnectSizeMap();
	      if (!map) {
	        const handle = inferProductHandleFromPath();
	        const hint = handle ? ` Expected page metafield custom.opconnect_size_map on /pages/${handle}.` : "";
	        throw new Error(`op.connect: Missing size map JSON.${hint}`);
	      }

	      const requested = String(getQueryParam("size") || "").trim().toUpperCase();
	      const sizes = map.sizes && typeof map.sizes === "object" ? map.sizes : {};
	      const fallbackKey = String(map.defaultSize || "").trim().toUpperCase();

	      if (!Object.keys(sizes).length) {
	        throw new Error("op.connect: Size map has no sizes (expected a top-level sizes object).");
	      }

	      const key = (requested && sizes[requested] ? requested : fallbackKey && sizes[fallbackKey] ? fallbackKey : requested) || "";
	      const entry = sizes[key];

	      if (!key || !entry) {
	        // Hard fail: we must know deepLinkBase to price
        throw new Error("Select a size first (missing/unknown ?size=).");
      }

      const deepLinkBase = normalizeUrlish(entry.deepLinkBase || entry.deepLink || entry.url || "");
      if (!deepLinkBase) throw new Error(`Size ${key}: missing deepLinkBase in size map.`);

      const normalizeParentTokenOptions = (raw) => {
        const out = [];
        const add = (token, label) => {
          const t = String(token || "").trim().toUpperCase();
          if (!t) return;
          out.push({ token: t, label: String(label || "").trim() });
        };

        if (Array.isArray(raw)) {
          for (const it of raw) {
            if (typeof it === "string") {
              add(it, "");
              continue;
            }
            if (!it || typeof it !== "object") continue;
            add(it.token ?? it.parentToken ?? it.value ?? it.code ?? "", it.label ?? it.name ?? it.title ?? "");
          }
        } else if (raw && typeof raw === "object") {
          for (const [k, v] of Object.entries(raw)) {
            if (!k) continue;
            if (typeof v === "string") add(k, v);
            else if (v && typeof v === "object") add(k, v.label ?? v.name ?? v.title ?? "");
            else add(k, "");
          }
        }

        const seen = new Set();
        return out.filter((o) => {
          const t = o?.token;
          if (!t || seen.has(t)) return false;
          seen.add(t);
          return true;
        });
      };

      let parentTokenOptions = normalizeParentTokenOptions(
        entry.parentTokenOptions ?? entry.parentTokens ?? map.parentTokenOptions ?? map.parentTokens ?? null
      );
      let parentToken = String(entry.parentToken || map.parentToken || "")
        .trim()
        .toUpperCase();

      if (parentToken && parentTokenOptions.length && !parentTokenOptions.some((o) => o.token === parentToken)) {
        parentTokenOptions = [{ token: parentToken, label: "" }, ...parentTokenOptions];
      }
      if (!parentToken) parentToken = parentTokenOptions[0]?.token || "";
      if (!parentToken) throw new Error("op.connect: Size map is missing parentToken.");
      const delimiter = String(entry.delimiter || map.delimiter || "...").trim() || "...";
      const handle = inferProductHandleFromPath();
      const fallbackLanding = handle ? `/pages/${handle}` : "";
      const landingUrl = String(map.landingUrl || this.opLandingUrl || fallbackLanding || "").trim();

	      const label = String(entry.label || key).trim();
	      const dims = String(entry.dimensions || "").trim();
		      const labelFull = dims ? `${label} (${dims})` : label;

		      const articleNumber = String(entry.articleNumber || key).trim();

		      const defaultQtyRaw = entry?.defaultQty ?? entry?.defaultQuantity ?? map?.defaultQty ?? map?.defaultQuantity ?? null;
		      const defaultQtyInt = parseInt(String(defaultQtyRaw ?? ""), 10);
		      const defaultQty = Number.isFinite(defaultQtyInt) && defaultQtyInt > 0 ? defaultQtyInt : null;

		      const entryCustom = entry?.customFormat && typeof entry.customFormat === "object" ? entry.customFormat : null;
		      const mapCustom = map?.customFormat && typeof map.customFormat === "object" ? map.customFormat : null;

	      const isCustomByFlag = Boolean(entryCustom || mapCustom);
	      const isCustomByDims = dims.toLowerCase() === "custom";
	      const labelLower = label.toLowerCase();
	      const isCustomByLabel =
	        labelLower.includes("vrije invoer") ||
	        labelLower.includes("vrije-invoer") ||
	        labelLower.includes("free format") ||
	        labelLower.includes("free-format") ||
	        labelLower.includes("freeformat");
	      const isCustomByUrl = deepLinkBase.toLowerCase().includes("vrije") || deepLinkBase.toLowerCase().includes("free-format");

	      let customFormat = null;
	      if (isCustomByFlag || isCustomByDims || isCustomByLabel || isCustomByUrl) {
	        const unit = String(entryCustom?.unit || mapCustom?.unit || "cm").trim() || "cm";
	        const step = parseNumber(entryCustom?.step ?? mapCustom?.step, unit === "mm" ? 1 : 0.1);

	        // Defaults based on OnlinePrinters "free format selection" pages (e.g. PALFF40).
	        const minWidth = parseNumber(entryCustom?.minWidth ?? mapCustom?.minWidth, 2);
	        const maxWidth = parseNumber(entryCustom?.maxWidth ?? mapCustom?.maxWidth, 120);
	        const minLength = parseNumber(entryCustom?.minLength ?? mapCustom?.minLength, 2);
	        const maxLength = parseNumber(entryCustom?.maxLength ?? mapCustom?.maxLength, 200);

	        const widthParam = String(entryCustom?.widthParam || mapCustom?.widthParam || `ws_areaproduct_width_${articleNumber}`).trim();
	        const lengthParam = String(entryCustom?.lengthParam || mapCustom?.lengthParam || `ws_areaproduct_length_${articleNumber}`).trim();

	        if (widthParam && lengthParam) {
	          customFormat = {
	            enabled: true,
	            unit,
	            step,
	            minWidth,
	            maxWidth,
	            minLength,
	            maxLength,
	            widthParam,
	            lengthParam,
	            widthRaw: null,
	            lengthRaw: null,
	          };
	        }
	      }

		      return {
		        sizeKey: key,
		        sizeLabel: labelFull,
		        articleNumber,
		        defaultQty,
        deepLinkBase,
        parentToken,
        parentTokenOptions,
        delimiter,
        landingUrl,
        customFormat,
      };
    }

	    updateOpconnectSizeUI() {
	      if (this.el.opconnectSizeText) {
	        this.el.opconnectSizeText.textContent = this.state.opconnect.sizeLabel || this.state.opconnect.sizeKey || "—";
	      }
      const url = this.state.opconnect.landingUrl || this.opLandingUrl;
      if (this.el.opconnectSizeChangeLink && url) {
        this.el.opconnectSizeChangeLink.setAttribute("href", url);
      }
	    }

		    opconnectCustomFormatConfig() {
		      const cf = this.state.opconnect.customFormat;
		      if (!cf || typeof cf !== "object") return null;
		      if (cf.enabled === false) return null;
		      if (!cf.widthParam || !cf.lengthParam) return null;
		      return cf;
		    }

		    opconnectEnsureCustomFormatDefaults() {
		      const cf = this.opconnectCustomFormatConfig();
		      if (!cf) return;

		      const pickDefault = (raw, fallback) => {
		        const s = String(raw ?? "").trim();
		        if (s) return s;
		        return String(fallback ?? "").trim();
		      };

		      const unit = String(cf.unit || "cm").trim() || "cm";
		      const defaultWidth = pickDefault(cf.defaultWidth, cf.minWidth);
		      const defaultLength = pickDefault(cf.defaultLength, cf.minLength);

		      if (!String(cf.widthRaw ?? "").trim()) cf.widthRaw = defaultWidth;
		      if (!String(cf.lengthRaw ?? "").trim()) cf.lengthRaw = defaultLength;

		      const status = this.opconnectCustomFormatStatus();
		      if (!status) return;

		      const selections = this.state.opconnect.selectionsByParam || {};
		      if (status.widthOk && status.widthNormalized) {
		        selections[cf.widthParam] = {
		          urlParameter: cf.widthParam,
		          value: status.widthNormalized,
		          optionName: `${status.widthNormalized} ${unit}`,
		          groupName: "Custom width",
		        };
		      }
		      if (status.heightOk && status.heightNormalized) {
		        selections[cf.lengthParam] = {
		          urlParameter: cf.lengthParam,
		          value: status.heightNormalized,
		          optionName: `${status.heightNormalized} ${unit}`,
		          groupName: "Custom height",
		        };
		      }
		    }

		    opconnectParseMeasure(raw) {
		      const s = String(raw ?? "").trim().replace(",", ".");
		      if (!s) return NaN;
		      const n = parseFloat(s);
	      return Number.isFinite(n) ? n : NaN;
	    }

	    opconnectValidateMeasure(raw, min, max) {
	      const s = String(raw ?? "").trim();
	      if (!s) return { status: "empty", value: NaN, normalized: "" };
	      const n = this.opconnectParseMeasure(s);
	      if (!Number.isFinite(n)) return { status: "invalid", value: NaN, normalized: "" };
	      if (Number.isFinite(min) && n < min) return { status: "range", value: n, normalized: String(n) };
	      if (Number.isFinite(max) && n > max) return { status: "range", value: n, normalized: String(n) };
	      return { status: "ok", value: n, normalized: String(n) };
	    }

	    opconnectCustomFormatStatus() {
	      const cf = this.opconnectCustomFormatConfig();
	      if (!cf) return null;

	      const selections = this.state.opconnect.selectionsByParam || {};
	      const widthRaw = String(cf.widthRaw ?? selections[cf.widthParam]?.value ?? "");
	      const lengthRaw = String(cf.lengthRaw ?? selections[cf.lengthParam]?.value ?? "");

	      const w = this.opconnectValidateMeasure(widthRaw, cf.minWidth, cf.maxWidth);
	      const h = this.opconnectValidateMeasure(lengthRaw, cf.minLength, cf.maxLength);

	      const unit = String(cf.unit || "cm").trim() || "cm";

	      const parts = [];
	      if (w.status === "invalid") parts.push("Width must be a number.");
	      if (w.status === "range" && widthRaw.trim() !== "")
	        parts.push(`Width must be between ${cf.minWidth} and ${cf.maxWidth} ${unit}.`);
	      if (h.status === "invalid") parts.push("Height must be a number.");
	      if (h.status === "range" && lengthRaw.trim() !== "")
	        parts.push(`Height must be between ${cf.minLength} and ${cf.maxLength} ${unit}.`);

	      return {
	        unit,
	        widthRaw,
	        heightRaw: lengthRaw,
	        widthOk: w.status === "ok",
	        heightOk: h.status === "ok",
	        widthNormalized: w.normalized,
	        heightNormalized: h.normalized,
	        complete: w.status === "ok" && h.status === "ok",
	        message: parts.join(" "),
	      };
	    }

	    handleOpconnectCustomFormatInput(inputEl) {
	      const cf = this.opconnectCustomFormatConfig();
	      if (!cf) return;

	      this.clearOpconnectError();
	      this.opconnectInvalidatePricing();

	      const isWidth = inputEl.matches("[data-opc-custom-width]");
	      const raw = String(inputEl.value ?? "");

	      if (isWidth) cf.widthRaw = raw;
	      else cf.lengthRaw = raw;

	      const status = this.opconnectCustomFormatStatus();
	      const selections = this.state.opconnect.selectionsByParam || {};

	      if (status) {
	        if (isWidth) {
	          if (status.widthOk && status.widthNormalized) {
	            selections[cf.widthParam] = {
	              urlParameter: cf.widthParam,
	              value: status.widthNormalized,
	              optionName: `${status.widthNormalized} ${status.unit}`,
	              groupName: "Custom width",
	            };
	          } else {
	            delete selections[cf.widthParam];
	          }
	        } else {
	          if (status.heightOk && status.heightNormalized) {
	            selections[cf.lengthParam] = {
	              urlParameter: cf.lengthParam,
	              value: status.heightNormalized,
	              optionName: `${status.heightNormalized} ${status.unit}`,
	              groupName: "Custom height",
	            };
	          } else {
	            delete selections[cf.lengthParam];
	          }
	        }

	        const group = inputEl.closest("[data-opc-custom]");
	        if (group) {
	          const pickedEl = group.querySelector(".si-opc-group__picked");
	          if (pickedEl) {
	            pickedEl.textContent = status.complete
	              ? `Selected: ${status.widthNormalized} × ${status.heightNormalized} ${status.unit}`
	              : "Required";
	          }

	          const errEl = group.querySelector("[data-opc-custom-error]");
	          if (errEl) {
	            if (status.message) {
	              errEl.textContent = status.message;
	              errEl.hidden = false;
	            } else {
	              errEl.textContent = "";
	              errEl.hidden = true;
	            }
	          }
	        }
	      }
	    }

	    opconnectSetparentValue(qty) {
	      const a = String(this.state.opconnect.articleNumber || "").trim();
      const token = String(this.state.opconnect.parentToken || "").trim();
      const delimiter = String(this.state.opconnect.delimiter || "...").trim() || "...";
      if (!a) throw new Error("op.connect: Missing articleNumber (size not resolved).");
      if (!qty) throw new Error("op.connect: Missing qty for depvar_index_setparent.");
      if (!token) throw new Error("op.connect: Missing parentToken for depvar_index_setparent.");

      // Pattern: <ARTICLE><ARTICLE.TOKEN...QTY>
      return `<${a}><${a}.${token}${delimiter}${qty}>`;
    }

    opconnectBuildDeepLink(qty) {
      const base = this.state.opconnect.deepLinkBase;
      if (!base) throw new Error("op.connect: Missing deepLinkBase for selected size.");

      let u;
      try {
        u = new URL(base);
      } catch (_) {
        throw new Error("op.connect: deepLinkBase must be a full URL (https://...).");
      }

      // REQUIRED: depvar_index_setparent (drives quantity + base variant)
      u.searchParams.set("depvar_index_setparent", this.opconnectSetparentValue(qty));

      // Apply chosen options from article_options response
      for (const sel of Object.values(this.state.opconnect.selectionsByParam)) {
        if (!sel?.urlParameter) continue;
        u.searchParams.set(sel.urlParameter, sel.value);
      }

      // IMPORTANT: do NOT add &quantity=... (working deep links don’t include it)
      return u.toString();
    }

	    opconnectPruneSelectionsToCurrentVariations() {
	      const vars = this.state.opconnect.variations || [];
	      const selections = this.state.opconnect.selectionsByParam || {};

	      const validParams = new Set();
	      const cf = this.opconnectCustomFormatConfig();
	      if (cf) {
	        validParams.add(cf.widthParam);
	        validParams.add(cf.lengthParam);
	      }

	      for (const v of vars) {
	        const opts = Array.isArray(v?.options) ? v.options : [];
	        if (!opts.length) continue;

        const param = opts[0]?.urlParameter;
        if (!param) continue;

        validParams.add(param);

        const sel = selections[param];
        if (sel && !opts.some((o) => o?.value === sel.value)) {
          delete selections[param];
        }
      }

      for (const p of Object.keys(selections)) {
        if (!validParams.has(p)) delete selections[p];
      }
    }

	    opconnectIsOptionsComplete() {
	      const vars = this.state.opconnect.variations || [];
	      const selections = this.state.opconnect.selectionsByParam || {};

	      const cfStatus = this.opconnectCustomFormatStatus();
	      if (cfStatus && !cfStatus.complete) return false;
	      if (!vars.length) return true;

	      for (const v of vars) {
	        const opts = Array.isArray(v?.options) ? v.options : [];
        if (!opts.length) continue;

        const param = opts[0]?.urlParameter;
        if (!param) continue;

        const sel = selections[param];
        if (!sel) return false;
        if (!opts.some((o) => o?.value === sel.value)) return false;
      }
      return true;
    }

	    renderOpconnectOptions() {
	      const mount = this.el.opconnectMount;
	      if (!mount) return;

	      const vars = this.state.opconnect.variations || [];
	      const cfStatus = this.opconnectCustomFormatStatus();
	      const cf = this.opconnectCustomFormatConfig();

	      if (!vars.length && !cf) {
	        mount.innerHTML = `<div class="si-muted">No configurable options returned for this article.</div>`;
	        return;
		      }

			      const selections = this.state.opconnect.selectionsByParam;

			      const parentTokenOptions = Array.isArray(this.state.opconnect.parentTokenOptions)
			        ? this.state.opconnect.parentTokenOptions
			        : [];
			      const showParentTokenOptions = parentTokenOptions.length > 1;
			      const parentTokenHtml = showParentTokenOptions
			        ? (() => {
			            const current = String(this.state.opconnect.parentToken || "")
			              .trim()
			              .toUpperCase();
			            const pickedLabel = parentTokenOptions.find((o) => o?.token === current)?.label || current;
			            const label = "Material";
			            const picked = pickedLabel ? `Selected: ${pickedLabel}` : "Required";

			            if (parentTokenOptions.length > 7) {
			              const optionsHtml =
			                `<option value="">Choose…</option>` +
			                parentTokenOptions
			                  .map((o) => {
			                    const token = String(o?.token || "").trim();
			                    if (!token) return "";
			                    const name = String(o?.label || o?.token || "").trim();
			                    const selected = token === current ? ` selected` : "";
			                    return `<option value="${escapeHtmlAttr(token)}"${selected}>${escapeHtml(name || token)}</option>`;
			                  })
			                  .join("");

			              return `
			                <div class="si-opc-group si-opc-group--material" data-opc-parent-token-group>
			                  <div class="si-opc-group__head">
			                    <div class="si-opc-group__label">${escapeHtml(label)}</div>
			                    <div class="si-opc-group__picked">${escapeHtml(picked)}</div>
			                  </div>
			                  <select class="si-opc-select" data-opc-parent-token-select>
			                    ${optionsHtml}
			                  </select>
			                </div>
			              `;
			            }

			            const buttons = parentTokenOptions
			              .map((o) => {
			                const token = String(o?.token || "").trim();
			                if (!token) return "";
			                const name = String(o?.label || o?.token || "").trim();
			                const isSel = token === current;
			                return `
			                  <button
			                    type="button"
			                    class="si-opc-choice ${isSel ? "is-selected" : ""}"
			                    data-opc-parent-token="${escapeHtmlAttr(token)}"
			                  >
			                    <span class="si-opc-choice__name">${escapeHtml(name || token)}</span>
			                    <span class="si-opc-choice__delta"></span>
			                  </button>
			                `;
			              })
			              .join("");

			            return `
			              <div class="si-opc-group si-opc-group--material" data-opc-parent-token-group>
			                <div class="si-opc-group__head">
			                  <div class="si-opc-group__label">${escapeHtml(label)}</div>
			                  <div class="si-opc-group__picked">${escapeHtml(picked)}</div>
			                </div>
			                <div class="si-opc-choices">${buttons}</div>
			              </div>
			            `;
			          })()
			        : "";

			      const normalizeText = (value) =>
			        String(value || "")
			          .trim()
		          .toLowerCase()
		          .normalize("NFD")
		          .replace(/[\u0300-\u036f]/g, "");

		      const includesAny = (text, needles) => {
		        const hay = normalizeText(text);
		        if (!hay) return false;
		        return needles.some((n) => hay.includes(n));
		      };

		      const scoreMaterialVar = (v) => {
		        const name = normalizeText(v?.name);
		        const opts = Array.isArray(v?.options) ? v.options : [];
		        const optText = opts.map((o) => normalizeText(o?.name || o?.optionName || "")).join(" ");

		        if (!opts.length) return 0;

		        let score = 0;

		        // Strong signals in group label.
		        if (includesAny(name, ["materiaal", "material", "materiau", "materia"])) score += 10;

		        // Common "material-ish" labels in EU locales.
		        if (includesAny(name, ["papier", "paper", "vinyl", "folie", "film", "substrat", "substrate", "stafix"])) score += 6;

		        // Strong signals in option names.
		        if (/(?:\b\d+\s*(?:g\/m2|g\/m²|gsm)\b)|(?:µm)|(?:\bum\b)|(?:\bmicron\b)/i.test(optText)) score += 5;
		        if (includesAny(optText, ["stafix", "yupotako", "vinyl", "papier", "paper", "folie", "film", "pvc", "poly", "transparent", "white", "clear"]))
		          score += 3;

		        // De-prioritize common non-material option groups.
		        if (
		          includesAny(name, [
		            "productietijd",
		            "production",
		            "delivery",
		            "shipping",
		            "gegevenscontrole",
		            "datacheck",
		            "data check",
		            "corner",
		            "rounding",
		            "kleur",
		            "color",
		            "colour",
		            "finish",
		            "lamination",
		            "coating",
		          ])
		        ) {
		          score -= 8;
		        }

		        return score;
		      };

		      const bestMaterial = vars
		        .map((v) => ({ v, score: scoreMaterialVar(v) }))
		        .sort((a, b) => b.score - a.score)[0];

		      const materialVar = bestMaterial && bestMaterial.score >= 7 ? bestMaterial.v : null;
		      const displayVars = materialVar ? vars.filter((v) => v !== materialVar) : vars;

		      const materialHtml = materialVar
		        ? (() => {
		            const opts = Array.isArray(materialVar?.options) ? materialVar.options : [];
		            if (!opts.length) return "";

		            const param = opts[0]?.urlParameter;
		            if (!param) return "";

		            const picked = selections[param]?.optionName || "";
		            const label = materialVar?.name || "Material";

		            const optionsHtml =
		              `<option value="">Choose…</option>` +
		              opts
		                .map((o) => {
		                  const selected = selections[param]?.value === o.value ? ` selected` : "";
		                  return `<option value="${escapeHtmlAttr(o.value)}" data-opc-base-label="${escapeHtmlAttr(o.name)}" data-opc-param="${escapeHtmlAttr(
		                    param
		                  )}" data-opc-value="${escapeHtmlAttr(o.value)}"${selected}>${escapeHtml(o.name)}</option>`;
		                })
		                .join("");

			            return `
			              <div class="si-opc-group si-opc-group--material" data-opc-group="${escapeHtmlAttr(param)}">
			                <div class="si-opc-group__head">
			                  <div class="si-opc-group__label">${escapeHtml(label)}</div>
			                  <div class="si-opc-group__picked">${picked ? `Selected: ${escapeHtml(picked)}` : "Required"}</div>
			                </div>
			                ${opts.length > 1
			                  ? `<select class="si-opc-select" data-opc-select-field data-opc-param="${escapeHtmlAttr(
			                      param
			                    )}" data-opc-groupname="${escapeHtmlAttr(label)}">${optionsHtml}</select>`
			                  : `<div class="si-muted">${escapeHtml(picked || opts[0]?.name || "")}</div>`}
			              </div>
			            `;
				          })()
				        : (() => {
					            if (showParentTokenOptions) return "";
					            const fixed = String(this.state.opconnect.materialText || "").trim();
					            if (!fixed) return "";
					            return `
					              <div class="si-opc-group si-opc-group--material si-opc-group--material-fixed" data-opc-material-fixed>
					                <div class="si-opc-group__head">
				                  <div class="si-opc-group__label">Material</div>
				                  <div class="si-opc-group__picked">Included</div>
					                </div>
			                <div class="si-muted">${escapeHtml(fixed)}</div>
			              </div>
			            `;
			          })();

		      const customHtml = cf
		        ? (() => {
		            const unit = cfStatus?.unit || cf.unit || "cm";
		            const picked = cfStatus?.complete
	              ? `Selected: ${cfStatus.widthNormalized} × ${cfStatus.heightNormalized} ${unit}`
	              : "Required";

	            const widthVal = cfStatus ? cfStatus.widthRaw : "";
	            const heightVal = cfStatus ? cfStatus.heightRaw : "";

	            const err = cfStatus?.message || "";
	            const errAttr = err ? "" : " hidden";

	            const step = Number.isFinite(cf.step) ? cf.step : unit === "mm" ? 1 : 0.1;

	            return `
	              <div class="si-opc-group si-opc-group--custom" data-opc-custom>
	                <div class="si-opc-group__head">
	                  <div class="si-opc-group__label">Custom size</div>
	                  <div class="si-opc-group__picked">${escapeHtml(picked)}</div>
	                </div>
	                <div class="si-opc-custom-grid">
	                  <label class="si-field">
	                    <span class="si-label">Width (${escapeHtml(unit)})</span>
	                    <input
	                      class="si-input"
	                      type="number"
	                      inputmode="decimal"
	                      min="${escapeHtmlAttr(String(cf.minWidth))}"
	                      max="${escapeHtmlAttr(String(cf.maxWidth))}"
	                      step="${escapeHtmlAttr(String(step))}"
	                      value="${escapeHtmlAttr(String(widthVal || ""))}"
	                      data-opc-custom-width
	                    />
	                    <span class="si-help">Min ${escapeHtml(String(cf.minWidth))} – Max ${escapeHtml(String(cf.maxWidth))} ${escapeHtml(
	              unit
	            )}</span>
	                  </label>
	                  <label class="si-field">
	                    <span class="si-label">Height (${escapeHtml(unit)})</span>
	                    <input
	                      class="si-input"
	                      type="number"
	                      inputmode="decimal"
	                      min="${escapeHtmlAttr(String(cf.minLength))}"
	                      max="${escapeHtmlAttr(String(cf.maxLength))}"
	                      step="${escapeHtmlAttr(String(step))}"
	                      value="${escapeHtmlAttr(String(heightVal || ""))}"
	                      data-opc-custom-length
	                    />
	                    <span class="si-help">Min ${escapeHtml(String(cf.minLength))} – Max ${escapeHtml(String(cf.maxLength))} ${escapeHtml(
	              unit
	            )}</span>
	                  </label>
	                </div>
	                <p class="si-error" data-opc-custom-error${errAttr}>${escapeHtml(err)}</p>
	              </div>
	            `;
	          })()
	        : "";

		      const groupsHtml = displayVars
		        .map((v, idx) => {
		          const opts = v.options || [];
	          if (!opts.length) return "";

	          const param = opts[0].urlParameter;
	          const picked = selections[param]?.optionName || "";

          if (opts.length > 7) {
	            const optionsHtml =
	              `<option value="">Choose…</option>` +
	              opts
	                .map((o) => {
	                  const selected = selections[param]?.value === o.value ? ` selected` : "";
	                  return `<option value="${escapeHtmlAttr(o.value)}" data-opc-base-label="${escapeHtmlAttr(o.name)}" data-opc-param="${escapeHtmlAttr(
	                    param
	                  )}" data-opc-value="${escapeHtmlAttr(o.value)}"${selected}>${escapeHtml(o.name)}</option>`;
	                })
	                .join("");

            return `
              <div class="si-opc-group" data-opc-group="${escapeHtmlAttr(param)}">
                <div class="si-opc-group__head">
                  <div class="si-opc-group__label">${escapeHtml(v.name || `Option ${idx + 1}`)}</div>
                  <div class="si-opc-group__picked">${picked ? `Selected: ${escapeHtml(picked)}` : "Required"}</div>
                </div>
                <select class="si-opc-select" data-opc-select-field data-opc-param="${escapeHtmlAttr(param)}" data-opc-groupname="${escapeHtmlAttr(
              v.name || ""
            )}">
                  ${optionsHtml}
                </select>
              </div>
            `;
          }

		          const buttons = opts
		            .map((o) => {
		              const isSel = selections[param]?.value === o.value;
		              const deltaPlaceholder = isSel ? "" : "…";
		              return `
		                <button
		                  type="button"
	                  class="si-opc-choice ${isSel ? "is-selected" : ""}"
	                  data-opc-select
	                  data-opc-param="${escapeHtmlAttr(o.urlParameter)}"
	                  data-opc-value="${escapeHtmlAttr(o.value)}"
	                  data-opc-label="${escapeHtmlAttr(o.name)}"
	                  data-opc-groupname="${escapeHtmlAttr(v.name || "")}"
	                >
	                  <span class="si-opc-choice__name">${escapeHtml(o.name)}</span>
	                  <span class="si-opc-choice__delta" data-opc-delta data-opc-param="${escapeHtmlAttr(o.urlParameter)}" data-opc-value="${escapeHtmlAttr(
	                o.value
	              )}">${escapeHtml(deltaPlaceholder)}</span>
	                </button>
	              `;
	            })
	            .join("");

          return `
            <div class="si-opc-group" data-opc-group="${escapeHtmlAttr(param)}">
              <div class="si-opc-group__head">
                <div class="si-opc-group__label">${escapeHtml(v.name || `Option ${idx + 1}`)}</div>
                <div class="si-opc-group__picked">${picked ? `Selected: ${escapeHtml(picked)}` : "Required"}</div>
              </div>
              <div class="si-opc-choices">${buttons}</div>
            </div>
          `;
        })
	        .join("");

			      mount.innerHTML = `<div class="si-opc-groups">${customHtml}${parentTokenHtml}${materialHtml}${groupsHtml}</div>`;
			    }

	    updateOpconnectOptionsCompletion() {
	      const wasComplete = this.steps.options?.hasAttribute("data-complete");
	      const ok = this.opconnectIsOptionsComplete();
	      this.setComplete("options", ok);
	      this.setStepPicked("options", ok ? "All options selected" : "");

	      // enable artwork step once required stuff done (still optional)
	      const qtyOk = this.steps.qty?.hasAttribute("data-complete");
	      if (!ok || !qtyOk) this.state.opconnect.priceLoading = false;
	      if (qtyOk) this.setEnabled("artwork", true);
	      this.setEnabled("shipping", ok && qtyOk);
		      if (ok && qtyOk && !wasComplete && !this._opcInitialLoad) {
		        this.close("options");
		        this.open("shipping");
		      }

      this.updateCTA();
      this.updatePayload();

      // Once options are complete, price can be fetched
	      if (ok && qtyOk) {
	        // For op.connect, available shipping methods come from the Pricing API response.
	        // Avoid double-calling pricing: fetch shipping (which caches pricing) then update the qty grid.
	        this.fetchShippingConfig().catch(() => {});
	        this.updateOpconnectQuotes().catch(() => {});
	        this.updateOpconnectOptionPriceDeltas().catch(() => {});
	      }
	    }

    selectOpconnectOption(btn) {
      this.clearOpconnectError();

      const param = btn.dataset.opcParam;
      const value = btn.dataset.opcValue;
      const label = btn.dataset.opcLabel;
      const groupName = btn.dataset.opcGroupname || "";

      if (!param || !value) return;

      this.opconnectInvalidatePricing();

      this.state.opconnect.selectionsByParam[param] = {
        urlParameter: param,
        value,
        optionName: label || value,
        groupName,
      };

      const group = btn.closest("[data-opc-group]");
      if (group) $$((group), "[data-opc-select]").forEach((b) => b.classList.remove("is-selected"));
      btn.classList.add("is-selected");

      const pickedEl = group?.querySelector(".si-opc-group__picked");
      if (pickedEl) pickedEl.textContent = `Selected: ${label || value}`;

      this.updateOpconnectOptionsCompletion();
    }

	    selectOpconnectSelect(selectEl) {
	      this.clearOpconnectError();

	      const param = selectEl.dataset.opcParam;
      const groupName = selectEl.dataset.opcGroupname || "";
      const value = selectEl.value;

      if (!param) return;

      this.opconnectInvalidatePricing();

      if (!value) {
        delete this.state.opconnect.selectionsByParam[param];
        this.updateOpconnectOptionsCompletion();
        return;
      }

      const optionName = selectEl.options[selectEl.selectedIndex]?.textContent || value;

      this.state.opconnect.selectionsByParam[param] = {
        urlParameter: param,
        value,
        optionName,
        groupName,
      };

      const group = selectEl.closest("[data-opc-group]");
      const pickedEl = group?.querySelector(".si-opc-group__picked");
      if (pickedEl) pickedEl.textContent = `Selected: ${optionName}`;

	      this.updateOpconnectOptionsCompletion();
	    }

	    selectOpconnectParentToken(tokenRaw) {
	      if (this.provider !== "opconnect") return;
	      const next = String(tokenRaw || "")
	        .trim()
	        .toUpperCase();
	      if (!next) return;

	      const current = String(this.state.opconnect.parentToken || "")
	        .trim()
	        .toUpperCase();
	      if (next === current) return;

	      const opts = Array.isArray(this.state.opconnect.parentTokenOptions) ? this.state.opconnect.parentTokenOptions : [];
	      if (opts.length && !opts.some((o) => o?.token === next)) return;

	      this.clearOpconnectError();

	      this.state.opconnect.parentToken = next;
	      this.state.opconnect.materialText = "";
	      this.opconnectInvalidatePricing();

	      // Shipping depends on pricing response (shippingCosts), so invalidate it too.
	      this.state.shipping.selected = null;
	      this.state.shipping.options = [];
	      this.setComplete("shipping", false);

	      this.renderOpconnectOptions();
	      this.updateOpconnectOptionsCompletion();
	    }

		    async initOpconnect() {
		      if (!this.el.opconnectMount) throw new Error("op.connect: Missing [data-opconnect-mount] container.");
		      if (this.el.opconnectErr) this.el.opconnectErr.hidden = true;
		      this._opcInitialLoad = true;

	      // Resolve size -> articleNumber + deepLinkBase (+ parentToken)
	      const cfg = this.resolveOpconnectConfigFromQuery();
	      this.state.opconnect.sizeKey = cfg.sizeKey;
	      this.state.opconnect.sizeLabel = cfg.sizeLabel;
		      this.state.opconnect.articleNumber = cfg.articleNumber;
		      this.state.opconnect.deepLinkBase = cfg.deepLinkBase;
			      this.state.opconnect.parentToken = cfg.parentToken;
			      this.state.opconnect.parentTokenOptions = Array.isArray(cfg.parentTokenOptions) ? cfg.parentTokenOptions : [];
			      this.state.opconnect.delimiter = cfg.delimiter;
			      this.state.opconnect.landingUrl = cfg.landingUrl;
			      this.state.opconnect.customFormat = cfg.customFormat || null;
			      this.state.opconnect.defaultQty = cfg.defaultQty || null;
		      this.opconnectEnsureCustomFormatDefaults();

		      this.updateOpconnectSizeUI();

		      const parseQty = (raw) => {
		        const n = parseInt(String(raw ?? ""), 10);
		        return Number.isFinite(n) && n > 0 ? n : 0;
		      };

		      const available = this.qtyRows.map((r) => parseQty(r?.dataset?.siQty)).filter((n) => Number.isFinite(n) && n > 0);
		      if (!available.length) throw new Error("op.connect: No quantity buttons found.");

		      const requestedQty = parseQty(getQueryParam("qty"));
		      const defaultQty = parseQty(cfg.defaultQty);

		      // Prefer URL ?qty, then size-map defaultQty.
		      // Note: For op.connect we may not have the right quantity buttons yet (tier_pricing can expand them),
		      // so we allow selecting a qty even if it isn't in the initial theme-provided list.
		      const initialQty = requestedQty || defaultQty || available[0];

		      // Select + mark complete
			      this.state.qty = initialQty;
			      this.qtyRows.forEach((r) => r.classList.remove("is-selected"));
			      const match = this.qtyRows.find((r) => parseQty(r?.dataset?.siQty) === initialQty) || null;
			      if (match) match.classList.add("is-selected");
			      this.opconnectInvalidatePricing();
			      this.setComplete("qty", true);
			      this.setStepPicked("qty", `${this.formatQtyForHeader(initialQty)} pcs selected`);

		      // Enable options (qty-first flow)
		      this.setEnabled("options", true);
		      if (this.steps.options) this.steps.options.open = true;

		      await this.opconnectFetchOptionsForQty(initialQty);

	      this.updateCTA();
	      this.updatePayload();
	    }

	    async opconnectFetchOptionsForQty(qty) {
	      if (!qty) return;

	      this.clearOpconnectError();
	      this.opconnectInvalidatePricing();
	      this.updatePriceDisplay();
	      if (this.el.opconnectMount) {
	        this.el.opconnectMount.innerHTML = `
	          <div class="si-loadingcard">
	            <div class="si-loadingcard__row">
	              <div class="si-shimmer si-loadingcard__circle"></div>
	              <div class="si-loadingcard__lines">
	                <div class="si-shimmer si-loadingcard__line"></div>
	                <div class="si-shimmer si-loadingcard__line si-loadingcard__line--sm"></div>
	              </div>
	            </div>
	            <div class="si-loadingcard__msg">
	              <span class="si-spinner" aria-hidden="true"></span>
	              <span>Loading configuration options…</span>
	            </div>
	          </div>
	        `;
	      }

	      const params = new URLSearchParams({
	        articleNumber: String(this.state.opconnect.articleNumber),
	        quantity: String(qty),
	      });

      try {
        const json = await this.opconnectGetJson(`/article_options?${params.toString()}`, "application/json");
        this.state.opconnect.language = json.language || null;
        this.state.opconnect.variations = Array.isArray(json.variations) ? json.variations : [];
        this.state.opconnect.lastOptionsQty = qty;

	        // Double-confirm selections against API response
	        this.opconnectPruneSelectionsToCurrentVariations();

	        // Auto-select defaults (OnlinePrinters PDP opens with defaults selected)
	        for (const v of this.state.opconnect.variations) {
	          const opts = Array.isArray(v?.options) ? v.options : [];
	          if (!opts.length) continue;

	          const p = opts[0]?.urlParameter;
	          if (!p) continue;

	          if (!this.state.opconnect.selectionsByParam[p]) {
	            const pick = opts[0];
	            this.state.opconnect.selectionsByParam[p] = {
	              urlParameter: p,
	              value: pick?.value,
	              optionName: pick?.name,
	              groupName: v.name || "",
	            };
	          }
	        }

		        this.renderOpconnectOptions();
		        this.updateOpconnectOptionsCompletion();
		        if (this._opcInitialLoad) this.close("options");
	      } catch (e) {
	        this.state.opconnect.priceLoading = false;
	        this.showOpconnectError(e);
        if (this.el.opconnectMount) this.el.opconnectMount.innerHTML = `<div class="si-errorbox">Failed to load options.</div>`;
        this.updateCTA();
        this.updatePayload();
      }
    }

	    opconnectExtractPricingSummary(resp) {
	      const totalObj = resp?.total || {};
	      const total = totalObj?.total || totalObj?.gross || null;

	      const totalAmount = parseMoney(total?.amount ?? total?.value ?? resp?.totalAmount ?? resp?.total?.amount);
	      const currency = total?.currency || totalObj?.currency || resp?.currency || "EUR";

	      const netAmount = parseMoney(totalObj?.net?.amount);
	      const vatAmount = parseMoney(totalObj?.vat?.amount);
      const vatRate = totalObj?.vatRate ?? null;

      const firstArticle = Array.isArray(resp?.articles) ? resp.articles[0] : null;
      const depVarIndex = String(firstArticle?.product?.sku || "").trim();
      const materialText = (() => {
        const descriptions = Array.isArray(firstArticle?.product?.descriptions) ? firstArticle.product.descriptions : [];
        if (!descriptions.length) return "";

        const normalize = (v) =>
          String(v || "")
            .trim()
            .toLowerCase()
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "");

        const prefixes = ["materiaal:", "material:", "materiau:", "materia:"];
        const raw = descriptions.find((d) => {
          const t = normalize(d);
          return prefixes.some((p) => t.startsWith(p));
        });
        if (!raw) return "";

        const s = String(raw || "").trim();
        const idx = s.indexOf(":");
        return idx >= 0 ? s.slice(idx + 1).trim() : s;
      })();

	      const shippingCosts = Array.isArray(resp?.shippingCosts) ? resp.shippingCosts : [];
	      const additionalInformation = Array.isArray(resp?.additionalInformation) ? resp.additionalInformation : [];
	      const weightEntry = additionalInformation.find((i) => String(i?.key || "").trim().toLowerCase() === "weight");
	      const weightGrams = parseMoney(weightEntry?.value);

	      const articles = Array.isArray(resp?.articles) ? resp.articles : [];
	      const articleTotals = articles
	        .map((a) => {
	          const sku = String(a?.product?.sku || "").trim();
	          if (!sku) return null;
	          const descriptions = Array.isArray(a?.product?.descriptions) ? a.product.descriptions : [];
	          const t = a?.total || {};
	          return {
	            sku,
	            descriptions,
	            netAmount: parseMoney(t?.net?.amount),
	            vatAmount: parseMoney(t?.vat?.amount),
	            grossAmount: parseMoney(t?.total?.amount ?? t?.gross?.amount),
	            vatRate: t?.vatRate ?? null,
	          };
	        })
	        .filter(Boolean);

	      return { totalAmount, currency, netAmount, vatAmount, vatRate, shippingCosts, depVarIndex, materialText, weightGrams, articleTotals };
	    }

	    opconnectBaseArticleTotals(summary) {
	      const sku = String(summary?.depVarIndex || "").trim();
	      const totals = Array.isArray(summary?.articleTotals) ? summary.articleTotals : [];
	      if (!sku || !totals.length) return null;
	      return totals.find((a) => String(a?.sku || "").trim() === sku) || null;
	    }

	    opconnectBaseGrossAmount(summary) {
	      const base = this.opconnectBaseArticleTotals(summary);
	      const gross = parseMoney(base?.grossAmount);
	      if (Number.isFinite(gross)) return gross;

	      const net = parseMoney(base?.netAmount);
	      const rate = Number(summary?.vatRate);
	      const hasVat = Number.isFinite(rate) && rate > 0;
	      if (Number.isFinite(net) && hasVat) return net * (1 + rate / 100);
	      return NaN;
	    }

		    opconnectMaybeUpdateMaterialFromPricingSummary(summary) {
		      const next = String(summary?.materialText || "").trim();
		      if (!next) return;
		      const current = String(this.state.opconnect.materialText || "").trim();
		      if (next === current) return;
		      this.state.opconnect.materialText = next;

		      const mount = this.el.opconnectMount;
		      if (!mount) return;

		      const fixedTextEl = mount.querySelector("[data-opc-material-fixed] .si-muted");
		      if (fixedTextEl) {
		        fixedTextEl.textContent = next;
		        return;
		      }

		      const parentTokenOptions = Array.isArray(this.state.opconnect.parentTokenOptions)
		        ? this.state.opconnect.parentTokenOptions
		        : [];
		      if (parentTokenOptions.length > 1) return;
		      if (mount.querySelector(".si-opc-group--material")) return;

		      const groups = mount.querySelector(".si-opc-groups");
		      if (!groups) return;

		      const group = document.createElement("div");
		      group.className = "si-opc-group si-opc-group--material si-opc-group--material-fixed";
		      group.setAttribute("data-opc-material-fixed", "");
		      group.innerHTML = `
		        <div class="si-opc-group__head">
		          <div class="si-opc-group__label">Material</div>
		          <div class="si-opc-group__picked">Included</div>
		        </div>
		        <div class="si-muted"></div>
		      `;
		      const textEl = group.querySelector(".si-muted");
		      if (textEl) textEl.textContent = next;

		      const customGroup = groups.querySelector(".si-opc-group--custom");
		      if (customGroup && customGroup.parentNode === groups) {
		        if (customGroup.nextSibling) groups.insertBefore(group, customGroup.nextSibling);
		        else groups.appendChild(group);
		        return;
		      }

		      if (groups.firstChild) groups.insertBefore(group, groups.firstChild);
		      else groups.appendChild(group);
		    }

	    opconnectApplyQtySkeleton(limit = 8) {
	      if (this.provider !== "opconnect") return;
	      if (!this.el.qtyGrid) return;

	      this.refreshQtyRows();
	      const rows = Array.isArray(this.qtyRows) ? this.qtyRows : [];

	      const selectedQty = parseInt(String(this.state.qty ?? ""), 10);
	      rows.forEach((row, idx) => {
	        const priceEl = row.querySelector("[data-si-qtyprice]");
	        const priceText = String(priceEl?.textContent || "").trim();
	        const isPlaceholder = !priceText || priceText === "—";

	        const qty = parseInt(String(row?.dataset?.siQty || ""), 10);
	        const isSelected =
	          row.classList.contains("is-selected") || (Number.isFinite(qty) && Number.isFinite(selectedQty) && qty === selectedQty);

	        const shouldSkeleton = isPlaceholder && (isSelected || idx < limit);
	        row.classList.toggle("is-skeleton", shouldSkeleton);
	      });
	    }

	    opconnectInvalidatePricing() {
	      this.state.opconnect.lastPricingByQty = {};
	      this.state.opconnect.priceLoading = true;

	      // Clear qty tile prices to avoid showing stale values for a new configuration.
	      this.refreshQtyRows();
	      this.qtyRows.forEach((row) => {
	        const priceEl = row.querySelector("[data-si-qtyprice]");
	        if (priceEl) priceEl.textContent = "—";
	      });
	      this.opconnectApplyQtySkeleton();
	    }

    opconnectStorePricingSummary(qty, summary, { updateMaterial = false } = {}) {
      const qtyNum = parseInt(String(qty ?? ""), 10);
      if (!Number.isFinite(qtyNum) || qtyNum <= 0) return;
      this.state.opconnect.lastPricingByQty[String(qtyNum)] = summary;
      if (updateMaterial) this.opconnectMaybeUpdateMaterialFromPricingSummary(summary);

      const selectedQty = parseInt(String(this.state.qty ?? ""), 10);
      if (
        Number.isFinite(selectedQty) &&
        selectedQty > 0 &&
        selectedQty === qtyNum &&
        summary &&
        Number.isFinite(summary.totalAmount)
      ) {
        this.state.opconnect.priceLoading = false;
      }
    }

    async opconnectPricingForDeepLink(deepLink) {
      const country = this.opconnectCountryIso3();
      const params = new URLSearchParams({
        country: String(country),
	        articleDeepLink: String(deepLink),
	      });
	      const resp = await this.opconnectGetJson(`/pricing?${params.toString()}`, "application/json");
	      return this.opconnectExtractPricingSummary(resp);
	    }

			    async opconnectPricingForDeepLinkCached(deepLink) {
			      const country = this.opconnectCountryIso3();
			      const key = `${country}::${deepLink}`;
			      if (!this._opcPricingByDeepLink) this._opcPricingByDeepLink = new Map();
			      if (!this._opcPricingInflightByDeepLink) this._opcPricingInflightByDeepLink = new Map();
	
			      const now = Date.now();
			      const TTL_MS = 30 * 1000;
			      const MAX_ENTRIES = 200;
	
			      const cached = this._opcPricingByDeepLink.get(key);
			      if (cached && cached.summary && cached.expiresAt && now < cached.expiresAt) return cached.summary;
			      if (cached) this._opcPricingByDeepLink.delete(key);
	
			      const inflight = this._opcPricingInflightByDeepLink.get(key);
			      if (inflight) return inflight;
	
			      const task = (async () => {
			        const summary = await this.opconnectPricingForDeepLink(deepLink);
			        this._opcPricingByDeepLink.set(key, { summary, expiresAt: Date.now() + TTL_MS });
			        while (this._opcPricingByDeepLink.size > MAX_ENTRIES) {
			          const oldest = this._opcPricingByDeepLink.keys().next().value;
			          if (oldest === undefined) break;
			          this._opcPricingByDeepLink.delete(oldest);
			        }
			        return summary;
			      })();
	
			      this._opcPricingInflightByDeepLink.set(key, task);
			      try {
			        return await task;
			      } finally {
			        this._opcPricingInflightByDeepLink.delete(key);
			      }
			    }

	    opconnectShopUrl() {
	      const base = String(this.state.opconnect.deepLinkBase || "").trim();
	      if (!base) return "";
	      try {
	        return new URL(base).origin;
	      } catch (_) {
	        return "";
	      }
	    }

	    opconnectFormatQty(qty) {
	      const n = Number(qty);
	      if (!Number.isFinite(n)) return String(qty ?? "");
	      const lang = String(this.state.opconnect.language || "").trim();
	      try {
	        return new Intl.NumberFormat(lang || undefined).format(n);
	      } catch (_) {
	        return String(n);
	      }
	    }

		    opconnectRenderQtyFromTierPricing({ priceByQty, scale, currencySymbol }) {
		      const grid = this.el.qtyGrid;
		      if (!grid || !(priceByQty instanceof Map) || !priceByQty.size) return;

		      const selectedSummary = this.state.opconnect.lastPricingByQty[String(this.state.qty)];
		      const vatRate = Number(selectedSummary?.vatRate);
		      const hasVat = Number.isFinite(vatRate) && vatRate > 0;

		      const selectedQty = Number(this.state.qty);
		      const tiers = Array.from(priceByQty.keys())
		        .map((q) => Number(q))
		        .filter((q) => Number.isFinite(q) && q > 0)
		        .sort((a, b) => a - b);

	      const sym = currencySymbol || this.currencySymbol || "€";
	      const s = Number.isFinite(scale) && scale > 0 ? scale : 1;

		      grid.innerHTML = tiers
		        .map((q, idx) => {
		          const rawTier = priceByQty.get(q);
		          const total = Number.isFinite(rawTier) ? rawTier * s : NaN;
		          const grossShown = Number.isFinite(total) ? this.applyProductMargin(total) : NaN;
		          const netShown = hasVat && Number.isFinite(grossShown) ? grossShown / (1 + vatRate / 100) : grossShown;
		          const priceLabel = Number.isFinite(netShown) ? `${sym}${fmt2(netShown)}` : "—";
		          const isSelected = Number.isFinite(selectedQty) && q === selectedQty;
		          const selected = isSelected ? " is-selected" : "";
		          const skeleton = priceLabel === "—" && (isSelected || idx < 8);
		          const skeletonClass = skeleton ? " is-skeleton" : "";
		          const qtyLabel = escapeHtml(this.opconnectFormatQty(q));
		          return `
				            <button type="button" class="si-qtyrow${selected}${skeletonClass}" data-si-qty="${escapeHtmlAttr(String(q))}">
				              <span class="si-qtyrow__qty">${qtyLabel}</span>
			              <span class="si-qtyrow__unit">pcs</span>
			              <span class="si-qtyrow__total" data-si-qtyprice>${escapeHtml(priceLabel)}</span>
			            </button>
			          `;
		        })
		        .join("");

	      this.refreshQtyRows();
	    }

	    async opconnectTierPricing(depVarIndex) {
	      const dep = String(depVarIndex || "").trim();
	      if (!dep) throw new Error("op.connect: Missing depVarIndex for tier pricing.");

	      const shopUrl = this.opconnectShopUrl();
	      if (!shopUrl) throw new Error("op.connect: Missing shopUrl for tier pricing.");

	      const params = new URLSearchParams({ depVarIndex: dep, shopUrl });
	      const json = await this.opconnectGetJson(`/tier_pricing?${params.toString()}`, "application/ld+json");
	      const tiers = Array.isArray(json?.priceTiers) ? json.priceTiers : [];

	      return tiers
	        .map((t) => ({
	          depVarIndex: String(t?.depVarIndex || "").trim(),
	          qty: parseInt(String(t?.quantity ?? ""), 10),
	          price: parseMoney(t?.price),
	        }))
	        .filter((t) => Number.isFinite(t.qty) && t.qty > 0 && Number.isFinite(t.price));
	    }

				    async opconnectPricingForQty(qty) {
				      const deepLink = this.opconnectBuildDeepLink(qty);

				      try {
				        return await this.opconnectPricingForDeepLinkCached(deepLink);
				      } catch (e) {
				        const msg = e?.message || String(e);
				        if (/\bSyntax error\b/i.test(msg)) {
				          let setParent = "";
			          try {
		            setParent = this.opconnectSetparentValue(qty);
		          } catch (_) {}
		          const extra = setParent
		            ? ` This can mean your size map parentToken/delimiter is wrong, or that the selected quantity isn’t offered for this product (depvar_index_setparent=${setParent}).`
		            : " This can mean your size map parentToken/delimiter is wrong, or that the selected quantity isn’t offered for this product (depvar_index_setparent).";
		          throw new Error(`op.connect: Syntax error.${extra}`);
		        }
		        throw e;
		      }
		    }

    async updateOpconnectSelectedQtyPrice(qty) {
      if (this.provider !== "opconnect") return;
      if (!qty) return;
      if (!this.opconnectIsOptionsComplete()) return;

      try {
        const summary = await this.opconnectPricingForQty(qty);
        this.opconnectStorePricingSummary(qty, summary, { updateMaterial: true });
        this.updateCTA();
        this.updatePayload();
      } catch (e) {
        this.state.opconnect.priceLoading = false;
        this.showOpconnectError(e);
      }
    }

		    async updateOpconnectQuotes() {
		      if (this.provider !== "opconnect") return;
		      if (!this.opconnectIsOptionsComplete()) return;
		      if (!this.state.qty) return;

		      const runId = (this._opcQuoteRunId = (this._opcQuoteRunId || 0) + 1);
		      const selectedQty = this.state.qty;

		      // Ensure we have at least the selected qty price (also returns depVarIndex for tier pricing).
		      let baseSummary = this.state.opconnect.lastPricingByQty[String(selectedQty)];
		      if (!baseSummary || !Number.isFinite(baseSummary.totalAmount)) {
		        this.state.opconnect.priceLoading = true;
		        this.updatePriceDisplay();
		        try {
		          baseSummary = await this.opconnectPricingForQty(selectedQty);
		          this.opconnectStorePricingSummary(selectedQty, baseSummary, { updateMaterial: true });
		          if (runId !== this._opcQuoteRunId) return;
		          this.updateCTA();
		          this.updatePayload();
		        } catch (e) {
		          if (runId !== this._opcQuoteRunId) return;
		          this.state.opconnect.priceLoading = false;
		          const msg = e?.message || String(e);
		          if (/\bSyntax error\b/i.test(msg)) {
		            // Some OP products don’t offer common quantities like 50 (e.g. they start at 100).
		            // Try nearby qty buttons to find the first valid one, then rebuild the qty grid from tier pricing.
		            const btnQtys = this.qtyRows
		              .map((r) => parseInt(String(r?.dataset?.siQty || ""), 10))
		              .filter((q) => Number.isFinite(q) && q > 0);

		            const unique = Array.from(new Set(btnQtys));
		            const higher = unique.filter((q) => q > selectedQty).sort((a, b) => a - b);
		            const lower = unique.filter((q) => q < selectedQty).sort((a, b) => b - a);
		            const candidates = [...higher, ...lower];

		            for (const q of candidates) {
		              if (runId !== this._opcQuoteRunId) return;
		              try {
		                const summary = await this.opconnectPricingForQty(q);
		                if (runId !== this._opcQuoteRunId) return;

		                // Switch qty and let the normal flow (options + quotes) re-run.
		                const row = this.qtyRows.find((r) => parseInt(String(r?.dataset?.siQty || ""), 10) === q);
		                this.selectQty(q, row);
		                if (this.el.qtyErr) {
		                  this.el.qtyErr.textContent = `Quantity ${selectedQty} isn’t available for this configuration. Switched to ${q}.`;
		                  this.el.qtyErr.hidden = false;
		                }
		                return;
		              } catch (_) {
		                // keep trying
		              }
		            }
		          }

		          this.showOpconnectError(e);
		          return;
		        }
		      }

      if (runId !== this._opcQuoteRunId) return;
      this.state.opconnect.priceLoading = false;
      this.opconnectMaybeUpdateMaterialFromPricingSummary(baseSummary);

      const canUseTierPricing = !this.opconnectCustomFormatConfig();

		      // Try tier pricing first (fast): one request for all quantity breaks.
		      let tierApplied = false;
		      if (canUseTierPricing) {
		        this.qtyRows.forEach((r) => r.classList.add("is-loading"));

		        try {
		          const depVarIndex = String(baseSummary?.depVarIndex || "").trim();
		          if (depVarIndex) {
		            if (!this._opcTierPricingByDepVarIndex) this._opcTierPricingByDepVarIndex = new Map();
		            const cacheKey = `${this.opconnectShopUrl()}::${depVarIndex}`;
		            let tiers = this._opcTierPricingByDepVarIndex.get(cacheKey);
		            if (!tiers) {
		              tiers = await this.opconnectTierPricing(depVarIndex);
		              this._opcTierPricingByDepVarIndex.set(cacheKey, tiers);
		            }

		            if (runId !== this._opcQuoteRunId) return;

		            if (Array.isArray(tiers) && tiers.length) {
		              const priceByQty = new Map(tiers.map((t) => [t.qty, t.price]));

			              let baseTierPrice = priceByQty.get(selectedQty);
			              if (!Number.isFinite(baseTierPrice)) {
			                // Pick the closest tier to calibrate (should be the selected qty in most cases).
			                let best = null;
			                for (const [q, p] of priceByQty.entries()) {
			                  if (!Number.isFinite(p)) continue;
			                  const d = Math.abs(q - selectedQty);
			                  if (!best || d < best.d) best = { d, p };
			                }
			                baseTierPrice = best?.p;
			              }

			              // Tier prices are for the *base* article (depVarIndex). Calibrate against the base-article gross,
			              // not the full configured total (which can include extra-option articles).
			              const baseGross = this.opconnectBaseGrossAmount(baseSummary);
			              const grossForScale = Number.isFinite(baseGross) ? baseGross : baseSummary.totalAmount;
			              const scale =
			                Number.isFinite(baseTierPrice) && baseTierPrice > 0 && Number.isFinite(grossForScale)
			                  ? grossForScale / baseTierPrice
			                  : 1;

		              const sym = currencySymbolFromCode(baseSummary.currency, this.currencySymbol);
		              this.opconnectRenderQtyFromTierPricing({ priceByQty, scale, currencySymbol: sym });

		              tierApplied = true;
		            }
		          }
		        } catch (_) {
		          // Ignore and fall back to per-qty pricing.
		        } finally {
		          if (runId !== this._opcQuoteRunId) return;
		          this.qtyRows.forEach((r) => r.classList.remove("is-loading"));
		        }
		      }

			      if (tierApplied) {
			        this.updateCTA();
			        this.updatePayload();
			        this.opconnectFinalizeInitialLoad();
			        return;
			      }

		      if (!canUseTierPricing) {
		        // Custom-format (area) products: tier_pricing returns unusable prices, but it does return the
		        // available quantity breakpoints. Use it to expand the qty grid, then price each qty via /pricing.
		        try {
		          const depVarIndex = String(baseSummary?.depVarIndex || "").trim();
		          if (depVarIndex) {
		            if (!this._opcTierPricingByDepVarIndex) this._opcTierPricingByDepVarIndex = new Map();
		            const cacheKey = `${this.opconnectShopUrl()}::${depVarIndex}`;
		            let tiers = this._opcTierPricingByDepVarIndex.get(cacheKey);
		            if (!tiers) {
		              tiers = await this.opconnectTierPricing(depVarIndex);
		              this._opcTierPricingByDepVarIndex.set(cacheKey, tiers);
		            }

		            if (runId !== this._opcQuoteRunId) return;

		            if (Array.isArray(tiers) && tiers.length) {
		              const tierQtys = Array.from(new Set(tiers.map((t) => t.qty)))
		                .filter((q) => Number.isFinite(q) && q > 0)
		                .sort((a, b) => a - b);

		              const selectedQtyNum = parseInt(String(selectedQty ?? ""), 10);
		              if (Number.isFinite(selectedQtyNum) && selectedQtyNum > 0 && !tierQtys.includes(selectedQtyNum)) {
		                tierQtys.push(selectedQtyNum);
		                tierQtys.sort((a, b) => a - b);
		              }

		              const currentQtys = this.qtyRows
		                .map((r) => parseInt(String(r?.dataset?.siQty || ""), 10))
		                .filter((q) => Number.isFinite(q) && q > 0)
		                .sort((a, b) => a - b);

		              const same =
		                currentQtys.length === tierQtys.length && currentQtys.every((q, i) => q === tierQtys[i]);

		              if (!same) {
		                const placeholder = new Map(tierQtys.map((q) => [q, NaN]));
		                const sym = currencySymbolFromCode(baseSummary.currency, this.currencySymbol);
		                this.opconnectRenderQtyFromTierPricing({ priceByQty: placeholder, scale: 1, currencySymbol: sym });
		              }
		            }
		          }
		        } catch (_) {
		          // Ignore and fall back to the theme-provided quantity list.
		        }
		      }

		      // Fallback: call pricing per-qty (slower).
		      const tasks = this.qtyRows.map(async (row) => {
		        const qty = parseInt(row.dataset.siQty, 10);
		        if (!Number.isFinite(qty)) return;

		        row.classList.add("is-loading");
		        row.disabled = false;
		        row.removeAttribute("aria-disabled");
		        try {
		          const summary = await this.opconnectPricingForQty(qty);
		          if (runId !== this._opcQuoteRunId) return;

		          this.state.opconnect.lastPricingByQty[String(qty)] = summary;

				          const sym = currencySymbolFromCode(summary.currency, this.currencySymbol);
				          const priceEl = row.querySelector("[data-si-qtyprice]");
				          const baseGross = this.opconnectBaseGrossAmount(summary);
				          const grossInput = Number.isFinite(baseGross) ? baseGross : summary.totalAmount;
				          if (priceEl && Number.isFinite(grossInput)) {
				            const grossShown = this.applyProductMargin(grossInput);
				            const rate = Number(summary.vatRate);
				            const netShown =
				              Number.isFinite(grossShown) && Number.isFinite(rate) && rate > 0
				                ? grossShown / (1 + rate / 100)
				                : grossShown;
				            const hasNet = Number.isFinite(netShown);
				            priceEl.textContent = hasNet ? `${sym}${fmt2(netShown)}` : "—";
				            if (hasNet) row.classList.remove("is-skeleton");
			          }
			        } catch (e) {
			          if (runId !== this._opcQuoteRunId) return;
			          const msg = e?.message || String(e);
			          if (/\bSyntax error\b/i.test(msg) && qty !== selectedQty) {
			            const priceEl = row.querySelector("[data-si-qtyprice]");
			            if (priceEl) priceEl.textContent = "—";
			            row.classList.remove("is-skeleton");
			            row.disabled = true;
			            row.setAttribute("aria-disabled", "true");
			          } else {
			            this.showOpconnectError(e);
			          }
		        } finally {
		          row.classList.remove("is-loading");
		        }
		      });

		      await Promise.allSettled(tasks);
		      this.updateCTA();
		      this.updatePayload();
		      this.opconnectFinalizeInitialLoad();
		    }

	    async updateOpconnectOptionPriceDeltas() {
	      if (this.provider !== "opconnect") return;
	      if (!this.opconnectIsOptionsComplete()) return;
	      if (!this.state.qty) return;
	      if (!this.el.opconnectMount) return;

		      const qty = this.state.qty;
		      const runId = (this._opcDeltaRunId = (this._opcDeltaRunId || 0) + 1);
		      const mount = this.el.opconnectMount;
		      const selections = this.state.opconnect.selectionsByParam || {};
		      const vars = this.state.opconnect.variations || [];

		      const deltaElsByKey = new Map();
		      mount.querySelectorAll("[data-opc-delta]").forEach((el) => {
		        const p = el.dataset.opcParam || "";
		        const v = el.dataset.opcValue || "";
	        if (!p || !v) return;
	        deltaElsByKey.set(`${p}::${v}`, el);
	      });

	      const selectOptsByKey = new Map();
	      mount.querySelectorAll("option[data-opc-base-label][data-opc-param][data-opc-value]").forEach((opt) => {
	        const p = opt.dataset.opcParam || "";
	        const v = opt.dataset.opcValue || "";
	        const base = opt.dataset.opcBaseLabel || opt.textContent || "";
	        opt.textContent = base;
	        if (!p || !v) return;
	        const k = `${p}::${v}`;
		        if (!selectOptsByKey.has(k)) selectOptsByKey.set(k, []);
		        selectOptsByKey.get(k).push(opt);
		      });

		      // Some variations have only a single (mandatory) option.
		      // In that case there is no delta to compare against, so we show the absolute option price.
		      const singleOptionKeys = new Set();
		      for (const v of vars) {
		        const opts = Array.isArray(v?.options) ? v.options : [];
		        if (opts.length !== 1) continue;
		        const o = opts[0];
		        const param = o?.urlParameter;
		        const value = o?.value;
		        if (!param || !value) continue;
		        if (selections[param]?.value === value) singleOptionKeys.add(`${param}::${value}`);
		      }

		      // Set placeholders (selected options show no delta, unless it's single-option).
		      for (const [k, el] of deltaElsByKey) {
		        const p = el.dataset.opcParam || "";
		        const v = el.dataset.opcValue || "";
		        const current = selections[p]?.value;
		        if (current && current === v && singleOptionKeys.has(`${p}::${v}`)) el.textContent = "…";
		        else el.textContent = current && current === v ? "" : "…";
		      }

		      let baseSummary = this.state.opconnect.lastPricingByQty[String(qty)];
		      if (!baseSummary || !Number.isFinite(baseSummary.totalAmount)) {
		        try {
	          baseSummary = await this.opconnectPricingForQty(qty);
	          this.opconnectStorePricingSummary(qty, baseSummary, { updateMaterial: true });
	          if (runId !== this._opcDeltaRunId) return;
	          this.updateCTA();
	          this.updatePayload();
	        } catch (e) {
	          if (runId !== this._opcDeltaRunId) return;
	          this.state.opconnect.priceLoading = false;
	          this.showOpconnectError(e);
	          return;
	        }
	      }

	      if (runId !== this._opcDeltaRunId) return;

	      let baseDeepLink = "";
	      try {
	        baseDeepLink = this.opconnectBuildDeepLink(qty);
	      } catch (e) {
	        this.showOpconnectError(e);
		        return;
		      }

		      const baseGrossShown = this.applyProductMargin(baseSummary.totalAmount);
		      const baseVatRate = Number(baseSummary.vatRate);
		      const baseHasVat = Number.isFinite(baseVatRate) && baseVatRate > 0;
		      const baseNetShown =
		        baseHasVat && Number.isFinite(baseGrossShown) ? baseGrossShown / (1 + baseVatRate / 100) : baseGrossShown;
		      const sym = currencySymbolFromCode(baseSummary.currency, this.currencySymbol);

		      // Fill single-option absolute prices + refine generic labels from pricing breakdown.
		      if (singleOptionKeys.size) {
		        const articleTotals = Array.isArray(baseSummary?.articleTotals) ? baseSummary.articleTotals : [];
		        const articleBySku = new Map(articleTotals.map((a) => [String(a?.sku || ""), a]));

		        const pct = parseNumber(this.margins.productPct, 0);
		        const pctScale = 1 + pct / 100;

		        const normalizeText = (value) =>
		          String(value || "")
		            .trim()
		            .toLowerCase()
		            .normalize("NFD")
		            .replace(/[\u0300-\u036f]/g, "");

		        const extractValueLabel = (article, groupName) => {
		          const descs = Array.isArray(article?.descriptions) ? article.descriptions : [];
		          if (!descs.length) return "";
		          const group = normalizeText(groupName);

		          const pick = descs.find((d) => {
		            const t = normalizeText(d);
		            return group && t.startsWith(`${group}:`);
		          });

		          const raw = String(pick || descs.find((d) => String(d || "").includes(":")) || "").trim();
		          if (!raw) return "";
		          const idx = raw.indexOf(":");
		          return idx >= 0 ? raw.slice(idx + 1).trim() : "";
		        };

		        for (const v of vars) {
		          const opts = Array.isArray(v?.options) ? v.options : [];
		          if (opts.length !== 1) continue;
		          const o = opts[0];
		          const param = o?.urlParameter;
		          const value = o?.value;
		          if (!param || !value) continue;
		          if (selections[param]?.value !== value) continue;

		          const k = `${param}::${value}`;
		          if (!singleOptionKeys.has(k)) continue;

		          const deltaEl = deltaElsByKey.get(k);
		          const article = articleBySku.get(String(value));
		          const net = parseMoney(article?.netAmount);
		          const netShown = Number.isFinite(net) ? net * pctScale : NaN;
		          if (deltaEl) deltaEl.textContent = Number.isFinite(netShown) ? `${sym}${fmt2(netShown)}` : "—";

		          // If the option label is generic (often identical to the group label), use the pricing description.
		          const derived = extractValueLabel(article, v?.name || "");
		          const generic =
		            normalizeText(o?.name) && normalizeText(v?.name) && normalizeText(o?.name) === normalizeText(v?.name);
		          if (!derived || !generic) continue;

		          const btn = deltaEl?.closest("[data-opc-select]") || null;
		          const nameEl = btn?.querySelector(".si-opc-choice__name");
		          if (nameEl) nameEl.textContent = derived;
		          const pickedEl = btn?.closest("[data-opc-group]")?.querySelector(".si-opc-group__picked");
		          if (pickedEl) pickedEl.textContent = `Selected: ${derived}`;
		        }
		      }

		      const tasks = [];

		      for (const v of vars) {
		        const opts = Array.isArray(v?.options) ? v.options : [];
		        if (!opts.length) continue;
	        const param = opts[0]?.urlParameter;
	        if (!param) continue;

	        const currentValue = selections[param]?.value;

	        for (const o of opts) {
	          const value = o?.value;
	          if (!value) continue;
	          if (currentValue && value === currentValue) continue;
	          tasks.push({ param, value });
	        }
	      }

	      const queue = tasks.slice();
	      const concurrency = Math.min(3, queue.length || 0);

	      const worker = async () => {
	        while (queue.length) {
	          const next = queue.shift();
	          if (!next) return;
	          const { param, value } = next;

	          let altDeepLink = "";
	          try {
	            const u = new URL(baseDeepLink);
	            u.searchParams.set(param, value);
	            altDeepLink = u.toString();
	          } catch (_) {
	            continue;
	          }

	          let altSummary;
	          try {
	            altSummary = await this.opconnectPricingForDeepLinkCached(altDeepLink);
	          } catch (_) {
	            if (runId !== this._opcDeltaRunId) return;
	            const k = `${param}::${value}`;
	            const deltaEl = deltaElsByKey.get(k);
	            if (deltaEl) deltaEl.textContent = "—";
	            continue;
	          }

		          if (runId !== this._opcDeltaRunId) return;

		          const altGrossShown = this.applyProductMargin(altSummary.totalAmount);
		          const altVatRate = Number(altSummary.vatRate);
		          const altHasVat = Number.isFinite(altVatRate) && altVatRate > 0;
		          const altNetShown =
		            altHasVat && Number.isFinite(altGrossShown) ? altGrossShown / (1 + altVatRate / 100) : altGrossShown;
		          const delta = altNetShown - baseNetShown;

		          let label = "";
		          if (Number.isFinite(delta) && Math.abs(delta) >= 0.01) {
		            const sign = delta < 0 ? "-" : "";
	            label = `${sign}${sym}${fmt2(Math.abs(delta))}`;
	          }

	          const k = `${param}::${value}`;
	          const deltaEl = deltaElsByKey.get(k);
	          if (deltaEl) deltaEl.textContent = label;

	          const selOpts = selectOptsByKey.get(k) || [];
	          for (const opt of selOpts) {
	            const base = opt.dataset.opcBaseLabel || opt.textContent || "";
	            opt.textContent = label ? `${base} (${label})` : base;
	          }
	        }
	      };

	      await Promise.allSettled(Array.from({ length: concurrency || 1 }, () => worker()));
	    }

	    /* ---------------- Add to cart ---------------- */
	    isPriceReady() {
	      if (this.provider === "stickerit") {
	        const q = this.state.lastQuoteByQty[String(this.state.qty)];
	        const totalRaw = normalizeStickeritQuoteMoney(q?.priceIncTax ?? q?.priceExTax ?? q?.data?.total_price);
	        const vendor = this.applyStickeritMaterialDiscount(totalRaw);
	        return Number.isFinite(vendor);
	      }
	      if (this.provider === "probo") {
	        const total = parseMoney(this.state.proboPrice?.total_price);
	        return Number.isFinite(total);
      }
      if (this.provider === "opconnect") {
        const s = this.state.opconnect.lastPricingByQty[String(this.state.qty)];
        return Boolean(s && Number.isFinite(s.totalAmount));
      }
      return true;
    }

    isComplete() {
      return this.required.every((k) => this.steps[k]?.hasAttribute("data-complete")) && this.isPriceReady();
    }

    updateCTA() {
      const stepsComplete = this.required.every((k) => this.steps[k]?.hasAttribute("data-complete"));
      const priceReady = this.isPriceReady();
      const ok = stepsComplete && priceReady;
      if (this.el.cta) this.el.cta.disabled = !ok;

      let label = ok ? "Add to cart" : stepsComplete && !priceReady ? "Price loading…" : "Complete the steps";
      const ship = this.state.shipping.selected || null;
      const shipInc = ship ? parseMoney(ship.priceIncTax) : NaN;
      const shipEx = ship ? parseMoney(ship.priceExTax) : NaN;
      const shipAmountRaw = Number.isFinite(shipInc) ? shipInc : shipEx;
      const shipAmount = this.applyShippingMargin(shipAmountRaw);

	      if (ok && this.provider === "stickerit") {
	        const q = this.state.lastQuoteByQty[String(this.state.qty)];
	        const totalRaw = normalizeStickeritQuoteMoney(q?.priceIncTax ?? q?.priceExTax ?? q?.data?.total_price);
	        const vendor = this.applyStickeritMaterialDiscount(totalRaw);
	        if (Number.isFinite(vendor)) {
	          const sym = currencySymbolFromCode(q?.currencyCode, this.currencySymbol);
	          const productTotal = this.applyProductMargin(vendor);
	          if (Number.isFinite(shipAmount)) {
	            const grand = productTotal + shipAmount;
	            label = `Add to cart — ${sym}${fmt2(grand)}`;
	          } else if (ship) {
            label = `Add to cart — ${sym}${fmt2(productTotal)} + shipping`;
          } else {
            label = `Add to cart — ${sym}${fmt2(productTotal)}`;
          }
        } else {
          label = "Add to cart — price loading…";
        }
      }

      if (ok && this.provider === "probo") {
        const total = parseMoney(this.state.proboPrice?.total_price);
        if (Number.isFinite(total)) {
          const productTotal = this.applyProductMargin(total);
          if (Number.isFinite(shipAmount)) {
            const grand = productTotal + shipAmount;
            label = `Add to cart — ${this.currencySymbol}${fmt2(grand)}`;
          } else if (ship) {
            label = `Add to cart — ${this.currencySymbol}${fmt2(productTotal)} + shipping`;
          } else {
            label = `Add to cart — ${this.currencySymbol}${fmt2(productTotal)}`;
          }
        }
      }

      if (ok && this.provider === "opconnect") {
        const s = this.state.opconnect.lastPricingByQty[String(this.state.qty)];
        if (s && Number.isFinite(s.totalAmount)) {
          const sym = currencySymbolFromCode(s.currency, this.currencySymbol);
          const productTotal = this.applyProductMargin(s.totalAmount);
          if (Number.isFinite(shipAmount)) {
            const grand = productTotal + shipAmount;
            label = `Add to cart — ${sym}${fmt2(grand)}`;
          } else if (ship) {
            label = `Add to cart — ${sym}${fmt2(productTotal)} + shipping`;
          } else {
            label = `Add to cart — ${sym}${fmt2(productTotal)}`;
          }
        } else {
          label = "Add to cart — price loading…";
        }
      }

      if (this.el.ctaLabel) this.el.ctaLabel.textContent = label;
      this.updatePriceDisplay();
    }

	    updatePriceDisplay() {
	      const el = this.el.priceDisplay;
	      if (!el) return;

	      let sym = this.currencySymbol || "€";
	      let amount = NaN;

		      if (this.provider === "opconnect") {
		        const showLoading = Boolean(this.state.opconnect.priceLoading);
		        const statusHtml = `
		          <div class="si-pricecard__status${showLoading ? "" : " is-hidden"}" aria-hidden="${showLoading ? "false" : "true"}">
		            <span class="si-spinner" aria-hidden="true"></span>
		            <span>Updating price…</span>
		          </div>
		        `;

		        el.classList.toggle("is-loading", showLoading);

		        if (showLoading) {
		          el.innerHTML = `
		            <div class="si-pricecard__top">
		              <div class="si-shimmer si-pricecard__skTitle"></div>
		              <div class="si-pricecard__excl">
		                <div class="si-shimmer si-pricecard__skExclLabel"></div>
		                <div class="si-shimmer si-pricecard__skExclValue"></div>
		              </div>
		            </div>
		            <div class="si-shimmer si-pricecard__skGross"></div>
		            <div class="si-pricecard__divider"></div>
		            <div class="si-pricecard__bottom">
		              <div class="si-pricecard__col">
		                <div class="si-shimmer si-pricecard__skLine"></div>
		                <div class="si-shimmer si-pricecard__skLine si-pricecard__skLine--sm"></div>
		              </div>
		              <div class="si-pricecard__col si-pricecard__col--right">
		                <div class="si-shimmer si-pricecard__skLine si-pricecard__skLine--md"></div>
		                <div class="si-shimmer si-pricecard__skLine si-pricecard__skLine--sm"></div>
		              </div>
		            </div>
		            ${statusHtml}
		          `;
		          return;
		        }

		        const s = this.state.opconnect.lastPricingByQty[String(this.state.qty)];
		        if (s && Number.isFinite(s.totalAmount)) {
		          sym = currencySymbolFromCode(s.currency, sym);
		          const gross = this.applyProductMargin(s.totalAmount);
		          const rate = Number(s.vatRate);
		          const hasVat = Number.isFinite(gross) && Number.isFinite(rate) && rate > 0;
		          const qty = parseInt(String(this.state.qty ?? ""), 10);
		          const unitGross = Number.isFinite(gross) && Number.isFinite(qty) && qty > 0 ? gross / qty : NaN;
		          const weightLabel = fmtWeight(s.weightGrams);
		          const unitWeightLabel =
		            Number.isFinite(s.weightGrams) && Number.isFinite(qty) && qty > 0 ? fmtWeightPerUnit(s.weightGrams / qty) : "";

		          const net = hasVat ? gross / (1 + rate / 100) : NaN;
		          const vat = hasVat ? gross - net : NaN;

		          const exclHtml = hasVat
		            ? `
		              <div class="si-pricecard__excl">
		                <div class="si-pricecard__exclLabel">Excl. VAT</div>
		                <div class="si-pricecard__exclValue">${escapeHtml(`${sym}${fmt2(net)}`)}</div>
		              </div>
		            `
		            : "";

		          const leftBits = [
		            hasVat ? `<div class="si-pricecard__vat">VAT (${escapeHtml(String(rate))}%): ${escapeHtml(`${sym}${fmt2(vat)}`)}</div>` : "",
		            weightLabel ? `<div class="si-pricecard__weight">Total weight: ${escapeHtml(weightLabel)}</div>` : "",
		          ].filter(Boolean);

		          const rightBits = [
		            Number.isFinite(unitGross)
		              ? `<div class="si-pricecard__unit">Price per unit: ${escapeHtml(`${sym}${fmt2(unitGross)}`)}</div>`
		              : "",
		            unitWeightLabel ? `<div class="si-pricecard__unit">Weight per unit: ${escapeHtml(unitWeightLabel)}</div>` : "",
		          ].filter(Boolean);

		          const bottomHtml = leftBits.length || rightBits.length
		            ? `
		              <div class="si-pricecard__divider"></div>
		              <div class="si-pricecard__bottom">
		                <div class="si-pricecard__col">${leftBits.join("")}</div>
		                <div class="si-pricecard__col si-pricecard__col--right">${rightBits.join("")}</div>
		              </div>
		            `
		            : "";

		          el.innerHTML = `
		            <div class="si-pricecard__top">
		              <div class="si-pricecard__title">Your Price</div>
		              ${exclHtml}
		            </div>
		            <div class="si-pricecard__gross">${escapeHtml(`${sym}${fmt2(gross)}`)}</div>
		            ${bottomHtml}
		            ${statusHtml}
		          `;
		        } else {
		          el.innerHTML = `
		            <div class="si-pricecard__top">
		              <div class="si-pricecard__title">Your Price</div>
		            </div>
		            <div class="si-pricecard__gross">${escapeHtml(`${sym}—`)}</div>
		            ${statusHtml}
		          `;
		        }
		        return;
		      }

	      if (this.provider === "stickerit") {
	        const q = this.state.lastQuoteByQty[String(this.state.qty)];
	        const totalRaw = normalizeStickeritQuoteMoney(q?.priceIncTax ?? q?.priceExTax ?? q?.data?.total_price);
	        const vendorTotal = this.applyStickeritMaterialDiscount(totalRaw);
        if (Number.isFinite(vendorTotal)) {
          sym = currencySymbolFromCode(q?.currencyCode, sym);
          amount = this.applyProductMargin(vendorTotal);
        }
      }

      if (this.provider === "probo") {
        const total = parseMoney(this.state.proboPrice?.total_price);
        if (Number.isFinite(total)) amount = this.applyProductMargin(total);
      }

	      if (this.provider === "opconnect") {
	        const s = this.state.opconnect.lastPricingByQty[String(this.state.qty)];
	        if (s && Number.isFinite(s.totalAmount)) {
	          sym = currencySymbolFromCode(s.currency, sym);
	          amount = this.applyProductMargin(s.totalAmount);
	        }
	      }

	      el.textContent = Number.isFinite(amount) ? `${sym}${fmt2(amount)}` : `${sym}—`;
	    }

    updatePayload() {
      if (!this.el.payload) return;

      const data = {
        provider: this.provider,
        providerCode: this.providerCode,
        state: {
          qty: this.state.qty,
          file: this.state.file ? { name: this.state.file.name, size: this.state.file.size } : null,
          artworkSkipped: this.state.artworkSkipped,
          size: this.state.size,
          material: this.state.material,
          shape: this.state.shape,
          format: this.state.format,
          shipping: {
            selected: this.state.shipping.selected,
            options: this.state.shipping.options?.slice(0, 5) || [],
          },
        },
      };

      if (this.provider === "probo") {
        data.probo = { payload: this.state.proboPayload, price: this.state.proboPrice };
      }

      if (this.provider === "opconnect") {
        data.opconnect = {
          sizeKey: this.state.opconnect.sizeKey,
          sizeLabel: this.state.opconnect.sizeLabel,
          articleNumber: this.state.opconnect.articleNumber,
          deepLinkBase: this.state.opconnect.deepLinkBase,
          parentToken: this.state.opconnect.parentToken,
          delimiter: this.state.opconnect.delimiter,
          lastOptionsQty: this.state.opconnect.lastOptionsQty,
          language: this.state.opconnect.language,
          selectionsByParam: this.state.opconnect.selectionsByParam,
          lastPricingByQty: this.state.opconnect.lastPricingByQty,
          lastError: this.state.opconnect.lastError,
        };
      }

      data.orderHistory = this.state.orderHistory;

      this.el.payload.textContent = JSON.stringify(data, null, 2);
    }

    sanitizeLineItemProperties(props) {
      const out = {};
      for (const [k, v] of Object.entries(props || {})) {
        const key = String(k || "").slice(0, 255);
        const val = String(v ?? "").slice(0, 255);
        if (key && val) out[key] = val;
      }
      return out;
    }

    async addToCart() {
      if (!this.isComplete()) return;

      let addedToCart = false;
      const properties = {};

       if (this.state.shipping?.selected) {
        const ship = this.state.shipping.selected;
        const sym = currencySymbolFromCode(ship.currency, this.currencySymbol);
        const inc = parseMoney(ship.priceIncTax);
        const ex = parseMoney(ship.priceExTax);
        const vendorShip = Number.isFinite(inc) ? inc : ex;
        const customerShip = this.applyShippingMargin(vendorShip);
        properties["Shipping"] = ship.name || ship.code;
        if (Number.isFinite(customerShip)) properties["Shipping total"] = `${sym}${fmt2(customerShip)}`;
        if (ship.code != null) properties["_shipping_code"] = String(ship.code);
        if (ship.currency) properties["_shipping_currency"] = String(ship.currency);
        if (Number.isFinite(customerShip)) properties["_shipping_total"] = fmt2(customerShip);
        if (Number.isFinite(customerShip)) properties["_shipping_total_cents"] = String(Math.round(customerShip * 100));
      }

	      properties["_provider"] = this.provider;
	      if (this.proxyBase) properties["_proxy_base"] = this.proxyBase;
	      if (this.shipToCountry) properties["_ship_to_country"] = String(this.shipToCountry || "").trim().toUpperCase();
	      properties["_margin_product_pct"] = String(this.margins.productPct || 0);
	      properties["_margin_product_fixed"] = String(this.margins.productFixed || 0);
	      properties["_margin_shipping_pct"] = String(this.margins.shippingPct || 0);
	      properties["_margin_shipping_fixed"] = String(this.margins.shippingFixed || 0);

      if (this.provider === "stickerit") {
        properties["Provider"] = "StickerIt";
        properties["StickerIt productSku"] = this.providerCode;
        if (this.stickeritStoreHash) properties["_stickerit_store_hash"] = String(this.stickeritStoreHash || "").trim();

        const materialSku = this.resolveStickeritMaterialSku(this.state.material); // materialSku
        properties["Material"] = materialSku;
        properties["Shape"] = this.state.shape;
        properties["Format"] = this.state.format;
        properties["Size"] = `${this.state.size.w}×${this.state.size.h} ${this.state.size.unit}`;
        properties["Qty"] = String(this.state.qty);

        const q = this.state.lastQuoteByQty[String(this.state.qty)];
        if (q?.currencyCode) properties["StickerIt currency"] = String(q.currencyCode);

        const vendorTotalRaw = normalizeStickeritQuoteMoney(q?.priceIncTax ?? q?.priceExTax ?? q?.data?.total_price);
        const vendorTotal = this.applyStickeritMaterialDiscount(vendorTotalRaw);
        if (Number.isFinite(vendorTotalRaw)) properties["StickerIt quoted total inc tax"] = fmt2(vendorTotalRaw);
        const discountPct = this.stickeritDiscountPct();
        if (this.stickeritApplyMaterialDiscount && discountPct > 0) properties["_stickerit_discount_pct"] = String(discountPct);

        const customerProductTotal = this.applyProductMargin(vendorTotal);
        const customerShip = parseMoney(properties["_shipping_total"]);
        const customerGrand = Number.isFinite(customerShip) ? customerProductTotal + customerShip : customerProductTotal;
        if (q?.currencyCode) properties["_currency"] = String(q.currencyCode);
        if (Number.isFinite(customerProductTotal)) properties["_product_total"] = fmt2(customerProductTotal);
        if (Number.isFinite(customerGrand)) properties["_grand_total"] = fmt2(customerGrand);
        if (Number.isFinite(customerProductTotal)) properties["_product_total_cents"] = String(Math.round(customerProductTotal * 100));
        if (Number.isFinite(customerGrand)) properties["_grand_total_cents"] = String(Math.round(customerGrand * 100));
      }

      if (this.provider === "probo") {
        properties["Provider"] = "Probo";
        properties["Probo articleCode"] = this.providerCode;
        properties["Qty"] = String(this.state.qty || 1);
        if (this.state.proboPrice?.total_price) properties["Probo quoted total"] = String(this.state.proboPrice.total_price);

        const vendorTotal = parseMoney(this.state.proboPrice?.total_price);
        const customerProductTotal = this.applyProductMargin(vendorTotal);
        const customerShip = parseMoney(properties["_shipping_total"]);
        const customerGrand = Number.isFinite(customerShip) ? customerProductTotal + customerShip : customerProductTotal;
        if (this.currencyCode) properties["_currency"] = String(this.currencyCode);
        if (Number.isFinite(customerProductTotal)) properties["_product_total"] = fmt2(customerProductTotal);
        if (Number.isFinite(customerGrand)) properties["_grand_total"] = fmt2(customerGrand);
        if (Number.isFinite(customerProductTotal)) properties["_product_total_cents"] = String(Math.round(customerProductTotal * 100));
        if (Number.isFinite(customerGrand)) properties["_grand_total_cents"] = String(Math.round(customerGrand * 100));
      }

	      if (this.provider === "opconnect") {
        properties["Provider"] = "op.connect";
        properties["OP size"] = this.state.opconnect.sizeLabel || this.state.opconnect.sizeKey || "";
        properties["OP articleNumber"] = this.state.opconnect.articleNumber;
        properties["Qty"] = String(this.state.qty);

        // Store machine-readable id for post-checkout provider order creation.
        if (this.state.shipping?.selected?.code) properties["_op_shipping_service_id"] = String(this.state.shipping.selected.code);

        for (const sel of Object.values(this.state.opconnect.selectionsByParam)) {
          if (!sel?.groupName || !sel?.optionName) continue;
          properties[`OP ${sel.groupName}`] = sel.optionName;
        }

        const pricing = this.state.opconnect.lastPricingByQty[String(this.state.qty)];
        if (pricing && Number.isFinite(pricing.totalAmount)) {
          properties["OP currency"] = pricing.currency || "EUR";
          properties["OP total (vendor)"] = String(pricing.totalAmount);
          const customer = this.applyProductMargin(pricing.totalAmount);
          if (Number.isFinite(customer)) properties["OP total"] = String(customer);
	          const customerShip = parseMoney(properties["_shipping_total"]);
	          const customerGrand = Number.isFinite(customerShip) ? customer + customerShip : customer;
	          properties["_currency"] = String(pricing.currency || this.currencyCode || "EUR");
	          if (Number.isFinite(customer)) properties["_product_total"] = fmt2(customer);
	          if (Number.isFinite(customerGrand)) properties["_grand_total"] = fmt2(customerGrand);
          if (Number.isFinite(customer)) properties["_product_total_cents"] = String(Math.round(customer * 100));
          if (Number.isFinite(customerGrand)) properties["_grand_total_cents"] = String(Math.round(customerGrand * 100));
        }

        try {
          // Store deep link *parts* (Shopify line item properties are size-limited).
          properties["_op_deeplink_base"] = String(this.state.opconnect.deepLinkBase || "");
          properties["_op_depvar_index_setparent"] = this.opconnectSetparentValue(this.state.qty);
          for (const sel of Object.values(this.state.opconnect.selectionsByParam || {})) {
            if (!sel?.urlParameter || !sel?.value) continue;
            properties[`_op_${sel.urlParameter}`] = String(sel.value);
          }
        } catch (_) {}
	      }

	      // Quote timestamp for staleness checks / refresh-on-cart.
	      properties["_quote_ts"] = String(Date.now());

	      // Artwork optional
	      if (this.state.file) {
        properties["Artwork"] = "Uploaded";
        properties["Artwork file"] = this.state.file.name;
      } else {
        properties["Artwork"] = "Upload later";
      }

      const body = {
        id: this.root.dataset.variantId,
        quantity: 1,
        properties: this.sanitizeLineItemProperties(properties),
      };

      this.el.cta.disabled = true;
      try {
        const variantId = String(this.root.dataset.variantId || "").trim();
        if (!variantId) throw new Error("Missing variant id.");

        const formData = new FormData();
        formData.append("id", variantId);
        formData.append("quantity", String(body.quantity || 1));

        const cleanProps = body.properties || {};
        for (const [k, v] of Object.entries(cleanProps)) {
          formData.append(`properties[${k}]`, String(v));
        }

        // Request updated cart drawer/cart sections if present on the page.
        const cartItemComponents = Array.from(document.querySelectorAll("cart-items-component"));
        const sectionIds = [...new Set(cartItemComponents.map((el) => el?.dataset?.sectionId).filter(Boolean))];
        if (sectionIds.length) {
          formData.append("sections", sectionIds.join(","));
          formData.append("sections_url", window.location.pathname);
        }

        const cartAddUrl = (window.Theme && window.Theme.routes && window.Theme.routes.cart_add_url) || this.cartAddUrl || "/cart/add.js";
        const r = await fetch(cartAddUrl, {
          method: "POST",
          headers: { Accept: "application/json", "X-Requested-With": "XMLHttpRequest" },
          body: formData,
        });
        const json = await r.json().catch(() => ({}));
        if (!r.ok || json?.status) throw new Error(json?.message || `Cart add failed (${r.status})`);

        // Update theme cart UI (bubble + drawer) without a full redirect when possible.
        const detail = {
          resource: json,
          sourceId: variantId,
          data: {
            source: "product-form-component",
            itemCount: 1,
            sections: json?.sections || {},
            variantId,
          },
        };
        document.dispatchEvent(new CustomEvent("cart:update", { bubbles: true, detail }));
        addedToCart = true;

        const cartDrawer = document.querySelector("cart-drawer-component");
        if (!cartDrawer) {
          const cartUrl = (window.Theme && window.Theme.routes && window.Theme.routes.cart_url) || "/cart";
          window.location.href = cartUrl;
        }
      } catch (e) {
        this.showError(e);
      } finally {
        this.updateCTA();
        if (addedToCart) this.flashAtcSuccess();
      }
    }

    flashAtcSuccess() {
      if (!this.el.cta) return;
      const btn = this.el.cta;
      const labelEl = this.el.ctaLabel;

      btn.classList.remove("is-success");
      // Force reflow so the animation can replay reliably.
      void btn.offsetWidth;
      btn.classList.add("is-success");
      if (labelEl) labelEl.textContent = "Added to cart";

      window.setTimeout(() => {
        btn.classList.remove("is-success");
        this.updateCTA();
      }, 1400);
    }

    /* ---------------- Provider order creation + history ---------------- */
    storageKey() {
      return "si_order_history";
    }

    loadOrderHistory() {
      try {
        const raw = localStorage.getItem(this.storageKey());
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) this.state.orderHistory = parsed;
        }
      } catch (_) {
        this.state.orderHistory = [];
      }
    }

    persistOrderHistory() {
      try {
        localStorage.setItem(this.storageKey(), JSON.stringify(this.state.orderHistory));
      } catch (_) {}
    }

    renderOrderHistory() {
      if (!this.el.historyList) return;
      const list = this.state.orderHistory || [];
      if (!list.length) {
        if (this.el.historyEmpty) this.el.historyEmpty.hidden = false;
        this.el.historyList.innerHTML = "";
        return;
      }
      if (this.el.historyEmpty) this.el.historyEmpty.hidden = true;
      this.el.historyList.innerHTML = list
        .map((o) => {
          const date = o.createdAt ? new Date(o.createdAt).toLocaleString() : "";
          const status = o.status ? `<span class="si-history__status">${escapeHtml(o.status)}</span>` : "";
          const total = o.total ? `<span class="si-history__total">${escapeHtml(o.total)}</span>` : "";
          return `<li class="si-history__item">
            <div>
              <div class="si-history__id">${escapeHtml(o.provider || "?")} · ${escapeHtml(o.id || "pending")}</div>
              <div class="si-history__meta">${escapeHtml(date)}</div>
            </div>
            <div class="si-history__right">${status}${total}</div>
          </li>`;
        })
        .join("");
    }

    recordOrder(provider, id, status, total, payload) {
      const entry = {
        provider,
        id: id || "",
        status: status || "created",
        total: total || "",
        createdAt: Date.now(),
        payload: payload || null,
      };
      this.state.orderHistory = [entry, ...(this.state.orderHistory || [])].slice(0, 20);
      this.persistOrderHistory();
      this.renderOrderHistory();
    }

    buildOrderPayload() {
      const common = {
        qty: this.state.qty,
        shipping: this.state.shipping.selected,
        shipToCountryCode: this.shipToCountry,
      };

	      if (this.provider === "stickerit") {
	        return {
	          ...common,
	          provider: "stickerit",
	          productSku: this.stickeritProductSku,
	          materialSku: this.resolveStickeritMaterialSku(this.state.material),
	          size: this.state.size,
	          shape: this.state.shape,
	          format: this.state.format,
	          currencyCode: this.stickeritCurrencyCode(),
          quote: this.state.lastQuoteByQty[String(this.state.qty)] || null,
          artwork: this.state.file ? { name: this.state.file.name, size: this.state.file.size } : null,
        };
      }

      if (this.provider === "opconnect") {
        return {
          ...common,
          provider: "opconnect",
          articleNumber: this.state.opconnect.articleNumber,
          selectionsByParam: this.state.opconnect.selectionsByParam,
          deepLink: (() => {
            try {
              return this.opconnectBuildDeepLink(this.state.qty);
            } catch (_) {
              return null;
            }
          })(),
          pricing: this.state.opconnect.lastPricingByQty[String(this.state.qty)] || null,
        };
      }

      if (this.provider === "probo") {
        return {
          ...common,
          provider: "probo",
          articleCode: this.providerCode,
          payload: this.state.proboPayload,
          price: this.state.proboPrice,
        };
      }
      return common;
    }

    async createOrder() {
      if (!this.isComplete()) {
        this.showError(new Error("Complete configuration first."));
        return;
      }
      if (!this.proxyBase) {
        this.showError(new Error("Missing proxy base."));
        return;
      }

      const payload = this.buildOrderPayload();
      const headers = { "Content-Type": "application/json", Accept: "application/json" };
      if (this.proxyWriteToken) headers["X-Proxy-Token"] = this.proxyWriteToken;

      const endpoint =
        this.provider === "opconnect" ? "/opconnect/jobs" : this.provider === "probo" ? "/probo/api/order" : "/stickers/orders";

      try {
        const r = await fetch(`${this.proxyBase}${endpoint}`, {
          method: "POST",
          headers,
          body: JSON.stringify(payload),
        });
        const json = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(json?.error || json?.message || `Order failed (${r.status})`);

        const id = json.id || json.orderId || json.number || json.reference || "";
        const status = json.status || "created";
        const currency = json.currency || json.currencyCode || payload?.pricing?.currency || this.currencyCode;
        const totalRaw =
          json.total || json.totalIncTax || json.totalPrice || payload?.pricing?.totalAmount || payload?.quote?.priceIncTax;
        const totalNum = parseMoney(totalRaw);
        const totalLabel = Number.isFinite(totalNum) ? `${currencySymbolFromCode(currency, this.currencySymbol)}${fmt2(totalNum)}` : "";
        this.recordOrder(this.provider, id, status, totalLabel, json);
      } catch (e) {
        this.showError(e);
      }
    }

    async refreshOrderHistory() {
      const list = this.state.orderHistory || [];
      if (!list.length) return;
      const headers = { Accept: "application/json" };
      if (this.proxyWriteToken) headers["X-Proxy-Token"] = this.proxyWriteToken;

      const updated = [];
      for (const entry of list) {
        try {
          let json = null;
          if (entry.provider === "opconnect") {
            const r = await fetch(`${this.proxyBase}/opconnect/jobs/${entry.id}`, { headers });
            json = await r.json().catch(() => ({}));
          } else if (entry.provider === "stickerit") {
            const r = await fetch(`${this.proxyBase}/stickers/orders/${entry.id}`, { headers });
            json = await r.json().catch(() => ({}));
          } else {
            updated.push(entry);
            continue;
          }

          const currency = json?.currency || json?.currencyCode || entry.currency || this.currencyCode;
          const totalRaw = json?.total || json?.totalIncTax || json?.totalPrice || entry.total;
          const totalNum = parseMoney(totalRaw);
          const totalLabel = Number.isFinite(totalNum) ? `${currencySymbolFromCode(currency, this.currencySymbol)}${fmt2(totalNum)}` : entry.total;
          updated.push({
            ...entry,
            status: json?.status || entry.status,
            total: totalLabel || entry.total,
          });
        } catch (_) {
          updated.push(entry);
        }
      }
      this.state.orderHistory = updated;
      this.persistOrderHistory();
      this.renderOrderHistory();
    }

    /* ---------------- Probo ---------------- */
    async initProbo() {
      if (!this.proxyBase) throw new Error("Missing data-proxy-base");
      if (!this.providerCode) throw new Error("Missing Probo articleCode in provider code.");
      if (!this.el.proboMount) throw new Error("Missing [data-probo-mount] container.");

      await loadScriptOnce(PROBO_COMPONENT_SRC);

      const comp = document.createElement("print-product-component");
      comp.setAttribute("article-code", this.providerCode);
      comp.setAttribute("api-base", `${this.proxyBase}/probo`);
      this.el.proboMount.appendChild(comp);

      comp.addEventListener("change", (ev) => this.handleProboChange(ev.detail));

      // options is required; artwork optional
      this.setEnabled("artwork", true);
    }

    handleProboChange(payload) {
      this.state.proboPayload = payload;
      this.setComplete("options", true);
      this.setEnabled("shipping", true);
      this.maybeFetchShipping();
      this.updateCTA();
      this.updatePayload();
      this.proboPrice(payload).catch((e) => this.showError(e));
    }

    async proboPrice(payload) {
      const r = await fetch(`${this.proxyBase}/probo/api/price`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(json?.detail || `Probo price failed (${r.status})`);
      this.state.proboPrice = json;
      this.updateCTA();
      this.updatePayload();
    }
  }

  function escapeHtml(s) {
    return String(s ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }
  function escapeHtmlAttr(s) {
    return escapeHtml(s).replaceAll("`", "&#96;");
  }

  function initDiecutConfigurator() {
    $$((document), "[data-diecut-configurator]").forEach((root) => {
      try {
        new Configurator(root);
      } catch (e) {
        console.error(e);
      }
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initDiecutConfigurator);
  } else {
    initDiecutConfigurator();
  }
})();
