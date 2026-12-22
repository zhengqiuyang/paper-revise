"""Synthetic manuscripts only. Run with python -m unittest discover -s tests."""
import importlib.util
import io
import sys
import tempfile
import unittest
import zipfile
from contextlib import redirect_stdout, redirect_stderr
from pathlib import Path
from unittest.mock import patch
from xml.sax.saxutils import escape

script = Path(__file__).resolve().parents[1] / 'skills/paper-revise/scripts/compare_docx.py'
spec = importlib.util.spec_from_file_location('compare_docx', script)
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)


def sample(path, paragraphs, cell="17", props="", equation="v", image=b'example'):
    def p(s):
        return '<w:p><w:r><w:t>'+escape(s)+'</w:t></w:r></w:p>'
    doc = ('<w:document xmlns:w="'+mod.W[1:-1]+'" xmlns:m="'+mod.M[1:-1]+'"><w:body>'
           + ''.join(map(p, paragraphs))
           + '<w:tbl>'+props+'<w:tr><w:tc>'+p(cell)+'</w:tc></w:tr></w:tbl>'
           + '<w:p><m:oMath><m:r><m:t>'+equation+'</m:t></m:r></m:oMath></w:p>'
           + '</w:body></w:document>')
    with zipfile.ZipFile(path,'w') as z:
        z.writestr('word/document.xml',doc)
        z.writestr('word/media/sample.bin',image)


class CompareTests(unittest.TestCase):
    def setUp(self):
        td = tempfile.TemporaryDirectory()
        self.addCleanup(td.cleanup)
        self.a = Path(td.name)/'a.docx'
        self.b = Path(td.name)/'b.docx'
        self.lines = ['Abstract','Error was 5.0% [7].','References','[7] Example']
        sample(self.a,self.lines)

    def test_unchanged(self):
        _,notes,_ = mod.compare(self.a,self.a)
        self.assertEqual(notes, [])

    def test_reword(self):
        sample(self.b,['Abstract','We measured an error of 5.0% [7].',*self.lines[2:]])
        _,notes,report = mod.compare(self.a,self.b)
        self.assertFalse(notes)
        self.assertIn('Error was 5.0%',report)
        self.assertIn('We measured',report)

    def test_changed_data_and_citation(self):
        sample(self.b,['Abstract','Error was 5.0 kg [8].',*self.lines[2:]],cell='71',equation='u',image=b'new')
        _,notes,_ = mod.compare(self.a,self.b)
        for term in ['数字','引文','表格文字、','公式','媒体']:
            self.assertTrue(any(term in v for v in notes),term)

    def test_format_only(self):
        sample(self.b,self.lines,props='<w:tblPr/>')
        _,notes,_ = mod.compare(self.a,self.b)
        self.assertEqual(len(notes),1)
        self.assertIn('文字相同',notes[0])

    def test_removed_limitation_and_inert_markup(self):
        sample(self.b,[self.lines[0],self.lines[1],'<script>data</script>',*self.lines[2:]])
        _,notes,report = mod.compare(self.b,self.a)
        self.assertIn('    <script>data</script>',report)
        self.assertTrue(any('分段' in v for v in notes))

    def test_safe_output(self):
        f = self.a.parent/'changes.md'
        initial = self.a.read_bytes()
        with patch.object(sys,'argv',['compare',str(self.a),str(self.a),'--report',str(f)]), \
             redirect_stdout(io.StringIO()),redirect_stderr(io.StringIO()):
            self.assertEqual(mod.main(),0)
            self.assertTrue(f.exists())
            self.assertEqual(mod.main(),2)
        self.assertEqual(initial,self.a.read_bytes())

    def test_unit_and_sign(self):
        self.assertNotEqual(mod.tokens('−12.5 kg'),mod.tokens('12.5 mg'))
        self.assertEqual(mod.tokens('12.5% [2–5]')[1],['[2–5]'])
        self.assertEqual(mod.tokens('12.5% [2–5]')[0],{'12.5%':1})
