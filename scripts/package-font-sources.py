"""Maintainer-only: package editable source for the exact PDF.js Liberation font variant.
Requires fonttools; normal npm ci/build/test uses the committed archive and does not run this.
"""
from pathlib import Path
from tempfile import TemporaryDirectory
import gzip
import hashlib
import io
import json
import tarfile
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'node_modules/pdfjs-dist/standard_fonts'
OUTPUT = ROOT / 'public/vendor/pdfjs-liberation-ttx-source.tar.gz'
REBUILD = '''from pathlib import Path
from fontTools.ttLib import TTFont
for path in Path(__file__).parent.glob('*.ttx'):
    font = TTFont(recalcTimestamp=False, recalcBBoxes=False)
    font.importXML(path)
    font.save(path.with_suffix('.ttf'), reorderTables=False)
'''
README = '''# Editable source of the PDF.js-bundled Liberation Sans 1.07.4 fonts

The runtime TTF files are unchanged copies of pdfjs-dist 6.3.289. They are not
byte-identical to the upstream 1.07.4 binary release (the bundled version, for
example, removes the alternate glyph afii10066.alt1). These complete TTX files
preserve the bundled variant's outlines, hint instructions, glyph order, metrics,
layout tables and names in an editable format. The original upstream SFD source,
build scripts and notices are also distributed alongside this archive as
liberation-fonts-1.07.4-source.tar.gz.

Use Python with fonttools installed, then run `python3 rebuild.py` here.
The resulting TTFs have verified identical glyph order, outlines, instructions,
metrics and cmap. Byte-for-byte file identity is NOT claimed: fontTools can
repack tables, padding and checksums. No font is rebuilt by the application's
normal build. Generated source format: TTX/XML; the runtime font has not been
modified by this project. See manifest.json for original runtime hashes.

Copyright (c) 2007-2011 Red Hat, Inc. and the authors in the font names/notice.
GPL version 2 with the Liberation exceptions, NOT OFL. The complete license is
in LICENSE_LIBERATION. Preserve it and respect the trademark conditions,
including renaming requirements when making altered font versions.
'''

with TemporaryDirectory() as directory:
    temp = Path(directory)
    manifest = {}
    for path in sorted(SOURCE.glob('LiberationSans-*.ttf')):
        original = TTFont(path, recalcTimestamp=False, recalcBBoxes=False)
        xml = temp / path.with_suffix('.ttx').name
        original.saveXML(xml)
        rebuilt = TTFont(recalcTimestamp=False, recalcBBoxes=False)
        rebuilt.importXML(xml)
        binary = temp / path.name
        rebuilt.save(binary, reorderTables=False)
        rebuilt = TTFont(binary)
        assert original.getGlyphOrder() == rebuilt.getGlyphOrder()
        assert original['hmtx'].metrics == rebuilt['hmtx'].metrics
        assert original.getBestCmap() == rebuilt.getBestCmap()
        for name in original.getGlyphOrder():
            a, b = original['glyf'][name], rebuilt['glyf'][name]
            assert a.getCoordinates(original['glyf']) == b.getCoordinates(rebuilt['glyf'])
            if hasattr(a, 'program'):
                assert a.program.getBytecode() == b.program.getBytecode()
        manifest[path.name] = {'sha256': hashlib.sha256(path.read_bytes()).hexdigest(),
                               'version': original['name'].getDebugName(5),
                               'glyphs': len(original.getGlyphOrder()), 'ttx_roundtrip': 'verified'}
        binary.unlink()
    (temp / 'LICENSE_LIBERATION').write_bytes((SOURCE / 'LICENSE_LIBERATION').read_bytes())
    (temp / 'README.md').write_text(README)
    (temp / 'rebuild.py').write_text(REBUILD)
    (temp / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n')
    with OUTPUT.open('wb') as output, gzip.GzipFile(fileobj=output, mode='wb', mtime=0, filename='') as compressed, tarfile.open(fileobj=compressed, mode='w') as archive:
        for path in sorted(temp.iterdir()):
            data = path.read_bytes()
            info = tarfile.TarInfo(f'pdfjs-liberation-source/{path.name}')
            info.size = len(data); info.mode = 0o644; info.mtime = 0
            archive.addfile(info, io.BytesIO(data))
print(json.dumps({'fonts': len(manifest), 'glyph_and_metrics_roundtrip': 'passed',
                  'archive_bytes': OUTPUT.stat().st_size, 'sha256': hashlib.sha256(OUTPUT.read_bytes()).hexdigest()}))
