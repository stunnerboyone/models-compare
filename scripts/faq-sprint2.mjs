// FAQ for the sprint 2 pages (client doc "Writing SEO- and AI-optimized FAQ
// content for the new pages", saved as content/faq-sprint2-doc.md).
// Parses 5 Q/A per URL into data/faq-sprint2.json and writes them into the CMS
// items that already exist:
//   /models/<slug>   Models    faq-N-question / faq-N-answer
//   /compare/<slug>  Compares  faq-N-q / faq-N-a
// Pages without a CMS item yet (or held back, see HOLD) are only kept in the JSON.
// /leaderboard is a static page: its FAQ is edited in the Designer.
// Writes staged items only. Dry run by default; --apply writes.
import { readFileSync, writeFileSync } from 'node:fs';

const APPLY = process.argv.includes('--apply');
const API = 'https://api.webflow.com/v2';
const C = { models: '6a72e32efc969860203df096', compares: '6aef0ce9b43f0fc19ff8634c' };
// The doc's GPT page is written for three models (Sol, Terra, Luna); the page is
// two models (gpt-sol-vs-terra), so its FAQ waits for the client.
const HOLD = new Set(['/compare/gpt-sol-vs-terra-vs-luna']);

const root = new URL('../', import.meta.url);
const doc = readFileSync(new URL('content/faq-sprint2-doc.md', root), 'utf8');
const unescape = (s) => s.replace(/\\([\\`*_{}\[\]()#+\-.!:$&<>~|])/g, '$1');

const pages = {};
let cur = null;
for (const raw of doc.split('\n')) {
  const line = unescape(raw);
  const m = line.match(/^URL\s*-\s*\[\s*https:\/\/ai\.setapp\.com(\/[^\]\s]*)\s*\]/);
  if (m) { cur = m[1].replace(/\/$/, ''); pages[cur] = []; continue; }
  if (cur) pages[cur].push(raw);
}
const faq = {};
let bad = 0;
for (const [path, lines] of Object.entries(pages)) {
  const text = lines.join('\n');
  const items = [];
  const re = /\*\*Q(\d+):\s*([\s\S]*?)\*\*\s*\n\s*(?:\*\*)?A\1:(?:\*\*)?\s*([\s\S]*?)(?=\n\s*\*\*Q\d+:|\s*$)/g;
  let m;
  while ((m = re.exec(text))) {
    const clean = (s) => unescape(s).replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
    items.push({ q: clean(m[2]), a: clean(m[3]) });
  }
  if (items.length !== 5) bad++;
  faq[path] = items;
  console.log(`${items.length === 5 ? 'ok ' : '!! '} ${path} faq=${items.length}`);
}
writeFileSync(new URL('data/faq-sprint2.json', root), JSON.stringify(faq, null, 2) + '\n');
console.log(`${Object.keys(faq).length} pages, ${bad} with problems -> data/faq-sprint2.json\n`);
if (bad) process.exit(1);

const TOKEN = process.env.WEBFLOW_TOKEN;
if (!TOKEN) { console.log('WEBFLOW_TOKEN not set: parse only.'); process.exit(0); }
async function api(path, init = {}) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(API + path, { ...init, headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' } });
    if ((res.status === 429 || res.status >= 500) && attempt < 4) { await new Promise((r) => setTimeout(r, 2000 * attempt)); continue; }
    const text = await res.text();
    if (!res.ok) throw new Error(`${init.method || 'GET'} ${path} -> ${res.status} ${text.slice(0, 400)}`);
    return text ? JSON.parse(text) : {};
  }
}
async function all(id) {
  const out = [];
  for (let offset = 0; ; offset += 100) {
    const page = await api(`/collections/${id}/items?limit=100&offset=${offset}`);
    out.push(...page.items);
    if (page.items.length < 100) return out;
  }
}
const items = { models: await all(C.models), compares: await all(C.compares) };
const keys = { models: (n) => [`faq-${n}-question`, `faq-${n}-answer`], compares: (n) => [`faq-${n}-q`, `faq-${n}-a`] };
const updates = { models: [], compares: [] };
const later = [];
for (const [path, list] of Object.entries(faq)) {
  const m = path.match(/^\/(models|compare)\/(.+)$/);
  if (!m) { later.push(`${path} (static page, Designer)`); continue; }
  if (HOLD.has(path)) { later.push(`${path} (held: 3-model FAQ, page is 2 models)`); continue; }
  const coll = m[1] === 'models' ? 'models' : 'compares';
  const item = items[coll].find((x) => x.fieldData.slug === m[2]);
  if (!item) { later.push(`${path} (no CMS item yet)`); continue; }
  const want = {};
  list.forEach((x, i) => { const [q, a] = keys[coll](i + 1); want[q] = x.q; want[a] = x.a; });
  const changed = Object.keys(want).filter((k) => (item.fieldData[k] ?? '') !== want[k]);
  const filled = Object.keys(want).filter((k) => item.fieldData[k]);
  console.log(`${changed.length ? 'update' : 'same  '} ${path}${item.isDraft ? ' [draft]' : ' [PUBLISHED]'}${filled.length ? ` (had ${filled.length} filled)` : ''}`);
  if (changed.length) updates[coll].push({ id: item.id, fieldData: want });
}
console.log(`\nnot written now (${later.length}):\n  ` + later.join('\n  '));
const total = updates.models.length + updates.compares.length;
if (!APPLY) { console.log(`\nDRY RUN: ${total} items to update.`); process.exit(0); }
for (const coll of ['models', 'compares']) {
  if (!updates[coll].length) continue;
  await api(`/collections/${C[coll]}/items`, { method: 'PATCH', body: JSON.stringify({ items: updates[coll] }) });
  console.log(`${coll}: patched staged ${updates[coll].length}`);
}
