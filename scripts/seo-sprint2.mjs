// SEO texts ("Read more" block) for the sprint-2 pages, from the client doc
// "Writing SEO- and AI-optimized content for the new pages (36 pages, sprint 2)"
// exported as Markdown to content/seo-sprint2-doc.md.
//   /compare/<slug>  -> Compares.seo-text
//   /models/<slug>   -> Models.seo-text (only items that exist; the 10 media
//                       vendors are created later and picked up by a re-run)
//   anything else (/leaderboard) is listed and left for the Designer.
// Live items are written live, drafts staged. Dry run by default.
//   node scripts/seo-sprint2.mjs [--apply]
import { readFileSync } from 'node:fs';
import { byPage, seoHtml } from './lib/doc-md.mjs';

const TOKEN = process.env.WEBFLOW_TOKEN;
if (!TOKEN) { console.error('WEBFLOW_TOKEN is not set'); process.exit(1); }
const APPLY = process.argv.includes('--apply');
const C = { compare: '6aef0ce9b43f0fc19ff8634c', models: '6a72e32efc969860203df096' };
const api = async (p, init = {}) => {
  for (let a = 1; ; a++) {
    const r = await fetch('https://api.webflow.com/v2' + p, { ...init, headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' } });
    if ((r.status === 429 || r.status >= 500) && a < 4) { await new Promise((x) => setTimeout(x, 2000 * a)); continue; }
    const t = await r.text(); if (!r.ok) throw new Error(`${init.method || 'GET'} ${p} ${r.status} ${t.slice(0, 300)}`); return t ? JSON.parse(t) : {};
  }
};
async function all(id) { const out = []; for (let o = 0; ; o += 100) { const pg = await api(`/collections/${id}/items?limit=100&offset=${o}`); out.push(...pg.items); if (pg.items.length < 100) return out; } }

const pages = byPage(readFileSync(new URL('../content/seo-sprint2-doc.md', import.meta.url), 'utf8'));
const items = { compare: await all(C.compare), models: await all(C.models) };
const plan = { compare: [], models: [] };
for (const [path, lines] of Object.entries(pages)) {
  const html = seoHtml(lines);
  const h2 = (html.match(/<h2>/g) || []).length;
  const m = path.match(/^\/(compare|models)\/([^/]+)$/);
  const it = m && items[m[1]].find((x) => x.fieldData.slug === m[2]);
  if (!it) { console.log(`skip ${path.padEnd(40)} h2=${h2} ${m ? '(no CMS item yet)' : '(not a CMS page)'}`); continue; }
  const same = (it.fieldData['seo-text'] || '') === html;
  console.log(`${same ? 'same' : (it.fieldData['seo-text'] ? 'REPL' : 'new ')} ${path.padEnd(40)} h2=${h2} ${html.length} chars ${it.isDraft ? 'draft' : 'live'}`);
  if (!same) plan[m[1]].push({ id: it.id, live: !it.isDraft && !!it.lastPublished, fieldData: { 'seo-text': html } });
}
if (!APPLY) { console.log('\nDRY RUN'); process.exit(0); }
for (const k of ['compare', 'models']) {
  const list = plan[k]; if (!list.length) continue;
  const staged = list.filter((x) => !x.live), live = list.filter((x) => x.live);
  for (const [grp, url] of [[staged, `/collections/${C[k]}/items`], [live, `/collections/${C[k]}/items/live`]])
    for (let i = 0; i < grp.length; i += 50)
      await api(url, { method: 'PATCH', body: JSON.stringify({ items: grp.slice(i, i + 50).map(({ id, fieldData }) => ({ id, fieldData })) }) });
  console.log(`${k}: written ${list.length} (live ${live.length})`);
}
