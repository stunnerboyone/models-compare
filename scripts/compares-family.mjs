// Same-vendor compare pages (Kateryna's list, 10 Dec): creates them as DRAFT
// Compares items. Model A and Model B both point to the vendor; Version A and
// Version B pin the exact models (picked 10 Dec, see PAGES). Adds the Model
// Versions items a page needs when they are missing (Claude Haiku 5.5), as
// drafts on the vendor page; webflow-sync fills their metrics.
// Meta comes from the client sheet; the GPT page is two models (Sol, Terra)
// while the sheet row was written for three, so Luna is cut from its meta.
// Existing items are never changed.
//   node scripts/compares-family.mjs            dry run
//   node scripts/compares-family.mjs --apply    create
import { readFileSync } from 'node:fs';

const TOKEN = process.env.WEBFLOW_TOKEN;
if (!TOKEN) { console.error('WEBFLOW_TOKEN is not set'); process.exit(1); }
const APPLY = process.argv.includes('--apply');
const API = 'https://api.webflow.com/v2';
const C_COMPARES = '6aef0ce9b43f0fc19ff8634c';
const C_MODELS = '6a72e32efc969860203df096';
const C_VERSIONS = '6aa6df5545b8d20c8c2936d2';

const SHEET = JSON.parse(readFileSync(new URL('../config/sprint2-pages.json', import.meta.url), 'utf8'));
const sheet = (path) => {
  const p = SHEET.pages.find((x) => x.path === path);
  if (!p) throw new Error(`not in sheet: ${path}`);
  return p;
};

const PAGES = [
  { slug: 'claude-opus-vs-sonnet', vendor: 'claude', a: 'Claude Opus 5.5 (High)', b: 'Claude Sonnet 5.5 (xHigh)' },
  { slug: 'claude-haiku-vs-sonnet', vendor: 'claude', a: 'Claude Haiku 5.5 (High)', b: 'Claude Sonnet 5.5 (xHigh)' },
  { slug: 'claude-fable-vs-opus', vendor: 'claude', a: 'Claude Fable 5.2 (Max)', b: 'Claude Opus 5.5 (High)' },
  {
    // Renamed to gpt-sol-vs-terra-vs-luna by compares-c.mjs (16 Dec, 3 models).
    slug: 'gpt-sol-vs-terra-vs-luna', vendor: 'chatgpt', a: 'GPT-6.2 Sol (Max)', b: 'GPT-6.1 Terra (Max)',
    meta: {
      h1: 'GPT Sol vs Terra — benchmark comparison',
      title: 'Sol vs Terra Differences | ChatGPT Sol vs Terra | Setapp',
      description: "Flagship or balanced? Compare OpenAI's GPT Sol and Terra tiers on reasoning, speed, context and token price to pick the right one.",
    },
  },
  { slug: 'gemini-pro-vs-flash', vendor: 'gemini', a: 'Gemini 3.1 Pro Preview', b: 'Gemini 3.8 Flash (High)' },
];

async function api(path, init = {}) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(API + path, { ...init, headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' } });
    if ((res.status === 429 || res.status >= 500) && attempt < 4) { await new Promise((r) => setTimeout(r, 2000 * attempt)); continue; }
    const text = await res.text();
    if (!res.ok) throw new Error(`${init.method || 'GET'} ${path} -> ${res.status} ${text.slice(0, 400)}`);
    return text ? JSON.parse(text) : {};
  }
}
async function all(id) {
  const out = [];
  for (let offset = 0; ; offset += 100) {
    const page = await api(`/collections/${id}/items?limit=100&offset=${offset}`);
    out.push(...page.items);
    if (page.items.length < 100) return out;
  }
}
const fieldSlug = async (id, name) => {
  const f = (await api(`/collections/${id}`)).fields.find((x) => x.displayName.trim().toLowerCase() === name.toLowerCase());
  if (!f) throw new Error(`field not found: ${name}`);
  return f.slug;
};

