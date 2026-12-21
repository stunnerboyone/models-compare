// Markdown exported from the client's Google Docs -> HTML for Webflow RichText.
// Shared by site-content-build.mjs and seo-sprint2.mjs.
export const unescape = (s) => s.replace(/\\([\\`*_{}\[\]()#+\-.!:$&<>~|])/g, '$1');
export const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Inline markdown -> HTML. Order matters: links first, then ***, **, *.
export function inline(md) {
  let s = esc(unescape(md.trim().replace(/\s+$/, '')));
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, u) => `<a href="${u.replace(/&amp;/g, '&')}">${t.trim()}</a>`);
  s = s.replace(/\*\*\*(.+?)\*\*\*/g, '<strong><em>$1</em></strong>');
  s = s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^*])\*([^*\s][^*]*?)\*(?!\*)/g, '$1<em>$2</em>');
  return s;
}

// Split a doc into { path: [lines] } on "URL - [https://ai.setapp.com/...](...)" lines.
export function byPage(text) {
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

export function seoHtml(lines) {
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

