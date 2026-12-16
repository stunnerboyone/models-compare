// Same-vendor Compares pages follow the newest official model of each family.
// A Compares item opts in through its "Family A/B/C" text fields (names from
// config/families.json); pages with empty Family fields (Gemini) keep their
// manual Version pins.
// Pick per family: Preview/Beta/Experimental excluded; highest version number in
// the name, then the newest release date; among that version's variants
// (High, Max, ...) the highest Arena score.
// A version missing from Model Versions is created; it is published only when
// the page using it is live, so draft pages never put anything on the site.
// Runs in webflow-sync before the snapshot push, which fills the metrics.
//   node scripts/compares-auto.mjs                     dry run
//   node scripts/compares-auto.mjs --apply             write
//   node scripts/compares-auto.mjs --setup [--apply]   create Family fields + set SETUP values
import { readFileSync, appendFileSync } from 'node:fs';

const TOKEN = process.env.WEBFLOW_TOKEN;
if (!TOKEN) { console.error('WEBFLOW_TOKEN is not set'); process.exit(1); }
const APPLY = process.argv.includes('--apply');
const SETUP = process.argv.includes('--setup');
const API = 'https://api.webflow.com/v2';
const C_MODELS = '6a72e32efc969860203df096';
const C_VERSIONS = '6aa6df5545b8d20c8c2936d2';
const C_COMPARES = '6aef0ce9b43f0fc19ff8634c';
const CHANGES = 'family-changes.txt';
const SIDES = ['A', 'B', 'C'];
const EXCLUDE = /\b(preview|beta|experimental|exp)\b/i;

// One-time Family values (client spec, 15 Dec). Luna (C) waits for Version C.
const SETUP_VALUES = {
  'claude-opus-vs-sonnet': { A: 'Claude Opus', B: 'Claude Sonnet' },
  'claude-haiku-vs-sonnet': { A: 'Claude Haiku', B: 'Claude Sonnet' },
  'claude-fable-vs-opus': { A: 'Claude Fable', B: 'Claude Opus' },
  'gpt-sol-vs-terra': { A: 'GPT Sol', B: 'GPT Terra' },
};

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
const byName = (fields, name) => fields.find((f) => f.displayName.trim().toLowerCase() === name.toLowerCase());

const FAMILIES = JSON.parse(readFileSync(new URL('../config/families.json', import.meta.url), 'utf8'));
delete FAMILIES._comment;
const latest = JSON.parse(readFileSync(new URL('../data/latest.json', import.meta.url), 'utf8')).models;

let fC = (await api(`/collections/${C_COMPARES}`)).fields;

// --- setup: Family A/B/C fields + initial values --------------------------
if (SETUP) {
  for (const s of SIDES) {
    if (byName(fC, `Family ${s}`)) { console.log(`field Family ${s}: exists`); continue; }
    console.log(`field Family ${s}: create`);
    if (APPLY) await api(`/collections/${C_COMPARES}/fields`, { method: 'POST', body: JSON.stringify({ type: 'PlainText', displayName: `Family ${s}`, isRequired: false, helpText: `Model family for Version ${s} (config/families.json). Empty = manual pin.` }) });
  }
  if (APPLY) fC = (await api(`/collections/${C_COMPARES}`)).fields;
}

const famSlug = Object.fromEntries(SIDES.map((s) => [s, byName(fC, `Family ${s}`)?.slug]));
const verSlug = Object.fromEntries(SIDES.map((s) => [s, byName(fC, `Version ${s}`)?.slug]));
if (!famSlug.A) { console.log('No Family fields yet (run --setup --apply). Nothing to do.'); process.exit(0); }

const [models, versions, compares] = [await all(C_MODELS), await all(C_VERSIONS), await all(C_COMPARES)];

if (SETUP) {
  const updates = [];
  for (const [slug, fam] of Object.entries(SETUP_VALUES)) {
    const it = compares.find((c) => c.fieldData.slug === slug);
    if (!it) { console.log(`setup: no Compares item ${slug}`); continue; }
    const fd = {};
    for (const [s, f] of Object.entries(fam)) {
      if (!FAMILIES[f]) throw new Error(`unknown family ${f}`);
      if (it.fieldData[famSlug[s]] !== f) fd[famSlug[s]] = f;
    }
    console.log(`setup ${slug}: ${Object.keys(fd).length ? JSON.stringify(fam) : 'already set'}`);
    if (Object.keys(fd).length) { updates.push({ id: it.id, fieldData: fd }); Object.assign(it.fieldData, fd); }
  }
  if (APPLY && updates.length) await api(`/collections/${C_COMPARES}/items`, { method: 'PATCH', body: JSON.stringify({ items: updates }) });
}

