#!/usr/bin/env python3
"""Converts a client article exported from Google Docs as "Web page (.html, zipped)"
into a Blogs CMS item, the same shape scripts/blog_docx.py makes from a .docx.

  python3 -I scripts/blog_html.py ARTICLE.html --img-map MAP.json --img-base IMG > content/blog/SLUG.json

What the export looks like and what each part becomes:
  "Post N:"                              dropped
  "Title Image:" + image + "(ALT: ...)"  kept aside in _title_image (Blogs has no cover field)
  "Meta Title:" / "Meta Description:" / "Slug:"   meta-title-2 / meta-description-2 / slug
  <h1>                                   name
  first ordinary paragraph               intro (the article keeps it too)
  <h2> / <h3>                            <h2><strong>..</strong></h2> / <h3><strong>..</strong></h3>
  <ul> / <ol>                            the same lists
  paragraphs set in a monospace font     ==> START CODE <== block
  <table>                                ==> START TABLE <== block, one "| a | b |" line per row
  "Banner:" + lines + "Button: X"        ==> START BANNER <== block
  image + next paragraph "ALT: text"     <figure> with the image's .webp
Links lose Google's redirect wrapper. --img-map maps "images/imageN.png" to the
.webp file name the image was saved under.
"""
import argparse, html, json, re, sys
from urllib.parse import urlparse, parse_qs
from bs4 import BeautifulSoup, NavigableString, Tag

VENDOR_BUTTONS = re.compile(r"^(get in touch|become a vendor|join as a vendor|apply|start (vendor )?application)", re.I)
DOCS_URL = "https://docs.setapp.com/docs/ai-gateway"
MONO = re.compile(r"Courier|Consolas|Menlo|Roboto Mono|Source Code Pro", re.I)

# Google Docs marks the start/end of a code block with private-use characters
# (U+EC03 / U+EC02); they are not text.
PUA = re.compile("[\ue000-\uf8ff]")

def esc(s):
    return html.escape(s, quote=False)

def class_styles(soup):
    css = "".join(s.get_text() for s in soup.find_all("style"))
    out = {}
    for name, body in re.findall(r"\.(c\d+)\{([^}]*)\}", css):
        d = out.setdefault(name, {})
        if re.search(r"font-weight:\s*(700|bold)", body): d["b"] = True
        if re.search(r"font-style:\s*italic", body): d["i"] = True
        if MONO.search(body): d["mono"] = True
    return out

def real_href(href):
    if href.startswith("https://www.google.com/url"):
        q = parse_qs(urlparse(href).query).get("q")
        if q:
            return q[0]
    return href

