"""Build a standalone, private browser editor from two Word documents."""
from __future__ import annotations

import argparse
import base64
import hashlib
import io
import json
import re
import sys
import textwrap
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET
from xml.parsers import expat

from compare_docx import M, W, MAX_XML, changes, visible, tokens

ASSETS = Path(__file__).resolve().parents[1] / 'assets'
MAIN = 'word/document.xml'
LIMIT = 96 * 1024 * 1024
HEADINGS = re.compile(
    r'^(?:\d+(?:\.\d+)*\.?\s+)?(?:abstract|introduction|related work|methods?|'
    r'materials and methods|results(?: and discussion)?|discussion|conclusions?|'
    r'experiments?|references|摘要|引言|方法|讨论|实验|结论|参考文献)$', re.I)
SKIP = {W + x for x in ['pPr', 'proofErr', 'lastRenderedPageBreak']}
BOUNDARY = {W + x for x in ['bookmarkStart', 'bookmarkEnd', 'commentRangeStart',
                             'commentRangeEnd', 'permStart', 'permEnd']}


def sha(data):
    return hashlib.sha256(data).hexdigest()


def load(path):
    """Keep all package parts private. Support ordinary unsigned Word OOXML."""
    if path.suffix.lower() != '.docx' or path.stat().st_size > LIMIT:
        raise ValueError('Expected a .docx file up to 96 MiB')
    blob = path.read_bytes()
    with zipfile.ZipFile(io.BytesIO(blob)) as z:
        names = z.namelist()
        if len(set(names)) != len(names) or len(names) > 10000:
            raise ValueError('Duplicate or excessive ZIP entries')
        if sum(i.file_size for i in z.infolist()) > LIMIT or z.getinfo(MAIN).file_size > MAX_XML:
            raise ValueError('Oversized package or document XML')
        if any('_xmlsignatures/' in n.lower() or 'vbaproject' in n.lower() for n in names):
            raise ValueError('Signed or macro-enabled files are unsupported')
        raw = z.read(MAIN)
    if b'<!DOCTYPE' in raw.upper() or b'\0' in raw:
        raise ValueError('Unsupported XML declaration or encoding')
    raw.decode('utf-8')
    root = ET.fromstring(raw)
    body = root.find(W+'body')
    if body is None:
        raise ValueError('Expected a WordprocessingML body')
    return blob, raw, root, body


def text_ranges(raw, root):
    """Match XML elements to byte offsets. Never serialize the full tree back to Word."""
    parser = expat.ParserCreate(namespace_separator='}')
    starts = []
    ranges = []

    def start(name, attrs):
        if '{'+name == W+'t':
            starts.append(parser.CurrentByteIndex)

    def end(name):
        if '{'+name != W+'t':
            return
        i = starts.pop()
        j = parser.CurrentByteIndex
        if raw[j:j+2] != b'</' or raw[i:j].rstrip().endswith(b'/>'):
            ranges.append(None)
        else:
            ranges.append([i, raw.index(b'>', j)+1])

    parser.StartElementHandler, parser.EndElementHandler = start, end
    parser.Parse(raw, True)
    result = {}
    for node, pair in zip(root.iter(W+'t'), ranges, strict=True):
        if not node.text:
            continue
        if not pair or not re.match(rb'<w:t(?:\s|>)', raw[pair[0]:pair[0]+6]):
            raise ValueError('Unsupported Word text prefix or XML structure')
        result[node] = pair
    return result


def paragraphs(body):
    section = None
    values, info = [], []
    field_depth = 0
    for p in body.findall(W+'p'):
        # Never edit through a field spanning multiple paragraphs.
        nested = field_depth > 0
        for fld in p.iter(W+'fldChar'):
            kind = fld.get(W+'fldCharType')
            if kind == 'begin':
                field_depth += 1
            elif kind == 'end':
                field_depth = max(0, field_depth-1)
        s = visible(p).strip()
        if not s:
            continue
        style = p.find(W+'pPr/'+W+'pStyle')
        name = style.get(W+'val','') if style is not None else ''
        if HEADINGS.fullmatch(s) or name.lower().startswith(('heading','标题')):
            section = s[:60]
        values.append(s)
        info.append((section, p, nested or bool(field_depth)))
    return values, info


