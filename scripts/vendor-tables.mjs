// Vendor page tables (/models/<vendor>) from the client's sheet (21 Dec 2026),
// saved as config/vendor-tables.csv:
//   Name, Vendor, Page URL, Arena Score, CI, Rank, Votes, Context, Price In,
//   Price Out, License, Available in Gateway, Badge, Data As Of
// What it does:
//   - every row becomes a Model Version shown on its vendor page (created and
//     published if missing; matched by Arena name, then by name);
//   - the row's numbers are written as they are and the item is marked
//     "Pinned": webflow-sync leaves pinned items alone, so these numbers stay
//     until the next sheet (client decision, 21 Dec);
//   - a version shown on a vendor page but not in that vendor's rows is taken
//     off that page (the item itself stays; compare pages that pin it keep it).
// Creates the "Pinned" (Switch) and "Badge" (PlainText) fields if missing.
//   node scripts/vendor-tables.mjs [--apply]
import { readFileSync } from 'node:fs';

const TOKEN = process.env.WEBFLOW_TOKEN;
if (!TOKEN) { console.error('WEBFLOW_TOKEN is not set'); process.exit(1); }
const APPLY = process.argv.includes('--apply');
const C_MODELS = '6a72e32efc969860203df096', C_VERSIONS = '6aa6df5545b8d20c8c2936d2';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const api = async (p, init = {}) => {
  for (let a = 1; ; a++) {
    const r = await fetch('https://api.webflow.com/v2' + p, { ...init, headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' } });
    if ((r.status === 429 || r.status >= 500) && a < 5) { await new Promise((x) => setTimeout(x, 2500 * a)); continue; }
    const t = await r.text(); if (!r.ok) throw new Error(`${init.method || 'GET'} ${p} ${r.status} ${t.slice(0, 300)}`); return t ? JSON.parse(t) : {};
  }
};
async function all(id) { const out = []; for (let o = 0; ; o += 100) { const pg = await api(`/collections/${id}/items?limit=100&offset=${o}`); out.push(...pg.items); if (pg.items.length < 100) return out; } }

// Minimal CSV (quoted fields allowed).
function csv(text) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; continue; }
    if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); f = ''; if (row.some((x) => x !== '')) rows.push(row); row = []; } else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  const [head, ...body] = rows;
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? '').trim()])));
}
const num = (v) => (v === '' || v == null ? null : Number(v));
const one = (n) => (Math.round(n * 10) / 10).toFixed(1);
const day = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso); return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : null; };
const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const rows = csv(readFileSync(new URL('../config/vendor-tables.csv', import.meta.url), 'utf8'));
let fields = (await api(`/collections/${C_VERSIONS}`)).fields;
for (const [name, type] of [['Pinned', 'Switch'], ['Badge', 'PlainText']]) {
  if (fields.some((f) => f.displayName === name)) continue;
  console.log(`field ${name}: create (${type})`);
  if (APPLY) await api(`/collections/${C_VERSIONS}/fields`, { method: 'POST', body: JSON.stringify({ type, displayName: name, isRequired: false, helpText: name === 'Pinned' ? 'Numbers come from the client sheet; webflow-sync does not overwrite them.' : 'Short badge next to the model (e.g. New).' }) });
}
if (APPLY) fields = (await api(`/collections/${C_VERSIONS}`)).fields;
const slugOf = (n) => fields.find((f) => f.displayName === n)?.slug;
const license = fields.find((f) => f.slug === 'license');
const licId = Object.fromEntries((license?.validations?.options || []).map((o) => [o.name, o.id]));

const vendors = new Map((await all(C_MODELS)).map((m) => [m.fieldData.slug, m]));
const versions = await all(C_VERSIONS);
const byArena = new Map(versions.map((v) => [v.fieldData['arena-model-name'], v]));
const byName = new Map(versions.map((v) => [v.fieldData.name, v]));

