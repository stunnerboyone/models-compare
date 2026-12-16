// Sets the Open Graph image of the Blogs items imported from content/blog/*.json
// from the doc's "Title Image" (content/blog/img/<slug>/<slug>-og.jpg via jsDelivr).
// Creates the Image field "OG image" on Blogs if it is missing, then re-publishes
// the items that are already live.
//   node scripts/blog-og.mjs            dry run
//   node scripts/blog-og.mjs --apply    write + publish
import { readFileSync, readdirSync } from 'node:fs';

const TOKEN = process.env.WEBFLOW_TOKEN;
if (!TOKEN) { console.error('WEBFLOW_TOKEN is not set'); process.exit(1); }
const APPLY = process.argv.includes('--apply');
const API = 'https://api.webflow.com/v2';
const C_BLOGS = '6a58c12878eab930e2cbcb6e';
const DIR = new URL('../content/blog/', import.meta.url);
const CDN = 'https://cdn.jsdelivr.net/gh/stunnerboyone/models-compare@main/content/blog/img/';
const FIELD = 'og-image';

async function api(path, init = {}) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(API + path, { ...init, headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' } });
    if ((res.status === 429 || res.status >= 500) && attempt < 4) { await new Promise((r) => setTimeout(r, 2000 * attempt)); continue; }
    const text = await res.text();
    if (!res.ok) throw new Error(`${init.method || 'GET'} ${path} -> ${res.status} ${text.slice(0, 400)}`);
    return text ? JSON.parse(text) : {};
  }
}

const col = await api(`/collections/${C_BLOGS}`);
const has = col.fields.find((f) => f.slug === FIELD);
console.log(`field ${FIELD}: ${has ? `exists (${has.type})` : 'missing -> create'}`);
if (!has && APPLY) {
  const f = await api(`/collections/${C_BLOGS}/fields`, { method: 'POST', body: JSON.stringify({ type: 'Image', displayName: 'OG image', isRequired: false, helpText: 'Open Graph / social preview image (doc "Title Image")' }) });
  console.log(`created field ${f.slug} ${f.id}`);
  if (f.slug !== FIELD) throw new Error(`unexpected field slug ${f.slug}`);
}

const bySlug = new Map();
for (let offset = 0; ; offset += 100) {
  const page = await api(`/collections/${C_BLOGS}/items?limit=100&offset=${offset}`);
  for (const it of page.items) bySlug.set(it.fieldData.slug, it);
  if (page.items.length < 100) break;
}

const items = [];
for (const f of readdirSync(DIR).filter((f) => f.endsWith('.json'))) {
  const x = JSON.parse(readFileSync(new URL(f, DIR), 'utf8'));
  if (!x._title_image) continue;
  const it = bySlug.get(x.slug);
  if (!it) throw new Error(`no item for ${x.slug}`);
  const url = `${CDN}${x.slug}/${x.slug}-og.jpg`;
  console.log(`${x.slug} -> ${it.id} | draft=${it.isDraft} | ${url}`);
  items.push({ id: it.id, isDraft: it.isDraft, fieldData: { [FIELD]: { url, alt: x._title_image.alt } } });
}

if (!APPLY) { console.log(`\nDRY RUN: ${items.length} items. Re-run with --apply.`); process.exit(0); }
const r = await api(`/collections/${C_BLOGS}/items`, { method: 'PATCH', body: JSON.stringify({ items: items.map(({ id, fieldData }) => ({ id, fieldData })) }) });
for (const it of r.items || []) console.log(`updated ${it.fieldData.slug} | ${it.fieldData[FIELD]?.url}`);
const live = items.filter((i) => !i.isDraft).map((i) => i.id);
const p = await api(`/collections/${C_BLOGS}/items/publish`, { method: 'POST', body: JSON.stringify({ itemIds: live }) });
console.log('publish:', JSON.stringify(p));