const [models, versions, compares] = [await all(C_MODELS), await all(C_VERSIONS), await all(C_COMPARES)];
const vA = await fieldSlug(C_COMPARES, 'Version A');
const vB = await fieldSlug(C_COMPARES, 'Version B');
const vendor = new Map(models.map((m) => [m.fieldData.slug, m]));
const byArena = new Map(versions.map((v) => [v.fieldData['arena-model-name'], v]));
const byName = new Map(versions.map((v) => [v.fieldData.name, v]));
const findVersion = (n) => byArena.get(n) || byName.get(n);
const latest = JSON.parse(readFileSync(new URL('../data/latest.json', import.meta.url), 'utf8')).models;
const compareSlugs = new Set(compares.map((c) => c.fieldData.slug));
const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// 1. Model Versions the pages need but the CMS does not have yet.
for (const p of PAGES) {
  for (const n of [p.a, p.b]) {
    const v = findVersion(n);
    if (v) { console.log(`version ok   ${n} -> ${v.id}${v.isDraft ? ' [draft]' : ''}`); continue; }
    if (!latest.some((m) => m.arena_model_name === n)) throw new Error(`not in Arena snapshot: ${n}`);
    const V = vendor.get(p.vendor);
    if (!V) throw new Error(`vendor missing: ${p.vendor}`);
    const fieldData = { name: n, slug: slugify(n), 'arena-model-name': n, 'version-label': n, 'shown-on': [V.id], 'is-default': false };
    console.log(`version NEW  ${n} | shown on ${p.vendor} | draft`);
    if (APPLY) {
      const res = await api(`/collections/${C_VERSIONS}/items`, { method: 'POST', body: JSON.stringify({ items: [{ isDraft: true, fieldData }] }) });
      const made = res.items?.[0] ?? res;
      byArena.set(n, made);
      console.log(`  created -> ${made.id}`);
    }
  }
}

// 2. Compares drafts.
for (const p of PAGES) {
  if (compareSlugs.has(p.slug)) {
    // Existing draft: only re-point Version A / B when the pick changed (11 Dec:
    // GPT Sol 6.1 -> 6.2, the version the client's FAQ is written about).
    const cur = compares.find((c) => c.fieldData.slug === p.slug);
    const A = findVersion(p.a), B = findVersion(p.b);
    const fd = {};
    if (A && cur.fieldData[vA] !== A.id) fd[vA] = A.id;
    if (B && cur.fieldData[vB] !== B.id) fd[vB] = B.id;
    if (!Object.keys(fd).length || !cur.isDraft) { console.log(`compare/${p.slug}: exists, skip`); continue; }
    console.log(`compare/${p.slug}: exists [draft], set versions ${p.a} vs ${p.b}`);
    if (APPLY) await api(`/collections/${C_COMPARES}/items`, { method: 'PATCH', body: JSON.stringify({ items: [{ id: cur.id, fieldData: fd }] }) });
    continue;
  }
  const m = p.meta || sheet(`compare/${p.slug}`);
  const V = vendor.get(p.vendor);
  const A = findVersion(p.a), B = findVersion(p.b);
  const name = m.h1.replace(/\s+—\s+benchmark comparison$/, '');
  console.log(`compare/${p.slug}: create draft | ${name} | ${p.a} vs ${p.b} | ${m.title}`);
  if (!APPLY) continue;
  if (!A || !B) throw new Error(`version missing for ${p.slug}`);
  await api(`/collections/${C_COMPARES}/items`, {
    method: 'POST',
    body: JSON.stringify({ items: [{ isDraft: true, fieldData: {
      name, slug: p.slug, h1: m.h1, 'meta-title': m.title, 'meta-description': m.description,
      'model-a': V.id, 'model-b': V.id, [vA]: A.id, [vB]: B.id,
    } }] }),
  });
  console.log('  created');
}
if (!APPLY) console.log('\nDRY RUN, nothing written. Re-run with --apply.');
