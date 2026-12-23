// "Other matchups you might want" on Compares pages that have no Related yet
// (the 22 sprint-2 pages; the 15 first pages keep theirs, compares-related.mjs).
// Up to 4 other live Compares pages, most relevant first:
//   - same-vendor page (Claude Opus vs Sonnet): other same-vendor pages of that
//     vendor, then pages with that vendor;
//   - vendor-vs-vendor page: up to 2 pages with vendor A and 2 with vendor B
//     (pages with both vendors first), filled up from either vendor.
// Matchups subtitle follows the existing wording.
//   node scripts/compares-related2.mjs [--apply]
const TOKEN = process.env.WEBFLOW_TOKEN;
if (!TOKEN) { console.error('WEBFLOW_TOKEN is not set'); process.exit(1); }
const APPLY = process.argv.includes('--apply');
const C = { compares: '6aef0ce9b43f0fc19ff8634c', models: '6a72e32efc969860203df096' };
const api = async (p, init = {}) => {
  for (let a = 1; ; a++) {
    const r = await fetch('https://api.webflow.com/v2' + p, { ...init, headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' } });
    if ((r.status === 429 || r.status >= 500) && a < 5) { await new Promise((x) => setTimeout(x, 2500 * a)); continue; }
    const t = await r.text(); if (!r.ok) throw new Error(`${init.method || 'GET'} ${p} ${r.status} ${t.slice(0, 300)}`); return t ? JSON.parse(t) : {};
  }
};
async function all(id) { const out = []; for (let o = 0; ; o += 100) { const pg = await api(`/collections/${id}/items?limit=100&offset=${o}`); out.push(...pg.items); if (pg.items.length < 100) return out; } }
const fields = (await api(`/collections/${C.compares}`)).fields;
const slug = (n) => fields.find((f) => f.displayName.trim().toLowerCase() === n.toLowerCase())?.slug;
const fRel = slug('Related'), fSub = slug('Matchups subtitle'), fSame = slug('Same vendor');
const [cmp, models] = [await all(C.compares), await all(C.models)];
const vname = new Map(models.map((m) => [m.id, m.fieldData.name]));
const live = cmp.filter((c) => !c.isDraft && c.lastPublished);
const vs = (c) => [c.fieldData['model-a'], c.fieldData['model-b']].filter(Boolean);
const plan = [];
for (const c of live) {
  if ((c.fieldData[fRel] || []).length) continue;
  const [a, b] = vs(c); const same = a === b;
  const others = live.filter((o) => o.id !== c.id);
  const has = (o, v) => vs(o).includes(v);
  let pick;
  if (same) {
    pick = [...others.filter((o) => o.fieldData[fSame] && has(o, a)), ...others.filter((o) => !o.fieldData[fSame] && has(o, a))];
  } else {
    const both = others.filter((o) => has(o, a) && has(o, b));
    const withA = others.filter((o) => has(o, a) && !both.includes(o) && !o.fieldData[fSame]);
    const withB = others.filter((o) => has(o, b) && !both.includes(o) && !o.fieldData[fSame]);
    pick = [...both, ...withA.slice(0, 2), ...withB.slice(0, 2), ...withA.slice(2), ...withB.slice(2)];
  }
  pick = [...new Set(pick)].slice(0, 4);
  const sub = same ? `Other comparisons involving ${vname.get(a)} — same benchmarks, different pairs.`
    : `Other comparisons involving ${vname.get(a)} and ${vname.get(b)} — same benchmarks, different pairs.`;
  plan.push({ id: c.id, name: c.fieldData.name, fd: { [fRel]: pick.map((o) => o.id), [fSub]: sub }, show: pick.map((o) => o.fieldData.name) });
}
for (const p of plan) console.log(`${p.name.padEnd(28)} -> ${p.show.join(' | ')}`);
console.log(`${plan.length} pages`);
if (!APPLY) { console.log('DRY RUN'); process.exit(0); }
for (let i = 0; i < plan.length; i += 50) await api(`/collections/${C.compares}/items/live`, { method: 'PATCH', body: JSON.stringify({ items: plan.slice(i, i + 50).map((p) => ({ id: p.id, fieldData: p.fd })) }) });
console.log('written live');
