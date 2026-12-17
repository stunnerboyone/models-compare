// Perplexity pages on the Arena Search board (plan agreed 9 and 11 Dec):
//   - Model Versions (drafts, Arena board = Search):
//       Sonar Pro (High), Sonar Reasoning Pro (High)  -> shown on /models/perplexity
//       the top Search model of each rival vendor, named "<model> · Search" so it
//       is not confused with the Text-board item of the same model; not shown on
//       any vendor page.
//   - Compares drafts perplexity-vs-{chatgpt,claude,gemini,grok}: Sonar Pro vs the
//     rival, meta from the client sheet, FAQ from the client doc.
// webflow-sync fills the metrics from data/search.json. Existing items are not
// changed. Dry run by default; --apply writes.
import { readFileSync } from 'node:fs';

const TOKEN = process.env.WEBFLOW_TOKEN;
if (!TOKEN) { console.error('WEBFLOW_TOKEN is not set'); process.exit(1); }
const APPLY = process.argv.includes('--apply');
const API = 'https://api.webflow.com/v2';
const C_COMPARES = '6aef0ce9b43f0fc19ff8634c';
const C_MODELS = '6a72e32efc969860203df096';
const C_VERSIONS = '6aa6df5545b8d20c8c2936d2';
const root = new URL('../', import.meta.url);

const SONAR = ['Sonar Pro (High)', 'Sonar Reasoning Pro (High)'];
const PAIRS = [
  { slug: 'perplexity-vs-chatgpt', vendor: 'chatgpt', rival: 'GPT-5.6 Sol (xHigh)' },
  { slug: 'perplexity-vs-claude', vendor: 'claude', rival: 'Claude Fable 5 (High)' },
  { slug: 'perplexity-vs-gemini', vendor: 'gemini', rival: 'Gemini 3.1 Pro (Grounding)' },
  { slug: 'perplexity-vs-grok', vendor: 'grok', rival: 'Grok 4.20 Multi-Agent Beta (0309)' },
];
// DeepSeek and Copilot have no model on the Search board (client asked for these
// pages anyway, 17 Dec): Sonar Pro vs the vendor's default Text-board version;
// the widget notes under the table that the two scores come from different boards.
const TEXT_PAIRS = [
  { slug: 'perplexity-vs-deepseek', vendor: 'deepseek' },
  { slug: 'perplexity-vs-copilot', vendor: 'copilot' },
];
const searchName = (n) => `${n} · Search`;

const sheet = JSON.parse(readFileSync(new URL('config/sprint2-pages.json', root), 'utf8')).pages;
const faq = JSON.parse(readFileSync(new URL('data/faq-sprint2.json', root), 'utf8'));
const board = JSON.parse(readFileSync(new URL('data/search.json', root), 'utf8')).models;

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
const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const vSchema = await api(`/collections/${C_VERSIONS}`);
const boardField = vSchema.fields.find((f) => f.displayName === 'Arena board');
if (!boardField) throw new Error('Model Versions has no "Arena board" field');
const searchOpt = boardField.validations.options.find((o) => o.name === 'Search');
const cSchema = await api(`/collections/${C_COMPARES}`);
const cf = (n) => { const f = cSchema.fields.find((x) => x.displayName === n); if (!f) throw new Error(`Compares field ${n}`); return f.slug; };
const vA = cf('Version A'), vB = cf('Version B');

const [models, versions, compares] = [await all(C_MODELS), await all(C_VERSIONS), await all(C_COMPARES)];
const vendor = new Map(models.map((m) => [m.fieldData.slug, m]));
for (const v of ['perplexity', ...PAIRS.map((p) => p.vendor)]) if (!vendor.has(v)) throw new Error(`vendor missing: ${v}`);
const byName = new Map(versions.map((v) => [v.fieldData.name, v]));

async function ensureVersion(name, arenaName, shownOn) {
  if (!board.some((m) => m.arena_model_name === arenaName)) throw new Error(`not on the Search board: ${arenaName}`);
  const have = byName.get(name);
  if (have) { console.log(`version ok   ${name} -> ${have.id}${have.isDraft ? ' [draft]' : ''}`); return have; }
  const fieldData = {
    name, slug: slugify(name), 'arena-model-name': arenaName, 'version-label': name,
    'shown-on': shownOn, 'is-default': false, [boardField.slug]: searchOpt.id,
  };
  console.log(`version NEW  ${name} | arena "${arenaName}" | board Search | shown on: ${shownOn.length ? 'perplexity' : '—'} | draft`);
  if (!APPLY) return null;
  const res = await api(`/collections/${C_VERSIONS}/items`, { method: 'POST', body: JSON.stringify({ items: [{ isDraft: true, fieldData }] }) });
  const made = res.items?.[0] ?? res;
  console.log(`  created -> ${made.id}`);
  byName.set(name, made);
  return made;
}

const pplx = vendor.get('perplexity');
const sonar = [];
for (const n of SONAR) sonar.push(await ensureVersion(n, n, [pplx.id]));
for (const p of PAIRS) p.version = await ensureVersion(searchName(p.rival), p.rival, []);
for (const p of TEXT_PAIRS) {
  const V = vendor.get(p.vendor);
  if (!V) throw new Error(`vendor missing: ${p.vendor}`);
  // Same rule as compares-table pick(): the default version if it is published,
  // else the best-ranked published version of the default's provider, else the
  // best-ranked published one (Copilot's default is still a draft).
  const list = versions.filter((v) => (v.fieldData['shown-on'] || []).includes(V.id))
    .sort((a, b) => (a.fieldData['arena-rank'] ?? 1e9) - (b.fieldData['arena-rank'] ?? 1e9));
  const pub = list.filter((v) => !v.isDraft);
  const dflt = list.find((v) => v.fieldData['is-default']);
  const def = dflt && !dflt.isDraft ? dflt : (dflt && pub.find((v) => v.fieldData.provider === dflt.fieldData.provider)) || pub[0];
  if (!def) throw new Error(`no published version for ${p.vendor}`);
  console.log(`text rival   ${p.vendor} -> ${def.fieldData.name}`);
  p.version = def;
  PAIRS.push(p);
}

for (const p of PAIRS) {
  if (compares.some((c) => c.fieldData.slug === p.slug)) { console.log(`compare/${p.slug}: exists, skip`); continue; }
  const m = sheet.find((x) => x.path === `compare/${p.slug}`);
  if (!m) throw new Error(`not in sheet: ${p.slug}`);
  const q = faq[`/compare/${p.slug}`] || [];
  const fd = {
    name: m.h1.replace(/\s+—\s+.*$/, ''), slug: p.slug, h1: m.h1, 'meta-title': m.title, 'meta-description': m.description,
    'model-a': pplx.id, 'model-b': vendor.get(p.vendor).id,
  };
  q.forEach((x, i) => { fd[`faq-${i + 1}-q`] = x.q; fd[`faq-${i + 1}-a`] = x.a; });
  console.log(`compare/${p.slug}: create draft | ${fd.name} | ${SONAR[0]} vs ${p.version.fieldData?.name || searchName(p.rival)} | faq ${q.length} | ${m.title}`);
  if (!APPLY) continue;
  fd[vA] = sonar[0].id;
  fd[vB] = p.version.id;
  await api(`/collections/${C_COMPARES}/items`, { method: 'POST', body: JSON.stringify({ items: [{ isDraft: true, fieldData: fd }] }) });
  console.log('  created');
}
if (!APPLY) console.log('\nDRY RUN, nothing written. Re-run with --apply.');
