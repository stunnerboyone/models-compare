/**
 * Sprint 2 pages (client sheet, config/sprint2-pages.json): creates the CMS
 * items behind new /models/* and /compare/* pages as DRAFTS with H1, Title
 * and Description from the sheet. Copy, FAQ and logos come later from the
 * content team. Existing items are never changed.
 *
 *   node --env-file-if-exists=.env src/webflow-sprint2.js            # dry run
 *   node --env-file-if-exists=.env src/webflow-sprint2.js --apply
 *
 * Only pages agreed so far are listed in VENDORS / PAIRS below.
 */
import { readFileSync } from "node:fs";

const TOKEN = process.env.WEBFLOW_TOKEN;
if (!TOKEN) throw new Error("WEBFLOW_TOKEN missing");
const APPLY = process.argv.includes("--apply");
const API = "https://api.webflow.com/v2";
const MODELS = "6a72e32efc969860203df096";
const COMPARES = "6aef0ce9b43f0fc19ff8634c";

const SHEET = JSON.parse(readFileSync(new URL("../config/sprint2-pages.json", import.meta.url), "utf8"));
const meta = (path) => {
  const p = SHEET.pages.find((x) => x.path === path);
  if (!p) throw new Error(`not in sheet: ${path}`);
  return p;
};

// Text vendors that fit the current /models template.
const VENDORS = [
  { slug: "kimi", name: "Kimi", provider: "Moonshot AI" },
  { slug: "glm", name: "GLM", provider: "Z.ai" },
];

// Vendor-vs-vendor pairs from the sheet whose vendors are all text models.
const PAIRS = [
  "qwen-vs-claude", "kimi-vs-claude", "kimi-vs-deepseek", "deepseek-vs-qwen",
  "mistral-vs-claude", "llama-vs-chatgpt", "qwen-vs-chatgpt", "deepseek-vs-llama",
  "llama-vs-qwen", "llama-vs-mistral", "mistral-vs-chatgpt",
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function api(method, path, body) {
  await sleep(1100);
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { authorization: `Bearer ${TOKEN}`, accept: "application/json", ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} on ${method} ${path}: ${(await res.text()).slice(0, 300)}`);
  return res.json();
}
const all = async (id) => (await api("GET", `/collections/${id}/items?limit=100`)).items;

const models = await all(MODELS);
const compares = await all(COMPARES);
const modelBySlug = new Map(models.map((m) => [m.fieldData.slug, m]));
const compareSlugs = new Set(compares.map((c) => c.fieldData.slug));

// 1. Vendor pages
const newModels = [];
for (const v of VENDORS) {
  if (modelBySlug.has(v.slug)) { console.log(`models/${v.slug}: exists, skip`); continue; }
  const m = meta(`models/${v.slug}`);
  newModels.push({
    isDraft: true, isArchived: false,
    fieldData: { name: v.name, slug: v.slug, provider: v.provider, h1: m.h1, "meta-title": m.title, "meta-desc": m.description },
  });
  console.log(`models/${v.slug}: create draft | ${m.h1} | ${m.title}`);
}
if (APPLY && newModels.length) {
  const res = await api("POST", `/collections/${MODELS}/items`, { items: newModels });
  for (const it of res.items ?? [res]) modelBySlug.set(it.fieldData.slug, it);
  console.log(`created ${newModels.length} Models drafts`);
}

// 2. Comparison pages. Side A / B follow the H1 order ("Qwen vs Llama" on
// llama-vs-qwen puts Qwen first), because the hero prints A VS B.
const nameToSlug = new Map(models.map((m) => [m.fieldData.name.toLowerCase(), m.fieldData.slug]));
for (const v of VENDORS) nameToSlug.set(v.name.toLowerCase(), v.slug);
const newCompares = [];
for (const slug of PAIRS) {
  if (compareSlugs.has(slug)) { console.log(`compare/${slug}: exists, skip`); continue; }
  const m = meta(`compare/${slug}`);
  const title = m.h1.replace(/\s+—\s+benchmark comparison$/, "");
  const [a, b] = title.split(/\s+vs\s+/i).map((s) => nameToSlug.get(s.trim().toLowerCase()));
  const A = modelBySlug.get(a), B = modelBySlug.get(b);
  if (!A || !B) {
    console.log(`compare/${slug}: SKIP, vendor item missing (${!A ? a : b})${APPLY ? "" : " — created in this run when applied"}`);
    if (APPLY) continue;
  }
  newCompares.push({
    isDraft: true, isArchived: false,
    fieldData: {
      name: title, slug, h1: m.h1, "meta-title": m.title, "meta-description": m.description,
      ...(A && B ? { "model-a": A.id, "model-b": B.id } : {}),
    },
  });
  console.log(`compare/${slug}: create draft | A=${a} B=${b} | ${m.title}`);
}
if (APPLY && newCompares.length) {
  await api("POST", `/collections/${COMPARES}/items`, { items: newCompares });
  console.log(`created ${newCompares.length} Compares drafts`);
}
if (!APPLY) console.log("\nDRY RUN — nothing written. Re-run with --apply.");
