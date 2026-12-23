// Model Versions created from the client sheet (vendor-tables.mjs, 21 Dec) had no
// Provider, so compare pages showed "Other" and an "O" instead of the vendor and
// its logo. Fills Provider where empty: the provider most other versions of the
// same vendor page use, else the vendor's own Provider (Models).
//   node scripts/versions-provider.mjs [--apply]
const TOKEN = process.env.WEBFLOW_TOKEN;
if (!TOKEN) { console.error('WEBFLOW_TOKEN is not set'); process.exit(1); }
const APPLY = process.argv.includes('--apply');
const C = { models: '6a72e32efc969860203df096', versions: '6aa6df5545b8d20c8c2936d2' };
const api = async (p, init = {}) => {
  for (let a = 1; ; a++) {
    const r = await fetch('https://api.webflow.com/v2' + p, { ...init, headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' } });
    if ((r.status === 429 || r.status >= 500) && a < 5) { await new Promise((x) => setTimeout(x, 2500 * a)); continue; }
    const t = await r.text(); if (!r.ok) throw new Error(`${init.method || 'GET'} ${p} ${r.status} ${t.slice(0, 300)}`); return t ? JSON.parse(t) : {};
  }
};
async function all(id) { const out = []; for (let o = 0; ; o += 100) { const pg = await api(`/collections/${id}/items?limit=100&offset=${o}`); out.push(...pg.items); if (pg.items.length < 100) return out; } }
const [models, versions] = [await all(C.models), await all(C.versions)];
const vendor = new Map(models.map((m) => [m.id, m]));
const usual = new Map(); // vendor id -> {provider: count}
for (const v of versions) { const p = (v.fieldData.provider || '').trim(); if (!p) continue; for (const id of v.fieldData['shown-on'] || []) { const c = usual.get(id) || {}; c[p] = (c[p] || 0) + 1; usual.set(id, c); } }
const plan = [];
for (const v of versions) {
  if ((v.fieldData.provider || '').trim()) continue;
  const on = v.fieldData['shown-on'] || [];
  let prov = null;
  for (const id of on) { const c = usual.get(id); if (c) { prov = Object.entries(c).sort((a, b) => b[1] - a[1])[0][0]; break; } }
  if (!prov) for (const id of on) { const p = (vendor.get(id)?.fieldData.provider || '').trim(); if (p) { prov = p.replace(/,? Inc\.?$/, ''); break; } }
  if (!prov) { console.log(`  none  ${v.fieldData.name} (shown on: ${on.length})`); continue; }
  plan.push({ id: v.id, name: v.fieldData.name, prov, live: !v.isDraft && !!v.lastPublished });
}
for (const p of plan) console.log(`  set   ${p.name} -> ${p.prov}${p.live ? '' : ' (draft)'}`);
console.log(`${plan.length} to set`);
if (!APPLY) { console.log('DRY RUN'); process.exit(0); }
for (const [grp, url] of [[plan.filter((p) => !p.live), `/collections/${C.versions}/items`], [plan.filter((p) => p.live), `/collections/${C.versions}/items/live`]])
  for (let i = 0; i < grp.length; i += 50) await api(url, { method: 'PATCH', body: JSON.stringify({ items: grp.slice(i, i + 50).map((p) => ({ id: p.id, fieldData: { provider: p.prov } })) }) });
console.log('written');