def math_label(node):
    if node.tag == M+'t':
        return node.text or ''
    value = ''.join(math_label(child) for child in node)
    if node.tag in (M+'sup', M+'sub'):
        return ('^' if node.tag == M+'sup' else '_')+'('+value+')'
    return value


def split(p, offsets):
    """Map editable runs, with immutable markers for special content and boundaries."""
    parts, ids, locks = [''], [[]], []
    marker_types = {}
    depth = 0
    field = ''
    style = None

    def lock(s, kind=None):
        nonlocal style
        if kind:
            marker_types[len(locks)] = kind
        locks.append(s)
        parts.append('')
        ids.append([])
        style = None

    for node in p:
        if node.tag in SKIP:
            continue
        if node.tag in BOUNDARY:
            if parts[-1] and not depth:
                lock('边界', 'boundary')
            continue
        if node.tag == M+'oMath':
            value = math_label(node)
            lock(value or '公式', None if value else 'equation')
            continue
        if node.tag in (W+'hyperlink', W+'fldSimple'):
            value = visible(node)
            lock(value or '链接或域', None if value else 'reference')
            continue
        if node.tag != W+'r':
            return None
        props = node.find(W+'rPr')
        fmt = ET.tostring(props) if props is not None else b''
        special = props is not None and any(props.find(W+t) is not None for t in
                    ['vertAlign','vanish','webHidden','specVanish','rPrChange'])
        for c in node:
            if c.tag == W+'rPr' or c.tag in SKIP:
                continue
            if c.tag == W+'fldChar':
                kind = c.get(W+'fldCharType')
                if kind == 'begin':
                    depth += 1
                elif kind == 'end':
                    depth -= 1
                    if depth == 0:
                        lock(field or '域', None if field else 'field')
                        field = ''
                if depth < 0:
                    return None
            elif depth:
                field += visible(c)
            elif c.tag == W+'t':
                if not c.text:
                    continue
                if special or not c.text.strip('\u200b\u200c\ufeff'):
                    if c.text.isprintable():
                        lock(c.text)
                    else:
                        lock('特殊格式', 'special')
                    continue
                if parts[-1] and style != fmt:
                    lock('格式', 'format')
                parts[-1] += c.text
                ids[-1].append(offsets.get(c))
                style = fmt
            elif c.tag in (W+'tab', W+'br', W+'cr', W+'footnoteReference',
                           W+'endnoteReference', W+'commentReference', W+'drawing'):
                lock(*{W+'tab': ('制表','tab'), W+'drawing': ('图','figure'),
                       W+'br': ('换行','br'), W+'cr': ('换行','br')}.get(c.tag, ('注','note')))
            else:
                return None
    while locks and marker_types.get(len(locks)-1)=='boundary' and not parts[-1]:
        marker_types.pop(len(locks)-1)
        locks.pop()
        parts.pop()
        ids.pop()
    if depth or any(re.search(r'[⟦⟧\r\n\t]', v) for v in parts+locks):
        return None
    return parts, locks, ids, marker_types


def localized(value):
    """Accept the original single string or a pair of optional translations."""
    if isinstance(value, str):
        return value
    if (isinstance(value, dict) and value and set(value) <= {'zh','en'}
            and all(isinstance(x,str) and x.strip() for x in value.values())):
        return value
    raise ValueError('Use a string or a zh/en object for each note title and reason')


