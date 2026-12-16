// Creates Blogs CMS items (as drafts) from content/blog/*.json, built by
// scripts/blog_docx.py from the client's article docs. Items whose slug already
// exists are left alone. Images are referenced from this repo through jsDelivr
// (content/blog/img/<slug>/<file>.webp), the token has no asset scope.
// After the items exist, scripts/blog-static.mjs turns the TABLE/CODE/BANNER
// markers and the FAQ into static HTML (hourly workflow, or run it by hand).
//   node scripts/blog-import.mjs            dry run
//   node scripts/blog-import.mjs --apply    create the drafts
import { readFileSync, readdirSync } from 'node:fs';

const TOKEN = process.env.WEBFLOW_TOKEN;
if (!TOKEN) { console.error('WEBFLOW_TOKEN is not set'); process.exit(1); }
const APPLY = process.argv.includes('--apply');
const API = 'https://api.webflow.com/v2';
const C_BLOGS = '6a58c12878eab930e2cbcb6e';
const IMG_BASE = 'https://cdn.jsdelivr.net/gh/stunnerboyone/models-compare@main/content/blog/img';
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

const existing = new Map();
for (let offset = 0; ; offset += 100) {
  const page = await api(`/collections/${C_BLOGS}/items?limit=100&offset=${offset}`);
  for (const it of page.items) existing.set(it.fieldData.slug, it);
  if (page.items.length < 100) break;
}

const today = new Date().toISOString().slice(0, 10) + 'T00:00:00.000Z';
const create = [];
const patch = [];
for (const file of readdirSync(DIR).filter((f) => f.endsWith('.json')).sort()) {
  const x = JSON.parse(readFileSync(new URL(file, DIR), 'utf8'));
  const article = x.article.replace(/src="IMG\//g, `src="${IMG_BASE}/${x.slug}/`);
  const fieldData = {
    name: x.name,
    slug: x.slug,
    article,
    intro: x.intro,
    'meta-title-2': x['meta-title-2'],
    'meta-description-2': x['meta-description-2'],
    // _date: publication date agreed with the client (shown on the card and in
    // BlogPosting datePublished); today when the article has none.
    'modified-date': x._date ? `${x._date}T00:00:00.000Z` : today,
  };
  const left = (article.match(/src="(?!https:)[^"]*"/g) || []);
  if (left.length) throw new Error(`${file}: image without URL: ${left.join(', ')}`);
  if (existing.has(x.slug)) {
    const cur = existing.get(x.slug);
    // Drafts created before the lead line went into the article: add it on top
    // of the current (already converted) article instead of re-uploading.
    const lead = `<p>${x.intro?.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`;
    if (cur.isDraft && x.intro && !cur.fieldData.article.startsWith(lead)) {
      console.log(`update ${x.slug} [draft] | add lead paragraph`);
      patch.push({ id: cur.id, fieldData: { article: lead + cur.fieldData.article } });
    } else console.log(`exists ${x.slug}${cur.isDraft ? ' [draft]' : ''}`);
    continue;
  }
  console.log(`create ${x.slug} | ${x.name} | ${article.length} chars, ${(article.match(/<img/g) || []).length} images`);
  create.push({ isDraft: true, fieldData });
}

if (!APPLY) { console.log(`\nDRY RUN: ${create.length} to create, ${patch.length} to update. Re-run with --apply.`); process.exit(0); }
if (patch.length) { await api(`/collections/${C_BLOGS}/items`, { method: 'PATCH', body: JSON.stringify({ items: patch }) }); console.log(`updated ${patch.length}`); }
for (const item of create) {
  const res = await api(`/collections/${C_BLOGS}/items`, { method: 'POST', body: JSON.stringify({ items: [item] }) });
  const made = res.items?.[0] ?? res;
  const back = await api(`/collections/${C_BLOGS}/items/${made.id}`);
  const srcs = (back.fieldData.article.match(/<img[^>]*src="([^"]+)"/g) || []).map((s) => s.match(/src="([^"]+)"/)[1]);
  console.log(`created ${item.fieldData.slug} -> ${made.id} | images stored as: ${srcs.map((s) => s.slice(0, 70)).join(' , ') || 'none'}`);
}
