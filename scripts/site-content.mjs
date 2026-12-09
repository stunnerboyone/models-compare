// Loads data/site-content.json (built by site-content-build.mjs) into the CMS:
//   Models  9 vendor pages: seo-text (RichText, created if missing) + faq-1..5-question/answer
//   Tools   5 categories:   seo-text (RichText, created if missing) + faq-1..5-q/a, faq-6 cleared
//   Apps    Transcrybe card description -> short slogan (client request, Dec 9)
// Writes the staged items only; they go live with the next site publish.
// Dry run by default; --apply writes.
import { readFileSync } from 'node:fs';

const TOKEN = process.env.WEBFLOW_TOKEN;
if (!TOKEN) { console.error('WEBFLOW_TOKEN is not set'); process.exit(1); }
const APPLY = process.argv.includes('--apply');
const API = 'https://api.webflow.com/v2';
const C = { models: '6a72e32efc969860203df096', tools: '6a37e6b2d6bbc9dcb0fa1603', apps: '6aa843f45da888ad0010a05b' };
const content = JSON.parse(readFileSync(new URL('../data/site-content.json', import.meta.url), 'utf8'));

async function api(path, init = {}) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(API + path, { ...init, headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' } });
    if ((res.status === 429 || res.status >= 500) && attempt < 4) { await new Promise((r) => setTimeout(r, 2000 * attempt)); continue; }
    const text = await res.text();
    if (!res.ok) throw new Error(`${init.method || 'GET'} ${path} -> ${res.status} ${text.slice(0, 400)}`);
    return text ? JSON.parse(text) : {};
  }
}
async function allItems(id) {
  const items = [];
  for (let offset = 0; ; offset += 100) {
    const page = await api(`/collections/${id}/items?limit=100&offset=${offset}`);
    items.push(...page.items);
    if (page.items.length < 100) return items;
  }
}
async function ensureRichText(id, label) {
  const { fields } = await api(`/collections/${id}`);
  if (fields.some((f) => f.slug === 'seo-text')) return console.log(`${label}: seo-text field present`);
  if (!APPLY) return console.log(`${label}: seo-text field missing (would create RichText)`);
  const made = await api(`/collections/${id}/fields`, { method: 'POST', body: JSON.stringify({ type: 'RichText', displayName: 'seo-text', isRequired: false }) });
  console.log(`${label}: created field ${made.slug} ${made.type}`);
  if (made.slug !== 'seo-text') throw new Error(`unexpected slug ${made.slug}`);
}
const same = (a, b) => (a ?? '') === (b ?? '');

async function run(label, id, prefix, faqKeys, extra = {}) {
  await ensureRichText(id, label);
  const items = await allItems(id);
  const updates = [];
  for (const [path, entry] of Object.entries(content)) {
    if (!path.startsWith(prefix)) continue;
    const slug = path.slice(prefix.length);
    const item = items.find((x) => x.fieldData.slug === slug);
    if (!item) { console.log(`!! ${label}: no item for ${path}`); continue; }
    const want = { 'seo-text': entry.seo, ...extra };
    entry.faq.forEach((x, i) => { want[faqKeys(i + 1).q] = x.q; want[faqKeys(i + 1).a] = x.a; });
    const changed = Object.keys(want).filter((k) => !same(item.fieldData[k], want[k]));
    console.log(`${changed.length ? 'update' : 'same  '} ${path}${item.isDraft ? ' [draft]' : ''} ${changed.length ? `(${changed.join(', ')})` : ''}`);
    if (changed.length) updates.push({ id: item.id, fieldData: want });
  }
  return updates;
}

const plan = [];
plan.push([C.models, 'Models', await run('Models', C.models, '/models/', (n) => ({ q: `faq-${n}-question`, a: `faq-${n}-answer` }))]);
plan.push([C.tools, 'Tools', await run('Tools', C.tools, '/tools/', (n) => ({ q: `faq-${n}-q`, a: `faq-${n}-a` }), { 'faq-6-q': null, 'faq-6-a': null })]);

const apps = await allItems(C.apps);
const tr = apps.find((x) => x.fieldData.slug === 'transcrybe');
const SLOGAN = 'Turn speech into live text';
if (!tr) console.log('!! Apps: transcrybe not found');
else {
  console.log(`Apps transcrybe: "${tr.fieldData.description}"\n  -> "${SLOGAN}"`);
  plan.push([C.apps, 'Apps', tr.fieldData.description === SLOGAN ? [] : [{ id: tr.id, fieldData: { description: SLOGAN } }]]);
}

const total = plan.reduce((n, [, , u]) => n + u.length, 0);
console.log(`\nto update: ${total}`);
if (!APPLY) { console.log('DRY RUN, nothing written. Re-run with --apply.'); process.exit(0); }
for (const [id, label, updates] of plan) {
  if (!updates.length) continue;
  await api(`/collections/${id}/items`, { method: 'PATCH', body: JSON.stringify({ items: updates }) });
  console.log(`${label}: patched staged ${updates.length}`);
}
