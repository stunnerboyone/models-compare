// Maksym's item 7 (23 Dec): FAQ text edits 5.5 -> 5.6 on two Claude compare pages.
//   node scripts/faq-56.mjs [--apply]
const TOKEN = process.env.WEBFLOW_TOKEN; const APPLY = process.argv.includes('--apply');
const C = '6aef0ce9b43f0fc19ff8634c';
const api = async (p, init = {}) => { const r = await fetch('https://api.webflow.com/v2' + p, { ...init, headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' } }); const t = await r.text(); if (!r.ok) throw new Error(p + ' ' + r.status + ' ' + t.slice(0, 300)); return t ? JSON.parse(t) : {}; };
const EDITS = {
  'claude-opus-vs-sonnet': [['faq-2', 'With the latest 5.5 models', 'With the latest 5.6 models']],
  'claude-fable-vs-opus': [['faq-3', 'Opus 5.5 is the current Opus model', 'Opus 5.6 is the current Opus model'], ['faq-4', 'Start with Opus 5.5', 'Start with Opus 5.6']],
};
const items = []; for (let o = 0; ; o += 100) { const p = await api(`/collections/${C}/items?limit=100&offset=${o}`); items.push(...p.items); if (p.items.length < 100) break; }
const patch = []; let bad = 0;
for (const [slug, edits] of Object.entries(EDITS)) {
  const it = items.find((i) => i.fieldData.slug === slug); const fd = {};
  for (const [faq, from, to] of edits) {
    let hit = false;
    for (const k of [faq + '-q', faq + '-a']) {
      const v = fd[k] ?? it.fieldData[k] ?? ''; const n = v.split(from).length - 1;
      if (n) { hit = true; fd[k] = v.split(from).join(to); console.log(`${slug} ${k}: ${n}x "${from}" -> "${to}"`); }
    }
    if (!hit) { bad++; console.log(`${slug} ${faq}: NOT FOUND "${from}"`); }
  }
  if (Object.keys(fd).length) patch.push({ id: it.id, fieldData: fd });
}
if (!APPLY || bad) { console.log(bad ? 'STOP: not found' : 'DRY RUN'); process.exit(0); }
for (const u of ['/items', '/items/live']) await api(`/collections/${C}${u}`, { method: 'PATCH', body: JSON.stringify({ items: patch }) });
console.log('written staged + live:', patch.length);