const want = new Map(); // item key -> { item|null, name, vendors:Set, fd }
const problems = [];
for (const r of rows) {
  const V = vendors.get(r.Vendor);
  if (!V) { problems.push(`unknown vendor ${r.Vendor} (${r.Name})`); continue; }
  const it = byArena.get(r.Name) || byName.get(r.Name) || null;
  const key = it ? it.id : `new:${r.Name}`;
  const score = num(r['Arena Score']), ci = num(r.CI);
  const fd = {
    'arena-score': score, 'arena-rank': num(r.Rank), 'arena-votes': num(r.Votes),
    'arena-ci-lower': score != null && ci != null ? Math.round((score - ci) * 10) / 10 : null,
    'arena-ci-upper': score != null && ci != null ? Math.round((score + ci) * 10) / 10 : null,
    'score-label': score == null ? null : ci == null ? one(score) : `${one(score)} ±${one(ci)}`,
    'context-label': r.Context || null,
    'price-input': num(r['Price In']), 'price-output': num(r['Price Out']),
    'available-in-setapp': /^true$/i.test(r['Available in Gateway']),
    'arena-date-label': day(r['Data As Of']),
    [slugOf('Badge') || 'badge']: r.Badge || '',
    [slugOf('Pinned') || 'pinned']: true,
  };
  // The CMS has two license buckets; like webflow-sync, anything that is not
  // Proprietary (MIT, Apache 2.0, Kimi license, ...) is Open-weight.
  const bucket = r.License === 'Proprietary' ? 'Proprietary' : r.License ? 'Open-weight' : null;
  if (bucket && licId[bucket]) fd.license = licId[bucket]; else if (bucket) problems.push(`license option "${bucket}" missing (${r.Name})`);
  const w = want.get(key) || { item: it, name: r.Name, vendors: new Set(), fd };
  w.vendors.add(V.id);
  want.set(key, w);
}

const plans = [];
// Rows -> items
for (const w of want.values()) {
  const cur = w.item ? new Set(w.item.fieldData['shown-on'] || []) : new Set();
  for (const id of w.vendors) cur.add(id);
  const fd = { ...w.fd, 'shown-on': [...cur] };
  if (!w.item) { plans.push({ create: true, name: w.name, fd: { name: w.name, slug: slugify(w.name), 'arena-model-name': w.name, 'version-label': w.name, 'is-default': false, ...fd } }); continue; }
  const diff = Object.keys(fd).filter((k) => JSON.stringify(w.item.fieldData[k] || null) !== JSON.stringify(fd[k] || null) && !(k === 'shown-on' && [...cur].sort().join() === [...(w.item.fieldData['shown-on'] || [])].sort().join()));
  plans.push({ id: w.item.id, name: w.name, live: !w.item.isDraft && !!w.item.lastPublished, draft: w.item.isDraft, diff, fd });
}
// Items on a vendor page that the sheet does not list for that vendor
const listed = new Map(); // vendorId -> Set(itemKey)
for (const [key, w] of want) for (const id of w.vendors) (listed.get(id) || listed.set(id, new Set()).get(id)).add(key);
const removals = [];
for (const v of versions) {
  const on = v.fieldData['shown-on'] || [];
  const keep = on.filter((vid) => !vendors.size || ![...vendors.values()].some((m) => m.id === vid) || (listed.get(vid)?.has(v.id) ?? !rows.some((r) => vendors.get(r.Vendor)?.id === vid)));
  if (keep.length !== on.length) removals.push({ v, keep, dropped: on.filter((x) => !keep.includes(x)) });
}

