// Builds data/site-content.json from the two client docs (exported as Markdown
// from Google Docs into content/):
//   content/seo-doc.md  SEO text per page  -> HTML (H2 sections, p, ul, strong, em, a)
//   content/faq-doc.md  5 Q/A per page     -> plain text
// Keyed by page path: "/", "/models", "/models/claude", "/tools/ai-translator", ...
//   node scripts/site-content-build.mjs
import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');

const unescape = (s) => s.replace(/\\([\\`*_{}\[\]()#+\-.!:$&<>~|])/g, '$1');
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Inline markdown -> HTML. Order matters: links first, then ***, **, *.
function inline(md) {
  let s = esc(unescape(md.trim().replace(/\s+$/, '')));
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, u) => `<a href="${u.replace(/&amp;/g, '&')}">${t.trim()}</a>`);
  s = s.replace(/\*\*\*(.+?)\*\*\*/g, '<strong><em>$1</em></strong>');
  s = s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^*])\*([^*\s][^*]*?)\*(?!\*)/g, '$1<em>$2</em>');
  return s;
}

// Split a doc into { path: [lines] } on "URL - [https://ai.setapp.com/...](...)" lines.
function byPage(text) {
  const pages = {};
  let cur = null;
  for (const raw of text.split('\n')) {
    const line = unescape(raw);
    const m = line.match(/^URL\s*-\s*\[\s*https:\/\/ai\.setapp\.com(\/[^\]\s]*)\s*\]/);
    if (m) { cur = m[1].replace(/\/$/, '') || '/'; pages[cur] = []; continue; }
    if (cur) pages[cur].push(raw);
  }
  return pages;
}

function seoHtml(lines) {
  const out = [];
  let list = null;
  const flush = () => { if (list) { out.push(`<ul>${list.join('')}</ul>`); list = null; } };
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, '');
    if (!line.trim()) { flush(); continue; }
    const h = line.match(/^#{1,6}\s+(.*)$/);
    if (h) { flush(); out.push(`<h2>${inline(h[1].replace(/^\*\*(.*)\*\*$/, '$1'))}</h2>`); continue; }
    const li = line.match(/^\s*[*\-]\s+(.*)$/);
    if (li) { (list ||= []).push(`<li>${inline(li[1])}</li>`); continue; }
    flush();
    out.push(`<p>${inline(line)}</p>`);
  }
  flush();
  return out.join('');
}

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
