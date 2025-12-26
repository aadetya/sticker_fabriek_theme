/* quote-checkout.js
 * - Replaces displayed cart prices with provider quote totals stored in line-item properties.
 * - Keeps Shopify cart/checkout UX, while ensuring users see accurate totals in the cart UI.
 *
 * NOTE: This does not change Shopify's actual line item prices (themes can't).
 * For checkout totals to match, pair this with a draft-order checkout redirect.
 */
(() => {
  const fmt2 = (n) => (Number.isFinite(n) ? n.toFixed(2) : "—");
  const DEBUG = (() => {
    try {
      const qp = new URLSearchParams(window.location.search || "");
      return qp.has("si_debug") || localStorage.getItem("si_debug") === "1";
    } catch (_) {
      return false;
    }
  })();

  const log = (...args) => {
    if (!DEBUG) return;
    // eslint-disable-next-line no-console
    console.log("[si-checkout]", ...args);
  };

  const isEmbedded = () => {
    try {
      return window.self !== window.top;
    } catch (_) {
      return true;
    }
  };

  const navigate = (url) => {
    const target = String(url || "").trim();
    if (!target) return;
    window.location.href = target;
  };

  const parseMoney = (x) => {
    if (x === null || x === undefined) return NaN;
    if (typeof x === "number") return Number.isFinite(x) ? x : NaN;
    const s = String(x).trim().replace(",", ".").replace(/[^0-9.-]/g, "");
    const n = parseFloat(s);
    return Number.isFinite(n) ? n : NaN;
  };

  const currencySymbolFromCode = (code) => {
    const c = String(code || "").toUpperCase();
    if (c === "EUR") return "€";
    if (c === "GBP") return "£";
    if (c === "USD") return "$";
    return "";
  };

  const guessSymbolFromString = (s) => {
    const str = String(s || "");
    if (str.includes("€")) return "€";
    if (str.includes("£")) return "£";
    if (str.includes("$")) return "$";
    return "";
  };

  const getProp = (props, key) => (props && Object.prototype.hasOwnProperty.call(props, key) ? props[key] : undefined);

  const resolveCurrency = (props) => {
    const code =
      String(getProp(props, "_currency") || getProp(props, "StickerIt currency") || getProp(props, "OP currency") || getProp(props, "_shipping_currency") || "")
        .trim()
        .toUpperCase();
    const sym =
      currencySymbolFromCode(code) ||
      guessSymbolFromString(getProp(props, "Shipping total")) ||
      guessSymbolFromString(getProp(props, "StickerIt quoted total inc tax")) ||
      "€";
    return { code, sym };
  };

  const parseCents = (x) => {
    if (x === null || x === undefined) return NaN;
    const n = parseInt(String(x).trim(), 10);
    return Number.isFinite(n) ? n : NaN;
  };

  const resolveUnitAmount = (props) => {
    const grandCents = parseCents(getProp(props, "_grand_total_cents"));
    if (Number.isFinite(grandCents)) return grandCents / 100;

    const grand = parseMoney(getProp(props, "_grand_total"));
    if (Number.isFinite(grand)) return grand;

    const productCents = parseCents(getProp(props, "_product_total_cents"));
    const shipCents = parseCents(getProp(props, "_shipping_total_cents"));
    if (Number.isFinite(productCents) && Number.isFinite(shipCents)) return (productCents + shipCents) / 100;
    if (Number.isFinite(productCents)) return productCents / 100;

    const product =
      parseMoney(getProp(props, "_product_total")) ||
      parseMoney(getProp(props, "OP total")) ||
      parseMoney(getProp(props, "StickerIt quoted total inc tax")) ||
      parseMoney(getProp(props, "OP total (vendor)")) ||
      parseMoney(getProp(props, "Probo quoted total"));

    const ship = parseMoney(getProp(props, "_shipping_total")) || parseMoney(getProp(props, "Shipping total"));

    if (Number.isFinite(product) && Number.isFinite(ship)) return product + ship;
    if (Number.isFinite(product)) return product;
    return NaN;
  };

	  const isProviderItem = (props) => {
	    const p = String(getProp(props, "_provider") || getProp(props, "Provider") || "").toLowerCase();
	    if (p) return p.includes("sticker") || p.includes("opconnect") || p.includes("op.connect") || p.includes("probo");

	    // Fallback: some carts may omit provider markers, but still include quote/shipping props.
	    return Boolean(
	      getProp(props, "_proxy_base") ||
	        getProp(props, "_grand_total_cents") ||
	        getProp(props, "_grand_total") ||
	        getProp(props, "_product_total") ||
	        getProp(props, "StickerIt quoted total inc tax") ||
	        getProp(props, "OP total") ||
	        getProp(props, "OP total (vendor)") ||
	        getProp(props, "Probo quoted total") ||
	        getProp(props, "Shipping total")
	    );
	  };

  const formatMoney = (sym, amount) => `${sym}${fmt2(amount)}`;

  const byKey = (items) => {
    const map = new Map();
    for (const it of items || []) map.set(it.key, it);
    return map;
  };

  const cssEscape = (s) => {
    if (window.CSS && typeof window.CSS.escape === "function") return window.CSS.escape(String(s));
    return String(s).replace(/[^a-zA-Z0-9_-]/g, "\\$&");
  };

	  const setTextComponent = (el, text) => {
	    if (!el) return;
	    const value = String(text ?? "");
	    el.textContent = value;
    try {
      el.setAttribute("value", value);
    } catch (_) {}
    // Some themes/components read from a `value` property.
    try {
      if ("value" in el) el.value = value;
	    } catch (_) {}
	  };

		  let suppressCartUiObserver = false;
		  let suppressCartUiObserverTimer = 0;
		  const updateCartUi = (cart) => {
		    suppressCartUiObserver = true;
		    window.clearTimeout(suppressCartUiObserverTimer);
		    try {
		      const itemsByKey = byKey(cart?.items || []);
		      // Prefer stable item rows with keys (newer Horizon). Fallback to generic rows if needed.
		      const keyedRows = Array.from(document.querySelectorAll("[data-key]"));
		      const rows = keyedRows.length ? keyedRows : Array.from(document.querySelectorAll("tbody .cart-items__table-row"));
	      let unkeyedIndex = 0;
	      let providerQuoteSum = 0;
	      let providerShopifySum = 0;
	      let sumSym = "";

	      for (const row of rows) {
	        const key = row.getAttribute && row.getAttribute("data-key");
	        let item = key ? itemsByKey.get(key) : null;
	        if (!item && Array.isArray(cart?.items) && row.closest && row.closest("tbody")) {
	          // Older markup without keys: best-effort mapping by visual order.
	          item = cart.items[unkeyedIndex++] || null;
	        }
	        if (!item) continue;

	        const props = item.properties || {};
	        if (!isProviderItem(props)) continue;

	        const { sym } = resolveCurrency(props);
	        const unit = resolveUnitAmount(props);
	        if (!Number.isFinite(unit)) continue;

	        const qty = Number.isFinite(item.quantity) ? item.quantity : 1;
	        const line = unit * qty;
	        providerQuoteSum += line;
	        const shopifyLineCents = Number.isFinite(item.final_line_price)
	          ? item.final_line_price
	          : Number.isFinite(item.final_price)
	            ? item.final_price * qty
	            : 0;
	        providerShopifySum += shopifyLineCents / 100;
	        sumSym = sumSym || sym;

	        // Unit price (in product info cell)
	        const unitEls = row.querySelectorAll ? row.querySelectorAll("[data-si-cart-unit-price]") : [];
	        for (const el of unitEls) setTextComponent(el, formatMoney(sym, unit));

	        // Line price (in right-most price cell). Prefer our hook, but fall back to common Horizon markup.
	        let lineEl = row.querySelector ? row.querySelector("[data-si-cart-line-price]") : null;
	        if (!lineEl && row.querySelector) {
	          lineEl =
	            row.querySelector(".cart-items__price text-component") ||
	            row.querySelector(".cart-items__price [data-cart-item-price]") ||
	            row.querySelector(".cart-items__price .price") ||
	            row.querySelector(".cart-items__price");
	        }
	        setTextComponent(lineEl, formatMoney(sym, line));
	      }

	      if (providerQuoteSum > 0) {
	        const cartTotalCents = Number.isFinite(cart?.total_price) ? cart.total_price : NaN;
	        const cartTotal = Number.isFinite(cartTotalCents) ? cartTotalCents / 100 : NaN;
	        const adjustedTotal = Number.isFinite(cartTotal) ? cartTotal - providerShopifySum + providerQuoteSum : providerQuoteSum;
	        const totalEls = document.querySelectorAll("[data-si-cart-total], [data-cart-subtotal]");
	        for (const el of totalEls) setTextComponent(el, formatMoney(sumSym || "€", adjustedTotal));
	      }
		    } finally {
		      // Keep suppression enabled until after MutationObserver microtasks run, so we don't
		      // trigger an update loop by reacting to our own DOM text/child changes.
		      window.clearTimeout(suppressCartUiObserverTimer);
		      suppressCartUiObserverTimer = window.setTimeout(() => {
		        suppressCartUiObserver = false;
		        suppressCartUiObserverTimer = 0;
		      }, 0);
		    }
		  };

		let lastCart = null;
		let lastCartAt = 0;
		let cartFetchPromise = null;

		const fetchCart = async () => {
		  if (lastCart && Date.now() - lastCartAt < 750) return lastCart;
		  if (cartFetchPromise) return cartFetchPromise;

		  cartFetchPromise = (async () => {
		    const r = await fetch("/cart.js", {
		      headers: { Accept: "application/json" },
		      cache: "no-store",
		    });
		    if (!r.ok) throw new Error(`Failed to fetch cart (${r.status})`);
		    const cart = await r.json();
		    lastCart = cart;
		    lastCartAt = Date.now();
		    return cart;
		  })();

		  try {
		    return await cartFetchPromise;
		  } finally {
		    cartFetchPromise = null;
		  }
		};

		  const resolveProxyBase = (cart) => {
		    for (const item of cart?.items || []) {
		      const props = item?.properties || {};
		      const base = String(getProp(props, "_proxy_base") || "").trim().replace(/\/+$/, "");
		      if (base) return base;
		    }
		    return "";
		  };

		  // Quotes can go stale (e.g. provider price changes). We refresh on cart/checkout so the worker
		  // can stay on the fast path (use stored totals) and avoid slow provider re-quotes at checkout.
		  const QUOTE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
		  const QUOTE_REFRESH_COOLDOWN_MS = 30 * 1000;
		  const quoteRefreshAttemptByKey = new Map(); // key -> { at, ok }
		  let providerRefreshPromise = null;

		  const parseNumber = (x, fallback = 0) => {
		    if (x === null || x === undefined) return fallback;
		    if (typeof x === "number") return Number.isFinite(x) ? x : fallback;
		    const s = String(x).trim().replace(",", ".").replace(/[^0-9.-]/g, "");
		    if (!s) return fallback;
		    const n = parseFloat(s);
		    return Number.isFinite(n) ? n : fallback;
		  };

		  const applyMargin = (amount, pct, fixed) => {
		    const a = parseMoney(amount);
		    if (!Number.isFinite(a)) return NaN;
		    const p = parseNumber(pct, 0);
		    const f = parseNumber(fixed, 0);
		    return a + a * (p / 100) + f;
		  };

		  const resolveMarginsFromProps = (props) => ({
		    productPct: parseNumber(getProp(props, "_margin_product_pct"), 0),
		    productFixed: parseNumber(getProp(props, "_margin_product_fixed"), 0),
		    shippingPct: parseNumber(getProp(props, "_margin_shipping_pct"), 0),
		    shippingFixed: parseNumber(getProp(props, "_margin_shipping_fixed"), 0),
		  });

		  // ISO2 -> ISO3 (op.connect expects ISO-3166-1 alpha-3)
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

		  const iso2ToIso3 = (code) => {
		    const c = String(code || "").trim().toUpperCase();
		    if (!c) return "";
		    if (c.length === 3) return c;
		    return ISO2_TO_ISO3[c] || c;
		  };

		  const resolveShipToCountryIso2FromProps = (props, fallback = "NL") => {
		    const raw =
		      getProp(props, "_ship_to_country") ||
		      getProp(props, "shipToCountryCode") ||
		      getProp(props, "ship_to_country") ||
		      getProp(props, "ShipToCountry") ||
		      getProp(props, "Ship to country") ||
		      getProp(props, "Ship to country code") ||
		      "";
		    const c = String(raw || fallback).trim().toUpperCase();
		    if (!c) return fallback;
		    if (c.length === 2) return c;
		    return c.slice(0, 2);
		  };

		  const inferOpconnectCountryIso3FromProps = (props) => {
		    const iso2 = resolveShipToCountryIso2FromProps(props, "NL");
		    const fromIso2 = iso2ToIso3(iso2);
		    if (fromIso2 && fromIso2.length === 3) return fromIso2;

		    const base = String(getProp(props, "_op_deeplink_base") || getProp(props, "_op_deeplink") || "").trim();
		    try {
		      const u = new URL(base);
		      const host = u.hostname.toLowerCase();
		      if (host.endsWith(".nl")) return "NLD";
		      if (host.endsWith(".de")) return "DEU";
		      if (host.endsWith(".be")) return "BEL";
		      if (host.endsWith(".fr")) return "FRA";
		      if (host.endsWith(".es")) return "ESP";
		      if (host.endsWith(".it")) return "ITA";
		      if (host.endsWith(".co.uk") || host.endsWith(".uk")) return "GBR";
		    } catch (_) {}

		    return "NLD";
		  };

		  const buildOpconnectDeepLinkFromProps = (props) => {
		    const base = String(getProp(props, "_op_deeplink_base") || getProp(props, "_op_deeplink") || "").trim();
		    if (!base) throw new Error("Missing _op_deeplink_base.");
		    const u = new URL(base);
		    const setParent = String(getProp(props, "_op_depvar_index_setparent") || "").trim();
		    if (!setParent) throw new Error("Missing _op_depvar_index_setparent.");
		    u.searchParams.set("depvar_index_setparent", setParent);

		    const reserved = new Set(["_op_deeplink_base", "_op_deeplink", "_op_depvar_index_setparent", "_op_shipping_service_id"]);
		    for (const [k, v] of Object.entries(props || {})) {
		      if (!k.startsWith("_op_")) continue;
		      if (reserved.has(k)) continue;
		      if (k.startsWith("_op_shipping_")) continue;
		      const param = k.slice(4);
		      const value = String(v ?? "").trim();
		      if (!param || !value) continue;
		      u.searchParams.set(param, value);
		    }
		    return u.toString();
		  };

		  const fetchJson = async (url, accept = "application/json") => {
		    const r = await fetch(url, { headers: { Accept: accept }, cache: "no-store" });
		    const text = await r.text();
		    let json = {};
		    try {
		      json = text ? JSON.parse(text) : {};
		    } catch (_) {
		      json = { raw: text };
		    }
		    if (!r.ok) {
		      const msg = json?.detail || json?.message || json?.error || text || `HTTP ${r.status}`;
		      throw new Error(String(msg));
		    }
		    return json;
		  };

		  const normalizeStickeritShippingMoney = (x) => {
		    if (x === null || x === undefined) return NaN;
		    if (typeof x === "number") {
		      if (!Number.isFinite(x)) return NaN;
		      return Number.isInteger(x) ? x / 100 : x;
		    }
		    const s = String(x).trim();
		    if (!s) return NaN;
		    if (/[.,]/.test(s)) return parseMoney(s);
		    const n = parseMoney(s);
		    return Number.isFinite(n) ? n / 100 : NaN;
		  };

		  const parseStickeritSizeProp = (sizeStr) => {
		    const raw = String(sizeStr || "").trim();
		    if (!raw) return null;
		    const m = raw.match(/(\d+(?:\.\d+)?)\s*[×x]\s*(\d+(?:\.\d+)?)\s*(mm|cm|in)\b/i);
		    if (!m) return null;
		    const w = m[1];
		    const h = m[2];
		    const unit = String(m[3] || "").trim().toLowerCase();
		    if (!w || !h || !unit) return null;
		    return { w, h, u: unit };
		  };

		  // Map UI material identifiers to StickerIt material SKUs (keep in sync with diecut-configurator.js).
		  const MATERIAL_SKU_MAP = {
		    "vinyl-holographic": "holographic",
		    "vinyl-glitter": "glitter",
		    "vinyl-mirror-silver": "mirror-silver",
		    "vinyl-mirror-gold": "mirror-gold",
		  };

		  const normalizeProviderName = (props) => {
		    const raw = String(getProp(props, "_provider") || getProp(props, "Provider") || "").trim().toLowerCase();
		    if (!raw) return "";
		    if (raw.includes("op.connect") || raw.includes("opconnect")) return "opconnect";
		    if (raw.includes("sticker")) return "stickerit";
		    if (raw.includes("probo")) return "probo";
		    return raw;
		  };

		  const refreshStickeritQuote = async (rawProps, proxyBase) => {
		    const props = rawProps && typeof rawProps === "object" ? { ...rawProps } : {};
		    const { productPct, productFixed, shippingPct, shippingFixed } = resolveMarginsFromProps(props);

		    const productSku = String(getProp(props, "StickerIt productSku") || getProp(props, "productSku") || "").trim();
		    const materialRaw = String(getProp(props, "Material") || getProp(props, "materialSku") || getProp(props, "material") || "").trim();
		    const materialSku = MATERIAL_SKU_MAP[materialRaw] || materialRaw;
		    const size = parseStickeritSizeProp(getProp(props, "Size"));
		    const qty = parseInt(String(getProp(props, "Qty") || "").trim(), 10);
		    const shipToCountryCode = resolveShipToCountryIso2FromProps(props, "NL");
		    const currencyCode = String(getProp(props, "_currency") || getProp(props, "StickerIt currency") || "EUR").trim().toUpperCase() || "EUR";

		    if (!productSku || !materialSku || !size || !Number.isFinite(qty) || qty <= 0) {
		      throw new Error("StickerIt: missing required cart properties to refresh quote.");
		    }

		    const quoteParams = new URLSearchParams({
		      productSku,
		      materialSku,
		      w: String(size.w),
		      h: String(size.h),
		      u: String(size.u),
		      qty: String(qty),
		      currencyCode,
		      shipToCountryCode,
		    });
		    const quote = await fetchJson(`${proxyBase}/stickers/quote?${quoteParams.toString()}`, "application/json");
		    const vendorProductTotal = parseMoney(quote?.priceIncTax ?? quote?.priceExTax ?? quote?.data?.total_price);
		    if (!Number.isFinite(vendorProductTotal)) throw new Error("StickerIt: quote returned no usable total.");

		    // Shipping (best-effort): refresh options and re-pick the stored shipping code if available.
		    let vendorShip = NaN;
		    let shipName = String(getProp(props, "Shipping") || "").trim();
		    let shipCurrency = String(getProp(props, "_shipping_currency") || currencyCode).trim().toUpperCase() || currencyCode;

		    try {
		      const params = new URLSearchParams({ countryCode: shipToCountryCode });
		      const storeHash = String(getProp(props, "_stickerit_store_hash") || "").trim();
		      if (storeHash) params.set("storeHash", storeHash);
		      const shipJson = await fetchJson(`${proxyBase}/stickers/shipping-config?${params.toString()}`, "application/json");
		      const shipArr = Array.isArray(shipJson)
		        ? shipJson
		        : Array.isArray(shipJson?.options)
		          ? shipJson.options
		          : Array.isArray(shipJson?.methods)
		            ? shipJson.methods
		            : Array.isArray(shipJson?.shippingOptions)
		              ? shipJson.shippingOptions
		              : shipJson && typeof shipJson === "object"
		                ? [shipJson]
		                : [];

		      const normalized = shipArr
		        .map((m, idx) => {
		          const code = String(m?.code || m?.id || m?.courier || m?.carrier || idx);
		          const name = String(m?.name || m?.label || m?.service || m?.courier || `Option ${idx + 1}`);
		          const currency = String(m?.currency || m?.currencyCode || currencyCode || "EUR").trim().toUpperCase() || currencyCode;
		          const priceIncRaw = m?.priceIncTax ?? m?.price_inc_tax ?? m?.priceIncVat ?? m?.price_inc_vat ?? m?.price;
		          const priceExRaw = m?.priceExTax ?? m?.price_ex_tax ?? m?.priceExVat ?? m?.price_ex_vat;
		          const priceIncTax = normalizeStickeritShippingMoney(priceIncRaw);
		          const priceExTax = normalizeStickeritShippingMoney(priceExRaw);
		          return { code, name, currency, priceIncTax, priceExTax };
		        })
		        .filter((o) => o.code);

		      const selectedCode = String(getProp(props, "_shipping_code") || "").trim();
		      const picked = selectedCode ? normalized.find((o) => String(o.code) === selectedCode) : null;
		      const shipPick = picked || normalized[0] || null;
		      shipName = shipPick?.name || shipName;
		      shipCurrency = shipPick?.currency || shipCurrency;
		      vendorShip = shipPick ? (Number.isFinite(shipPick.priceIncTax) ? shipPick.priceIncTax : shipPick.priceExTax) : NaN;
		    } catch (_) {
		      // Keep existing shipping totals if shipping refresh fails.
		      vendorShip = NaN;
		    }

		    const customerProductTotal = applyMargin(vendorProductTotal, productPct, productFixed);
		    if (!Number.isFinite(customerProductTotal)) throw new Error("StickerIt: unable to compute customer total.");

		    // If shipping refresh failed, preserve existing customer shipping (already includes margin).
		    let customerShipTotal = NaN;
		    if (Number.isFinite(vendorShip)) customerShipTotal = applyMargin(vendorShip, shippingPct, shippingFixed);
		    if (!Number.isFinite(customerShipTotal)) {
		      const shipCents = parseCents(getProp(props, "_shipping_total_cents"));
		      const shipRaw = Number.isFinite(shipCents) ? shipCents / 100 : parseMoney(getProp(props, "_shipping_total"));
		      customerShipTotal = Number.isFinite(shipRaw) ? shipRaw : NaN;
		    }

		    const customerGrand = Number.isFinite(customerShipTotal) ? customerProductTotal + customerShipTotal : customerProductTotal;
		    const code = String(quote?.currencyCode || currencyCode || "EUR").trim().toUpperCase() || currencyCode;
		    const sym = currencySymbolFromCode(code) || "€";

		    props["_currency"] = code;
		    props["StickerIt currency"] = code;
		    props["StickerIt quoted total inc tax"] = fmt2(vendorProductTotal);
		    props["_product_total"] = fmt2(customerProductTotal);
		    props["_product_total_cents"] = String(Math.round(customerProductTotal * 100));
		    props["_grand_total"] = fmt2(customerGrand);
		    props["_grand_total_cents"] = String(Math.round(customerGrand * 100));

		    if (Number.isFinite(customerShipTotal)) {
		      props["Shipping"] = shipName || props["Shipping"] || "";
		      props["_shipping_currency"] = shipCurrency || code;
		      props["_shipping_total"] = fmt2(customerShipTotal);
		      props["_shipping_total_cents"] = String(Math.round(customerShipTotal * 100));
		      props["Shipping total"] = `${sym}${fmt2(customerShipTotal)}`;
		    }

		    props["_quote_ts"] = String(Date.now());
		    return props;
		  };

		  const refreshOpconnectQuote = async (rawProps, proxyBase) => {
		    const props = rawProps && typeof rawProps === "object" ? { ...rawProps } : {};
		    const { productPct, productFixed, shippingPct, shippingFixed } = resolveMarginsFromProps(props);

		    const deepLink = buildOpconnectDeepLinkFromProps(props);
		    const country = inferOpconnectCountryIso3FromProps(props);
		    const params = new URLSearchParams({ country: String(country), articleDeepLink: String(deepLink) });
		    const resp = await fetchJson(`${proxyBase}/opconnect/pricing?${params.toString()}`, "application/json");

		    const totalObj = resp?.total || {};
		    const total = totalObj?.total || totalObj?.gross || null;
		    const vendorProductTotal = parseMoney(total?.amount ?? total?.value ?? resp?.totalAmount ?? resp?.total?.amount);
		    const currency = String(total?.currency || totalObj?.currency || resp?.currency || "EUR").trim().toUpperCase() || "EUR";
		    if (!Number.isFinite(vendorProductTotal)) throw new Error("op.connect: pricing returned no usable total.");

		    const shippingCosts = Array.isArray(resp?.shippingCosts) ? resp.shippingCosts : [];
		    const selectedId = String(getProp(props, "_op_shipping_service_id") || "").trim();
		    const picked = selectedId
		      ? shippingCosts.find((s) => String(s?.id || s?.code || "") === selectedId)
		      : null;
		    const shipPick = picked || shippingCosts[0] || null;
		    const vendorShip = parseMoney(shipPick?.cost?.amount);
		    const shipCurrency = String(shipPick?.cost?.currency || currency || "EUR").trim().toUpperCase() || currency;
		    const shipName = String(shipPick?.label || shipPick?.name || getProp(props, "Shipping") || "").trim();

		    const customerProductTotal = applyMargin(vendorProductTotal, productPct, productFixed);
		    if (!Number.isFinite(customerProductTotal)) throw new Error("op.connect: unable to compute customer total.");

		    let customerShipTotal = NaN;
		    if (Number.isFinite(vendorShip)) customerShipTotal = applyMargin(vendorShip, shippingPct, shippingFixed);

		    const customerGrand = Number.isFinite(customerShipTotal) ? customerProductTotal + customerShipTotal : customerProductTotal;
		    const sym = currencySymbolFromCode(currency) || "€";

		    props["OP currency"] = currency;
		    props["OP total (vendor)"] = fmt2(vendorProductTotal);
		    props["OP total"] = fmt2(customerProductTotal);
		    props["_currency"] = currency;
		    props["_product_total"] = fmt2(customerProductTotal);
		    props["_product_total_cents"] = String(Math.round(customerProductTotal * 100));
		    props["_grand_total"] = fmt2(customerGrand);
		    props["_grand_total_cents"] = String(Math.round(customerGrand * 100));

		    if (Number.isFinite(customerShipTotal)) {
		      props["Shipping"] = shipName || props["Shipping"] || "";
		      props["_shipping_currency"] = shipCurrency || currency;
		      props["_shipping_total"] = fmt2(customerShipTotal);
		      props["_shipping_total_cents"] = String(Math.round(customerShipTotal * 100));
		      props["Shipping total"] = `${sym}${fmt2(customerShipTotal)}`;
		    } else {
		      delete props["_shipping_total"];
		      delete props["_shipping_total_cents"];
		      delete props["Shipping total"];
		    }

		    props["_quote_ts"] = String(Date.now());
		    return props;
		  };

		  const cartChangeLine = async ({ id, quantity, properties }) => {
		    const endpoint =
		      (window.Theme && window.Theme.routes && window.Theme.routes.cart_change_url) || "/cart/change.js";
		    const body = JSON.stringify({ id, quantity, properties });
		    const r = await fetch(endpoint, {
		      method: "POST",
		      headers: { Accept: "application/json", "Content-Type": "application/json" },
		      body,
		    });
		    const json = await r.json().catch(() => ({}));
		    if (!r.ok) throw new Error(json?.description || json?.message || json?.error || `Cart update failed (${r.status})`);
		    return json;
		  };

		  const quoteAgeMs = (props) => {
		    const ts = parseInt(String(getProp(props, "_quote_ts") || "").trim(), 10);
		    if (!Number.isFinite(ts) || ts <= 0) return Infinity;
		    return Date.now() - ts;
		  };

		  const hasUsableTotals = (props) => Number.isFinite(resolveUnitAmount(props));

		  const refreshStaleProviderQuotes = async (cart, { reason = "prefetch", requireFresh = false } = {}) => {
		    if (!cartHasProviderItems(cart)) return { cart, refreshed: false, hardFailed: false };
		    const proxyBase = resolveProxyBase(cart);
		    if (!proxyBase) return { cart, refreshed: false, hardFailed: false };

		    if (providerRefreshPromise) return providerRefreshPromise;

		    providerRefreshPromise = (async () => {
		      let workingCart = cart;
		      let refreshed = false;
		      let hardFailed = false;

		      for (const it of workingCart?.items || []) {
		        const rawProps = it?.properties || {};
		        if (!isProviderItem(rawProps)) continue;

		        const age = quoteAgeMs(rawProps);
		        const hardStale = Number.isFinite(age) && age > QUOTE_TTL_MS;
		        const softStale = !Number.isFinite(age) || age === Infinity || hardStale;
		        const missingTotals = !hasUsableTotals(rawProps);

		        const shouldAttempt = missingTotals || softStale;
		        if (!shouldAttempt) continue;

		        const lastAttempt = quoteRefreshAttemptByKey.get(it.key);
		        if (lastAttempt && Date.now() - lastAttempt.at < QUOTE_REFRESH_COOLDOWN_MS) continue;

		        const provider = normalizeProviderName(rawProps);
		        if (provider !== "opconnect" && provider !== "stickerit") continue;

		        try {
		          const newProps =
		            provider === "opconnect"
		              ? await refreshOpconnectQuote(rawProps, proxyBase)
		              : await refreshStickeritQuote(rawProps, proxyBase);

		          const updated = await cartChangeLine({ id: it.key, quantity: it.quantity, properties: newProps });
		          quoteRefreshAttemptByKey.set(it.key, { at: Date.now(), ok: true });
		          lastCart = updated;
		          lastCartAt = Date.now();
		          workingCart = updated;
		          refreshed = true;
		        } catch (err) {
		          quoteRefreshAttemptByKey.set(it.key, { at: Date.now(), ok: false });
		          log("quote refresh failed", reason, it?.key, err?.message || String(err));

		          // If the quote is clearly stale (timestamp older than TTL) OR totals are missing,
		          // block checkout so we don't charge a stale/unknown price.
		          if (requireFresh && (hardStale || missingTotals)) hardFailed = true;
		        }
		      }

		      return { cart: workingCart, refreshed, hardFailed };
		    })();

		    try {
		      return await providerRefreshPromise;
		    } finally {
		      providerRefreshPromise = null;
		    }
		  };

		  const hasNonEmptyProp = (props, key) => {
		    const v = getProp(props, key);
		    if (v === null || v === undefined) return false;
		    return String(v).trim() !== "";
		  };

	  const normalizeProviderPropertiesForDraftOrder = (rawProps) => {
	    const props = rawProps && typeof rawProps === "object" ? { ...rawProps } : {};

	    if (!hasNonEmptyProp(props, "_provider")) {
	      const p = String(getProp(props, "Provider") || "").trim();
	      if (p) props["_provider"] = p.toLowerCase() === "op.connect" ? "opconnect" : p.toLowerCase();
	    }

	    const currencyCode = String(
	      getProp(props, "_currency") ||
	        getProp(props, "StickerIt currency") ||
	        getProp(props, "OP currency") ||
	        getProp(props, "_shipping_currency") ||
	        ""
	    )
	      .trim()
	      .toUpperCase();
	    if (currencyCode && !hasNonEmptyProp(props, "_currency")) props["_currency"] = currencyCode;

	    let product = parseMoney(getProp(props, "_product_total"));
	    if (!Number.isFinite(product)) product = parseMoney(getProp(props, "OP total"));
	    if (!Number.isFinite(product)) product = parseMoney(getProp(props, "Probo quoted total"));
	    if (!Number.isFinite(product)) product = parseMoney(getProp(props, "StickerIt quoted total inc tax"));
	    if (!Number.isFinite(product)) product = parseMoney(getProp(props, "OP total (vendor)"));

	    let shipping = parseMoney(getProp(props, "_shipping_total"));
	    if (!Number.isFinite(shipping)) shipping = parseMoney(getProp(props, "Shipping total"));

	    let grand = parseMoney(getProp(props, "_grand_total"));
	    if (!Number.isFinite(grand)) {
	      const grandCents = parseCents(getProp(props, "_grand_total_cents"));
	      if (Number.isFinite(grandCents)) grand = grandCents / 100;
	    }
	    if (!Number.isFinite(grand) && Number.isFinite(product) && Number.isFinite(shipping)) grand = product + shipping;
	    if (!Number.isFinite(grand)) grand = resolveUnitAmount(props);
	    if (!Number.isFinite(product) && Number.isFinite(grand) && Number.isFinite(shipping)) product = grand - shipping;

	    if (!Number.isFinite(shipping)) shipping = 0;
	    if (Number.isFinite(product) && !Number.isFinite(grand)) grand = product + shipping;

	    if (Number.isFinite(product) && !hasNonEmptyProp(props, "_product_total")) props["_product_total"] = fmt2(product);
	    if (Number.isFinite(product) && !hasNonEmptyProp(props, "_product_total_cents")) props["_product_total_cents"] = String(Math.round(product * 100));
	    if (Number.isFinite(shipping) && !hasNonEmptyProp(props, "_shipping_total")) props["_shipping_total"] = fmt2(shipping);
	    if (Number.isFinite(shipping) && !hasNonEmptyProp(props, "_shipping_total_cents")) props["_shipping_total_cents"] = String(Math.round(shipping * 100));
	    if (Number.isFinite(grand) && !hasNonEmptyProp(props, "_grand_total")) props["_grand_total"] = fmt2(grand);
	    if (Number.isFinite(grand) && !hasNonEmptyProp(props, "_grand_total_cents")) props["_grand_total_cents"] = String(Math.round(grand * 100));

	    return props;
	  };

		  const buildDraftOrderPayload = (cart) => {
		    const items = (cart?.items || []).map((it) => {
		      const rawProps = it?.properties || {};
		      const isProvider = Boolean(getProp(rawProps, "_proxy_base")) || isProviderItem(rawProps);
		      const props = isProvider ? normalizeProviderPropertiesForDraftOrder(rawProps) : rawProps;

		      // IMPORTANT: For provider-priced items, we must create Draft Orders using *custom line items*
		      // (title + price) on the backend. Sending a Shopify `variant_id` can cause Shopify to use
		      // the variant's (often 0) price, resulting in FREE checkout.
		      const out = {
		        quantity: it.quantity,
		        properties: props,
		        title: it.product_title || it.title || "",
		      };
		      if (!isProvider) out.variant_id = it.variant_id;
		      return out;
		    });

	    let currency = "";
	    for (const it of cart?.items || []) {
	      const props = it?.properties || {};
	      if (!isProviderItem(props)) continue;
      currency = String(getProp(props, "_currency") || getProp(props, "StickerIt currency") || getProp(props, "OP currency") || "").trim().toUpperCase();
      if (currency) break;
    }

    return {
      items,
      currency,
      note: "Created from storefront cart",
      requote: false,
      debug: DEBUG,
      force_shipping_line: true,
	    };
	  };

		  const cartHasProviderItems = (cart) =>
		    (cart?.items || []).some((it) => {
		      const props = it?.properties || {};
		      return Boolean(getProp(props, "_proxy_base")) || isProviderItem(props);
		    });

		  const DRAFT_CACHE_STORAGE_KEY = "si_draft_checkout_cache_v2";
		  const DRAFT_CACHE_TTL_MS = 10 * 60 * 1000;

		  const loadDraftCache = () => {
		    try {
		      const raw = localStorage.getItem(DRAFT_CACHE_STORAGE_KEY);
		      if (!raw) return { key: "", invoiceUrl: "", createdAt: 0 };
		      const parsed = JSON.parse(raw);
		      if (!parsed || typeof parsed !== "object") return { key: "", invoiceUrl: "", createdAt: 0 };
		      const createdAt = parseInt(String(parsed.createdAt || "0"), 10);
		      return {
		        key: typeof parsed.key === "string" ? parsed.key : "",
		        invoiceUrl: typeof parsed.invoiceUrl === "string" ? parsed.invoiceUrl : "",
		        createdAt: Number.isFinite(createdAt) ? createdAt : 0,
		      };
		    } catch (_) {
		      return { key: "", invoiceUrl: "", createdAt: 0 };
		    }
		  };

		  let draftCache = loadDraftCache();
		  const saveDraftCache = () => {
		    try {
		      localStorage.setItem(DRAFT_CACHE_STORAGE_KEY, JSON.stringify(draftCache));
		    } catch (_) {}
		  };

		  let draftPrefetchKey = "";
		  let draftPrefetchPromise = null;

		  const cartFingerprint = (cart) => {
		    try {
		      const items = (cart?.items || []).map((it) => {
		        const rawProps = it?.properties || {};
		        const isProvider = Boolean(getProp(rawProps, "_proxy_base")) || isProviderItem(rawProps);
		        if (!isProvider) return { k: it.key, q: it.quantity, v: it.variant_id };

		        const props = normalizeProviderPropertiesForDraftOrder(rawProps);
		        return {
		          k: it.key,
		          q: it.quantity,
		          v: it.variant_id,
		          pt: getProp(props, "_product_total_cents") || getProp(props, "_product_total") || "",
		          st: getProp(props, "_shipping_total_cents") || getProp(props, "_shipping_total") || "",
		          gt: getProp(props, "_grand_total_cents") || getProp(props, "_grand_total") || "",
		          c: getProp(props, "_currency") || "",
		          sc: getProp(props, "_shipping_code") || getProp(props, "_op_shipping_service_id") || "",
		        };
		      });
		      return JSON.stringify({ token: cart?.token || "", items });
		    } catch (_) {
		      return "";
		    }
		  };

		  const getCachedInvoiceUrlForKey = (key) => {
		    if (!key) return "";
		    if (!draftCache?.invoiceUrl || draftCache.key !== key) return "";
		    if (!draftCache.createdAt || Date.now() - draftCache.createdAt > DRAFT_CACHE_TTL_MS) return "";
		    return draftCache.invoiceUrl;
		  };

		  const setCachedInvoiceUrlForKey = (key, invoiceUrl) => {
		    if (!key || !invoiceUrl) return;
		    draftCache = { key, invoiceUrl, createdAt: Date.now() };
		    saveDraftCache();
		  };

		  const decorateInvoiceUrl = (rawUrl) => {
		    try {
		      const u = new URL(String(rawUrl), window.location.origin);
		      u.searchParams.set("si_draft", "1");
		      return u.toString();
		    } catch (_) {
		      return String(rawUrl || "");
		    }
		  };

		  const isCartContext = () => {
		    try {
		      if (String(window.location.pathname || "").startsWith("/cart")) return true;
		      const dialog = document.querySelector("cart-drawer-component dialog");
		      if (dialog && dialog.open) return true;
		    } catch (_) {}
		    return false;
		  };

		  const precreateDraftCheckout = async (cart) => {
		    if (!cartHasProviderItems(cart)) return "";
		    if (!isCartContext()) return "";
		    const proxyBase = resolveProxyBase(cart);
		    if (!proxyBase) return "";

		    const key = cartFingerprint(cart);
		    const cached = getCachedInvoiceUrlForKey(key);
		    if (cached) return cached;

		    if (draftPrefetchPromise && draftPrefetchKey === key) return draftPrefetchPromise;

		    const payload = buildDraftOrderPayload(cart);
		    payload.note = "Prefetched from storefront cart";

		    draftPrefetchKey = key;
		    draftPrefetchPromise = (async () => {
		      const ac = new AbortController();
		      const timeout = window.setTimeout(() => ac.abort(), 15000);
		      try {
		        const r = await fetch(`${proxyBase}/shopify/draft-order`, {
		          method: "POST",
		          headers: { Accept: "application/json", "Content-Type": "application/json" },
		          body: JSON.stringify(payload),
		          signal: ac.signal,
		        });
		        const json = await r.json().catch(() => ({}));
		        if (!r.ok || !json?.invoice_url) throw new Error(json?.error || json?.message || `Failed to prefetch checkout (${r.status}).`);
		        const invoiceUrl = decorateInvoiceUrl(json.invoice_url);
		        setCachedInvoiceUrlForKey(key, invoiceUrl);
		        log("draft-order prefetch response", r.status, json);
		        return invoiceUrl;
		      } finally {
		        window.clearTimeout(timeout);
		        if (draftPrefetchKey === key) {
		          draftPrefetchKey = "";
		          draftPrefetchPromise = null;
		        }
		      }
		    })().catch((err) => {
		      log("draft-order prefetch failed", err?.message || String(err));
		      return "";
		    });

		    return draftPrefetchPromise;
		  };

		  const debounce = (fn, ms = 120) => {
		    let t;
		    return (...args) => {
		      window.clearTimeout(t);
	      t = window.setTimeout(() => fn(...args), ms);
	    };
	  };

			  const refreshNetwork = debounce(async () => {
			    const hasCartUi =
			      Boolean(document.getElementById("cart-form")) || Boolean(document.querySelector("cart-drawer-component dialog"));
			    if (!hasCartUi) return;
			    try {
			      const cart = await fetchCart();
			      updateCartUi(cart);

			      let nextCart = cart;
			      try {
			        const refreshed = await refreshStaleProviderQuotes(cart, { reason: "prefetch", requireFresh: false });
			        if (refreshed?.cart) nextCart = refreshed.cart;
			        if (refreshed?.refreshed) updateCartUi(nextCart);
			      } catch (_) {}

			      precreateDraftCheckout(nextCart);
			    } catch (_) {}
			  }, 180);

		  const refreshUiFromCache = debounce(() => {
		    if (suppressCartUiObserver) return;
		    if (!lastCart) return;
		    updateCartUi(lastCart);
		  }, 80);

		  const onInitialCartPage = () => {
		    if (String(window.location.pathname || "").startsWith("/cart")) refreshNetwork();
		  };

		  document.addEventListener("DOMContentLoaded", onInitialCartPage);
		  document.addEventListener("cart:update", refreshNetwork);
		  window.addEventListener("pageshow", onInitialCartPage);

	  // When the drawer is opened, the theme may re-render/morph content.
	  document.addEventListener(
	    "click",
	    (e) => {
	      const trigger = e.target && e.target.closest ? e.target.closest("[data-testid='cart-drawer-trigger']") : null;
	      if (!trigger) return;
	      window.setTimeout(refreshNetwork, 200);
	    },
	    true
	  );

	  // As a safety net, observe cart UI changes and refresh the displayed quote totals.
	  const setupObservers = () => {
	    const dialog = document.querySelector("cart-drawer-component dialog");
	    const cartForm = document.getElementById("cart-form");
	    const targets = [dialog, cartForm].filter(Boolean);
	    if (!targets.length) return;

	    const obs = new MutationObserver(() => {
	      if (suppressCartUiObserver) return;
	      refreshUiFromCache();
	    });
	    for (const t of targets) obs.observe(t, { childList: true, subtree: true });

	    if (dialog) {
	      const openObs = new MutationObserver(() => {
	        if (dialog.open) refreshNetwork();
	      });
	      openObs.observe(dialog, { attributes: true, attributeFilter: ["open"] });
	      if (dialog.open) refreshNetwork();
	    }
	  };
	  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", setupObservers);
	  else setupObservers();

  const setInlineCheckoutError = (msg) => {
    const text = String(msg || "").trim();
    const ctas = document.querySelector(".cart__ctas");
    if (!ctas) return;
    let el = ctas.querySelector("#si-checkout-error");
    if (!el) {
      el = document.createElement("p");
      el.id = "si-checkout-error";
      el.className = "si-checkout-error";
      el.style.margin = "10px 0 0";
      el.style.fontSize = "14px";
      el.style.color = "#b00020";
      ctas.appendChild(el);
    }
    el.textContent = text;
    el.hidden = !text;
  };

	  const friendlyCheckoutError = (msg) => {
    const text = String(msg || "").trim();
    if (!text) return "Checkout failed. Please try again.";

    if (text.includes("Missing SHOPIFY_ADMIN_ACCESS_TOKEN")) {
      return (
        "Checkout isn’t configured yet.\n\n" +
        "Your Cloudflare Worker needs Shopify Admin API access to create a Draft Order checkout.\n" +
        "Set these Worker env vars and try again:\n" +
        "- SHOPIFY_SHOP_DOMAIN=aj-diecut-demo.myshopify.com\n" +
        "- SHOPIFY_ADMIN_ACCESS_TOKEN=shpat_...\n\n" +
        "Docs: /docs/checkout-setup.md"
      );
    }

    if (text.includes("Missing SHOPIFY_SHOP_DOMAIN")) {
      return (
        "Checkout isn’t configured yet.\n\n" +
        "Set Cloudflare Worker env var:\n" +
        "- SHOPIFY_SHOP_DOMAIN=aj-diecut-demo.myshopify.com\n\n" +
        "Docs: /docs/checkout-setup.md"
      );
    }

    if (text.includes("Blocked by origin policy")) {
      return (
        "Checkout request blocked by origin policy.\n\n" +
        "Set Cloudflare Worker env var SHOPIFY_STOREFRONT_ORIGINS to your storefront origin, e.g.:\n" +
        "- SHOPIFY_STOREFRONT_ORIGINS=https://aj-diecut-demo.myshopify.com\n\n" +
        "Docs: /docs/checkout-setup.md"
      );
    }

    return text;
  };

		  // Redirect checkout through a draft order so checkout totals match provider quotes.
		  let checkoutInFlight = false;
		  const startDraftCheckout = async (btn, event) => {
	    if (checkoutInFlight) {
	      event?.preventDefault?.();
	      event?.stopPropagation?.();
	      return;
    }
	    checkoutInFlight = true;
	    event?.preventDefault?.();
	    event?.stopPropagation?.();
	    event?.stopImmediatePropagation?.();
	    setInlineCheckoutError("");

		    const setButtonText = (text) => {
		      if (!btn) return;
		      if (btn instanceof HTMLInputElement) btn.value = text;
		      else btn.textContent = text;
		    };
		    const originalText = btn ? (btn instanceof HTMLInputElement ? btn.value : btn.textContent) : "";

		    if (btn) {
		      try {
		        btn.setAttribute("aria-busy", "true");
		      } catch (_) {}
		      if ("disabled" in btn) btn.disabled = true;
		      setButtonText("Preparing checkout…");
		    }

		    // Shopify Checkout cannot be rendered inside an iframe (theme editor preview).
		    // Open a placeholder tab *synchronously* so popup blockers don't stop us later.
		    const embedded = isEmbedded();
		    let popup = null;
	    if (embedded) {
	      try {
	        popup = window.open("about:blank", "_blank");
	        if (popup && popup.document) {
	          popup.document.title = "Redirecting to checkout…";
	          popup.document.body.innerHTML = "<p style=\"font-family: system-ui; padding: 24px;\">Redirecting to checkout…</p>";
	        }
	      } catch (_) {
	        popup = null;
	      }
	    }

	    const restoreBtn = () => {
	      checkoutInFlight = false;
	      if (!btn) return;
	      try {
	        btn.removeAttribute("aria-busy");
	      } catch (_) {}
	      if ("disabled" in btn) btn.disabled = false;
	      setButtonText(originalText);
	    };

	    let cart;
	    try {
	      cart = lastCart && Date.now() - lastCartAt < 5000 ? lastCart : await fetchCart();
	    } catch (err) {
	      if (popup && !popup.closed) popup.close();
	      const msg = err?.message || "Couldn't read your cart. Please refresh and try again.";
	      setInlineCheckoutError(msg);
	      window.alert(msg);
	      restoreBtn();
	      return;
	    }

			    if (!cartHasProviderItems(cart)) {
			      if (popup && !popup.closed) {
			        popup.location.href = "/checkout";
			        restoreBtn();
			        return;
			      }
			      if (embedded) {
			        window.alert("Checkout can’t open inside the theme editor preview. Open the store preview in a new tab and try again.");
			        restoreBtn();
			        return;
			      }
			      navigate("/checkout");
			      restoreBtn();
			      return;
			    }

			    const proxyBase = resolveProxyBase(cart);
			    if (!proxyBase) {
			      if (popup && !popup.closed) popup.close();
			      const msg = "Checkout is not configured yet (missing proxy base). Please add the product again from its configurator page.";
			      setInlineCheckoutError(msg);
			      window.alert(msg);
			      restoreBtn();
			      return;
			    }

			    // Refresh stale provider quotes before creating the draft order so checkout is both fast and correct.
			    if (btn) setButtonText("Refreshing prices…");
			    let refreshedCart = cart;
			    try {
			      const refreshed = await refreshStaleProviderQuotes(cart, { reason: "checkout", requireFresh: true });
			      if (refreshed?.cart) refreshedCart = refreshed.cart;
			      if (refreshed?.refreshed) updateCartUi(refreshedCart);
			      if (refreshed?.hardFailed) {
			        if (popup && !popup.closed) popup.close();
			        const msg = "Your quote has expired and we couldn’t refresh prices right now. Please try again in a moment.";
			        setInlineCheckoutError(msg);
			        window.alert(msg);
			        restoreBtn();
			        return;
			      }
			    } catch (err) {
			      // If refresh fails unexpectedly, proceed with existing stored totals.
			      log("quote refresh error", err?.message || String(err));
			    }
			    cart = refreshedCart;

				    if (btn) {
				      setButtonText("Redirecting…");
				    }

		    const openInvoice = (invoiceUrl) => {
		      const target = String(invoiceUrl || "").trim();
		      if (!target) return;
		      if (popup && !popup.closed) {
		        popup.location.href = target;
		        restoreBtn();
		        return;
		      }
		      if (embedded) {
		        const msg = "Checkout can’t open inside the theme editor preview. Open the store preview in a new tab and try again.";
		        setInlineCheckoutError(msg);
		        window.alert(msg);
		        restoreBtn();
		        return;
		      }
		      navigate(target);
		      window.setTimeout(() => {
		        restoreBtn();
		      }, 3000);
		    };

		    const cartKey = cartFingerprint(cart);
		    const cachedInvoiceUrl = getCachedInvoiceUrlForKey(cartKey);
		    if (cachedInvoiceUrl) {
		      openInvoice(cachedInvoiceUrl);
		      return;
		    }

		    if (draftPrefetchPromise && draftPrefetchKey === cartKey) {
		      const prefetchedUrl = await draftPrefetchPromise.catch(() => "");
		      if (prefetchedUrl) {
		        openInvoice(prefetchedUrl);
		        return;
		      }
		    }

		    try {
		      const payload = buildDraftOrderPayload(cart);
		      log("draft-order payload", payload);
	      const ac = new AbortController();
      const timeout = window.setTimeout(() => ac.abort(), 15000);
      let r;
      try {
        r = await fetch(`${proxyBase}/shopify/draft-order`, {
          method: "POST",
          headers: { Accept: "application/json", "Content-Type": "application/json" },
          body: JSON.stringify(payload),
          signal: ac.signal,
        });
      } finally {
        window.clearTimeout(timeout);
	      }
		      const json = await r.json().catch(() => ({}));
		      log("draft-order response", r.status, json);
		      if (!r.ok || !json?.invoice_url) throw new Error(json?.error || json?.message || "Failed to create checkout.");
		      const invoiceUrl = decorateInvoiceUrl(json.invoice_url);
		      setCachedInvoiceUrlForKey(cartKey, invoiceUrl);
		      openInvoice(invoiceUrl);
	    } catch (err) {
	      if (popup && !popup.closed) popup.close();
	      restoreBtn();
	      const msg = friendlyCheckoutError(err?.message || String(err));
      setInlineCheckoutError(msg);
      window.alert(msg);
	    }
		  };

	  const closestComposed = (event, selector) => {
	    const path = typeof event?.composedPath === "function" ? event.composedPath() : [];
	    for (const node of path) {
	      if (!(node instanceof Element)) continue;
	      if (node.matches && node.matches(selector)) return node;
	      if (node.closest) {
	        const found = node.closest(selector);
	        if (found) return found;
	      }
	    }
	    const target = event?.target;
	    if (target instanceof Element && target.closest) return target.closest(selector);
	    return null;
	  };

	  window.addEventListener(
	    "click",
	    (e) => {
	      const btn = closestComposed(e, "button[name='checkout'], input[name='checkout'], #checkout, button.cart__checkout-button");
	      if (btn) {
	        startDraftCheckout(btn, e);
	        return;
	      }

	      // Some themes render checkout as an <a href="/checkout"> link.
	      const link = closestComposed(e, "a[href]");
	      const href = link ? String(link.getAttribute("href") || "").trim() : "";
	      if (link && href && (href === "/checkout" || href.startsWith("/checkout?") || href.includes("/checkout"))) {
	        startDraftCheckout(link, e);
	      }
	    },
	    true
	  );

	  window.addEventListener(
	    "submit",
	    (e) => {
	      const form = e.target instanceof HTMLFormElement ? e.target : closestComposed(e, "form");
	      if (!(form instanceof HTMLFormElement)) return;
	      if (form.id !== "cart-form") return;
	      const submitter = e.submitter && e.submitter instanceof HTMLElement ? e.submitter : null;
	      const checkoutSelector = "button[name='checkout'], input[name='checkout'], #checkout";
	      const btn =
	        submitter && submitter.matches && submitter.matches(checkoutSelector)
	          ? submitter
	          : form.querySelector(checkoutSelector);
	      startDraftCheckout(btn, e);
	    },
	    true
	  );
})();
