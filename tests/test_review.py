"""Round-trip checks with synthetic data and adversarial manuscript text."""
import base64
import io
import json
import re
import tempfile
import unittest
import zipfile
from pathlib import Path

from make_demo import demo, paragraph, word, generate


class ReviewTests(unittest.TestCase):
    def setUp(self):
        td = tempfile.TemporaryDirectory()
        self.addCleanup(td.cleanup)
        self.folder = Path(td.name)
        self.a = self.folder / 'original.docx'
        self.b = self.folder / 'revised.docx'
        self.out = self.folder / 'review.html'

    def build(self, a, b):
        word(self.a, a)
        word(self.b, b)
        return generate(self.a, self.b, self.out)

    def test_demo(self):
        demo(self.folder)
        html = self.out.read_text(encoding='utf8')
        data = json.loads(re.search(r'<script id="payload"[^>]*>(.*?)</script>',html,re.S)[1])
        self.assertEqual(len(data['rows']),7)
        self.assertEqual(data['rows'][3]['key'],['ΔT'])
        self.assertNotIn('__APP_JS__',html)
        raw = base64.b64decode(data['pack'])
        with zipfile.ZipFile(io.BytesIO(raw)) as packed, zipfile.ZipFile(self.b) as src:
            self.assertIsNone(packed.testzip())
            self.assertEqual(raw[data['start']:data['end']],src.read('word/document.xml'))
            for name in src.namelist():
                self.assertEqual(src.read(name),packed.read(name))
        with self.assertRaises(FileExistsError):
            generate(self.a,self.b,self.out)

    def test_paragraph_merge(self):
        rows = self.build(paragraph('First')+paragraph('Second'), paragraph('Together'))
        self.assertTrue(rows[0]['readonly'])

    def test_no_changes(self):
        with self.assertRaises(ValueError):
            self.build(paragraph('same'), paragraph('same'))

    def test_inserted_paragraph(self):
        rows = self.build(paragraph('A'),paragraph('A')+paragraph('B'))
        self.assertEqual(rows[0]['old'],'')
        self.assertIsNone(rows[0]['restore'])
        self.assertFalse(rows[0]['readonly'])

    def test_untrusted_text(self):
        s = '</script><img src=x onerror=alert(1)>'
        rows = self.build(paragraph('a'),paragraph(s))
        self.assertEqual(rows[0]['rev'],[s])
        html = self.out.read_text(encoding='utf8')
        self.assertNotIn(s,html)
        self.assertNotIn('.innerHTML',html)

    def test_tracked_edit(self):
        rows = self.build(paragraph('A'),'<w:p><w:ins><w:r><w:t>B</w:t></w:r></w:ins></w:p>')
        self.assertTrue(rows[0]['readonly'])

    def test_utf8_offsets_and_empty_elements(self):
        rows = self.build(paragraph('A'),'<w:p><w:r><w:t/><w:t>中文 &amp; text</w:t></w:r></w:p>')
        i,j = rows[0]['ids'][0][0]
        with zipfile.ZipFile(self.b) as z:
            self.assertEqual(z.read('word/document.xml')[i:j].decode(),'<w:t>中文 &amp; text</w:t>')

    def test_field(self):
        field = ('<w:r><w:fldChar w:fldCharType="begin"/></w:r>'
                 '<w:r><w:instrText>REF label</w:instrText></w:r>'
                 '<w:r><w:fldChar w:fldCharType="separate"/></w:r>'
                 '<w:r><w:t>12</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>')
        body = '<w:p><w:r><w:t>See </w:t></w:r>'+field+'</w:p>'
        rows = self.build(body,body.replace('See ','Refer to '))
        self.assertEqual(rows[0]['key'],['12'])
        self.assertEqual(rows[0]['ids'][1],[])
        self.assertEqual(rows[0]['restore'],['See ',''])

    def test_bilingual_page(self):
        demo(self.folder)
        html = self.out.read_text(encoding='utf8')
        data = json.loads(re.search(r'<script id="payload"[^>]*>(.*?)</script>',html,re.S)[1])
        self.assertEqual(set(data['ui']), {'zh','en'})
        zh, en = data['ui']['zh'], data['ui']['en']
        self.assertEqual(set(zh),set(en))
        for name in zh:
            fields = lambda s: sorted(re.findall(r'\{(\w+)\}', s))
            self.assertEqual(fields(zh[name]),fields(en[name]),name)
        for name in re.findall(r'data-(?:aria|i18n)="(\w+)"',html):
            self.assertIn(name, en)
        for row in data['rows']:
            self.assertEqual(set(row['title']),{'zh','en'})
            self.assertEqual(set(row['reason']),{'zh','en'})

    def test_note_compatibility(self):
        word(self.a,paragraph("The count was 4."))
        word(self.b,paragraph("The count was 5."))
        notes = {"1":{"title":"Count","reason":{"en":"Check the count."}}}
        row = generate(self.a,self.b,self.out,notes)[0]
        self.assertEqual(row['title'],"Count")
        self.assertEqual(row['reason'],notes['1']['reason'])
        self.assertIn('flags',row['messages'])
        with self.assertRaises(ValueError):
            generate(self.a,self.b,self.folder/'bad.html',{'1':{'reason':{'fr':'test'}}})

    def test_markers_are_distinct_from_real_text(self):
        content = ('<w:p><w:r><w:t>Compare </w:t><w:tab/></w:r>'
                   '<m:oMath><m:r><m:t>制表</m:t></m:r></m:oMath>'
                   '<w:r><w:t> here</w:t></w:r></w:p>')
        row = self.build(content,content.replace('Compare','Check'))[0]
        self.assertEqual(row['key'],['制表','制表'])
        self.assertEqual(row['markers'],{0:'tab'})
