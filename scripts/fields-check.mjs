// Read-only: option fields of Model Versions (name -> options).
const r = await fetch('https://api.webflow.com/v2/collections/6aa6df5545b8d20c8c2936d2', { headers: { Authorization: `Bearer ${process.env.WEBFLOW_TOKEN}` } });
for (const f of (await r.json()).fields) if (f.type === 'Option') console.log(`${f.displayName}: ${(f.validations?.options || []).map((o) => o.name).join(', ')}`);
