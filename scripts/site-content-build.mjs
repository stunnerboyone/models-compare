// Builds data/site-content.json from the two client docs (exported as Markdown
// from Google Docs into content/):
//   content/seo-doc.md  SEO text per page  -> HTML (H2 sections, p, ul, strong, em, a)
//   content/faq-doc.md  5 Q/A per page     -> plain text
// Keyed by page path: "/", "/models", "/models/claude", "/tools/ai-translator", ...
//   node scripts/site-content-build.mjs
import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');

import { unescape, esc, inline, byPage, seoHtml } from './lib/doc-md.mjs';

function faqItems(lines) {
  const text = lines.join('\n');
  const items = [];
  const re = /\*\*Q(\d+):\s*([\s\S]*?)\*\*\s*\n\s*\*\*A\1:\*\*\s*([\s\S]*?)(?=\n\s*\*\*Q\d+:|\s*$)/g;
  let m;
  while ((m = re.exec(text))) items.push({ q: unescape(m[2]).replace(/\s+/g, ' ').trim(), a: unescape(m[3]).replace(/\s+/g, ' ').trim() });
  return items;
}

const seo = byPage(read('content/seo-doc.md'));
const faq = byPage(read('content/faq-doc.md'));
const paths = [...new Set([...Object.keys(seo), ...Object.keys(faq)])];
const out = {};
let bad = 0;
for (const p of paths) {
  const entry = { seo: seo[p] ? seoHtml(seo[p]) : null, faq: faq[p] ? faqItems(faq[p]) : [] };
  const h2 = (entry.seo?.match(/<h2>/g) || []).length;
  const ok = entry.seo && entry.faq.length === 5;
  if (!ok) bad++;
  console.log(`${ok ? 'ok ' : '!! '} ${p.padEnd(28)} h2=${h2} faq=${entry.faq.length} seo=${entry.seo?.length ?? 0} chars`);
  out[p] = entry;
}
writeFileSync(new URL('data/site-content.json', root), JSON.stringify(out, null, 2) + '\n');
console.log(`\n${paths.length} pages, ${bad} with problems -> data/site-content.json`);
if (bad) process.exit(1);
