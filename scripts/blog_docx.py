#!/usr/bin/env python3
"""Converts a client article (.docx exported from Google Docs) into a Blogs CMS item.

  python3 scripts/blog_docx.py ARTICLE.docx --slug SLUG --images DIR --img-base URL > content/blog/SLUG.json

What the docs look like and what each part becomes:
  "N words"                       dropped
  "Meta title:" / "Meta description:" / "URL:"   meta-title-2 / meta-description-2 / slug
  Heading 1                       name (the page H1 comes from the template)
  first paragraph after H1        intro, and also the article's first paragraph
                                  (the template shows the meta description under the H1, not intro)
  Heading 2 / 3                   <h2><strong>..</strong></h2> / <h3>.. (same as earlier articles)
  numbered/bulleted paragraphs    <ul>/<ol>
  Courier New paragraphs          ==> START CODE <== block (blog-static turns it into <pre>)
  tables                          ==> START TABLE <== block, one "| a | b |" line per row
  "Banner:" + title + text + "Button: X"   ==> START BANNER <== block
  image + "file-name\\nAlt: text"  <figure><img src=IMG_BASE/file-name.webp alt=text></figure>
The markers are the ones editors already use; scripts/blog-static.mjs converts them
to static HTML after the item is in the CMS.
"""
import argparse, html, json, re, sys
import docx
from docx.oxml.ns import qn
from docx.text.paragraph import Paragraph

MONO = {"Courier New", "Courier", "Consolas", "Menlo", "Roboto Mono", "Source Code Pro"}
VENDOR_BUTTONS = re.compile(r"^(get in touch|become a vendor|join as a vendor|apply|start (vendor )?application)", re.I)
DOCS_URL = "https://docs.setapp.com/docs/ai-gateway"

def esc(s):
    return html.escape(s, quote=False)

def run_html(p):
    """Inline HTML of a paragraph: bold, italic, links, inline code."""
    out = []
    for child in p._p.iterchildren():
        tag = child.tag.split("}")[1]
        if tag == "r":
            out.append(fmt_run(child))
        elif tag == "hyperlink":
            rid = child.get(qn("r:id"))
            href = p.part.rels[rid].target_ref if rid in p.part.rels else child.get(qn("w:anchor"), "")
            inner = "".join(fmt_run(r) for r in child.findall(qn("w:r")))
            inner = re.sub(r"</?(?:u)>", "", inner)
            if inner.strip():
                out.append(f'<a href="{html.escape(href)}">{inner}</a>')
            elif inner:
                # Google Docs sometimes wraps just the space before a link in its
                # own link; keep the space, or the link sticks to the word before.
                out.append(" ")
    s = "".join(out)
    # merge adjacent identical tags produced by run splitting
    for t in ("strong", "em", "code"):
        s = s.replace(f"</{t}><{t}>", "")
    return s.strip()

def fmt_run(r):
    text = "".join(
        ("\n" if n.tag == qn("w:br") else (n.text or "")) for n in r.iter() if n.tag in (qn("w:t"), qn("w:br"))
    )
    if not text:
        return ""
    rpr = r.find(qn("w:rPr"))
    def on(name):
        if rpr is None:
            return False
        el = rpr.find(qn(name))
        return el is not None and el.get(qn("w:val")) not in ("0", "false")
    font = None
    if rpr is not None and rpr.find(qn("w:rFonts")) is not None:
        font = rpr.find(qn("w:rFonts")).get(qn("w:ascii"))
    s = esc(text).replace("\n", "<br>")
    # Inline monospace stays plain text: Webflow rich text has no inline <code>.
    if on("w:i"):
        s = f"<em>{s}</em>"
    if on("w:b"):
        s = f"<strong>{s}</strong>"
    return s

def is_mono(p):
    runs = [r for r in p.runs if r.text.strip()]
    return bool(runs) and all(r.font.name in MONO for r in runs)

def list_kind(p, numbering):
    numpr = p._p.find(".//" + qn("w:numPr"))
    if numpr is None:
        return None
    num_id = numpr.find(qn("w:numId")).get(qn("w:val"))
    ilvl = int(numpr.find(qn("w:ilvl")).get(qn("w:val")))
    return numbering.get((num_id, ilvl), "ul"), ilvl

