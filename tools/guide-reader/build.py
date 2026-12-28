"""Build the bilingual HTML reader from the two Markdown manuals.

Use Python 3.10+ with markdown-it-py 4. From the repository root, run
python tools/guide-reader/build.py test-run/guides
Open index.html in that directory. Keep its images folder alongside it.
This output is separate from the desktop updater's program files.
"""
import argparse
import html
import json
import math
import re
import shutil
import struct
from pathlib import Path
from urllib.parse import quote, unquote, urlsplit

from markdown_it import MarkdownIt

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
DOCS = ROOT / 'docs'
VERSION = (ROOT / 'VERSION').read_text(encoding='utf-8').strip()
GUIDES = {'zh': '使用手册.md', 'en': 'user-guide.en.md'}
ANCHOR = r'<a name="([\w.-]+)"></a>'
HEADING = re.compile(r'((?:^<a name="[\w.-]+"></a>\s*)+)^(#{2,4}) (.+)$', re.M)
MARKUP = MarkdownIt('commonmark', {'html': False}).enable(['table', 'strikethrough'])


def read(file):
    return file.read_text(encoding='utf-8')


def resource(name):
    loc = (DOCS / name).resolve()
    if not loc.is_relative_to(ROOT) or not loc.is_file():
        raise ValueError(f'Unexpected file in manual: {name}')
    return loc


def image_tag(match, images):
    src, alt = match.groups()
    name = unquote(src)
    if not re.fullmatch(r'images/[\w.-]+\.png', name) or not alt.strip():
        raise ValueError(f'Expected a captioned PNG: {name}')
    image = resource(name)
    with image.open('rb') as stream:
        header = stream.read(24)
    if header[:8] != b'\x89PNG\r\n\x1a\n' or header[12:16] != b'IHDR':
        raise ValueError(name)
    w, h = struct.unpack('>II', header[16:24])
    images.add(name)
    return (f'<figure><button class="view" type="button" aria-haspopup="dialog">'
            f'<img loading="lazy" decoding="async" src="{src}" alt="{alt}" '
            f'width="{w}" height="{h}"></button><figcaption>{alt}</figcaption></figure>')


def link(match, images):
    href = html.unescape(match[1])
    url = urlsplit(href)
    if href.startswith('#'):
        return match[0]
    if not url.scheme:
        rel = resource(unquote(url.path)).relative_to(ROOT).as_posix()
        if re.fullmatch(r'images/[\w.-]+\.png', rel.removeprefix('docs/')) and rel.startswith('docs/'):
            name = rel.removeprefix('docs/')
            images.add(name)
            return f'<a class="photo" href="{quote(name)}" aria-haspopup="dialog">'
        if not rel.endswith('.md'):
            raise ValueError(f'Unexpected reference: {href}')
        href = f'https://github.com/gchenustc/MatHPC-Workbench/blob/v{VERSION}/{quote(rel)}'
        if url.fragment:
            href += '#' + url.fragment
    elif url.scheme not in ('https', 'http') or not url.hostname:
        raise ValueError(f'Unsupported reference: {href}')
    return f'<a href="{html.escape(href, quote=True)}" target="_blank" rel="noopener noreferrer">'


def render(body, images):
    # Only known manual destinations become HTML. Source tags are otherwise escaped.
    body = re.sub(ANCHOR, r'MWHANDLE\1MWEND', body)
    doc = MARKUP.render(body)
    doc = re.sub(r'(?:<p>)?MWHANDLE([\w.-]+)MWEND(?:</p>)?', r'<span id="\1"></span>', doc)
    doc = re.sub(r'<a href="([^"]+)">', lambda m: link(m, images), doc)
    doc = re.sub(r'<p><img src="([^"]+)" alt="([^"]*)"\s*/?></p>',
                 lambda m: image_tag(m, images), doc)
    if doc.count('<figure>') != len(re.findall(r'^!\[', body, re.M)):
        raise ValueError(f'Unexpected image markup near {body[:65]}')
    if re.search(r'<h[234]>|MWHANDLE|&lt;a name=', doc):
        raise ValueError(f'Every heading needs a destination near {body[:65]}')
    return doc.replace('<table>', '<div class="scroll"><table>').replace('</table>', '</table></div>')


