// Third column for Compares (client spec 15 Dec: GPT Sol vs Terra vs Luna).
// 1. Fields on Compares: Version C (reference to Model Versions) + the C table
//    fields (C model ... C license), same type as their A/B twins.
// 2. GPT page: slug gpt-sol-vs-terra -> gpt-sol-vs-terra-vs-luna, name/h1/meta
//    from config/sprint2-pages.json, Family C = GPT Luna. Only while the item
//    has never been published (a live URL would need a redirect).
// Version C itself is set by compares-auto (newest GPT Luna), the C table fields
// by compares-table. Dry run by default; --apply writes.
import { readFileSync } from 'node:fs';

const TOKEN = process.env.WEBFLOW_TOKEN;
if (!TOKEN) { console.error('WEBFLOW_TOKEN is not set'); process.exit(1); }
const APPLY = process.argv.includes('--apply');
const API = 'https://api.webflow.com/v2';
const C_COMPARES = '6aef0ce9b43f0fc19ff8634c';
const OLD = 'gpt-sol-vs-terra', NEW = 'gpt-sol-vs-terra-vs-luna';
const KEYS = ['model', 'provider', 'score', 'rank', 'votes', 'context', 'input price', 'output price', 'license'];

async function api(path, init = {}) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(API + path, { ...init, headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' } });
    if ((res.status === 429 || res.status >= 500) && attempt < 4) { await new Promise((r) => setTimeout(r, 2000 * attempt)); continue; }
    const text = await res.text();
    if (!res.ok) throw new Error(`${init.method || 'GET'} ${path} -> ${res.status} ${text.slice(0, 400)}`);
    return text ? JSON.parse(text) : {};
  }
}
const byName = (fields, n) => fields.find((f) => f.displayName.trim().toLowerCase() === n.toLowerCase());

let fields = (await api(`/collections/${C_COMPARES}`)).fields;
const want = [['Version C', 'Version A'], ...KEYS.map((k) => [`C ${k}`, `A ${k}`])];
for (const [name, twinName] of want) {
  if (byName(fields, name)) { console.log(`field ${name}: exists`); continue; }
  const twin = byName(fields, twinName);
  if (!twin) throw new Error(`no twin field ${twinName}`);
  const body = { type: twin.type, displayName: name, isRequired: false, ...(twin.helpText ? { helpText: twin.helpText.replace(/\bA\b/g, 'C') } : {}) };
  if (twin.type === 'Reference') body.metadata = { collectionId: twin.validations.collectionId };
  console.log(`field ${name}: create (${twin.type})`);
  if (APPLY) await api(`/collections/${C_COMPARES}/fields`, { method: 'POST', body: JSON.stringify(body) });
}
if (APPLY) fields = (await api(`/collections/${C_COMPARES}`)).fields;

const items = []; for (let o = 0; ; o += 100) { const p = await api(`/collections/${C_COMPARES}/items?limit=100&offset=${o}`); items.push(...p.items); if (p.items.length < 100) break; }
const page = items.find((x) => x.fieldData.slug === OLD) || items.find((x) => x.fieldData.slug === NEW);
if (!page) throw new Error('GPT page not found');
console.log(`GPT page ${page.id}: slug=${page.fieldData.slug} draft=${page.isDraft} lastPublished=${page.lastPublished ?? '-'}`);
if (page.lastPublished) throw new Error('page was published before: slug change needs a redirect, stopping');
const meta = JSON.parse(readFileSync(new URL('../config/sprint2-pages.json', import.meta.url), 'utf8')).pages
  .find((p) => p.path === `compare/${NEW}`);
const fam = byName(fields, 'Family C');
const fd = {
  slug: NEW, name: meta.h1.replace(/\s+—\s+benchmark comparison$/, ''), h1: meta.h1,
  'meta-title': meta.title, 'meta-description': meta.description,
  ...(fam ? { [fam.slug]: 'GPT Luna' } : {}),
};
const diff = Object.fromEntries(Object.entries(fd).filter(([k, v]) => page.fieldData[k] !== v));
console.log('GPT page changes:', JSON.stringify(diff, null, 1));
if (!fam) throw new Error('Family C field missing (run auto-setup first)');
if (APPLY && Object.keys(diff).length) {
  await api(`/collections/${C_COMPARES}/items`, { method: 'PATCH', body: JSON.stringify({ items: [{ id: page.id, fieldData: diff }] }) });
  console.log('patched (staged; page stays draft)');
}
if (!APPLY) console.log('\nDRY RUN, nothing written. Re-run with --apply.');
