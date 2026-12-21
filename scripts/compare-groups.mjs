// /compare hub and vendor pages (client spec, 20 Dec 2026):
//   - Compares "Same vendor" (Switch): on when both sides are the same vendor
//     (Model A = Model B). The hub's "Popular LLM comparison pairs" shows only
//     the off ones; a separate "Compare models from the same vendor" block shows
//     the on ones; vendor pages list their own on-pairs.
//   - Models "Family compare title" (PlainText): "Compare <Vendor> models" for
//     vendors that have at least one same-vendor pair, empty otherwise. The
//     vendor-page block is shown only when it is set.
//   - Compares "Card subtitle": the same "Arena score & price" on every card
//     (the 15 first pages had it, the 22 sprint-2 pages did not).
// Creates the two fields if missing. Live items are written live.
//   node scripts/compare-groups.mjs [--apply]
const TOKEN = process.env.WEBFLOW_TOKEN;
if (!TOKEN) { console.error('WEBFLOW_TOKEN is not set'); process.exit(1); }
const APPLY = process.argv.includes('--apply');
const C = { compares: '6aef0ce9b43f0fc19ff8634c', models: '6a72e32efc969860203df096' };
const SUBTITLE = 'Arena score & price';
const api = async (p, init = {}) => {
  for (let a = 1; ; a++) {
    const r = await fetch('https://api.webflow.com/v2' + p, { ...init, headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' } });
    if ((r.status === 429 || r.status >= 500) && a < 5) { await new Promise((x) => setTimeout(x, 2500 * a)); continue; }
    const t = await r.text(); if (!r.ok) throw new Error(`${init.method || 'GET'} ${p} ${r.status} ${t.slice(0, 300)}`); return t ? JSON.parse(t) : {};
  }
};
async function all(id) { const out = []; for (let o = 0; ; o += 100) { const pg = await api(`/collections/${id}/items?limit=100&offset=${o}`); out.push(...pg.items); if (pg.items.length < 100) return out; } }
async function field(coll, name, type, help) {
  let f = (await api(`/collections/${coll}`)).fields;
  let x = f.find((y) => y.displayName === name);
  if (!x) {
    console.log(`field ${name}: create (${type})`);
    if (!APPLY) return null;
    await api(`/collections/${coll}/fields`, { method: 'POST', body: JSON.stringify({ type, displayName: name, isRequired: false, helpText: help }) });
    x = (await api(`/collections/${coll}`)).fields.find((y) => y.displayName === name);
  }
  return x.slug;
}
const fSame = await field(C.compares, 'Same vendor', 'Switch', 'Both sides are models of one vendor (Model A = Model B). Set by scripts/compare-groups.mjs.');
const fTitle = await field(C.models, 'Family compare title', 'PlainText', '"Compare <Vendor> models" when the vendor has same-vendor pairs; empty hides the block. Set by scripts/compare-groups.mjs.');
const cf = (await api(`/collections/${C.compares}`)).fields;
const fSub = cf.find((y) => y.displayName.trim() === 'Card subtitle')?.slug;
if (!fSub) throw new Error('no Card subtitle field');

const [cmp, mod] = [await all(C.compares), await all(C.models)];
const plans = { compares: [], models: [] };
const famVendors = new Set();
for (const it of cmp) {
  const d = it.fieldData;
  const same = !!d['model-a'] && d['model-a'] === d['model-b'];
  if (same) famVendors.add(d['model-a']);
  const fd = {};
  if (fSame && (d[fSame] ?? false) !== same) fd[fSame] = same;
  if (!fSame) fd['(same vendor)'] = same;
  if ((d[fSub] || '') !== SUBTITLE) fd[fSub] = SUBTITLE;
  if (Object.keys(fd).length) plans.compares.push({ id: it.id, slug: d.slug, live: !it.isDraft && !!it.lastPublished, fd });
}
for (const it of mod) {
  const d = it.fieldData;
  const want = famVendors.has(it.id) ? `Compare ${d.name} models` : '';
  const key = fTitle || '(family compare title)';
  if ((d[key] || '') !== want) plans.models.push({ id: it.id, slug: d.slug, live: !it.isDraft && !!it.lastPublished, fd: { [key]: want } });
}
for (const k of ['compares', 'models']) for (const p of plans[k]) console.log(`${k} ${p.slug}: ${JSON.stringify(p.fd)}`);
if (!APPLY) { console.log('DRY RUN'); process.exit(0); }
for (const k of ['compares', 'models']) {
  const ps = plans[k];
  for (const [grp, url] of [[ps.filter((p) => !p.live), `/collections/${C[k]}/items`], [ps.filter((p) => p.live), `/collections/${C[k]}/items/live`]])
    for (let i = 0; i < grp.length; i += 50) await api(url, { method: 'PATCH', body: JSON.stringify({ items: grp.slice(i, i + 50).map((p) => ({ id: p.id, fieldData: p.fd })) }) });
  console.log(`${k}: written ${ps.length}`);
}