def compile_guide(lang, images):
    source = read(DOCS / GUIDES[lang])
    headings = list(HEADING.finditer(source))
    if len(headings) != len(re.findall(r'^#{2,4} ', source, re.M)):
        raise ValueError(f'Unanchored heading in {lang}')
    intro = source[:headings[0].start()].strip().split('\n\n') if headings else []
    if not headings or headings[0][2] != '##' or len(intro) < 3:
        raise ValueError(f'Expected a guide title, language links and introduction in {lang}')
    pages = []
    destinations = {}
    for i, match in enumerate(headings):
        ids = re.findall(ANCHOR, match[1])
        end = headings[i+1].start() if i+1 < len(headings) else len(source)
        body = source[match.end():end].strip()
        level = len(match[2])
        key = ids[-1]
        for ident in ids + re.findall(ANCHOR, body):
            if ident in destinations:
                raise ValueError(f'Duplicate anchor: {ident}')
            destinations[ident] = key
        markup = render(body, images)
        if key == 'workbench-256':
            # The download instructions only apply to readers of the Markdown source.
            opening = [p for p in intro[2:] if '/MatHPC-Workbench-Guide-' not in p]
            markup = render('\n\n'.join(opening), images) + markup
        if key == 'potential-checks':
            cells = re.findall(r'<tr>(.+?)</tr>', markup, re.S)
            vals = [re.findall(r'<td[^>]*>([^<]+)</td>', row) for row in cells[1:]]
            if len(vals) != 4 or any(len(r) != 4 for r in vals):
                raise ValueError('Update the pressure/force chart for the new benchmark table')
            for col in (2, 3):
                values = [float(r[col]) for r in vals]
                if any(not math.isfinite(v) or v < 0 for v in values):
                    raise ValueError('Benchmark errors must be non-negative and finite')
            if vals[0][0] != vals[1][0] or vals[2][0] != vals[3][0] or vals[0][0] == vals[2][0]:
                raise ValueError('Benchmark rows must be grouped by test set')
        if key in {'choose-run-outputs', 'workbench-256', 'lammps-units'} and '<table>' not in markup:
            raise ValueError(f'Missing table for {key}')
        pages.append(dict(key=key, level=level, title=match[3], html=markup))
    missing = set(re.findall(r'\]\(#([\w.-]+)\)', source)) - set(destinations)
    if missing:
        raise ValueError(f'Unresolved targets in {lang}: {missing}')
    return pages, destinations


def compile_reader():
    images = set()
    zh, dest = compile_guide('zh', images)
    en, other = compile_guide('en', images)
    outline = lambda pages: [(p['key'], p['level']) for p in pages]
    if not zh or zh[0]['key'] != 'workbench-256':
        raise ValueError('Expected the quick start as the first topic')
    if dest != other or outline(zh) != outline(en):
        raise ValueError('Manuals do not have matching anchors and heading levels')
    payload = json.dumps(dict(zh=zh, en=en, dest=dest, version=VERSION),
                         ensure_ascii=False, separators=(',', ':')).replace('<', r'\u003c')
    page = read(HERE / 'reader.html')
    for tag, content in [('STYLE', read(HERE / 'reader.css')), ('SCRIPT', read(HERE / 'reader.js')),
                         ('DATA', payload)]:
        placeholder = f'/*{tag}*/'
        if page.count(placeholder) != 1 or '</script' in content.lower():
            raise ValueError(tag)
        page = page.replace(placeholder, content)
    print(f'{VERSION} | {len(zh)} topics per language | {len(dest)} destinations | {len(images)} PNGs')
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
