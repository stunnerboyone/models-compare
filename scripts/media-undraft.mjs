// Media pages (Maksym, 23 Dec: "publish the pages with full content"): take the
// 10 media vendor pages and their Model Versions out of draft. Writes the staged
// items only (isDraft:false); they go live with the next site publish.
//   node scripts/media-undraft.mjs [--apply]
const TOKEN = process.env.WEBFLOW_TOKEN; const APPLY = process.argv.includes('--apply');
const C_MODELS = '6a72e32efc969860203df096', C_VERSIONS = '6aa6df5545b8d20c8c2936d2';
const api = async (p, init = {}) => { const r = await fetch('https://api.webflow.com/v2' + p, { ...init, headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' } }); const t = await r.text(); if (!r.ok) throw new Error(p + ' ' + r.status + ' ' + t.slice(0, 300)); return t ? JSON.parse(t) : {}; };
async function all(id) { const out = []; for (let o = 0; ; o += 100) { const pg = await api(`/collections/${id}/items?limit=100&offset=${o}`); out.push(...pg.items); if (pg.items.length < 100) return out; } }
const SLUGS = ['seedance', 'kling', 'veo', 'runway', 'grok-imagine', 'gpt-image', 'flux', 'wan', 'minimax', 'luma'];
const mf = (await api(`/collections/${C_MODELS}`)).fields; const vf = (await api(`/collections/${C_VERSIONS}`)).fields;
const media = mf.find((f) => f.displayName === 'Media')?.slug, board = vf.find((f) => f.displayName === 'Media board')?.slug;
const models = (await all(C_MODELS)).filter((m) => SLUGS.includes(m.fieldData.slug));
const ids = new Set(models.map((m) => m.id));
const versions = (await all(C_VERSIONS)).filter((v) => v.fieldData[board] && (v.fieldData['shown-on'] || []).some((x) => ids.has(x)));
const fmissing = SLUGS.filter((s) => !models.some((m) => m.fieldData.slug === s));
console.log(`models ${models.length}/10 (missing: ${fmissing.join(',') || '-'}), drafts ${models.filter((m) => m.isDraft).length}; media flag off: ${models.filter((m) => !m.fieldData[media]).map((m) => m.fieldData.slug).join(',') || '-'}`);
for (const m of models) { const f = m.fieldData; console.log(`  ${f.slug}: draft ${m.isDraft} logo ${!!f.logo} card ${!!f['card-description']} hero ${!!f['hero-description']} best1 ${!!f['best-1-title']} use4 ${!!f['use-4-title']} versions ${versions.filter((v) => v.fieldData['shown-on'].includes(m.id)).length} default ${versions.filter((v) => v.fieldData['shown-on'].includes(m.id) && v.fieldData['is-default']).map((v) => v.fieldData.name).join('|')}`); }
console.log(`versions ${versions.length}, drafts ${versions.filter((v) => v.isDraft).length}`);
if (!APPLY) { console.log('DRY RUN'); process.exit(0); }
for (const [cid, list] of [[C_MODELS, models], [C_VERSIONS, versions]]) {
  const todo = list.filter((x) => x.isDraft);
  for (let i = 0; i < todo.length; i += 100) await api(`/collections/${cid}/items`, { method: 'PATCH', body: JSON.stringify({ items: todo.slice(i, i + 100).map((x) => ({ id: x.id, isDraft: false })) }) });
  console.log(`un-drafted ${todo.length} in ${cid}`);
}
