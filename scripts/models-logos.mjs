// Logos for vendor pages that have none (client asked to publish Kimi and GLM,
// 17 Dec): 80px rounded tiles built from the official marks (webflow/logos/*.svg),
// served through jsDelivr and re-hosted by Webflow. Only fills an empty field.
//   node scripts/models-logos.mjs [--apply]
const TOKEN = process.env.WEBFLOW_TOKEN;
if (!TOKEN) { console.error('WEBFLOW_TOKEN is not set'); process.exit(1); }
const APPLY = process.argv.includes('--apply');
const SHA = process.env.LOGO_REF || 'main';
const C_MODELS = '6a72e32efc969860203df096';
const LOGOS = { kimi: { file: 'kimi.svg', alt: 'Kimi' }, glm: { file: 'glm.svg', alt: 'Z.ai GLM' },
  // Media vendor pages (23 Dec): vendor marks from @lobehub/icons-static-svg 1.107.0 (MIT).
  seedance: { file: 'seedance.svg', alt: 'ByteDance Seedance' }, kling: { file: 'kling.svg', alt: 'Kling' }, veo: { file: 'veo.svg', alt: 'Google Veo' },
  runway: { file: 'runway.svg', alt: 'Runway' }, 'grok-imagine': { file: 'grok-imagine.svg', alt: 'xAI Grok Imagine' }, 'gpt-image': { file: 'gpt-image.svg', alt: 'OpenAI GPT Image' },
  flux: { file: 'flux.svg', alt: 'Black Forest Labs FLUX' }, wan: { file: 'wan.svg', alt: 'Alibaba Wan' }, minimax: { file: 'minimax.svg', alt: 'MiniMax' }, luma: { file: 'luma.svg', alt: 'Luma AI' } };
const api = async (p, init = {}) => { const r = await fetch('https://api.webflow.com/v2' + p, { ...init, headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' } }); const t = await r.text(); if (!r.ok) throw new Error(`${p} ${r.status} ${t.slice(0, 300)}`); return t ? JSON.parse(t) : {}; };
const items = (await api(`/collections/${C_MODELS}/items?limit=100`)).items;
for (const [slug, l] of Object.entries(LOGOS)) {
  const it = items.find((x) => x.fieldData.slug === slug);
  if (!it) throw new Error(`no model ${slug}`);
  if (it.fieldData.logo) { console.log(`${slug}: logo already set, skip`); continue; }
  const url = `https://cdn.jsdelivr.net/gh/stunnerboyone/models-compare@${SHA}/webflow/logos/${l.file}`;
  console.log(`${slug}: set logo ${url}`);
  if (!APPLY) continue;
  const r = await api(`/collections/${C_MODELS}/items`, { method: 'PATCH', body: JSON.stringify({ items: [{ id: it.id, fieldData: { logo: { url, alt: l.alt } } }] }) });
  console.log('  stored as', r.items?.[0]?.fieldData?.logo?.url);
}
if (!APPLY) console.log('DRY RUN');
