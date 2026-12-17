// Publishes the sprint-2 pages the client asked for (17 Dec: "what they asked for,
// do it and publish"): every draft Compares item, the draft vendor pages (Kimi,
// GLM, Perplexity) and every draft Model Version those pages and vendor tables use.
//   node scripts/publish-sprint2.mjs [--apply]
const TOKEN = process.env.WEBFLOW_TOKEN;
if (!TOKEN) { console.error('WEBFLOW_TOKEN is not set'); process.exit(1); }
const APPLY = process.argv.includes('--apply');
const C = { versions: '6aa6df5545b8d20c8c2936d2', models: '6a72e32efc969860203df096', compares: '6aef0ce9b43f0fc19ff8634c' };
const api = async (p, init = {}) => {
  for (let a = 1; ; a++) {
    const r = await fetch('https://api.webflow.com/v2' + p, { ...init, headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' } });
    if ((r.status === 429 || r.status >= 500) && a < 4) { await new Promise((x) => setTimeout(x, 2000 * a)); continue; }
    const t = await r.text(); if (!r.ok) throw new Error(`${init.method || 'GET'} ${p} ${r.status} ${t.slice(0, 300)}`); return t ? JSON.parse(t) : {};
  }
};
async function all(id) { const out = []; for (let o = 0; ; o += 100) { const pg = await api(`/collections/${id}/items?limit=100&offset=${o}`); out.push(...pg.items); if (pg.items.length < 100) return out; } }
// Order matters: versions before the pages that reference them.
for (const [name, id] of [['versions', C.versions], ['models', C.models], ['compares', C.compares]]) {
  const drafts = (await all(id)).filter((i) => i.isDraft);
  console.log(`\n== ${name}: ${drafts.length} draft(s)`);
  for (const d of drafts) console.log(`  ${d.fieldData.slug}`);
  if (!APPLY || !drafts.length) continue;
  for (let i = 0; i < drafts.length; i += 100) {
    const chunk = drafts.slice(i, i + 100);
    await api(`/collections/${id}/items`, { method: 'PATCH', body: JSON.stringify({ items: chunk.map((d) => ({ id: d.id, isDraft: false, fieldData: {} })) }) });
    const r = await api(`/collections/${id}/items/publish`, { method: 'POST', body: JSON.stringify({ itemIds: chunk.map((d) => d.id) }) });
    console.log(`  published ${r.publishedItemIds?.length ?? 0}, errors: ${JSON.stringify(r.errors || [])}`);
  }
}
if (!APPLY) console.log('\nDRY RUN');
