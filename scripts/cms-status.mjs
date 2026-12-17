// Read-only: draft/live state of Compares, Models and Model Versions, with the
// fields a page needs (versions, meta, FAQ, SEO text) and what is still empty.
const TOKEN = process.env.WEBFLOW_TOKEN;
if (!TOKEN) { console.error('WEBFLOW_TOKEN is not set'); process.exit(1); }
const API = 'https://api.webflow.com/v2';
const C = { compares: '6aef0ce9b43f0fc19ff8634c', models: '6a72e32efc969860203df096', versions: '6aa6df5545b8d20c8c2936d2' };
const api = async (p) => { const r = await fetch(API + p, { headers: { Authorization: `Bearer ${TOKEN}` } }); if (!r.ok) throw new Error(p + ' ' + r.status); return r.json(); };
async function all(id) { const out = []; for (let o = 0; ; o += 100) { const pg = await api(`/collections/${id}/items?limit=100&offset=${o}`); out.push(...pg.items); if (pg.items.length < 100) return out; } }
const state = (i) => (i.isDraft ? 'DRAFT' : i.lastPublished ? 'live ' : 'staged');
const [cmp, mod, ver] = [await all(C.compares), await all(C.models), await all(C.versions)];
const fC = (await api(`/collections/${C.compares}`)).fields, fM = (await api(`/collections/${C.models}`)).fields, fV = (await api(`/collections/${C.versions}`)).fields;
const slugOf = (fs, n) => fs.find((f) => f.displayName.trim().toLowerCase() === n.toLowerCase())?.slug;
const vName = new Map(ver.map((v) => [v.id, `${v.fieldData.name}${v.isDraft ? '(d)' : ''}`]));
const mName = new Map(mod.map((m) => [m.id, `${m.fieldData.slug}${m.isDraft ? '(d)' : ''}`]));
console.log('== Compares');
for (const i of cmp.sort((a, b) => a.fieldData.slug.localeCompare(b.fieldData.slug))) {
  const d = i.fieldData;
  const faq = [1, 2, 3, 4, 5].filter((n) => d[`faq-${n}-q`]).length;
  const v = ['Version A', 'Version B', 'Version C'].map((n) => vName.get(d[slugOf(fC, n)]) || '-').join(' | ');
  console.log(`${state(i)} ${d.slug.padEnd(34)} A=${mName.get(d['model-a']) || '-'} B=${mName.get(d['model-b']) || '-'} | ${v} | meta:${d['meta-title'] ? 'y' : 'N'} faq:${faq} seo:${d['seo-text'] ? 'y' : 'N'} Amodel:${d[slugOf(fC, 'A model')] || '-'}`);
}
console.log('\n== Models');
for (const i of mod) {
  const d = i.fieldData;
  const faq = [1, 2, 3, 4, 5].filter((n) => d[`faq-${n}-question`]).length;
  const logo = Object.entries(d).filter(([k, x]) => /logo|icon|image/.test(k) && x).map(([k]) => k).join(',');
  const vs = ver.filter((v) => (v.fieldData[slugOf(fV, 'Shown on')] || []).includes(i.id));
  console.log(`${state(i)} ${d.slug.padEnd(14)} faq:${faq} images:[${logo || 'NONE'}] versions:${vs.length} (draft ${vs.filter((v) => v.isDraft).length}: ${vs.filter((v) => v.isDraft).map((v) => v.fieldData.name).join(', ')})`);
}
console.log('\n== Model Versions draft');
for (const v of ver.filter((x) => x.isDraft)) console.log(`DRAFT ${v.fieldData.name} | shown on ${(v.fieldData[slugOf(fV, 'Shown on')] || []).map((id) => mName.get(id)).join(',')}`);
