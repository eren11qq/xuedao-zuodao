#!/usr/bin/env python3
"""Markdown -> .docx converter (Chinese-aware, python-docx).

Handles the subset used in this project: headings, paragraphs, bullet/number
lists, tables, fenced code blocks, inline code/bold/links, blockquotes, HR.
"""
import re
import sys
from pathlib import Path

from docx import Document
from docx.oxml.ns import qn
from docx.oxml import OxmlElement
from docx.shared import Pt, RGBColor


def add_runs(paragraph, text):
    """Parse inline markdown: `code`, **bold**, [text](url), plain."""
    token_re = re.compile(r"(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))")
    pos = 0
    for m in token_re.finditer(text):
        if m.start() > pos:
            paragraph.add_run(text[pos:m.start()])
        tok = m.group(1)
        if tok.startswith("`"):
            r = paragraph.add_run(tok[1:-1])
            r.font.name = "Consolas"
            r.font.size = Pt(9)
            r.element.rPr.rFonts.set(qn("w:eastAsia"), "Consolas")
        elif tok.startswith("**"):
            paragraph.add_run(tok[2:-2]).bold = True
        else:  # link
            inner, url = re.match(r"\[([^\]]+)\]\(([^)]+)\)", tok).groups()
            r = paragraph.add_run(inner)
            r.font.color.rgb = RGBColor(0x05, 0x63, 0xC1)
            r.underline = True
            r.hyperlink = None  # plain text; keep simple
        pos = m.end()
    if pos < len(text):
        paragraph.add_run(text[pos:])


def shade_cell(cell, fill):
    tcPr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:fill"), fill)
    tcPr.append(shd)


def build_table(doc, rows):
    data = [[re.sub(r"[`*]", "", c).strip() for c in r.strip().strip("|").split("|")] for r in rows]
    ncol = max(len(r) for r in data)
    table = doc.add_table(rows=len(data), cols=ncol)
    table.style = "Table Grid"
    for i, row in enumerate(data):
        for j in range(ncol):
            txt = row[j] if j < len(row) else ""
            cell = table.cell(i, j)
            cell.text = ""
            p = cell.paragraphs[0]
            add_runs(p, txt)
            if i == 0:
                for run in p.runs:
                    run.bold = True
                shade_cell(cell, "E7E6E6")
    doc.add_paragraph()


def convert(md_path, docx_path):
    doc = Document()
    style = doc.styles["Normal"]
    style.font.name = "Microsoft YaHei"
    style.element.rPr.rFonts.set(qn("w:eastAsia"), "Microsoft YaHei")
    style.font.size = Pt(10.5)

    lines = Path(md_path).read_text(encoding="utf-8").splitlines()
    i = 0
    n = len(lines)
    in_code = False
    while i < n:
        line = lines[i]

        # fenced code block
        if line.strip().startswith("```"):
            in_code = not in_code
            i += 1
            continue
        if in_code:
            p = doc.add_paragraph()
            r = p.add_run(line)
            r.font.name = "Consolas"
            r.font.size = Pt(9)
            r.element.rPr.rFonts.set(qn("w:eastAsia"), "Consolas")
            p.paragraph_format.left_indent = Pt(18)
            i += 1
            continue

        # blank
        if not line.strip():
            i += 1
            continue

        # heading
        m = re.match(r"^(#{1,6})\s+(.*)$", line)
        if m:
            level = len(m.group(1))
            text = re.sub(r"[`*]", "", m.group(2))
            h = doc.add_heading(level=min(level, 9))
            h.add_run(text)
            i += 1
            continue

        # HR
        if re.match(r"^\s*-{3,}\s*$", line):
            doc.add_paragraph("_" * 40)
            i += 1
            continue

        # table block
        if line.strip().startswith("|"):
            rows = []
            while i < n and lines[i].strip().startswith("|"):
                # skip separator row |---|---|
                if not re.match(r"^\s*\|[\s:|-]+\|\s*$", lines[i]):
                    rows.append(lines[i])
                i += 1
            build_table(doc, rows)
            continue

        # blockquote
        if line.startswith(">"):
            p = doc.add_paragraph(style="Intense Quote")
            add_runs(p, line.lstrip("> ").strip())
            i += 1
            continue

        # unordered list
        m = re.match(r"^\s*[-*]\s+(.*)$", line)
        if m:
            p = doc.add_paragraph(style="List Bullet")
            add_runs(p, m.group(1))
            i += 1
            continue

        # ordered list
        m = re.match(r"^\s*(\d+)[.)]\s+(.*)$", line)
        if m:
            p = doc.add_paragraph(style="List Number")
            add_runs(p, m.group(2))
            i += 1
            continue

        # plain paragraph
        p = doc.add_paragraph()
        add_runs(p, line)
        i += 1

    doc.save(docx_path)
    print(f"OK  {md_path} -> {docx_path}")


def main():
    for md in sys.argv[1:]:
        src = Path(md)
        dst = src.with_suffix(".docx")
        convert(src, dst)


if __name__ == "__main__":
    main()