def numbering_map(d):
    out = {}
    try:
        part = d.part.numbering_part.element
    except Exception:
        return out
    abstract = {}
    for a in part.findall(qn("w:abstractNum")):
        aid = a.get(qn("w:abstractNumId"))
        for lvl in a.findall(qn("w:lvl")):
            fmt = lvl.find(qn("w:numFmt"))
            abstract[(aid, int(lvl.get(qn("w:ilvl"))))] = "ol" if fmt is not None and fmt.get(qn("w:val")) not in ("bullet", "none") else "ul"
    for n in part.findall(qn("w:num")):
        aid = n.find(qn("w:abstractNumId")).get(qn("w:val"))
        for (a, lvl), kind in abstract.items():
            if a == aid:
                out[(n.get(qn("w:numId")), lvl)] = kind
    return out

def cell_html(tc, d):
    parts = [run_html(Paragraph(p, d)) for p in tc.findall(qn("w:p"))]
    # One line per table row: a <br> would split the row in blog-static, so
    # several paragraphs in a cell are joined with commas.
    joined = ", ".join(x for x in parts if x)
    return re.sub(r"\s*<br>\s*", ", ", joined).replace("|", "&#124;")

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("docx")
    ap.add_argument("--slug")
    ap.add_argument("--images", help="dir with the article's .webp files (names come from the doc)")
    ap.add_argument("--img-base", help="public URL prefix the images are served from")
    a = ap.parse_args()

    d = docx.Document(a.docx)
    numbering = numbering_map(d)
    meta = {}
    blocks = []          # finished top-level HTML blocks
    warn = []
    name = None
    intro = None
    pending_label = None # "meta-title" etc. when the value is on the next line
    lst = None           # [kind, [items]]
    code = None          # [lines]
    banner = None        # dict while collecting
    want_caption = False # an image was just seen, its "file\nAlt: x" caption follows
    images_used = []
    import os
    disk = {f.lower(): f for f in os.listdir(a.images)} if a.images and os.path.isdir(a.images) else {}

    def flush_list():
        nonlocal lst
        if lst:
            blocks.append(f"<{lst[0]}>" + "".join(f"<li>{x}</li>" for x in lst[1]) + f"</{lst[0]}>")
            lst = None

    def flush_code():
        nonlocal code
        if code:
            blocks.append("<p>==&gt; START CODE &lt;==</p>" + "".join(f"<p>{esc(l) or '&nbsp;'}</p>" for l in code) + "<p>==&gt; END CODE &lt;==</p>")
            code = None

    def flush_banner():
        nonlocal banner
        if not banner:
            return
        lines = []
        label = banner.get("button", "")
        if label and VENDOR_BUTTONS.match(label):
            lines.append("Audience: vendors")
        lines += banner["text"]
        if label:
            if re.match(r"read the docs", label, re.I):
                lines.append(f'Button: <a href="{DOCS_URL}">{esc(label)}</a>')
            else:
                lines.append(f"Button: {esc(label)}")
        blocks.append("<p>==&gt; START BANNER &lt;==</p>" + "".join(f"<p>{l}</p>" for l in lines) + "<p>==&gt; END BANNER &lt;==</p>")
        banner = None

    def flush_all():
        flush_list(); flush_code(); flush_banner()

    for el in d.element.body.iterchildren():
        tag = el.tag.split("}")[1]
        if tag == "tbl":
            flush_all()
            rows = []
            for tr in el.findall(qn("w:tr")):
                cells = [cell_html(tc, d) for tc in tr.findall(qn("w:tc"))]
                rows.append("| " + " | ".join(cells) + " |")
            blocks.append("<p>==&gt; START TABLE &lt;==</p>" + "".join(f"<p>{r}</p>" for r in rows) + "<p>==&gt; END TABLE &lt;==</p>")
            continue
        if tag != "p":
            continue
        p = Paragraph(el, d)
        text = p.text.strip()
        style = p.style.name if p.style is not None else ""
        has_img = el.find(".//" + qn("w:drawing")) is not None

        # --- header block (before the H1) ---
        if name is None and not style.startswith("Heading 1"):
            if not text:
                continue
            if re.fullmatch(r"\d[\d,]*\s+words", text, re.I):
                continue
            m = re.match(r"^(meta title|meta description|title|description|url)\s*:\s*(.*)$", text, re.I)
            if m:
                key = m.group(1).lower()
                key = {"title": "meta title", "description": "meta description"}.get(key, key)
                if m.group(2).strip():
                    meta[key] = m.group(2).strip()
                else:
                    pending_label = key
                continue
            if pending_label:
                meta[pending_label] = text
                pending_label = None
                continue
            warn.append(f"text before H1 ignored: {text[:60]}")
            continue
        if style.startswith("Heading 1"):
            name = text
            continue

        # --- image and its caption ---
        if has_img:
            flush_all()
            want_caption = True
            if not text:
                continue
        if want_caption and text:
            lines = [x.strip() for x in p.text.split("\n") if x.strip()]
            file = lines[0]
            alt = next((re.sub(r"^alt\s*:\s*", "", x, flags=re.I) for x in lines[1:] if re.match(r"^alt\s*:", x, re.I)), None)
            if alt is None and len(lines) > 1:
                alt = lines[1]
            if re.fullmatch(r"[A-Za-z0-9._-]+", file):
                want_caption = False
                fname = (file if file.lower().endswith(".webp") else file + ".webp")
                # the doc sometimes capitalises the file name; use the real one
                fname = disk.get(fname.lower(), fname)
                images_used.append(fname)
                src = f"{a.img_base.rstrip('/')}/{fname}" if a.img_base else fname
                blocks.append(
                    '<figure class="w-richtext-figure-type-image w-richtext-align-fullwidth" data-rt-type="image" data-rt-align="fullwidth">'
                    f'<div><img src="{html.escape(src)}" alt="{html.escape(alt or "")}" loading="lazy"></div></figure>'
                )
                continue
        want_caption = False

        # --- banner ---
        if re.fullmatch(r"banner\s*:?", text, re.I):
            flush_all()
            banner = {"text": []}
            continue
        if banner is not None:
            m = re.match(r"^button\s*:\s*(.*)$", text, re.I)
            if m:
                banner["button"] = m.group(1).strip()
                flush_banner()
                continue
            if text:
                banner["text"].append(run_html(p))
                continue
            continue

        # --- code (whole paragraph in a monospace font) ---
        if text and is_mono(p) and not style.startswith("Heading"):
            flush_list(); flush_banner()
            code = code or []
            code.extend(p.text.split("\n"))
            continue
        if code is not None and not text:
            continue  # blank line inside a code run
        flush_code()

        if not text:
            continue

        if style.startswith("Heading 2"):
            flush_all()
            blocks.append(f"<h2><strong>{esc(text)}</strong></h2>")
            continue
        if style.startswith("Heading 3"):
            flush_all()
            blocks.append(f"<h3><strong>{esc(text)}</strong></h3>")
            continue

        lk = list_kind(p, numbering)
        if lk:
            kind = lk[0]
            if lst and lst[0] != kind:
                flush_list()
            lst = lst or [kind, []]
            lst[1].append(run_html(p))
            continue
        flush_list()

        if intro is None and not blocks:
            intro = text
        blocks.append(f"<p>{run_html(p)}</p>")

    flush_all()

    slug = a.slug
    if meta.get("url"):
        slug = meta["url"].rstrip("/").split("/")[-1]
    if not slug:
        sys.exit("no slug: pass --slug")
    if disk:
        have = set(disk.values())
        for f in images_used:
            if f not in have:
                warn.append(f"image {f} not in {a.images}")
        for f in sorted(have - set(images_used)):
            if f.endswith(".webp"):
                warn.append(f"image {f} not referenced in the doc")
    for k in ("meta title", "meta description"):
        if not meta.get(k):
            warn.append(f"no {k}")
    item = {
        "name": name,
        "slug": slug,
        "meta-title-2": meta.get("meta title"),
        "meta-description-2": meta.get("meta description"),
        "intro": intro,
        "article": "".join(blocks),
        "_images": images_used,
        "_warnings": warn,
    }
    json.dump(item, sys.stdout, ensure_ascii=False, indent=1)

if __name__ == "__main__":
    main()
