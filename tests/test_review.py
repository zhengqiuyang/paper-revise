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