// --- pick per family -------------------------------------------------------
const vnum = (s) => s.split('.').map(Number);
const cmpVer = (a, b) => { for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] ?? 0) - (b[i] ?? 0); if (d) return d; } return 0; };
function pickFamily(name) {
  const re = new RegExp(FAMILIES[name].pattern);
  const cands = latest.flatMap((m) => {
    const n = m.arena_model_name, mm = n.match(re);
    return mm && !EXCLUDE.test(n) ? [{ m, ver: vnum(mm[1]) }] : [];
  });
  if (!cands.length) return null;
  cands.sort((x, y) => cmpVer(y.ver, x.ver) || (y.m.released_at || '').localeCompare(x.m.released_at || ''));
  const top = cands[0].ver;
  const same = cands.filter((c) => cmpVer(c.ver, top) === 0).sort((x, y) => (y.m.arena_score ?? -1) - (x.m.arena_score ?? -1));
  return same[0].m;
}

const vendorBySlug = new Map(models.map((m) => [m.fieldData.slug, m]));
const verByArena = new Map(versions.map((v) => [v.fieldData['arena-model-name'], v]));
const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const changes = [];
const patches = [];
const toPublish = new Set();

for (const page of compares) {
  const d = page.fieldData;
  const live = !page.isDraft && Boolean(page.lastPublished);
  const fd = {};
  for (const s of SIDES) {
    const fam = famSlug[s] && (d[famSlug[s]] || '').trim();
    if (!fam) continue;
    if (!FAMILIES[fam]) { console.log(`WARN ${d.slug}: Family ${s} "${fam}" not in config/families.json`); continue; }
    if (!verSlug[s]) { console.log(`WARN ${d.slug}: Family ${s} set but there is no Version ${s} field yet`); continue; }
    const m = pickFamily(fam);
    if (!m) { console.log(`WARN ${d.slug}: no Arena model for family ${fam}`); continue; }
    let v = verByArena.get(m.arena_model_name);
    if (!v) {
      const V = vendorBySlug.get(FAMILIES[fam].vendor);
      if (!V) throw new Error(`vendor missing: ${FAMILIES[fam].vendor}`);
      const n = m.arena_model_name;
      console.log(`version NEW  ${n} | shown on ${FAMILIES[fam].vendor}`);
      if (APPLY) {
        const res = await api(`/collections/${C_VERSIONS}/items`, { method: 'POST', body: JSON.stringify({ items: [{ isDraft: !live, fieldData: { name: n, slug: slugify(n), 'arena-model-name': n, 'version-label': n, 'shown-on': [V.id], 'is-default': false } }] }) });
        v = res.items?.[0] ?? res;
      } else v = { id: `(new ${n})`, isDraft: !live, fieldData: { name: n } };
      verByArena.set(n, v);
      changes.push(`new model version: ${n}`);
    }
    if (live && v.isDraft) toPublish.add(v.id);
    const cur = d[verSlug[s]];
    const curName = versions.find((x) => x.id === cur)?.fieldData.name ?? (cur || '—');
    console.log(`${(d.slug + ' ' + s).padEnd(28)} ${fam.padEnd(14)} -> ${m.arena_model_name} (${m.released_at || 'no date'}, ${m.arena_score})${cur === v.id ? '' : `  [was ${curName}]`}${live ? '' : ' [draft page]'}`);
    if (cur !== v.id) { fd[verSlug[s]] = v.id; changes.push(`${d.slug} ${s}: ${curName} -> ${m.arena_model_name}`); }
  }
  if (Object.keys(fd).length) patches.push({ id: page.id, live, fieldData: fd });
}

console.log(`\npages to re-point: ${patches.length}, versions to publish: ${toPublish.size}`);
if (!APPLY) { console.log('DRY RUN, nothing written. Re-run with --apply.'); process.exit(0); }
if (toPublish.size) {
  // Publish a draft version that a live page now needs (staged -> live).
  const ids = [...toPublish];
  await api(`/collections/${C_VERSIONS}/items`, { method: 'PATCH', body: JSON.stringify({ items: ids.map((id) => ({ id, isDraft: false, fieldData: {} })) }) });
  await api(`/collections/${C_VERSIONS}/items/publish`, { method: 'POST', body: JSON.stringify({ itemIds: ids }) });
  console.log(`published versions: ${ids.length}`);
}
if (patches.length) {
  await api(`/collections/${C_COMPARES}/items`, { method: 'PATCH', body: JSON.stringify({ items: patches.map(({ id, fieldData }) => ({ id, fieldData })) }) });
  const live = patches.filter((p) => p.live);
  if (live.length) await api(`/collections/${C_COMPARES}/items/live`, { method: 'PATCH', body: JSON.stringify({ items: live.map(({ id, fieldData }) => ({ id, fieldData })) }) });
  console.log(`re-pointed pages: ${patches.length} (live ${live.length})`);
}
if (changes.length && !SETUP) appendFileSync(CHANGES, changes.join('\n') + '\n');