// Each vendor page shows its "is default" version in the hero chips and uses it
// as the vendor's model on compare pages. If the current default is no longer
// in the vendor's rows, the vendor's first row (the sheet is sorted by Arena
// score) becomes the default.
const defaults = [];
for (const [slug, V] of vendors) {
  const vrows = rows.filter((r) => r.Vendor === slug);
  if (!vrows.length) continue;
  const cur = versions.find((v) => v.fieldData['is-default'] && (v.fieldData['shown-on'] || []).includes(V.id));
  const curKey = cur?.id;
  const stays = cur && listed.get(V.id)?.has(curKey);
  if (stays) { defaults.push(`  keep ${slug}: ${cur.fieldData.name}`); continue; }
  const first = vrows[0].Name;
  defaults.push(`  NEW  ${slug}: ${cur ? cur.fieldData.name : '(none)'} -> ${first}`);
  const w = [...want.values()].find((x) => x.name === first);
  w.fd['is-default'] = true;
  if (cur) { const p = plans.find((x) => x.id === cur.id); if (p) p.fd['is-default'] = false; else removals.push({ v: cur, keep: cur.fieldData['shown-on'] || [], dropped: [], undefault: true }); }
}
for (const p of plans) if (p.create) p.fd['is-default'] = want.get(`new:${p.name}`)?.fd['is-default'] ?? false; else if (want.get(p.id)?.fd['is-default'] && !p.diff.includes('is-default')) { p.fd['is-default'] = true; p.diff.push('is-default'); }
const vName = (id) => [...vendors.values()].find((m) => m.id === id)?.fieldData.slug;
console.log(`rows ${rows.length}, items ${want.size}: create ${plans.filter((p) => p.create).length}, update ${plans.filter((p) => !p.create && p.diff.length).length}, unchanged ${plans.filter((p) => !p.create && !p.diff.length).length}`);
for (const p of plans.filter((p) => p.create)) console.log(`  NEW  ${p.name} -> ${p.fd['shown-on'].map(vName).join(',')}`);
for (const p of plans.filter((p) => !p.create && p.diff.length)) console.log(`  UPD  ${p.name}${p.draft ? ' (draft -> publish)' : ''}: ${p.diff.join(',')}`);
console.log('\ndefaults per vendor'); defaults.forEach((x) => console.log(x));
console.log(`\noff vendor pages (not in the sheet for that vendor): ${removals.length}`);
for (const r of removals.filter((x) => !x.undefault)) console.log(`  OFF  ${r.v.fieldData.name}: ${r.dropped.map(vName).join(',')}${r.keep.length ? '' : '  (shown nowhere now)'}`);
if (problems.length) { console.log('\nPROBLEMS'); problems.forEach((x) => console.log('  ' + x)); }
if (!APPLY) { console.log('\nDRY RUN'); process.exit(0); }
if (problems.length) throw new Error('fix the problems first');

const created = [];
for (const p of plans.filter((p) => p.create)) { const r = await api(`/collections/${C_VERSIONS}/items`, { method: 'POST', body: JSON.stringify({ items: [{ isDraft: false, fieldData: p.fd }] }) }); created.push((r.items?.[0] ?? r).id); }
const upd = plans.filter((p) => !p.create && p.diff.length).map((p) => ({ id: p.id, isDraft: false, fieldData: p.fd, live: p.live }));
for (const r of removals) {
  const u = upd.find((x) => x.id === r.v.id);
  if (u) { u.fieldData['shown-on'] = u.fieldData['shown-on'].filter((x) => r.keep.includes(x) || want.get(r.v.id)?.vendors.has(x)); if (r.undefault) u.fieldData['is-default'] = false; }
  else upd.push({ id: r.v.id, fieldData: { 'shown-on': r.keep, ...(r.undefault ? { 'is-default': false } : {}) }, live: !r.v.isDraft && !!r.v.lastPublished });
}
for (let i = 0; i < upd.length; i += 50) await api(`/collections/${C_VERSIONS}/items`, { method: 'PATCH', body: JSON.stringify({ items: upd.slice(i, i + 50).map(({ id, isDraft, fieldData }) => ({ id, ...(isDraft === false ? { isDraft } : {}), fieldData })) }) });
const toPublish = [...created, ...upd.map((u) => u.id)];
for (let i = 0; i < toPublish.length; i += 100) {
  const r = await api(`/collections/${C_VERSIONS}/items/publish`, { method: 'POST', body: JSON.stringify({ itemIds: toPublish.slice(i, i + 100) }) });
  console.log(`published ${r.publishedItemIds?.length ?? 0}, errors ${JSON.stringify(r.errors || [])}`);
}
console.log(`created ${created.length}, updated ${upd.length}`);
