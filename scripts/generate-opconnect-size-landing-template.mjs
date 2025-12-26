#!/usr/bin/env node
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith("--")) continue;

    const eqIdx = arg.indexOf("=");
    if (eqIdx !== -1) {
      const key = arg.slice(2, eqIdx);
      const value = arg.slice(eqIdx + 1);
      out[key] = value;
      continue;
    }

    const key = arg.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith("--")) {
      out[key] = true;
      continue;
    }
    out[key] = next;
    i++;
  }
  return out;
}

function hash6(input) {
  return crypto.createHash("sha1").update(String(input)).digest("base64url").slice(0, 6);
}

function makeUniqueId(prefix, raw, used) {
  const base = `${prefix}_${hash6(raw)}`;
  if (!used.has(base)) {
    used.add(base);
    return base;
  }
  for (let i = 2; i < 9999; i++) {
    const attempt = `${base}_${i}`;
    if (!used.has(attempt)) {
      used.add(attempt);
      return attempt;
    }
  }
  throw new Error(`Too many ID collisions for ${base}`);
}

function toBool(v, fallback) {
  if (v === undefined) return fallback;
  if (typeof v === "boolean") return v;
  const s = String(v).trim().toLowerCase();
  if (!s) return fallback;
  if (s === "1" || s === "true" || s === "yes" || s === "y") return true;
  if (s === "0" || s === "false" || s === "no" || s === "n") return false;
  return fallback;
}

function optString(v) {
  if (v === undefined || v === null) return "";
  if (v === true || v === false) return "";
  return String(v).trim();
}

function stripBom(s) {
  const str = String(s ?? "");
  return str.charCodeAt(0) === 0xfeff ? str.slice(1) : str;
}

function parseJsonFlexible(raw) {
  const txt = stripBom(String(raw ?? "")).trim();
  if (!txt) return null;
  let parsed = JSON.parse(txt);
  if (typeof parsed === "string") {
    const inner = stripBom(parsed).trim();
    if (inner) parsed = JSON.parse(inner);
  }
  return parsed;
}

function parseMetafieldPath(raw) {
  const s = String(raw ?? "").trim();
  const parts = s.split(".").map((p) => p.trim()).filter(Boolean);
  if (parts.length !== 2) throw new Error(`Invalid metafield path "${s}" (expected namespace.key).`);
  return { namespace: parts[0], key: parts[1] };
}

function normalizeShopDomain(raw) {
  const s = String(raw ?? "").trim();
  if (!s) return "";
  try {
    const u = new URL(s.includes("://") ? s : `https://${s}`);
    return u.host;
  } catch {
    return s;
  }
}

function firstEnv(...keys) {
  for (const k of keys.flat()) {
    const v = process.env[k];
    if (v && String(v).trim()) return String(v).trim();
  }
  return "";
}

async function shopifyGraphql({ shop, token, apiVersion, query, variables }) {
  const domain = normalizeShopDomain(shop);
  if (!domain) throw new Error("Missing Shopify shop domain.");
  if (!token) throw new Error("Missing Shopify Admin API access token.");

  const ver = String(apiVersion || "2024-10").trim() || "2024-10";
  const url = `https://${domain}/admin/api/${ver}/graphql.json`;

  const res = await fetch(url, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      "X-Shopify-Access-Token": token,
    },
    body: JSON.stringify({ query, variables }),
  });

  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch (err) {
    throw new Error(`Shopify GraphQL: invalid JSON response (HTTP ${res.status}).`);
  }

  if (json?.errors?.length) {
    const msg = json.errors.map((e) => e?.message).filter(Boolean).join("; ") || "Unknown GraphQL error.";
    throw new Error(`Shopify GraphQL error: ${msg}`);
  }

  if (!res.ok) throw new Error(`Shopify GraphQL request failed (HTTP ${res.status}).`);
  return json?.data;
}

