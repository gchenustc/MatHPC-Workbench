"""Validate docs/guide.html and build the online and offline illustrated guide.

With Python 3.10+ run python tools/guide-reader/build.py test-run/guides
from the repository root. Open index.html beside the images directory.
Without an output directory the command validates the source only.
"""
import argparse
import base64
import hashlib
import html
import math
import re
import shutil
import struct
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
DOCS = ROOT / 'docs'
SOURCE = DOCS / 'guide.html'
GUIDES = ('en', 'zh')
VERSION = (ROOT / 'VERSION').read_text(encoding='utf-8').strip()
HERO = 'images/guide-crystal-coast.png'
SECTION = re.compile(
    r'<section id="([\w.-]+)"(?: data-aliases="([\w. -]+)")?>\s*'
    r'<h([234])>([^<]+)</h\3>\s*(.*?)\s*</section>', re.S)
STYLE = '<link rel="stylesheet" href="../tools/guide-reader/reader.css">'
SCRIPT = '<script src="../tools/guide-reader/reader.js"></script>'


def read(file):
    return file.read_text(encoding='utf-8')


def resource(name):
    if not re.fullmatch(r'images/[\w.-]+\.png', name):
        raise ValueError(f'Unexpected file in guide: {name}')
    loc = (DOCS / name).resolve()
    if loc.parent != DOCS / 'images' or not loc.is_file():
        raise ValueError(f'Missing or redirected image: {name}')
    return loc


def png_size(name):
    with resource(name).open('rb') as stream:
        header = stream.read(24)
    if len(header) != 24 or header[:8] != b'\x89PNG\r\n\x1a\n' or header[12:16] != b'IHDR':
        raise ValueError(f'Invalid image: {name}')
    size = struct.unpack('>II', header[16:24])
    if not all(size):
        raise ValueError(f'Empty image: {name}')
    return tuple(map(str, size))


class Topic(HTMLParser):
    """Validate hand-edited chapter content independently of the reader shell."""
    plain = {'li', 'strong', 'figure', 'figcaption', 'tr', 'table', 'thead', 'tbody', 'ul', 'pre'}
    optional = {'th': {'style': 'text-align:right'}, 'td': {'style': 'text-align:right'},
                'code': {'class': 'language-powershell'}, 'p': {'class': 'guide-nav'}}

    def __init__(self, images):
        super().__init__()
        self.images = images
        self.targets = set()
        self.anchors = []
        self.stack = []

    def valid(self, tag, attr):
        if tag in self.plain:
            return not attr
        if tag in self.optional:
            return not attr or attr == self.optional[tag]
        if tag == 'ol':
            return not attr or (attr.keys() == {'start'} and attr['start'].isdigit())
        if tag == 'button':
            return attr == {'class': 'view', 'type': 'button', 'aria-haspopup': 'dialog'}
        if tag == 'div':
            return attr == {'class': 'scroll'}
        if tag == 'span' and attr.keys() == {'id'} and re.fullmatch(r'[\w.-]+', attr['id']):
            self.anchors.append(attr['id'])
            return True
        if tag == 'img':
            name = attr.get('src', '')
            alt = attr.get('alt', '')
            w, h = png_size(name)
            self.images.add(name)
            return alt.strip() and attr == {'src': name, 'alt': alt, 'width': w, 'height': h,
                                             'loading': 'lazy', 'decoding': 'async'}
        if tag == 'a':
            href = attr.get('href', '')
            if href.startswith('#'):
                self.targets.add(href[1:])
                return attr.keys() == {'href'}
            if href.startswith('images/'):
                png_size(href)
                self.images.add(href)
                return attr == {'href': href, 'class': 'photo', 'aria-haspopup': 'dialog'}
            url = urlsplit(href)
            return url.scheme == 'https' and url.hostname and attr == {
                'href': href, 'target': '_blank', 'rel': 'noopener noreferrer'}
        return False

    def handle_starttag(self, tag, attrs):
        if (len(attrs) != len(dict(attrs)) or any(v is None for k, v in attrs)
                or not self.valid(tag, dict(attrs))):
            raise ValueError(f'Unexpected markup: {self.get_starttag_text()[:130]}')
        if tag != 'img':
            self.stack.append(tag)

    def handle_endtag(self, tag):
        if not self.stack or self.stack.pop() != tag:
            raise ValueError(f'Unexpected closing tag: {tag}')

    def handle_startendtag(self, tag, attrs):
        raise ValueError(f'Unexpected self-closing tag: {tag}')

    def close(self):
        super().close()
        if self.stack:
            raise ValueError(f'Missing closing tag: {self.stack[-1]}')


