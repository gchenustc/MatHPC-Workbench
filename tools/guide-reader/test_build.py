"""Run with python -m unittest discover -s tools/guide-reader."""
import base64
import hashlib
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
            self.assertIn('MatHPC-Workbench-Guide-'+build.VERSION+'.zip.sha256', page)
            self.assertNotIn('../tools/guide-reader/', page)
            self.assertNotIn('file:///', page)
            self.assertNotIn('script-src \'unsafe-inline\'', page)
            script = re.search(r'<script>([\s\S]+?)</script>',page)[1].encode('utf-8')
            fingerprint = base64.b64encode(hashlib.sha256(script).digest()).decode('ascii')
            self.assertIn("script-src 'sha256-"+fingerprint+"'",page)
            self.assertIn('MatHPC Workbench ' + build.VERSION, page)
            self.assertNotRegex(page, r'<(?:script|link|img) [^>]*(?:src|href)="https?://')
            expected = {build.HERO}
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
        for text in ['<img src="../README.md">', '<img src="https://example.org/name.png">',
                     '<a href="../../outside.md">link</a>', '<a href="javascript:alert(1)">x</a>',
                     '<img onerror="alert(1)">', '<script>alert(1)</script>', '<p onclick="go()">',
                     '<p></div>', '<p>', '<p><a href="#ok" href="else">double</a></p>']:
            with self.subTest(text=text), self.assertRaises(ValueError):
                reader = build.Topic(set())
                reader.feed(text)
                reader.close()

    def test_ids_link_targets_and_headings_are_checked(self):
        start = '<template id="topics-en"><section id="workbench-256"><h2>Home</h2><table></table>'
        end = '</section></template>'
        for invalid in ['<span id="workbench-256"></span>', '<a href="#wrong">x</a>',
                        '</section><section id="oops">missing heading',
                        '</section><section id="two" data-aliases="workbench-256"><h3>Tools</h3>']:
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                build.compile_guide('en', set(), start+invalid+end)

    def test_legacy_routes_still_reach_the_correct_pages(self):
        for lang in build.GUIDES:
            pages, dest = build.compile_guide(lang, set())
            self.assertGreaterEqual(len(pages), 165)
            self.assertGreaterEqual(len(dest), 174)
            self.assertEqual(dest['structure-occupancy'], 'export')
            self.assertEqual(dest['workspace-navigation-281'], 'workspace-navigation-282')
            for key in ['portable-262-to-281', 'portable-262-to-282', 'portable-262-to-290',
                        'portable-262-to-2100', 'portable-262-to-010']:
                self.assertEqual(dest[key], 'portable-262-to-' + build.VERSION.replace('.', ''))
            self.assertEqual(dest['changes-260'], 'local-workflow-8')

    def test_screenshot_metadata_and_table_inputs_are_checked(self):
        with self.assertRaises(ValueError):
            check = build.Topic(set())
            check.feed(f'<img src="{build.HERO}" alt="test" width="0" height="0" loading="lazy" decoding="async">')
        pages, _ = build.compile_guide('zh', set())
        report = next(p['html'] for p in pages if p['key']=='potential-checks')
        for error in ('-1', 'inf', 'nan'):
            broken = re.sub(r'(<td[^>]*>)[\d.]+</td>', r'\g<1>'+error+'</td>', report, count=1)
            with self.assertRaises(ValueError):
                build.check_table('potential-checks', broken)


if __name__ == '__main__':
    unittest.main()
