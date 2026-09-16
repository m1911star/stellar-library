# Original PDF boundary fixtures

These are synthetic test files generated for Stellar Library, **not real library content** and not substitutes for the licensed Chinese book. Text, rectangles and triangles are original test data; no external illustrations are used. The generator uses standard PDF Helvetica, not redistributed proprietary font files.

The generated fixture PDFs and `../make_pdf_fixtures.py` are dedicated to [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). No additional attribution is required; the PDF metadata identifies the generator. This dedication concerns only these original test assets, not third-party packages or the real book.

Regenerate with `python3 tests/make_pdf_fixtures.py` using ReportLab (tested 4.5.1). ReportLab is only a regeneration tool; `npm test` serves the committed bytes through Playwright route interception and needs no PDF-generation package. Fixtures are not copied to `public/` or shipped to users.

- `single.pdf`: 1 page; no extra end spread.
- `odd.pdf`: 5 pages; ends `[4,5]`.
- `even.pdf`: 6 pages; ends `[6,null]`.
- `rotated.pdf`: 4 pages; every even page has 90° PDF rotation, preserving its aspect.
- `long.pdf`: 121 pages to traverse without retaining every texture.
- `oversized.pdf`: 20,000 × 20,000 points, rejected before canvas allocation.
- `password.pdf`: synthetic password-protected PDF (`fixture-password`); no private credential or real document.
- `damaged.pdf`: intentional non-document bytes with a PDF header.

404 is supplied directly by the test HTTP interception, not by a broken production asset.