def check_table(key, markup):
    if key == 'potential-checks':
        rows = re.findall(r'<tr>(.+?)</tr>', markup, re.S)
        cells = [re.findall(r'<td[^>]*>([^<]+)</td>', row) for row in rows[1:]]
        if len(cells) != 4 or any(len(r) != 4 for r in cells):
            raise ValueError('Update the pressure/force chart for the new benchmark table')
        for col in (2, 3):
            if any(not math.isfinite(v) or v < 0 for v in (float(r[col]) for r in cells)):
                raise ValueError('Benchmark errors must be non-negative and finite')
        if cells[0][0] != cells[1][0] or cells[2][0] != cells[3][0] or cells[0][0] == cells[2][0]:
            raise ValueError('Benchmark rows must be grouped by test set')
    if key in {'choose-run-outputs', 'workbench-256', 'lammps-units', 'task-atlas'} and '<table>' not in markup:
        raise ValueError(f'Missing table for {key}')


def compile_guide(lang, images, source=None):
    source = read(SOURCE) if source is None else source
    start = f'<template id="topics-{lang}">'
    if source.count(start) != 1:
        raise ValueError(f'Expected one {lang} manual')
    markup, close, _ = source.split(start, 1)[1].partition('</template>')
    if not close or SECTION.sub('', markup).strip():
        raise ValueError(f'Malformed topic or heading in {lang}')
    pages, dest, links = [], {}, set()
    for key, aliases, level, title, body in SECTION.findall(markup):
        topic = Topic(images)
        try:
            topic.feed(body)
            topic.close()
            check_table(key, body)
        except ValueError as exc:
            raise ValueError(f'{lang}/{key}: {exc}') from exc
        for anchor in [key, *aliases.split(), *topic.anchors]:
            if anchor in dest:
                raise ValueError(f'Duplicate anchor: {anchor}')
            dest[anchor] = key
        links.update(topic.targets)
        pages.append(dict(key=key, level=int(level), title=html.unescape(title), html=body+'\n'))
    if not pages or pages[0]['key'] != 'workbench-256' or pages[0]['level'] != 2:
        raise ValueError('Expected the quick start as the first topic')
    missing = links - dest.keys()
    if missing:
        raise ValueError(f'Unresolved targets in {lang}: {missing}')
    return pages, dest


def compile_reader():
    page = read(SOURCE)
    images = {HERO}
    png_size(HERO)
    zh, dest = compile_guide('zh', images, page)
    en, other = compile_guide('en', images, page)
    if dest != other or [(p['key'], p['level']) for p in zh] != [(p['key'], p['level']) for p in en]:
        raise ValueError('Translations do not have matching anchors and heading levels')
    css, js = read(HERE / 'reader.css'), read(HERE / 'reader.js')
    if '</script' in js.lower() or '</style' in css.lower():
        raise ValueError('Cannot embed this script or stylesheet')
    # Bundles need no external dependencies, even when opened from disk.
    digest = base64.b64encode(hashlib.sha256(js.encode()).digest()).decode('ascii')
    for marker, content in [(STYLE, f'<style>{css}</style>'), (SCRIPT, f'<script>{js}</script>'),
                            ("script-src 'self' file:", f"script-src 'sha256-{digest}'"),
                            ("style-src 'self' file: 'unsafe-inline'", "style-src 'unsafe-inline'")]:
        if page.count(marker) != 1:
            raise ValueError(f'Unexpected guide shell: {marker}')
        page = page.replace(marker, content)
    print(f'{len(zh)} topics per language | {len(dest)} destinations | {len(images)} PNGs')
    return page, images


def build(target):
    page, images = compile_reader()
    if target is None:
        return
    target = target.resolve()
    if target.exists() and (not target.is_dir() or any(target.iterdir())):
        raise ValueError('Select a new or empty output folder')
    (target / 'images').mkdir(parents=True, exist_ok=True)
    for name in sorted(images):
        shutil.copyfile(resource(name), target / name)
    (target / 'index.html').write_text(page, encoding='utf-8', newline='\n')
    for lang, filename, title in [('zh', '中文手册.html', '打开中文手册'),
                                  ('en', 'English.html', 'Open the English guide')]:
        href = f'index.html#{lang}/workbench-256'
        (target / filename).write_text(
            f'<!doctype html><html lang="{lang}"><meta charset="utf-8"><title>{title}</title>'
            f'<meta http-equiv="refresh" content="0;url={href}"><a href="{href}">{title}</a></html>\n',
            encoding='utf-8', newline='\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', nargs='?', type=Path, help='New folder. Omit to validate only.')
    build(parser.parse_args().folder)