def make_rows(old, new, offsets, notes):
    a, p = paragraphs(old)
    b, q = paragraphs(new)
    rows = []
    for i, left, j, right in changes(a,b):
        section = (q[j] if right else p[i])[0]
        snippet = ' '.join(right or left).strip('\u200b\u200c\ufeff')
        title = textwrap.shorten(snippet,width=38,placeholder='…')
        if title == '…':
            title = snippet[:25]+'…'
        note = []
        if tokens(' '.join(left)) != tokens(' '.join(right)):
            note.append('flags')
        one = len(left) == len(right) == 1
        editable = len(right) == 1 and len(left) <= 1 and not q[j][2]
        target = split(q[j][1],offsets) if editable else None
        source = split(p[i][1],{}) if one and not p[i][2] else None
        row = dict(old='\n'.join(left), rev=['\n'.join(right)], key=[], ids=[[]],
                   restore=None, readonly=True)
        if target and any(target[2]):
            parts, locks, ids, marker_types = target
            row.update(rev=parts,key=locks,ids=ids,markers=marker_types,readonly=False)
            if source:
                row['old'] = ''.join(s+(source[1][k] if k<len(source[1]) and
                                  k not in source[3] else '')
                                  for k,s in enumerate(source[0]))
            if source and source[1] == locks and source[3] == marker_types and all(
                    not s or dest for s,dest in zip(source[0],ids)):
                row['restore'] = source[0]
            elif source and not source[1] and all(
                    s in ['格式'] or s.strip('\u200b\u200c\ufeff') == '' for s in locks
            ) and sum(bool(dest) for dest in ids)==1:
                row['restore'] = [source[0][0] if dest else '' for dest in ids]
            elif left:
                note.append('incompatible')
            else:
                note.append('insert')
        else:
            note.append('complex')
        custom = notes.get(str(len(rows)+1),{})
        if not isinstance(custom,dict):
            raise ValueError('Expected a JSON object for each change')
        row['section'] = section
        row['title'] = localized(custom.get('title','')) or title
        row['reason'] = localized(custom.get('reason',''))
        row['messages'] = note
        rows.append(row)
    if not rows:
        raise ValueError('No changed nonempty body paragraphs. Compare tables and formatting separately.')
    if set(notes)-{str(i+1) for i in range(len(rows))}:
        raise ValueError('Unknown change number in notes')
    return rows


def package(blob, raw):
    """Place the uncompressed XML last so other members keep their offsets."""
    buf = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(blob)) as src, zipfile.ZipFile(buf,'w',zipfile.ZIP_DEFLATED) as dst:
        for n in src.namelist():
            if n != MAIN:
                dst.writestr(n,src.read(n))
        dst.writestr(MAIN,raw,compress_type=zipfile.ZIP_STORED)
        pos = dst.getinfo(MAIN).header_offset
    data = buf.getvalue()
    start = pos+30+len(MAIN)
    end = start+len(raw)
    central = len(data)-22-46-len(MAIN)
    if (data[start:end] != raw or data[central:central+4] != b'PK\x01\x02'
            or data[-22:-18] != b'PK\x05\x06'):
        raise ValueError('Unsupported ZIP layout')
    return dict(pos=pos,start=start,end=end,ci=central-end,
                pack=base64.b64encode(data).decode('ascii'))


def generate(original, revised, output, notes=None):
    if output.suffix.lower() != '.html':
        raise ValueError('Use a new .html output path')
    first, _, _, left = load(original)
    blob, raw, root, right = load(revised)
    if notes is not None and not isinstance(notes,dict):
        raise ValueError('Notes must be a JSON object')
    rows = make_rows(left,right,text_ranges(raw,root),notes or {})
    ui = json.loads((ASSETS/"locales.json").read_text(encoding="utf-8"))
    payload = dict(rows=rows,ui=ui,sha=sha(blob),original=sha(first),name=revised.name,
                   **package(blob,raw))
    # Manuscript text is data, never interpreted as HTML or script.
    encoded = json.dumps(payload,ensure_ascii=False,separators=(',',':')).replace('<',r'\u003c')
    template = (ASSETS/'review.html.in').read_text(encoding='utf-8')
    page = template.replace('__APP_JS__',(ASSETS/'review.js').read_text(encoding='utf-8'))
    with output.open('x',encoding='utf-8',newline='\n') as f:
        f.write(page.replace('__PAYLOAD__',encoded))
    return rows


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('original',type=Path)
    ap.add_argument('revised',type=Path)
    ap.add_argument('--output',required=True,type=Path)
    ap.add_argument('--notes',type=Path,help='Optional JSON keyed by 1-based change number')
    args = ap.parse_args()
    try:
        notes = json.loads(args.notes.read_text(encoding='utf-8-sig')) if args.notes else None
        rows = generate(args.original,args.revised,args.output,notes)
        print(f"{len(rows)} changes, {sum(not r['readonly'] for r in rows)} editable. "
              "Private HTML embeds manuscript data. Keep it out of public repositories.")
        return 0
    except (OSError,ValueError,KeyError,RuntimeError,ET.ParseError,zipfile.BadZipFile,
            expat.ExpatError,RecursionError) as err:
        print(f'Review failed: {err}',file=sys.stderr)
        return 2


if __name__ == '__main__':
    raise SystemExit(main())
