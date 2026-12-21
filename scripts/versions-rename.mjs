// Arena renames a model now and then; the CMS item then stops matching (MISS)
// and its numbers freeze. Re-points such items to the new Arena name: name,
// version label and arena-model-name. The slug (URL) stays as it is.
//   node scripts/versions-rename.mjs [--apply]
const TOKEN = process.env.WEBFLOW_TOKEN;
if (!TOKEN) { console.error('WEBFLOW_TOKEN is not set'); process.exit(1); }
const APPLY = process.argv.includes('--apply');
const C = '6aa6df5545b8d20c8c2936d2';
// Seen 16 Dec 2026: Arena relabelled both from (High) to (xHigh).
const RENAMES = {
  'Gemini 4 Neon (High)': 'Gemini 4 Neon (xHigh)',
  'Gemini 4 Hydrogen (High)': 'Gemini 4 Hydrogen (xHigh)',
};
const api = async (p, init = {}) => { const r = await fetch('https://api.webflow.com/v2' + p, { ...init, headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' } }); const t = await r.text(); if (!r.ok) throw new Error(`${p} ${r.status} ${t.slice(0, 300)}`); return t ? JSON.parse(t) : {}; };
const items = [];
for (let o = 0; ; o += 100) { const pg = await api(`/collections/${C}/items?limit=100&offset=${o}`); items.push(...pg.items); if (pg.items.length < 100) break; }
const upd = [];
for (const [from, to] of Object.entries(RENAMES)) {
  const it = items.find((x) => x.fieldData['arena-model-name'] === from);
  if (!it) { console.log(`${from}: not in CMS (already renamed?)`); continue; }
  const fd = { 'arena-model-name': to };
  if (it.fieldData.name === from) fd.name = to;
  if (it.fieldData['version-label'] === from) fd['version-label'] = to;
  console.log(`${from} -> ${to} | ${it.fieldData.slug} | ${it.isDraft ? 'draft' : 'live'} | ${Object.keys(fd).join(',')}`);
  upd.push({ id: it.id, fieldData: fd, live: !it.isDraft && !!it.lastPublished });
}
if (!APPLY || !upd.length) { console.log(APPLY ? 'nothing to do' : 'DRY RUN'); process.exit(0); }
await api(`/collections/${C}/items`, { method: 'PATCH', body: JSON.stringify({ items: upd.map(({ id, fieldData }) => ({ id, fieldData })) }) });
const live = upd.filter((u) => u.live);
if (live.length) await api(`/collections/${C}/items/live`, { method: 'PATCH', body: JSON.stringify({ items: live.map(({ id, fieldData }) => ({ id, fieldData })) }) });
console.log(`renamed ${upd.length} (live ${live.length})`);