async function fetchPageMetafield({ shop, token, apiVersion, handle, namespace, key }) {
  const querySearch = `query PageMetafieldSearch($query: String!, $namespace: String!, $key: String!) {
    pages(first: 1, query: $query) {
      nodes {
        id
        handle
        title
        metafield(namespace: $namespace, key: $key) {
          id
          type
          value
        }
      }
    }
  }`;

  try {
    const data = await shopifyGraphql({
      shop,
      token,
      apiVersion,
      query: querySearch,
      variables: { query: `handle:${handle}`, namespace, key },
    });

    const page = data?.pages?.nodes?.[0];
    if (!page) throw new Error(`No Shopify page found with handle "${handle}".`);
    const mf = page?.metafield;
    if (!mf) throw new Error(`Page "${handle}" is missing metafield ${namespace}.${key}.`);
    return mf;
  } catch (err) {
    const msg = String(err?.message || "");
    const noQueryArg =
      msg.includes("pages") &&
      msg.includes("query") &&
      (msg.includes("doesn't accept argument") || msg.includes("Unknown argument"));
    if (!noQueryArg) throw err;
  }

  // Fallback for Admin API versions/schemas that don't support `pages(query: ...)`.
  const listPages = `query PageList($first: Int!, $after: String) {
    pages(first: $first, after: $after) {
      edges {
        node {
          id
          handle
          title
        }
      }
      pageInfo {
        hasNextPage
        endCursor
      }
    }
  }`;

  const targetHandle = String(handle || "").trim();
  let after = null;
  let pageId = "";

  for (let i = 0; i < 200; i++) {
    const data = await shopifyGraphql({
      shop,
      token,
      apiVersion,
      query: listPages,
      variables: { first: 250, after },
    });

    const edges = Array.isArray(data?.pages?.edges) ? data.pages.edges : [];
    for (const edge of edges) {
      const node = edge?.node;
      if (!node) continue;
      if (String(node.handle || "") === targetHandle) {
        pageId = String(node.id || "");
        break;
      }
    }
    if (pageId) break;

    const pageInfo = data?.pages?.pageInfo;
    if (!pageInfo?.hasNextPage) break;
    const next = String(pageInfo?.endCursor || "");
    if (!next) break;
    after = next;
  }

  if (!pageId) throw new Error(`No Shopify page found with handle "${targetHandle}".`);

  const queryById = `query PageMetafieldById($id: ID!, $namespace: String!, $key: String!) {
    node(id: $id) {
      __typename
      ... on Page {
        id
        handle
        title
        metafield(namespace: $namespace, key: $key) {
          id
          type
          value
        }
      }
    }
  }`;

  const data = await shopifyGraphql({
    shop,
    token,
    apiVersion,
    query: queryById,
    variables: { id: pageId, namespace, key },
  });

  const page = data?.node;
  const mf = page?.metafield;
  if (!mf) throw new Error(`Page "${targetHandle}" is missing metafield ${namespace}.${key}.`);
  return mf;
}

function normalizeSizeMap(obj) {
  if (!obj || typeof obj !== "object") return { map: {}, sizes: {} };
  const sizes = obj.sizes && typeof obj.sizes === "object" ? obj.sizes : null;
  if (sizes) return { map: obj, sizes };
  return { map: { sizes: obj }, sizes: obj };
}

function classify({ sizeKey, entry, delimiter }) {
  const labelRaw = String(entry?.label || sizeKey || "").trim();
  const lower = labelRaw.toLowerCase();
  const explicitGroup = String(entry?.group || "").trim();

  let groupName = "Speciale formaten";
  let tileLabel = labelRaw || String(sizeKey || "");

  if (explicitGroup) {
    groupName = explicitGroup;
  } else if (delimiter && labelRaw.includes(delimiter)) {
    const parts = labelRaw.split(delimiter).map((p) => p.trim()).filter(Boolean);
    if (parts.length) {
      groupName = parts[0] || groupName;
      tileLabel = parts[parts.length - 1] || tileLabel;
    }
  } else if (lower.includes("vierkant") || lower.includes("square")) {
    groupName = "Vierkant";
  } else if (lower.includes("rond") || lower.includes("round")) {
    groupName = "Rond";
    if (labelRaw.includes(", ")) tileLabel = labelRaw.split(", ").slice(-1)[0].trim();
  } else if (lower.includes("ovaal") || lower.includes("oval")) {
    groupName = "Ovaal";
    tileLabel = tileLabel
      .replace(/^Ovaal\s+/i, "")
      .replace(/^Oval\s+/i, "")
      .trim();
  } else {
    const first = lower.slice(0, 1);
    const second = lower.slice(1, 2);
    if (labelRaw === "DL") {
      groupName = lower.includes("half") ? "Speciale formaten" : "DIN-formaten";
    } else if (first === "a" && "0123456789".includes(second)) {
      groupName = lower.includes("half") ? "Speciale formaten" : "DIN-formaten";
    }
  }

  return { groupName, tileLabel };
}

