"""Run with python -m unittest discover -s tools/guide-reader after installing markdown-it-py."""
import re
import tempfile
import unittest
from pathlib import Path

import build


class ReaderTests(unittest.TestCase):
    def test_reader_template_and_outlines(self):
        build.build(None)

    def test_each_language_has_tasks_and_uses_the_same_benchmark(self):
        rows = {}
        for lang in build.GUIDES:
            images = set()
            pages, dest = build.compile_guide(lang, images)
            by_id = {topic['key']: topic['html'] for topic in pages}
            self.assertTrue(images)
            for name in images:
                self.assertTrue(name.startswith('images/'))
                self.assertTrue(build.resource(name).is_file())
            for key in ('workbench-256', 'control-first', 'choose-run-outputs', 'energy-290',
                        'potential-checks', 'lammps-units', 'cp2k-convergence', 'upgrade'):
                self.assertIn(dest[key], by_id)
            report = by_id['potential-checks']
            rows[lang] = re.findall(r'<td[^>]*>([0-9.]+)</td>', report)
            self.assertGreaterEqual(len(rows[lang]), 8)
            for markup in by_id.values():
                for key in re.findall(r'href="#([^"]+)"', markup):
                    self.assertIn(key, dest)
                self.assertNotRegex(markup, r'<img [^>]*src="(?!images/)')
        self.assertEqual(rows['zh'], rows['en'])

    def test_offline_bundle_can_be_extracted_independently(self):
        with tempfile.TemporaryDirectory() as folder:
            target = Path(folder) / 'guide'
            build.build(target)
            for name, locale in [('English.html', 'en'), ('中文手册.html', 'zh')]:
                self.assertIn('index.html#' + locale + '/workbench-256', build.read(target / name))
            page = build.read(target / 'index.html')
            self.assertIn('<html lang="en">', page)
            self.assertNotIn('/MatHPC-Workbench-Guide-', page)
            self.assertIn('MatHPC Workbench ' + build.VERSION, page)
            self.assertNotRegex(page, r'<(?:script|link|img) [^>]*(?:src|href)="https?://')
            expected = set()
            for locale in build.GUIDES:
                build.compile_guide(locale, expected)
            actual = {p.relative_to(target).as_posix() for p in target.rglob('*') if p.is_file()}
            self.assertEqual(actual, expected | {'index.html', 'English.html', '中文手册.html'})
            for name in expected:
                self.assertEqual((target / name).read_bytes(), build.resource(name).read_bytes())

    def test_compilation_cannot_overwrite_existing_files(self):
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory)
            before = target / 'index.html'
            before.write_bytes(b'Keep me')
            with self.assertRaisesRegex(ValueError, 'empty output'):
                build.build(target)
            self.assertEqual(before.read_bytes(), b'Keep me')
            self.assertEqual(list(target.iterdir()), [before])

    def test_reader_rejects_invalid_references(self):
        for text in ['![Caption](../README.md)', '![Caption](https://example.org/name.png)',
                     '[Outside](../../outside.md)', '[Bad](ftp://example.org/name.md)',
                     '## Missing anchor']:
            with self.subTest(text=text), self.assertRaises(ValueError):
                build.render(text, set())
        rendered = build.render('<script>alert(1)</script>', set())
        self.assertNotIn('<script>', rendered)


if __name__ == '__main__':
    unittest.main()
