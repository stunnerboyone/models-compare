// Read-only: option fields of Model Versions, and the media versions' shown-on / draft state.
const H = { Authorization: `Bearer ${process.env.WEBFLOW_TOKEN}` };
const j = async (p) => (await fetch('https://api.webflow.com/v2' + p, { headers: H })).json();
for (const f of (await j('/collections/6aa6df5545b8d20c8c2936d2')).fields) if (f.type === 'Option') console.log(`${f.displayName}: ${(f.validations?.options || []).map((o) => o.name).join(', ')}`);
const models = []; for (let o = 0; ; o += 100) { const p = await j(`/collections/6a72e32efc969860203df096/items?limit=100&offset=${o}`); models.push(...p.items); if (p.items.length < 100) break; }
const veo = models.find((m) => m.fieldData.slug === 'veo'); console.log('veo model', veo?.id, 'draft', veo?.isDraft);
const vs = []; for (let o = 0; ; o += 100) { const p = await j(`/collections/6aa6df5545b8d20c8c2936d2/items?limit=100&offset=${o}`); vs.push(...p.items); if (p.items.length < 100) break; }
for (const v of vs.filter((x) => /^Veo/.test(x.fieldData.name))) console.log(v.fieldData.name, 'draft', v.isDraft, 'shown-on', JSON.stringify(v.fieldData['shown-on']));