function buildTemplate({ handle, map, sizes, opts }) {
  const delimiter = String(map?.labelDelimiter || map?.delimiter || "...").trim() || "...";
  const preferredGroups = ["Rond", "Ovaal", "Vierkant", "DIN-formaten", "Speciale formaten"];

  const groups = new Map();
  const orderSeen = [];

  for (const [sizeKey, entry] of Object.entries(sizes || {})) {
    const { groupName, tileLabel } = classify({ sizeKey, entry, delimiter });
    if (!groups.has(groupName)) {
      groups.set(groupName, []);
      orderSeen.push(groupName);
    }
    groups.get(groupName).push({ sizeKey, entry, tileLabel, groupName });
  }

  const groupOrder = [
    ...preferredGroups.filter((g) => groups.has(g)),
    ...orderSeen.filter((g) => !preferredGroups.includes(g)),
  ];

  const usedIds = new Set();
  const blocks = {};
  const blockOrder = [];

  for (const groupName of groupOrder) {
    const groupId = makeUniqueId("group", `${handle}:${groupName}`, usedIds);
    blocks[groupId] = {
      type: "group",
      settings: {
        title: groupName,
        description: "",
      },
    };
    blockOrder.push(groupId);

    const tiles = groups.get(groupName) || [];
    for (const t of tiles) {
      const dims = String(t.entry?.dimensions || "").trim();
      const tileId = makeUniqueId("tile", `${handle}:${groupName}:${t.sizeKey}`, usedIds);
      blocks[tileId] = {
        type: "tile",
        settings: {
          label: t.tileLabel || String(t.entry?.label || t.sizeKey || "").trim(),
          description: "",
          dimensions: dims,
          size_key: String(t.sizeKey || "").trim(),
          image: "",
          url: "",
        },
      };
      blockOrder.push(tileId);
    }
  }

  const heroHeading = String(opts.heroHeading || "").trim();
  const sidebarMenu = String(opts.sidebarMenu || "").trim();
  const metafield = String(opts.metafield || "custom.opconnect_size_map").trim();
  const productUrl = opts.productUrl ? String(opts.productUrl).trim() : "";

  return {
    sections: {
      main: {
        type: "opconnect-size-landing",
        blocks,
        block_order: blockOrder,
        settings: {
          size_map_metafield: metafield,
          product_url: productUrl,
          hero_heading: heroHeading,
          show_group_nav: toBool(opts.showGroupNav, true),
          sidebar_menu: sidebarMenu,
        },
      },
    },
    order: ["main"],
  };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    process.stdout.write(
      [
        "Usage:",
        "  node scripts/generate-opconnect-size-landing-template.mjs --handle <page-handle> [--map <size-map.json>]",
        "",
        "Options:",
        "  --map <path>                Local size map JSON file (optional if fetching from Shopify)",
        "  --shop <domain>             Shopify shop domain for metafield fetch (or env SHOPIFY_STORE_DOMAIN/SHOPIFY_SHOP)",
        "  --token <token>             Shopify Admin API access token (or env SHOPIFY_ADMIN_API_ACCESS_TOKEN)",
        "  --api-version <ver>         Shopify Admin API version (default: 2024-10)",
        "  --output <path>             Output template JSON path (default: templates/page.<handle>.json)",
        "  --product-url <url>         Target Shopify product URL (default: blank => /products/<page-handle>)",
        "  --hero-heading <text>       Hero heading (default: blank => page title)",
        "  --metafield <ns.key>        Page metafield for size map (default: custom.opconnect_size_map)",
        "  --show-group-nav <bool>     true/false (default: true)",
        "  --sidebar-menu <handle>     Link list handle (optional)",
      ].join("\n") + "\n"
    );
    return;
  }

  const handle = String(opts.handle || "").trim();
  if (!handle) throw new Error("Missing --handle <page-handle>.");

  const metafieldPath = String(opts.metafield || "custom.opconnect_size_map").trim() || "custom.opconnect_size_map";

  const rawMapArg = optString(opts.map || opts.input);
  const mapArgLower = rawMapArg.toLowerCase();
  const mapPath = mapArgLower === "metafield" || mapArgLower === "page-metafield" || mapArgLower === "shopify" ? "" : rawMapArg;

  let parsed;
  if (mapPath) {
    const raw = await fs.readFile(mapPath, "utf8");
    parsed = parseJsonFlexible(raw);
    if (!parsed || typeof parsed !== "object") throw new Error(`Invalid JSON in ${mapPath}.`);
  } else {
    const shop = optString(opts.shop) || firstEnv("SHOPIFY_STORE_DOMAIN", "SHOPIFY_SHOP", "SHOPIFY_STORE");
    const token = optString(opts.token) || optString(opts["admin-token"]) || firstEnv("SHOPIFY_ADMIN_API_ACCESS_TOKEN", "SHOPIFY_ACCESS_TOKEN");
    const apiVersion = optString(opts["api-version"]) || firstEnv("SHOPIFY_ADMIN_API_VERSION") || "2024-10";

    if (!shop || !token) {
      throw new Error(
        [
          "Missing --map <size-map.json> and missing Shopify credentials for metafield fetch.",
          "Provide either:",
          "  - --map <path> (local JSON file), OR",
          `  - --shop <domain> --token <token> to fetch ${metafieldPath} from page "${handle}".`,
          "",
          "Env fallbacks:",
          "  SHOPIFY_STORE_DOMAIN / SHOPIFY_SHOP / SHOPIFY_STORE",
          "  SHOPIFY_ADMIN_API_ACCESS_TOKEN / SHOPIFY_ACCESS_TOKEN",
        ].join("\n")
      );
    }

    const { namespace, key } = parseMetafieldPath(metafieldPath);
    const mf = await fetchPageMetafield({ shop, token, apiVersion, handle, namespace, key });

    const mfValue = mf?.value;
    parsed = parseJsonFlexible(mfValue);
    if (!parsed || typeof parsed !== "object") {
      const type = String(mf?.type || "").trim() || "unknown";
      throw new Error(`Metafield ${metafieldPath} on page "${handle}" is not valid JSON (type: ${type}).`);
    }
  }

  const { map, sizes } = normalizeSizeMap(parsed);
  const template = buildTemplate({ handle, map, sizes, opts: {
    productUrl: opts["product-url"],
    heroHeading: opts["hero-heading"],
    metafield: metafieldPath,
    showGroupNav: opts["show-group-nav"],
    sidebarMenu: opts["sidebar-menu"],
  } });

  const outPath = String(opts.output || path.join("templates", `page.${handle}.json`));
  const header =
    "/*\n" +
    " * ------------------------------------------------------------\n" +
    " * IMPORTANT: The contents of this file are auto-generated.\n" +
    " *\n" +
    " * This file may be updated by the Shopify admin theme editor\n" +
    " * or related systems. Please exercise caution as any changes\n" +
    " * made to this file may be overwritten.\n" +
    " * ------------------------------------------------------------\n" +
    " */\n";

  const json = header + JSON.stringify(template, null, 2) + "\n";
  await fs.mkdir(path.dirname(outPath), { recursive: true });
  await fs.writeFile(outPath, json, "utf8");
  process.stdout.write(`Wrote ${outPath}\n`);
}

main().catch((err) => {
  console.error(err?.stack || err);
  process.exitCode = 1;
});
