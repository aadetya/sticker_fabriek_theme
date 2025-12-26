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

function makeStableId(prefix, raw, used) {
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

function stripBom(s) {
  if (!s) return "";
  return s.charCodeAt(0) === 0xfeff ? s.slice(1) : s;
}

function splitLeadingCommentHeader(src) {
  const s = stripBom(String(src || ""));
  const m = s.match(/^\s*\/\*[\s\S]*?\*\/\s*/);
  if (!m) return { header: "", jsonText: s };
  return { header: m[0], jsonText: s.slice(m[0].length) };
}

function normalizeWhitespace(s) {
  return String(s || "").trim().replace(/\s+/g, " ");
}

function cleanShopByLabel(raw, fallback) {
  const v = normalizeWhitespace(raw);
  if (!v) return fallback;
  return v.replace(/\bshop by\b/i, "").trim() || fallback;
}

function parseLines(raw) {
  return String(raw || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
}

function parseLineParts(line) {
  const [a, b] = String(line || "").split("|");
  const label = normalizeWhitespace(a);
  const value = normalizeWhitespace(b);
  return { label, value };
}

function appendQuery(url, key, value) {
  const base = String(url || "").trim() || "/pages/browse";
  const sep = base.includes("?") ? "&" : "?";
  return `${base}${sep}${encodeURIComponent(key)}=${encodeURIComponent(String(value ?? ""))}`;
}

function findHeaderSection(doc) {
  const sections = doc?.sections && typeof doc.sections === "object" ? doc.sections : null;
  if (!sections) throw new Error("Invalid header-group: missing sections object.");

  if (sections.header_section && sections.header_section.type === "header") return sections.header_section;

  for (const v of Object.values(sections)) {
    if (v && typeof v === "object" && v.type === "header") return v;
  }

  throw new Error("Invalid header-group: could not find a section with type=\"header\".");
}

function getHeaderFiltersBlock(headerSection) {
  const blocks = headerSection.blocks && typeof headerSection.blocks === "object" ? headerSection.blocks : null;
  if (!blocks) return null;
  const b = blocks["header-filters"];
  if (b && typeof b === "object") return b;
  return null;
}

function ensureHeaderFiltersBlock(headerSection, { browseUrl, prefixLabel }) {
  if (!headerSection.blocks || typeof headerSection.blocks !== "object") headerSection.blocks = {};

  const existing = headerSection.blocks["header-filters"];
  if (existing && typeof existing === "object") {
    if (existing.type !== "_header-filters") existing.type = "_header-filters";
    existing.static = true;
    if (!existing.settings || typeof existing.settings !== "object") existing.settings = {};
    if (browseUrl) existing.settings.browse_url = String(browseUrl);
    if (prefixLabel) existing.settings.prefix_label = String(prefixLabel);
    return existing;
  }

  const settings = {};
  if (browseUrl) settings.browse_url = String(browseUrl);
  if (prefixLabel) settings.prefix_label = String(prefixLabel);

  const created = {
    type: "_header-filters",
    static: true,
    settings,
    blocks: {},
    block_order: [],
  };

  headerSection.blocks["header-filters"] = created;
  return created;
}

function buildConfigFromSettings(settings) {
  const browseUrl = String(settings?.browse_url || "/pages/browse").trim() || "/pages/browse";
  const prefixLabel = String(settings?.prefix_label || "Shop by").trim() || "Shop by";

  const groups = [
    {
      id: "category",
      title: cleanShopByLabel(settings?.category_label, "Category"),
      kind: "category",
      raw: String(settings?.categories_links || ""),
    },
    {
      id: "shape",
      title: cleanShopByLabel(settings?.shape_label, "Shape"),
      kind: "param",
      param: "shape",
      raw: String(settings?.shapes || ""),
    },
    {
      id: "material",
      title: cleanShopByLabel(settings?.material_label, "Material"),
      kind: "param",
      param: "material",
      raw: String(settings?.materials || ""),
    },
    {
      id: "application",
      title: cleanShopByLabel(settings?.application_label, "Application"),
      kind: "param",
      param: "application",
      raw: String(settings?.applications || ""),
    },
    {
      id: "industry",
      title: cleanShopByLabel(settings?.industry_label, "Industry"),
      kind: "param",
      param: "industry",
      raw: String(settings?.industries || ""),
    },
    {
      id: "properties",
      title: cleanShopByLabel(settings?.properties_label, "Properties"),
      kind: "param",
      param: "properties",
      raw: String(settings?.properties || ""),
    },
  ];

  return { browseUrl, prefixLabel, groups };
}

function buildExistingTileIndex(headerFiltersBlock) {
  const out = new Map();

  const groups = headerFiltersBlock?.blocks && typeof headerFiltersBlock.blocks === "object" ? headerFiltersBlock.blocks : {};
  const groupOrder = Array.isArray(headerFiltersBlock?.block_order) ? headerFiltersBlock.block_order : Object.keys(groups);

  for (const gid of groupOrder) {
    const g = groups[gid];
    if (!g || typeof g !== "object") continue;
    if (g.type !== "hf-dropdown") continue;

    const groupTitle = normalizeWhitespace(g?.settings?.title);
    const tiles = g?.blocks && typeof g.blocks === "object" ? g.blocks : {};
    const tileOrder = Array.isArray(g?.block_order) ? g.block_order : Object.keys(tiles);

    for (const tid of tileOrder) {
      const t = tiles[tid];
      if (!t || typeof t !== "object") continue;
      if (t.type !== "hf-tile") continue;

      const label = normalizeWhitespace(t?.settings?.label);
      const link = normalizeWhitespace(t?.settings?.link);
      if (!groupTitle || !label) continue;
      const k = `${groupTitle}||${label}||${link}`;
      out.set(k, { ...t.settings });
    }
  }

  return out;
}

function generateHeaderFiltersBlocks({ browseUrl, groups, existingTileSettings }) {
  const used = new Set();
  const outBlocks = {};
  const outOrder = [];

  for (const group of groups) {
    const title = normalizeWhitespace(group?.title);
    if (!title) continue;

    const lines = parseLines(group?.raw);
    if (!lines.length) continue;

    const groupId = makeStableId("hf_dropdown", `hf:${group.id}:${title}`, used);
    const tileBlocks = {};
    const tileOrder = [];

    for (const line of lines) {
      const { label, value } = parseLineParts(line);
      if (!label) continue;

      let link = "";
      if (group.kind === "category") {
        link = value || "";
        if (!link) link = appendQuery(browseUrl, "category", label);
      } else if (group.kind === "param") {
        const v = value || label;
        link = appendQuery(browseUrl, group.param, v);
      } else {
        // Unknown group kind: treat line as URL
        link = value || "";
      }

      const tileKey = `${title}||${label}||${normalizeWhitespace(link)}`;
      const prev = existingTileSettings.get(tileKey) || null;

      const tileSettings = {
        label,
        subtext: "",
        link,
        eager_load: false,
      };

      if (prev) {
        if (typeof prev.subtext === "string" && prev.subtext.trim()) tileSettings.subtext = prev.subtext;
        if (typeof prev.image === "string" && prev.image.trim()) tileSettings.image = prev.image;
        if (typeof prev.eager_load === "boolean") tileSettings.eager_load = prev.eager_load;
      }

      const tileId = makeStableId("hf_tile", `hf:${group.id}:${title}:${label}:${link}`, used);
      tileBlocks[tileId] = {
        type: "hf-tile",
        name: "Filter tile",
        settings: tileSettings,
        blocks: {},
      };
      tileOrder.push(tileId);
    }

    if (!tileOrder.length) continue;

    outBlocks[groupId] = {
      type: "hf-dropdown",
      name: "Filter dropdown",
      settings: { title },
      blocks: tileBlocks,
      block_order: tileOrder,
    };
    outOrder.push(groupId);
  }

  return { blocks: outBlocks, order: outOrder };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    process.stdout.write(
      [
        "Usage:",
        "  node scripts/generate-header-filters.mjs [--input sections/header-group.json] [--output <path>]",
        "",
        "Behavior:",
        "  - Reads the Header filter dropdowns settings (fallback lists) and generates nested dropdown + tile blocks.",
        "  - Preserves existing tile subtext/images when possible (matched by dropdown title + tile label + link).",
        "",
        "Options:",
        "  --input <path>        Header group JSON path (default: sections/header-group.json)",
        "  --output <path>       Output path (default: overwrite input)",
        "  --dry-run             Print summary but do not write",
      ].join("\n") + "\n"
    );
    return;
  }

  const inPath = String(opts.input || path.join("sections", "header-group.json"));
  const outPath = String(opts.output || inPath);

  const raw = await fs.readFile(inPath, "utf8");
  const { header, jsonText } = splitLeadingCommentHeader(raw);
  const parsed = JSON.parse(jsonText);

  const headerSection = findHeaderSection(parsed);

  // Prefer existing settings if present, otherwise rely on schema defaults.
  const existingHf = getHeaderFiltersBlock(headerSection);
  const browseUrl = String(opts["browse-url"] || existingHf?.settings?.browse_url || "/pages/browse").trim() || "/pages/browse";
  const prefixLabel = String(opts["prefix-label"] || existingHf?.settings?.prefix_label || "Shop by").trim() || "Shop by";

  const hf = ensureHeaderFiltersBlock(headerSection, { browseUrl, prefixLabel });
  if (!hf.settings || typeof hf.settings !== "object") hf.settings = {};
  if (!hf.settings.browse_url) hf.settings.browse_url = browseUrl;
  if (!hf.settings.prefix_label) hf.settings.prefix_label = prefixLabel;

  const cfg = buildConfigFromSettings(hf.settings);
  const existingTileSettings = buildExistingTileIndex(hf);
  const { blocks, order } = generateHeaderFiltersBlocks({ browseUrl: cfg.browseUrl, groups: cfg.groups, existingTileSettings });

  hf.blocks = blocks;
  hf.block_order = order;

  const output = (header ? header.trimEnd() + "\n" : "") + JSON.stringify(parsed, null, 2) + "\n";

  if (opts["dry-run"]) {
    const groupCount = order.length;
    const tileCount = Object.values(blocks).reduce((acc, g) => acc + (Array.isArray(g.block_order) ? g.block_order.length : 0), 0);
    process.stdout.write(`Dry run: would write ${outPath} (${groupCount} dropdowns, ${tileCount} tiles)\n`);
    return;
  }

  await fs.mkdir(path.dirname(outPath), { recursive: true });
  await fs.writeFile(outPath, output, "utf8");

  const groupCount = order.length;
  const tileCount = Object.values(blocks).reduce((acc, g) => acc + (Array.isArray(g.block_order) ? g.block_order.length : 0), 0);
  process.stdout.write(`Wrote ${outPath} (${groupCount} dropdowns, ${tileCount} tiles)\n`);
}

main().catch((err) => {
  console.error(err?.stack || err);
  process.exitCode = 1;
});