class Conv:
    def __init__(self, styles):
        self.st = styles

    def flags(self, el):
        f = {}
        for c in el.get("class", []) or []:
            f.update(self.st.get(c, {}))
        return f

    def inline(self, el):
        """Inline HTML of a block element: bold, italic, links, <br>."""
        out = []
        for ch in el.children:
            if isinstance(ch, NavigableString):
                out.append(esc(str(ch)))
            elif ch.name == "br":
                out.append("<br>")
            elif ch.name == "a":
                inner = self.inline(ch)
                href = real_href(ch.get("href", ""))
                if inner.strip():
                    out.append(f'<a href="{html.escape(href)}">{inner}</a>')
                else:
                    out.append(inner)  # a link around just a space: keep the space
            elif ch.name == "span":
                if ch.find("img"):
                    continue
                f = self.flags(ch)
                s = self.inline(ch)
                if not s:
                    continue
                if f.get("i"): s = f"<em>{s}</em>"
                if f.get("b"): s = f"<strong>{s}</strong>"
                out.append(s)
            else:
                out.append(self.inline(ch))
        s = "".join(out).replace("\xa0", " ")
        for t in ("strong", "em"):
            s = s.replace(f"</{t}><{t}>", "")
        return s

    def text(self, el):
        return el.get_text().replace("\xa0", " ").strip()

    def is_mono(self, p):
        spans = [s for s in p.find_all("span") if s.get_text().strip()]
        return bool(spans) and all(self.flags(s).get("mono") for s in spans)

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("html")
    ap.add_argument("--img-map", help="JSON {\"images/imageN.png\": \"file.webp\"}")
    ap.add_argument("--img-base", default="IMG")
    a = ap.parse_args()

    soup = BeautifulSoup(open(a.html, encoding="utf-8").read(), "html.parser")
    for p in soup.body.find_all("p", recursive=False):
        txt = p.get_text()
        if "\uec03" in txt: p["data-code-start"] = "1"
        if "\uec02" in txt: p["data-code-end"] = "1"
    for t in soup.find_all(string=True):
        if PUA.search(t):
            t.replace_with(PUA.sub("", t))
    cv = Conv(class_styles(soup))
    imap = json.load(open(a.img_map)) if a.img_map else {}
    meta, blocks, warn, used = {}, [], [], []
    name = intro = title_image = None
    code = banner = None
    pending_img = None

    def figure(src, alt):
        fname = imap.get(src)
        if not fname:
            warn.append(f"image {src} has no .webp")
            return
        used.append(fname)
        blocks.append(
            '<figure class="w-richtext-figure-type-image w-richtext-align-fullwidth" data-rt-type="image" data-rt-align="fullwidth">'
            f'<div><img src="{html.escape(a.img_base.rstrip("/") + "/" + fname)}" alt="{html.escape(alt)}" loading="lazy"></div></figure>'
        )

    def flush_code():
        nonlocal code
        if code:
            blocks.append("<p>==&gt; START CODE &lt;==</p>" + "".join(f"<p>{esc(l) or '&nbsp;'}</p>" for l in code) + "<p>==&gt; END CODE &lt;==</p>")
        code = None

    def flush_banner():
        nonlocal banner
        if not banner:
            return
        lines, label = [], banner.get("button", "")
        if label and VENDOR_BUTTONS.match(label):
            lines.append("Audience: vendors")
        lines += banner["text"]
        if label:
            lines.append(f'Button: <a href="{DOCS_URL}">{esc(label)}</a>' if re.match(r"read the docs", label, re.I) else f"Button: {esc(label)}")
        blocks.append("<p>==&gt; START BANNER &lt;==</p>" + "".join(f"<p>{l}</p>" for l in lines) + "<p>==&gt; END BANNER &lt;==</p>")
        banner = None

    def flush_img():
        nonlocal pending_img
        if pending_img:
            warn.append(f"image {pending_img} without an ALT line")
            figure(pending_img, "")
        pending_img = None

    body = soup.body
    for el in body.find_all(recursive=False):
        t = cv.text(el)
        # ---- header, before the H1 ----
        if name is None and el.name != "h1":
            img = el.find("img")
            if img is not None:
                m = re.search(r"\(?ALT:\s*(.*?)\)?\s*$", t, re.S)
                title_image = {"src": img["src"], "alt": m.group(1).strip() if m else ""}
            for br in el.find_all("br"):
                br.replace_with("\n")
            for line in el.get_text().replace("\xa0", " ").split("\n"):
                mm = re.match(r"^\s*(meta title|meta description|slug|url)\s*:\s*(.*)$", line, re.I)
                if mm and mm.group(2).strip():
                    meta[mm.group(1).lower()] = mm.group(2).strip()
            continue
        if el.name == "h1":
            name = t
            continue

        # ---- image, then its "ALT:" paragraph ----
        img = el.find("img") if el.name == "p" else None
        if img is not None:
            flush_code(); flush_banner(); flush_img()
            pending_img = img["src"]
            if not t:
                continue
        if pending_img:
            m = re.match(r"^\(?ALT:\s*(.*?)\)?$", t, re.S)
            if m:
                figure(pending_img, m.group(1).strip())
                pending_img = None
                continue
            flush_img()

        # ---- banner ----
        if el.name == "p" and re.fullmatch(r"banner\s*:?", t, re.I):
            flush_code(); flush_banner()
            banner = {"text": []}
            continue
        if banner is not None:
            m = re.match(r"^button\s*:\s*(.*)$", t, re.I)
            if m:
                banner["button"] = m.group(1).strip()
                flush_banner()
            elif t:
                banner["text"].append(cv.inline(el).strip())
            continue

        # ---- code: whole paragraph in a monospace font ----
        if el.name == "p" and t and cv.is_mono(el):
            if code and el.get("data-code-start"):
                while code and not code[-1].strip():
                    code.pop()
                flush_code()
            code = code or []
            for br in el.find_all("br"):
                br.replace_with("\n")
            code.extend(el.get_text().replace("\xa0", " ").split("\n"))
            if el.get("data-code-end"):
                flush_code()
            continue
        if code is not None and el.name == "p" and not t:
            code.append("")
            continue
        if code is not None:
            while code and not code[-1].strip():
                code.pop()
            flush_code()

        if el.name == "table":
            rows = []
            for tr in el.find_all("tr"):
                cells = []
                for td in tr.find_all(["td", "th"]):
                    parts = [cv.inline(p).strip() for p in td.find_all("p")] or [cv.inline(td).strip()]
                    cell = ", ".join(x for x in parts if x)
                    cells.append(re.sub(r"\s*<br>\s*", ", ", cell).replace("|", "&#124;"))
                rows.append("| " + " | ".join(cells) + " |")
            blocks.append("<p>==&gt; START TABLE &lt;==</p>" + "".join(f"<p>{r}</p>" for r in rows) + "<p>==&gt; END TABLE &lt;==</p>")
            continue
        if not t:
            continue
        if el.name in ("h2", "h3"):
            blocks.append(f"<{el.name}><strong>{esc(t)}</strong></{el.name}>")
            continue
        if el.name in ("ul", "ol"):
            items = "".join(f"<li>{cv.inline(li).strip()}</li>" for li in el.find_all("li", recursive=False))
            # Google exports each list item group separately; merge with the previous list
            if blocks and blocks[-1].startswith(f"<{el.name}>"):
                blocks[-1] = blocks[-1][: -len(f"</{el.name}>")] + items + f"</{el.name}>"
            else:
                blocks.append(f"<{el.name}>{items}</{el.name}>")
            continue
        if el.name == "p":
            s = cv.inline(el).strip()
            if intro is None and not re.match(r"^key takeaways", t, re.I):
                intro = t
            blocks.append(f"<p>{s}</p>")
            continue
        warn.append(f"skipped <{el.name}>: {t[:50]}")

    flush_code(); flush_banner(); flush_img()
    slug = meta.get("slug") or (meta.get("url") or "").rstrip("/").split("/")[-1]
    if not slug: warn.append("no slug")
    for k in ("meta title", "meta description"):
        if not meta.get(k): warn.append(f"no {k}")
    for src, f in imap.items():
        if f not in used and (not title_image or src != title_image["src"]):
            warn.append(f"image {src} not used in the article")
    json.dump({
        "name": name, "slug": slug,
        "meta-title-2": meta.get("meta title"), "meta-description-2": meta.get("meta description"),
        "intro": intro, "article": "".join(blocks),
        "_title_image": title_image, "_images": used, "_warnings": warn,
    }, sys.stdout, ensure_ascii=False, indent=1)

if __name__ == "__main__":
    main()
