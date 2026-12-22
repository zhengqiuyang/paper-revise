"""Generate a private test page with two entirely fictional manuscripts."""
import sys
import zipfile
from pathlib import Path
from xml.sax.saxutils import escape

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'skills' / 'paper-revise' / 'scripts'))
from review_docx import generate, W, M


def paragraph(text, heading=False):
    style = '<w:pPr><w:pStyle w:val="Heading1"/></w:pPr>' if heading else ''
    return f'<w:p>{style}<w:r><w:t>{escape(text)}</w:t></w:r></w:p>'


def word(path, content):
    rel = 'http://schemas.openxmlformats.org/'
    with zipfile.ZipFile(path, 'x') as z:
        z.writestr('[Content_Types].xml',
                   f'<Types xmlns="{rel}package/2006/content-types">'
                   '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
                   '<Override PartName="/word/document.xml" '
                   'ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
                   '</Types>')
        z.writestr('_rels/.rels',
                   f'<Relationships xmlns="{rel}package/2006/relationships">'
                   f'<Relationship Id="rId1" Type="{rel}officeDocument/2006/relationships/officeDocument" '
                   'Target="word/document.xml"/></Relationships>')
        z.writestr('word/document.xml',
                   f'<w:document xmlns:w="{W[1:-1]}" xmlns:m="{M[1:-1]}"><w:body>'
                   + content + '<w:sectPr/></w:body></w:document>')


def demo(folder):
    folder.mkdir(parents=True, exist_ok=True)
    entries = [
        ('Abstract', '研究对象与样本范围', '在首句说明比较的对象，保留地点和样本量。',
         'The aim of this study was to investigate the effect of shade on soil temperature. '
         'The study was carried out in 24 plots in a school garden. Temperatures were recorded '
         'at noon for six weeks.',
         'We compared soil temperatures in 24 shaded and unshaded plots in a school garden. '
         'We measured the temperature at noon for six weeks.'),
        ('Introduction', '相关研究', '保留文献归属和研究条件。',
         'According to previous research, shade can affect surface temperature in cities [1].',
         'Earlier studies linked shade to urban surface temperatures [1].'),
        ('Methods', '测量深度', '交代测量位置和深度。',
         'Measurements were taken at a depth of 5 cm in each plot.',
         'We measured soil temperature 5 cm below the surface in each plot.'),
        ('Methods', '成对比较', '保留温差符号，简化定义。',
         'The difference | was calculated for each pair of plots.',
         'We calculated the difference | for each pair of plots.'),
        ('Results', '温差与比较对象', '不改变差异的方向和单位。',
         'An average difference of 2.1 °C was observed, with lower temperatures in shaded plots.',
         'At noon, shaded plots were 2.1 °C cooler on average than unshaded plots.'),
        ('Discussion', '观察时段的限制', '不能将正午观察外推到夜间。',
         'No data were collected at night. It was therefore impossible to assess the effect at night.',
         'We took no nighttime readings, so we could not assess the effect after dark.'),
        ('Conclusion', '结论的适用范围', '保留地点限定。',
         'In conclusion, lower midday temperatures were found under shade in this garden.',
         'In this garden, shaded soil was cooler at noon.'),
    ]
    for index, filename in [(3, 'original.docx'), (4, 'revised.docx')]:
        prev, content = None, ''
        for item in entries:
            if item[0] != prev:
                prev = item[0]
                content += paragraph(prev, True)
            p = paragraph(item[index]).replace('|',
                '</w:t></w:r><m:oMath><m:r><m:t>ΔT</m:t></m:r></m:oMath><w:r><w:t xml:space="preserve">')
            content += p
        word(folder / filename, content)
    explanations = [
        ('Study setting and sample', 'Name the comparison first. Keep the setting and sample size.'),
        ('Prior research', 'Keep the citation and the conditions of the earlier study.'),
        ('Measurement depth', 'Specify where and how deep the measurements were taken.'),
        ('Paired measurements', 'Simplify the definition without changing the temperature symbol.'),
        ('Temperature difference', 'Preserve the direction of the difference and its unit.'),
        ('Limits of the observations', 'Noon measurements cannot establish a nighttime effect.'),
        ('Scope of the conclusion', 'Keep the conclusion specific to this garden.'),
    ]
    notes = {str(i+1): {'title': {'zh': row[1], 'en': en[0]},
                         'reason': {'zh': row[2], 'en': en[1]}}
             for i,(row,en) in enumerate(zip(entries,explanations,strict=True))}
    generate(folder/'original.docx', folder/'revised.docx', folder/'review.html', notes)


if __name__ == '__main__':
    demo(Path(sys.argv[1]) if len(sys.argv)>1 else ROOT/'private'/'demo')
