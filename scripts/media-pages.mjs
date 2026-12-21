// 10 media vendor pages (client task 11, 21 Dec 2026), drafts only.
//   - Models: one draft item per vendor (name, slug, provider, H1/meta from
//     config/sprint2-pages.json) with "Media" = on, so the template can hide the
//     context and per-token price rows and show the price label instead.
//   - Model Versions: one item per model in config/media-prices.csv (unavailable
//     models already left out), numbers from the model's main Arena board in
//     data/leaderboard.json (image: text-to-image, else image-edit; video:
//     text-to-video, else image-to-video), "Price label" from the CSV, pinned so
//     webflow-sync (text boards) leaves them alone. Default = best Arena score.
// Texts (card, hero, best at, build with) are not in the client docs yet.
//   node scripts/media-pages.mjs [--apply]
import { readFileSync } from 'node:fs';
const TOKEN = process.env.WEBFLOW_TOKEN;
if (!TOKEN) { console.error('WEBFLOW_TOKEN is not set'); process.exit(1); }
const APPLY = process.argv.includes('--apply');
const C = { models: '6a72e32efc969860203df096', versions: '6aa6df5545b8d20c8c2936d2' };
const root = new URL('../', import.meta.url);
const api = async (p, init = {}) => {
  for (let a = 1; ; a++) {
    const r = await fetch('https://api.webflow.com/v2' + p, { ...init, headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' } });
    if ((r.status === 429 || r.status >= 500) && a < 5) { await new Promise((x) => setTimeout(x, 2500 * a)); continue; }
    const t = await r.text(); if (!r.ok) throw new Error(`${init.method || 'GET'} ${p} ${r.status} ${t.slice(0, 300)}`); return t ? JSON.parse(t) : {};
  }
};
async function all(id) { const out = []; for (let o = 0; ; o += 100) { const pg = await api(`/collections/${id}/items?limit=100&offset=${o}`); out.push(...pg.items); if (pg.items.length < 100) return out; } }
async function field(coll, name, type, help) {
  let f = (await api(`/collections/${coll}`)).fields.find((y) => y.displayName === name);
  if (f) return f.slug;
  console.log(`field ${name}: create (${type})`);
  if (!APPLY) return name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  await api(`/collections/${coll}/fields`, { method: 'POST', body: JSON.stringify({ type, displayName: name, isRequired: false, helpText: help }) });
  return (await api(`/collections/${coll}`)).fields.find((y) => y.displayName === name).slug;
}
const VENDORS = {
  seedance: ['Seedance', 'ByteDance'], kling: ['Kling', 'Kuaishou'], veo: ['Veo', 'Google'], runway: ['Runway', 'Runway'],
  'grok-imagine': ['Grok Imagine', 'xAI'], 'gpt-image': ['GPT Image', 'OpenAI'], flux: ['FLUX', 'Black Forest Labs'],
  wan: ['Wan', 'Alibaba'], minimax: ['MiniMax', 'MiniMax'], luma: ['Luma', 'Luma AI'],
};
const pages = JSON.parse(readFileSync(new URL('config/sprint2-pages.json', root), 'utf8')).pages;
const csv = readFileSync(new URL('config/media-prices.csv', root), 'utf8').trim().split('\n');
const parse = (l) => { const o = []; let cur = '', q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === ',' && !q) { o.push(cur); cur = ''; } else cur += ch; } o.push(cur); return o; };
const H = parse(csv[0]); const rows = csv.slice(1).map((l) => Object.fromEntries(parse(l).map((v, i) => [H[i], v])));
const lb = JSON.parse(readFileSync(new URL('data/leaderboard.json', root), 'utf8'));
const board = Object.fromEntries(lb.boards.map((b) => [b.key, b]));
const ORDER = ['text-to-image', 'image-edit', 'text-to-video', 'image-to-video'];
const LABEL = { 'text-to-image': 'Text-to-Image', 'image-edit': 'Image Edit', 'text-to-video': 'Text-to-Video', 'image-to-video': 'Image-to-Video' };
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (s) => { const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${+m[3]} ${MON[+m[2] - 1]} ${m[1]}` : null; };
const one = (x) => (Math.round(x * 10) / 10).toFixed(1).replace(/\.0$/, '');
const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const fMedia = await field(C.models, 'Media', 'Switch', 'Media (image/video) vendor page: hide context and per-token price rows, show Price label. Set by scripts/media-pages.mjs.');
const fPrice = await field(C.versions, 'Price label', 'PlainText', 'Media models: official base price, e.g. "from $0.03 / image". Set by scripts/media-pages.mjs.');
// "Arena board" is an Option field (Text / Search, used by webflow-sync); the
// four media boards are added as options. Pinned media versions are skipped by
// the sync either way.
let boardF = (await api(`/collections/${C.versions}`)).fields.find((y) => y.displayName === 'Arena board');
if (!boardF) throw new Error('Model Versions has no "Arena board" field');
const fBoard = boardF.slug;
const haveOpt = new Set((boardF.validations?.options || []).map((o) => o.name));
const addOpt = Object.values({ a: 'Text-to-Image', b: 'Image Edit', c: 'Text-to-Video', d: 'Image-to-Video' }).filter((n) => !haveOpt.has(n));
if (addOpt.length) {
  console.log(`Arena board options: add ${addOpt.join(', ')}`);
  if (APPLY) {
    await api(`/collections/${C.versions}/fields/${boardF.id}`, { method: 'PATCH', body: JSON.stringify({ validations: { options: [...(boardF.validations?.options || []), ...addOpt.map((name) => ({ name }))] } }) });
    boardF = (await api(`/collections/${C.versions}`)).fields.find((y) => y.displayName === 'Arena board');
  }
}
const boardId = Object.fromEntries((boardF.validations?.options || []).map((o) => [o.name, o.id]));
const vf = (await api(`/collections/${C.versions}`)).fields;
const sl = (n) => vf.find((f) => f.displayName === n)?.slug;
const lic = vf.find((f) => f.slug === 'license');
const licId = Object.fromEntries((lic?.validations?.options || []).map((o) => [o.name, o.id]));

const models = await all(C.models);
const bySlug = new Map(models.map((m) => [m.fieldData.slug, m]));
const newModels = [];
for (const [slug, [name, provider]] of Object.entries(VENDORS)) {
  if (bySlug.has(slug)) { console.log(`models/${slug}: exists`); continue; }
  const m = pages.find((p) => p.path === `models/${slug}`) || {};
  newModels.push({ isDraft: true, isArchived: false, fieldData: { name, slug, provider, h1: m.h1, 'meta-title': m.title, 'meta-desc': m.description, [fMedia]: true } });
  console.log(`models/${slug}: create draft | ${m.h1} | ${m.title}`);
}
if (APPLY && newModels.length) {
  const r = await api(`/collections/${C.models}/items`, { method: 'POST', body: JSON.stringify({ items: newModels }) });
  for (const it of r.items || []) bySlug.set(it.fieldData.slug, it);
}

const versions = await all(C.versions);
const byArena = new Map(versions.map((v) => [v.fieldData['arena-model-name'], v]));
const plan = []; const best = {};
for (const r of rows) {
  const name = r['Name (Arena)']; const vendor = bySlug.get(r.Page);
  let src = null;
  // Board that matches the price unit: a per-second price is a video model.
  const order = /\/ sec|\/ 6s/.test(r['Price (official)']) ? [...ORDER.slice(2), ...ORDER.slice(0, 2)] : ORDER;
  for (const k of order) { const hit = board[k]?.categories?.overall?.find((x) => x.n === name); if (hit) { src = { k, ...hit }; break; } }
  if (!src) { console.log(`  SKIP ${name}: not on any media board`); continue; }
  const fd = {
    name, slug: slugify(name), 'arena-model-name': name, 'version-label': name,
    'arena-score': src.s, 'arena-rank': src.r, 'arena-votes': src.v,
    'arena-ci-lower': src.lo, 'arena-ci-upper': src.hi, 'score-label': `${one(src.s)} ±${one(src.c)}`,
    'available-in-setapp': !!src.g, 'arena-date-label': day(board[src.k].published_at),
    [fPrice]: r['Price (official)'], [fBoard]: boardId[LABEL[src.k]] || LABEL[src.k], [sl('Pinned') || 'pinned']: true,
    'shown-on': vendor ? [vendor.id] : [],
  };
  const bucket = src.l === 'Proprietary' ? 'Proprietary' : 'Open-weight';
  if (licId[bucket]) fd.license = licId[bucket];
  if (!best[r.Page] || src.s > best[r.Page].s) best[r.Page] = { s: src.s, name };
  plan.push({ name, page: r.Page, cur: byArena.get(name), fd, board: LABEL[src.k] });
}
for (const p of plan) p.fd['is-default'] = best[p.page]?.name === p.name;
for (const p of plan) console.log(`  ${p.cur ? 'UPD ' : 'NEW '} ${p.page.padEnd(13)} ${p.name} | ${p.board} #${p.fd['arena-rank']} ${p.fd['score-label']} | ${p.fd[fPrice]}${p.fd['is-default'] ? ' | DEFAULT' : ''}`);
console.log(`\nmodels: ${newModels.length} new; versions: ${plan.filter((p) => !p.cur).length} new, ${plan.filter((p) => p.cur).length} existing`);
if (!APPLY) { console.log('DRY RUN'); process.exit(0); }
const create = plan.filter((p) => !p.cur).map((p) => ({ isDraft: true, isArchived: false, fieldData: p.fd }));
for (let i = 0; i < create.length; i += 50) await api(`/collections/${C.versions}/items`, { method: 'POST', body: JSON.stringify({ items: create.slice(i, i + 50) }) });
const upd = plan.filter((p) => p.cur).map((p) => ({ id: p.cur.id, fieldData: { ...p.fd, 'shown-on': [...new Set([...(p.cur.fieldData['shown-on'] || []), ...p.fd['shown-on']])] } }));
for (let i = 0; i < upd.length; i += 50) await api(`/collections/${C.versions}/items`, { method: 'PATCH', body: JSON.stringify({ items: upd.slice(i, i + 50) }) });
console.log(`written: versions ${create.length} created, ${upd.length} updated (drafts/staged, nothing published)`);
