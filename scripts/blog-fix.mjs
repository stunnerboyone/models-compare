// Fixes from Maksym's review of the 5 articles published 10 Dec:
//   1. publication dates (Modified date field, shown on the cards and the page),
//   2. a space before links glued to the previous word ("The<a>Setapp AI Gateway</a>"),
//   3. the Pricing row of the first table in Cursor vs. Claude Code (one row,
//      comma-separated plans, as Maksym wrote it).
// Patches the staged item and, for published items, the live one.
//   node scripts/blog-fix.mjs            dry run (prints what would change)
//   node scripts/blog-fix.mjs --apply
const TOKEN = process.env.WEBFLOW_TOKEN;
if (!TOKEN) { console.error('WEBFLOW_TOKEN is not set'); process.exit(1); }
const APPLY = process.argv.includes('--apply');
const API = 'https://api.webflow.com/v2';
const C_BLOGS = '6a58c12878eab930e2cbcb6e';

const DATES = {
  'codex-vs-claude-code-which-ai-coding-agent-wins-for-mac-development': '2026-11-18',
  'claude-skills-what-they-are-and-how-mac-developers-can-use-them': '2026-11-24',
  'cursor-vs-claude-code-the-definitive-comparison-for-mac-developers': '2026-11-27',
  'claude-code-cursor-alternatives-mac': '2026-12-04',
  'openrouter-alternatives-mac-developers': '2026-12-10',
};
const CURSOR = 'cursor-vs-claude-code-the-definitive-comparison-for-mac-developers';
const PRICING = {
  cursor: 'Free, Plus $8/month, Premium $30/month, Super $100/month',
  claude: 'Pro $20/month, Max from $100/month, Ultra $200/month',
};

async function api(path, init = {}) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(API + path, { ...init, headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' } });
    if ((res.status === 429 || res.status >= 500) && attempt < 4) { await new Promise((r) => setTimeout(r, 2000 * attempt)); continue; }
    const text = await res.text();
    if (!res.ok) throw new Error(`${init.method || 'GET'} ${path} -> ${res.status} ${text.slice(0, 400)}`);
    return text ? JSON.parse(text) : {};
  }
}
async function all(path) {
  const out = [];
  for (let offset = 0; ; offset += 100) {
    const page = await api(`${path}?limit=100&offset=${offset}`);
    out.push(...page.items);
    if (page.items.length < 100) return out;
  }
}

// A link glued to what comes before it gets a space: a word character or
// punctuation ("The<a>"), or a closing </strong>/</em> ("app?</strong><a>").
// Links whose own text already starts with a space are left alone.
function spaceLinks(html) {
  let n = 0;
  const out = html.replace(/([A-Za-z0-9,.;:!?)]|<\/strong>|<\/em>)((?:<(?:strong|em)>)*)(<a\s[^>]*>)((?:<[^>]+>)*)(.)/g,
    (m, ch, tags, a, inner, first) => {
      if (/\s/.test(first)) return m;
      n++;
      return `${ch} ${tags}${a}${inner}${first}`;
    });
  return { html: out, n };
}

// The converted table: the Pricing cell broke into two rows. Put both plans
// back into one row, comma-separated, and drop the stray row.
function fixPricing(html) {
  const bad = /<tr><td data-label="Dimension">Pricing \(USD\)<\/td>[\s\S]*?<\/tr><tr><td data-label="Dimension">Super \$100\/month<\/td>[\s\S]*?<\/tr>/;
  if (!bad.test(html)) return { html, note: 'Pricing row: already fixed or not found' };
  const row = '<tr><td data-label="Dimension">Pricing (USD)</td><td data-label="Cursor">' + PRICING.cursor +
    '</td><td data-label="Claude Code">' + PRICING.claude + '</td></tr>';
  return { html: html.replace(bad, row), note: 'Pricing row: fixed -> ' + row };
}

const staged = await all(`/collections/${C_BLOGS}/items`);
const live = new Map((await all(`/collections/${C_BLOGS}/items/live`)).map((x) => [x.id, x]));
const patches = [];
for (const it of staged) {
  const slug = it.fieldData.slug;
  if (!DATES[slug]) continue;
  const fd = {};
  const date = DATES[slug] + 'T00:00:00.000Z';
  if (!String(it.fieldData['modified-date'] || '').startsWith(DATES[slug])) fd['modified-date'] = date;
  let { html, n } = spaceLinks(it.fieldData.article);
  if (slug === CURSOR) {
    const r = fixPricing(html);
    html = r.html;
    console.log(r.note);
  }
  if (html !== it.fieldData.article) fd.article = html;
  console.log(`${slug} | date ${it.fieldData['modified-date']} -> ${fd['modified-date'] || 'same'} | links spaced: ${n} | live: ${live.has(it.id)}`);
  if (Object.keys(fd).length) patches.push({ id: it.id, fieldData: fd, isLive: live.has(it.id) });
}
if (!APPLY) { console.log(`\nDRY RUN: ${patches.length} items to patch.`); process.exit(0); }
await api(`/collections/${C_BLOGS}/items`, { method: 'PATCH', body: JSON.stringify({ items: patches.map(({ id, fieldData }) => ({ id, fieldData })) }) });
console.log(`patched staged: ${patches.length}`);
const L = patches.filter((p) => p.isLive);
if (L.length) {
  await api(`/collections/${C_BLOGS}/items/live`, { method: 'PATCH', body: JSON.stringify({ items: L.map(({ id, fieldData }) => ({ id, fieldData })) }) });
  console.log(`patched live: ${L.length}`);
}
