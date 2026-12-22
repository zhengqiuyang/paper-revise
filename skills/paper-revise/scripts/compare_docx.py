"""Compare DOCX body text and selected protected elements locally, without Word."""
from __future__ import annotations

import argparse
import difflib
import hashlib
import re
import sys
import xml.etree.ElementTree as ET
import zipfile
from collections import Counter
from pathlib import Path

W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
M = "{http://schemas.openxmlformats.org/officeDocument/2006/math}"
WORD = re.compile(r"[A-Za-z]+(?:[-’'][A-Za-z]+)*|[+-]?\d+(?:[.,]\d+)*%?")
CITE = re.compile(r"\[\s*\d+(?:\s*[,;–—-]\s*\d+)*\s*\]")
NUMBER = re.compile(r"[+\-−]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:[eE][+-]?\d+)?(?:[ \u00a0]?(?:%|°C|kg|ms|km|mm|cm|Hz|mL|mg|µm|s|m|g)\b|[ \u00a0]?%)?")
REF = re.compile(r"(?:\d+\.?\s*)?(?:references|bibliography|works cited|参考文献)\s*[:：]?", re.I)
MAX_XML = 32 * 1024 * 1024


def visible(node):
    if node.tag in (W+'del', W+'moveFrom', W+'txbxContent'):
        return ''
    if node.tag in (W+'t', M+'t'):
        return node.text or ''
    if node.tag in (W+'tab', W+'br', W+'cr'):
        return ' '
    return ''.join(visible(c) for c in node)


def fragment(node):
    return hashlib.sha256(ET.tostring(node, encoding='utf-8')).digest()


def read_doc(path):
    with zipfile.ZipFile(path) as z:
        if z.getinfo('word/document.xml').file_size > MAX_XML:
            raise ValueError("Document XML exceeds 32 MiB")
        raw = z.read('word/document.xml')
        if b'<!DOCTYPE' in raw.upper():
            raise ValueError("Document type declarations are unsupported")
        body = ET.fromstring(raw).find(W+'body')
        if body is None:
            raise ValueError("Missing Word document body")
        media = sorted((x.CRC, x.file_size) for x in z.infolist()
                       if x.filename.startswith('word/media/') and not x.is_dir())
        extra = {x.filename: (x.CRC, x.file_size) for x in z.infolist()
                 if re.match(r'word/(?:footnotes|endnotes|header\d*|footer\d*)\.xml$', x.filename)}
    paras = []
    for node in body.findall(W+'p'):
        paragraph = ' '.join(visible(node).split())
        if paragraph:
            paras.append(paragraph)
    limit = next((k for k,p in enumerate(paras) if REF.fullmatch(p)), len(paras))
    first = next((k for k,p in enumerate(paras[:limit]) if p.casefold() in ('abstract','摘要')), 0)
    last = next((k for k,p in enumerate(paras[:limit]) if k>first and p.casefold() in
                 ('acknowledgments','acknowledgements','致谢')), limit)
    return dict(paras=paras, words=sum(len(WORD.findall(p)) for p in paras[first:last]),
                references=paras[limit+1:], heading=limit<len(paras),
                cells=[[[visible(c) for c in r.findall(W+'tc')] for r in t.findall(W+'tr')]
                       for t in body.iter(W+'tbl')],
                tables=[fragment(x) for x in body.iter(W+'tbl')],
                math=[fragment(x) for x in body.iter(M+'oMath')], media=media,
                fields=[x.text for x in body.iter(W+'instrText')], extra=extra,
                revisions=any(x.tag in (W+'ins', W+'del', W+'moveFrom', W+'moveTo') for x in body.iter()),
                special=any(x.tag in (W+'txbxContent', W+'sdt', W+'altChunk') for x in body.iter()))


def tokens(s):
    return Counter(NUMBER.findall(CITE.sub(' ', s))), CITE.findall(s)


def changes(a, b):
    matcher = difflib.SequenceMatcher(None, a, b, autojunk=False)
    for kind, i, j, x, y in matcher.get_opcodes():
        if kind == 'equal':
            continue
        if j-i == y-x:
            for n in range(j-i):
                yield i+n, [a[i+n]], x+n, [b[x+n]]
        else:
            yield i, a[i:j], x, b[x:y]


