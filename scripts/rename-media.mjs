// Human names for media versions whose Arena name is a raw id (Kling 4.0, 26 Dec).
// Only "name" and "version-label" change; "arena-model-name" stays for matching.
//   node scripts/rename-media.mjs [--apply]
const TOKEN = process.env.WEBFLOW_TOKEN; const APPLY = process.argv.includes('--apply');
const C = '6aa6df5545b8d20c8c2936d2';
const RENAME = { 'kling-4.0-20261103': 'Kling 4.0' };
const api = async (p, init = {}) => { const r = await fetch('https://api.webflow.com/v2' + p, { ...init, headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' } }); const t = await r.text(); if (!r.ok) throw new Error(p + ' ' + r.status + ' ' + t.slice(0, 300)); return t ? JSON.parse(t) : {}; };
const items = []; for (let o = 0; ; o += 100) { const p = await api(`/collections/${C}/items?limit=100&offset=${o}`); items.push(...p.items); if (p.items.length < 100) break; }
const todo = items.filter((i) => RENAME[i.fieldData['arena-model-name']] && i.fieldData.name !== RENAME[i.fieldData['arena-model-name']]);
for (const i of todo) console.log(`${i.fieldData.name} | label ${i.fieldData['version-label']} -> ${RENAME[i.fieldData['arena-model-name']]} (draft ${i.isDraft}, published ${i.lastPublished})`);
if (!APPLY || !todo.length) { console.log(todo.length ? 'DRY RUN' : 'nothing to do'); process.exit(0); }
const body = { items: todo.map((i) => ({ id: i.id, fieldData: { name: RENAME[i.fieldData['arena-model-name']], 'version-label': RENAME[i.fieldData['arena-model-name']] } })) };
await api(`/collections/${C}/items`, { method: 'PATCH', body: JSON.stringify(body) });
console.log('renamed (staged):', todo.length);
