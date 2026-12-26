// Read-only: which Models fields are filled on kimi/glm but empty on the media pages.
const TOKEN = process.env.WEBFLOW_TOKEN;
const api = async (p) => { const r = await fetch('https://api.webflow.com/v2' + p, { headers: { Authorization: `Bearer ${TOKEN}` } }); if (!r.ok) throw new Error(p + ' ' + r.status); return r.json(); };
const items = (await api('/collections/6a72e32efc969860203df096/items?limit=100')).items;
const by = Object.fromEntries(items.map((i) => [i.fieldData.slug, i.fieldData]));
const media = ['seedance', 'kling', 'veo', 'runway', 'grok-imagine', 'gpt-image', 'flux', 'wan', 'minimax', 'luma'];
const filled = (fd) => new Set(Object.keys(fd).filter((k) => fd[k] !== null && fd[k] !== '' && fd[k] !== false));
const ref = filled(by.kimi);
for (const s of media) { const f = filled(by[s]); console.log(`${s}: missing vs kimi -> ${[...ref].filter((k) => !f.has(k)).join(', ') || '-'}`); }
for (const k of ['metrics-title', 'gateway-title', 'build-title', 'best-title', 'cta-label', 'banner-title', 'banner-body', 'chip-pricing']) console.log(`kimi ${k}: ${JSON.stringify(by.kimi[k])} | luma: ${JSON.stringify(by.luma[k])}`);