def line_range(start, lines):
    if not lines:
        return '—'
    return str(start+1) if len(lines)==1 else f'{start+1}–{start+len(lines)}'


def panel(name, lines):
    # Indent untrusted manuscript text so that links and raw HTML stay inert.
    return name + '\n\n' + '\n\n'.join('    '+x for x in lines or ['（无）']) + '\n'


def compare(left, right):
    a, b = read_doc(left), read_doc(right)
    blocks = list(changes(a['paras'], b['paras']))
    notes, details = [], []
    if a['cells'] != b['cells']:
        notes.append(f"表格文字、单元格或顺序变化，需复核（{len(a['cells'])} → {len(b['cells'])} 张）。")
    elif a['tables'] != b['tables']:
        notes.append('表格文字相同，格式、结构或内部标记有变化。')
    for field, label in [('math','公式'),('media','媒体文件'),
                         ('fields','域指令'),('extra','页眉、页脚或注释部件'),('references','参考文献列表')]:
        if a[field] != b[field]:
            notes.append(f'{label}有变化，需复核（{len(a[field])} → {len(b[field])}）。')
    if not (a['heading'] and b['heading']):
        notes.append('至少一份稿件未定位到独立参考文献标题，词数可能含文后文献。')
    if a['revisions'] or b['revisions']:
        notes.append('存在修订，文本按保留插入、忽略删除的方式估计。')
    if a['special'] or b['special']:
        notes.append('存在文本框、内容控件或嵌入内容，请另行复核。')
    for n,(i,old,j,new) in enumerate(blocks, 1):
        lines = [f'## {n:02d}　原稿 {line_range(i,old)} → 修订稿 {line_range(j,new)}']
        na,ca = tokens(' '.join(old))
        nb,cb = tokens(' '.join(new))
        if na != nb:
            notes.append(f'第 {n} 处数字或常用单位变化。')
            lines.append('    减少  '+', '.join((na-nb).elements())+'\n    增加  '+', '.join((nb-na).elements()))
        if ca != cb:
            notes.append(f'第 {n} 处方括号引文或顺序变化。')
            lines.append('    '+' '.join(ca)+'  →  '+' '.join(cb))
        if len(old) != len(new):
            notes.append(f'第 {n} 处有增删或分段变化，按区间对照。')
        lines.extend([panel('原文',old),panel('改后',new)])
        details.append('\n\n'.join(lines))
    summary = (f"对照 {len(blocks)} 处。非空正文段落 {len(a['paras'])} → {len(b['paras'])}，"
               f"估算英文词数 {a['words']} → {b['words']}，复核提示 {len(notes)} 项。")
    header = ['# 英文论文逐段对照',summary,
              '段号按主文档直属非空段落计算。词数从独立摘要标题起算，至致谢或参考文献前，未定位标题时用正文边界。含图题，不含表格。'
              '相邻改写按段落位置配对。算法无法判断引用是否恰当或数据含义是否改变。',
              '## 需复核', '\n'.join('- '+v for v in notes) or '所查项目未见差异，仍需人工核对。']
    return summary, notes, '\n\n'.join(header+details)+'\n'


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('original', type=Path)
    ap.add_argument('revised', type=Path)
    ap.add_argument('--report', type=Path, help='Write a new private Markdown comparison')
    args = ap.parse_args()
    try:
        summary, notes, report = compare(args.original,args.revised)
        if args.report:
            if args.report.suffix.lower() != '.md':
                raise ValueError("Report path must end in .md")
            with args.report.open('x',encoding='utf-8') as f:
                f.write(report)
        print(summary)
        for item in notes:
            print('-',item)
        return 0
    except (OSError,KeyError,ValueError,ET.ParseError,zipfile.BadZipFile,RuntimeError) as e:
        print(f'Comparison failed: {e}',file=sys.stderr)
        return 2


if __name__ == '__main__':
    raise SystemExit(main())
