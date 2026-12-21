// Read-only: lists non-chat models in the Setapp AI Gateway catalogue with
// every price-like field, to see whether image/video prices can come from it.
//   node scripts/gateway-media.mjs
const r = await fetch('https://api.macpaw.com/ai/api/v1/model/info');
const d = (await r.json()).data || [];
const modes = {};
for (const e of d) { const m = e?.model_info?.mode || '(none)'; modes[m] = (modes[m] || 0) + 1; }
console.log('modes:', JSON.stringify(modes));
const keysSeen = new Set();
for (const e of d) {
  const i = e?.model_info || {};
  if (i.mode === 'chat' || i.mode === 'embedding') continue;
  const cost = Object.fromEntries(Object.entries(i).filter(([k, v]) => /cost|price/i.test(k) && v != null && v !== 0));
  Object.keys(cost).forEach((k) => keysSeen.add(k));
  console.log(`${i.mode}\t${i.key}\t${JSON.stringify(cost)}`);
}
console.log('price fields seen:', [...keysSeen].join(', '));
// One full raw record of an image model, to see the shape.
const img = d.find((e) => /image/.test(e?.model_info?.mode || ''));
if (img) console.log('sample:', JSON.stringify(img).slice(0, 1500));
