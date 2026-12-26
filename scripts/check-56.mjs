// Read-only: state of the Claude 5.6 versions and of the Claude compare pages.
const TOKEN = process.env.WEBFLOW_TOKEN;
const api = async (p) => { const r = await fetch('https://api.webflow.com/v2' + p, { headers: { Authorization: `Bearer ${TOKEN}` } }); if (!r.ok) throw new Error(p + ' ' + r.status); return r.json(); };
async function all(id, live = '') { const out = []; for (let o = 0; ; o += 100) { const pg = await api(`/collections/${id}/items${live}?limit=100&offset=${o}`); out.push(...pg.items); if (pg.items.length < 100) return out; } }
const V = await all('6aa6df5545b8d20c8c2936d2'), C = await all('6aef0ce9b43f0fc19ff8634c');
const name = new Map(V.map((v) => [v.id, v.fieldData.name]));
for (const v of V.filter((v) => /(Opus|Sonnet) 5\.6/.test(v.fieldData.name))) {
  const f = v.fieldData; console.log(`${f.name} | draft ${v.isDraft} published ${v.lastPublished} created ${v.createdOn} | score ${f['arena-score']} rank ${f['arena-rank']} votes ${f['arena-votes']} pinned ${f.pinned} badge ${f.badge} shown ${(f['shown-on'] || []).length} default ${f['is-default']}`);
}
for (const c of C.filter((c) => /claude/i.test(c.fieldData.slug))) {
  const f = c.fieldData; console.log(`${f.slug}: A ${name.get(f['version-a'])} | B ${name.get(f['version-b'])} | C ${name.get(f['version-c'])} | updated ${c.lastUpdated}`);
}
console.log('compare fields:', Object.keys(C[0].fieldData).join(','));
