// Fills empty H1 / meta title / meta description on Models items from the client
// sheet (config/sprint2-pages.json) and publishes the changed live items.
// Only empty fields are written. node scripts/models-meta.mjs [--apply]
import { readFileSync } from 'node:fs';
const TOKEN = process.env.WEBFLOW_TOKEN;
if (!TOKEN) { console.error('WEBFLOW_TOKEN is not set'); process.exit(1); }
const APPLY = process.argv.includes('--apply');
const C_MODELS = '6a72e32efc969860203df096';
const api = async (p, init = {}) => { const r = await fetch('https://api.webflow.com/v2' + p, { ...init, headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' } }); const t = await r.text(); if (!r.ok) throw new Error(`${p} ${r.status} ${t.slice(0, 300)}`); return t ? JSON.parse(t) : {}; };
const sheet = JSON.parse(readFileSync(new URL('../config/sprint2-pages.json', import.meta.url), 'utf8')).pages;
const items = (await api(`/collections/${C_MODELS}/items?limit=100`)).items;
const upd = [];
for (const p of sheet.filter((x) => x.path.startsWith('models/'))) {
  const it = items.find((x) => x.fieldData.slug === p.path.slice(7));
  if (!it) continue;
  const want = { h1: p.h1, 'meta-title': p.title, 'meta-desc': p.description };
  const fd = Object.fromEntries(Object.entries(want).filter(([k]) => !it.fieldData[k]));
  if (!Object.keys(fd).length) continue;
  console.log(`${p.path}: fill ${Object.keys(fd).join(', ')} | ${p.h1}`);
  upd.push({ id: it.id, fieldData: fd, live: !it.isDraft && !!it.lastPublished });
}
if (!APPLY || !upd.length) { console.log(APPLY ? 'nothing to do' : 'DRY RUN'); process.exit(0); }
await api(`/collections/${C_MODELS}/items`, { method: 'PATCH', body: JSON.stringify({ items: upd.map(({ id, fieldData }) => ({ id, fieldData })) }) });
const live = upd.filter((u) => u.live).map((u) => u.id);
if (live.length) console.log('publish:', JSON.stringify(await api(`/collections/${C_MODELS}/items/publish`, { method: 'POST', body: JSON.stringify({ itemIds: live }) })));
