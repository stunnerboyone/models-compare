// Publishes the Blogs items imported from content/blog/*.json: clears isDraft
// and publishes them live. Only touches slugs that have a JSON file here.
//   node scripts/blog-publish.mjs            dry run
//   node scripts/blog-publish.mjs --apply    publish
import { readFileSync, readdirSync } from 'node:fs';

const TOKEN = process.env.WEBFLOW_TOKEN;
if (!TOKEN) { console.error('WEBFLOW_TOKEN is not set'); process.exit(1); }
const APPLY = process.argv.includes('--apply');
const API = 'https://api.webflow.com/v2';
const C_BLOGS = '6a58c12878eab930e2cbcb6e';
const DIR = new URL('../content/blog/', import.meta.url);

async function api(path, init = {}) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(API + path, { ...init, headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' } });
    if ((res.status === 429 || res.status >= 500) && attempt < 4) { await new Promise((r) => setTimeout(r, 2000 * attempt)); continue; }
    const text = await res.text();
    if (!res.ok) throw new Error(`${init.method || 'GET'} ${path} -> ${res.status} ${text.slice(0, 400)}`);
    return text ? JSON.parse(text) : {};
  }
}

const slugs = readdirSync(DIR).filter((f) => f.endsWith('.json'))
  .map((f) => JSON.parse(readFileSync(new URL(f, DIR), 'utf8')).slug);

const bySlug = new Map();
for (let offset = 0; ; offset += 100) {
  const page = await api(`/collections/${C_BLOGS}/items?limit=100&offset=${offset}`);
  for (const it of page.items) bySlug.set(it.fieldData.slug, it);
  if (page.items.length < 100) break;
}

const ids = [];
for (const s of slugs) {
  const it = bySlug.get(s);
  if (!it) throw new Error(`no item for ${s}`);
  console.log(`${s} -> ${it.id} | draft=${it.isDraft} lastPublished=${it.lastPublished ?? '-'}`);
  ids.push(it.id);
}

if (!APPLY) { console.log(`\nDRY RUN: ${ids.length} to publish. Re-run with --apply.`); process.exit(0); }
const drafts = ids.filter((id) => [...bySlug.values()].find((i) => i.id === id).isDraft);
if (drafts.length) {
  await api(`/collections/${C_BLOGS}/items`, { method: 'PATCH', body: JSON.stringify({ items: drafts.map((id) => ({ id, isDraft: false })) }) });
  console.log(`undrafted ${drafts.length}`);
}
const pub = await api(`/collections/${C_BLOGS}/items/publish`, { method: 'POST', body: JSON.stringify({ itemIds: ids }) });
console.log('publish:', JSON.stringify(pub).slice(0, 600));
for (const id of ids) {
  const it = await api(`/collections/${C_BLOGS}/items/${id}`);
  console.log(`${it.fieldData.slug} | draft=${it.isDraft} lastPublished=${it.lastPublished}`);
}
