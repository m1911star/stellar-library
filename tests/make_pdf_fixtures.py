"""Regenerate original boundary PDFs: python3 tests/make_pdf_fixtures.py (requires reportlab).
Normal npm test uses the committed bytes and needs only Python Playwright.
"""
from pathlib import Path
from reportlab.pdfgen import canvas
from reportlab.lib.pdfencrypt import StandardEncryption

OUT = Path(__file__).with_name('fixtures')
OUT.mkdir(exist_ok=True)


def make(name, count, *, rotate=False, oversized=False, encrypted=False):
    encryption = StandardEncryption('fixture-password', ownerPassword='fixture-owner') if encrypted else None
    pdf = canvas.Canvas(str(OUT / f'{name}.pdf'), pagesize=(400, 560), invariant=True, encrypt=encryption)
    pdf.setTitle(f'Stellar Library original test fixture: {name}')
    pdf.setAuthor('Stellar Library test generator')
    for number in range(1, count + 1):
        rotated = rotate and number % 2 == 0
        # ReportLab swaps MediaBox axes when Rotate=90; offset that to test a truly landscape viewport.
        pdf.setPageSize((20000, 20000) if oversized else ((560, 400) if rotated else (400, 560)))
        pdf.setPageRotation(90 if rotated else 0)
        pdf.setFillColorRGB(0.92, 0.96, 0.95)
        pdf.rect(0, 0, 400, 560, fill=1, stroke=0)
        pdf.setFillColorRGB(0.05, 0.19, 0.24)
        pdf.setFont('Helvetica-Bold', 22)
        pdf.drawString(28, 515, f'PAGE {number} / {count}')
        pdf.setFont('Helvetica', 12)
        pdf.drawString(28, 485, f'Original fixture: {name}')
        pdf.drawString(28, 460, 'TOP LEFT - not mirrored')
        pdf.setFillColorRGB((number % 3 + 1) / 4, 0.45, 0.52)
        pdf.rect(28, 220, 180, 180, fill=1, stroke=0)
        pdf.setFillColorRGB(0.78, 0.52, 0.19)
        path = pdf.beginPath()
        path.moveTo(250, 280); path.lineTo(350, 280); path.lineTo(250, 390); path.close()
        pdf.drawPath(path, fill=1, stroke=0)
        pdf.setFillColorRGB(0.05, 0.19, 0.24)
        pdf.setFont('Helvetica-Bold', 30)
        pdf.drawRightString(370, 30, str(number))
        pdf.showPage()
    pdf.save()


make('single', 1)
make('odd', 5)
make('even', 6)
make('rotated', 4, rotate=True)
make('long', 121)
make('oversized', 1, oversized=True)
make('password', 1, encrypted=True)
(OUT / 'damaged.pdf').write_bytes(b'%PDF-1.7\nOriginal deliberately damaged test data.\n%%EOF\n')
print('Wrote 8 original PDF boundary fixtures.')
