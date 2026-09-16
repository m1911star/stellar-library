"""Browser smoke check: npm run build && npm test. Uses Python Playwright, no test framework."""
import json
import platform
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'captures' / 'checks'
OUT.mkdir(parents=True, exist_ok=True)
assert (ROOT / 'dist' / 'index.html').is_file(), 'Run npm run build first.'
passed, errors, external, requests, expected_errors = [], [], [], [], []
pdf_observations = {}


def check(condition, description):
    assert condition, description
    passed.append(description)


def watch(page, expected_http_error=False):
    page.on('request', lambda request: requests.append(request.url))
    page.on('pageerror', lambda error: errors.append(str(error)))
    def console(message):
        if message.type == 'error':
            if expected_http_error and 'Failed to load resource' in message.text and '404' in message.text:
                expected_errors.append(message.text)
            else:
                errors.append(message.text)
    page.on('console', console)
    page.on('request', lambda request: external.append(request.url)
            if request.url.startswith(('http:', 'https:')) and not request.url.startswith('http://127.0.0.1:') else None)


def ready(page, url, expected_http_error=False):
    watch(page, expected_http_error)
    page.goto(url, wait_until='networkidle')
    page.wait_for_function('window.__sceneReady === true', timeout=60000)
    page.wait_for_timeout(350)


def reader_ready(page, shown=None):
    page.wait_for_selector('#reader[data-state="ready"]', timeout=30000)
    if shown is not None:
        page.wait_for_function('(expected) => JSON.stringify(JSON.parse(document.querySelector("#reader").dataset.pages)) === JSON.stringify(expected)', arg=shown)


def open_reader(page):
    page.locator('[data-book="1"]').click()
    page.locator('#read-book').click()


def jump(page, number):
    page.locator('#reader-jump').fill(str(number))
    page.locator('#reader-submit').click()
    reader_ready(page)


def reader_stats(page):
    return page.locator('#reader').evaluate('(panel) => Object.fromEntries(["textureCount", "textureBytes", "activeRenders", "pendingTasks", "peakBytes", "peakPages", "rendered"].map(key => [key, Number(panel.dataset[key])]))')


def released(page):
    page.wait_for_function('document.querySelector("#reader").dataset.state === "closed" && ["textureCount", "textureBytes", "activeRenders", "pendingTasks"].every(key => Number(document.querySelector("#reader").dataset[key]) === 0)')


server = ThreadingHTTPServer(('127.0.0.1', 0), partial(SimpleHTTPRequestHandler, directory=str(ROOT / 'dist')))
thread = Thread(target=server.serve_forever, daemon=True)
thread.start()
url = f'http://127.0.0.1:{server.server_port}/'
try:
    with sync_playwright() as driver:
        args = ['--use-angle=metal'] if platform.system() == 'Darwin' else ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
        browser = driver.chromium.launch(headless=True, args=args)
        try:
            context = browser.new_context(viewport={'width': 1440, 'height': 900}, device_scale_factor=1, reduced_motion='reduce')
            page = context.new_page()
            ready(page, url)
            check(page.locator('#error').is_hidden(), 'No startup error')
            check(not any('/books/' in request or 'pdf.worker' in request for request in requests), 'Library does not preload PDF content or worker')
            count = int(page.locator('#book-count').get_attribute('data-count'))
            check(count > 20000, 'More than 20,000 actual instanced books')
            check(page.locator('[data-book]').count() == 6, 'Six accessible catalogue controls')
            check(page.locator('html').get_attribute('data-motion') == 'paused', 'Reduced motion starts paused')
            intro = page.locator('.intro').bounding_box()
            collection = page.locator('.collection').bounding_box()
            check(intro['y'] + intro['height'] + 10 <= collection['y'], 'Desktop sidebar sections do not overlap')
            footer = page.locator('.bottom-bar').bounding_box()
            check(collection['y'] + collection['height'] <= footer['y'], 'Catalogue stays above view navigation')
            last_book = page.locator('[data-book="5"]').bounding_box()
            check(last_book['y'] + last_book['height'] <= collection['y'] + collection['height'] + 1, 'All six catalogue entries are visible on desktop')
            page.screenshot(path=str(OUT / 'overview.png'))
            for name in ('atrium', 'gallery', 'zenith', 'overview'):
                page.locator(f'#view-{name}').click()
                page.wait_for_timeout(250)
                check(page.locator('html').get_attribute('data-view') == name, f'{name} camera button changes the view')
                check(page.locator(f'#view-{name}').get_attribute('aria-pressed') == 'true', f'{name} view has a truthful active state')
                page.screenshot(path=str(OUT / f'{name}.png'))

            canvas = page.locator('#world')
            # Locator screenshots include overlapping HTML; normalize hover before image comparisons.
            page.mouse.move(8, 82)
            page.wait_for_timeout(250)
            first = canvas.screenshot()
            page.wait_for_timeout(700)
            check(first == canvas.screenshot(), 'Paused canvas remains pixel-identical')
            page.locator('#lighting').click()
            page.mouse.move(8, 82)
            page.wait_for_timeout(250)
            check(first != canvas.screenshot(), 'Lighting control visibly changes rendered receivers')
            check(page.locator('html').get_attribute('data-motion') == 'paused', 'Lighting preserves pause state')
            check(page.locator('html').get_attribute('data-view') == 'overview', 'Lighting preserves camera mode')
            page.screenshot(path=str(OUT / 'warm.png'))
            page.locator('#lighting').click()
            page.mouse.move(8, 82)
            page.wait_for_timeout(250)
            check(first == canvas.screenshot(), 'Night lighting restores the previous frame exactly')

            page.locator('#control').click()
            page.wait_for_timeout(350)
            moving = canvas.screenshot()
            page.wait_for_timeout(900)
            check(moving != canvas.screenshot(), 'Resume advances actual scene animation')
            page.locator('#control').click()
            page.wait_for_timeout(150)
            check(page.locator('html').get_attribute('data-motion') == 'paused', 'Pause stops animation again')

            for index in range(6):
                page.locator(f'[data-book="{index}"]').click()
                page.wait_for_timeout(180)
                check(page.locator('#book-detail').is_visible(), f'Catalogue item {index + 1} opens its detail')
                check(page.locator('html').get_attribute('data-selection') == f'A-{index + 1:03d}', f'Catalogue item {index + 1} selects its stable scene ID')
            page.locator('#next-book').click()
            check(page.locator('html').get_attribute('data-selection') == 'A-001', 'Next artifact wraps from six to one')
            page.wait_for_timeout(250)
            page.screenshot(path=str(OUT / 'artifact.png'))
            page.keyboard.press('Escape')
            check(page.locator('#book-detail').is_hidden(), 'Escape closes the non-modal detail')
            bounds = canvas.bounding_box()
            # The prior catalogue action focused this real book at the canvas center.
            canvas.click(position={'x': bounds['width'] / 2, 'y': bounds['height'] / 2})
            page.wait_for_timeout(200)
            check(page.locator('html').get_attribute('data-selection') == 'A-001', 'Raycasting a physical book opens the same catalogue record')
            page.locator('#view-gallery').click()
            page.wait_for_timeout(250)
            check(page.locator('#book-detail').is_hidden(), 'Changing view closes the artifact detail')
            check(page.locator('#view-name').inner_text() == '空中书廊', 'Closing a detail does not overwrite the new view caption')

            page.locator('#view-overview').click()
            page.wait_for_timeout(200)
            before_drag = canvas.screenshot()
            bounds = canvas.bounding_box()
            x, y = bounds['x'] + bounds['width'] * 0.55, bounds['height'] * 0.43
            page.mouse.move(x, y)
            page.mouse.down()
            page.mouse.move(x + 110, y + 35, steps=12)
            page.mouse.up()
            page.wait_for_timeout(1000)
            check(before_drag != canvas.screenshot(), 'Pointer dragging rotates the camera')
            check(page.locator('#book-detail').is_hidden(), 'Dragging does not accidentally select a book')
            before_zoom = canvas.screenshot()
            page.mouse.wheel(0, -300)
            page.wait_for_timeout(700)
            check(before_zoom != canvas.screenshot(), 'Wheel zoom changes framing')
            canvas.focus()
            page.keyboard.press('2')
            check(page.locator('html').get_attribute('data-view') == 'atrium', 'Keyboard view shortcut works')
            page.keyboard.press('Home')
            check(page.locator('html').get_attribute('data-view') == 'overview', 'Keyboard home restores overview')
            if page.evaluate('document.fullscreenEnabled'):
                page.locator('#fullscreen').click()
                page.wait_for_function('!!document.fullscreenElement')
                check(page.locator('#fullscreen').get_attribute('aria-label') == '退出全屏', 'Fullscreen opens with a matching accessible label')
                page.locator('#fullscreen').click()
                page.wait_for_function('!document.fullscreenElement')
            page.set_viewport_size({'width': 1280, 'height': 720})
            page.locator('#reset').click()
            page.wait_for_timeout(350)
            compact_collection = page.locator('.collection').bounding_box()
            compact_intro = page.locator('.intro').bounding_box()
            compact_last = page.locator('[data-book="5"]').bounding_box()
            check(compact_intro['y'] + compact_intro['height'] < compact_collection['y'], 'Compact desktop sidebar has no overlap')
            check(compact_last['y'] + compact_last['height'] <= compact_collection['y'] + compact_collection['height'] + 1, 'All six entries fit the compact desktop sidebar')
            page.screenshot(path=str(OUT / 'compact.png'))

            # Real Chinese/illustration PDF: static single/spread content flow and bounded rasters.
            page.set_viewport_size({'width': 1440, 'height': 900})
            page.locator('[data-book="0"]').click()
            check(page.locator('#document-note').inner_text() == '暂无可阅读内容' and page.locator('#read-book').is_hidden(), 'Unbound artifact has an honest no-content state')
            page.locator('[data-book="1"]').click()
            check('我喜欢看书' in page.locator('#document-note').inner_text(), 'Bound artifact names the actual independent PDF')
            page.locator('#read-book').click()
            reader_ready(page, [None, 1])
            check(page.locator('#reader-title').inner_text() == '我喜欢看书', 'Reader shows actual PDF title')
            check(page.locator('#reader').get_attribute('data-total') == '10', 'Page total comes from the actual ten-page PDF')
            check(page.locator('canvas').count() == 1, 'PDF raster canvas is off-DOM; display uses existing 3D canvas')
            check(page.locator('#reader-original').get_attribute('href').endswith('/books/zh-0087_read.pdf'), 'Original link uses the same local PDF file')
            check('dohliam' in page.locator('#reader-credit').inner_text() and 'Wiehan de Jager' in page.locator('#reader-credit').inner_text(), 'Reader preserves translation and illustration credits')
            check(page.locator('#reader-prev').is_disabled(), 'First spread cannot go backward')
            page.locator('#reader-next').click(); reader_ready(page, [2, 3])
            page.locator('#reader-next').press('ArrowRight'); reader_ready(page, [4, 5])
            page.locator('#reader-prev').click(); reader_ready(page, [2, 3])
            check(True, 'Buttons and reading-area arrow keys advance and reverse actual PDF spreads')
            jump(page, 10); reader_ready(page, [10, None])
            check(page.locator('#reader-next').is_disabled(), 'Even PDF ends with a blank right leaf and disabled next button')
            jump(page, 6); reader_ready(page, [6, 7])
            page.screenshot(path=str(OUT / 'pdf-spread.png'))
            for invalid in ('0', '11', '1.5', ''):
                page.locator('#reader-jump').fill(invalid); page.locator('#reader-submit').click()
                check(page.locator('#reader').get_attribute('data-page') == '6' and page.locator('#reader-jump').get_attribute('aria-invalid') == 'true', f'Invalid jump {invalid!r} leaves the actual page unchanged')
            page.locator('#reader-jump').fill('6'); page.locator('#reader-jump').press('ArrowRight')
            check(page.locator('#reader').get_attribute('data-page') == '6', 'Arrow keys in a form field do not turn the book')
            page.locator('#reader-layout').select_option('single'); reader_ready(page, [6])
            check(page.locator('#reader').get_attribute('data-page') == '6', 'Changing layout preserves the exact page anchor')
            before_width = json.loads(page.locator('#reader').get_attribute('data-resolutions'))[0][0]
            page.screenshot(path=str(OUT / 'pdf-single.png'))
            page.locator('#reader-zoom').select_option('2'); reader_ready(page, [6])
            after_width = json.loads(page.locator('#reader').get_attribute('data-resolutions'))[0][0]
            check(after_width > before_width, 'Zoom requests a sharper raster rather than only magnifying old pixels')
            page.screenshot(path=str(OUT / 'pdf-zoom.png'))
            before_pan = canvas.screenshot()
            page.locator('#reader-pan-x').fill('70'); page.locator('#reader-pan-y').fill('-70')
            page.wait_for_timeout(150)
            check(before_pan != canvas.screenshot(), 'Zoom position controls expose content outside the cropped view')
            page.locator('#reader-zoom').select_option('1'); reader_ready(page, [6])
            page.locator('#reader-close').focus()
            page.wait_for_function('Number(document.querySelector("#reader").dataset.pendingTasks) === 0')
            still = canvas.screenshot(); page.wait_for_timeout(350)
            check(still == canvas.screenshot(), 'Static reading stops drawing once neighbouring pages are ready')
            pdf_observations['real'] = reader_stats(page)
            check(reader_stats(page)['peakPages'] <= 6 and reader_stats(page)['peakBytes'] <= 48 * 1024 * 1024, 'Zoom replacements plus prefetched pages obey both cache limits')
            page.keyboard.press('Escape'); released(page)
            check(page.locator('#reader').is_hidden(), 'Closing disposes all reader textures and pending tasks')
            check(page.locator('#read-book').evaluate('(button) => button === document.activeElement'), 'Closing returns focus to the explicit trigger')
            check(page.locator('html').get_attribute('data-motion') == 'paused', 'Reading preserves the environment pause preference')
            context.close()

            mobile = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=1, is_mobile=True, has_touch=True, reduced_motion='reduce')
            phone = mobile.new_page()
            ready(phone, url)
            check(phone.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'Mobile has no horizontal overflow')
            phone.screenshot(path=str(OUT / 'mobile.png'))
            phone.locator('[data-book="0"]').tap()
            phone.wait_for_timeout(250)
            check(phone.locator('#book-detail').is_visible(), 'Touch opens mobile artifact detail')
            check(phone.locator('.intro').is_hidden(), 'Mobile intro does not obscure a selected book')
            box = phone.locator('#book-detail').bounding_box()
            check(box['x'] >= 0 and box['x'] + box['width'] <= 390 and box['y'] >= 0 and box['y'] + box['height'] < 844, 'Mobile detail fits within the viewport')
            phone.screenshot(path=str(OUT / 'mobile-artifact.png'))
            phone.locator('#close-detail').tap()
            phone.locator('#view-atrium').tap()
            check(phone.locator('html').get_attribute('data-view') == 'atrium', 'Touch navigation remains usable after closing detail')
            open_reader(phone); reader_ready(phone, [1])
            check(phone.locator('#reader').get_attribute('data-layout') == 'single', 'Narrow viewport automatically uses one PDF page')
            jump(phone, 6); reader_ready(phone, [6]); phone.screenshot(path=str(OUT / 'pdf-mobile.png'))
            phone.set_viewport_size({'width': 1000, 'height': 700}); reader_ready(phone, [6, 7])
            check(phone.locator('#reader').get_attribute('data-page') == '6', 'Automatic responsive spread preserves the selected page')
            phone.locator('#reader-close').click(); released(phone)
            mobile.close()

            # Test-only PDFs never enter public/ or the production catalogue.
            fixtures = ROOT / 'tests' / 'fixtures'
            for name, total_pages in [('single', 1), ('odd', 5), ('even', 6), ('rotated', 4), ('long', 121)]:
                fixture_context = browser.new_context(viewport={'width': 1200, 'height': 800}, reduced_motion='reduce')
                fixture = fixture_context.new_page()
                fixture.route('**/books/zh-0087_read.pdf', lambda route: route.fulfill(path=str(fixtures / f'{name}.pdf'), content_type='application/pdf'))
                ready(fixture, url); open_reader(fixture); reader_ready(fixture, [None, 1])
                check(int(fixture.locator('#reader').get_attribute('data-total')) == total_pages, f'{name}: total is read from fixture bytes')
                if name == 'long':
                    check(reader_stats(fixture)['rendered'] <= 3, 'Long PDF is not rasterized in full on open')
                    samples = []
                    for number in range(2, 122, 2):
                        jump(fixture, number)
                        reader_ready(fixture, [number, number + 1])
                        samples.append(reader_stats(fixture))
                    check(all(s['peakPages'] <= 6 and s['peakBytes'] <= 48 * 1024 * 1024 and s['activeRenders'] <= 1 for s in samples), 'Traversing all 121 pages keeps a six-slot/48 MiB cache and one active raster')
                    pdf_observations['long'] = reader_stats(fixture)
                elif name == 'rotated':
                    jump(fixture, 2); reader_ready(fixture, [2, 3])
                    aspects = json.loads(fixture.locator('#reader').get_attribute('data-page-aspects'))
                    check(aspects[0] > 1 and aspects[1] < 1, '90-degree PDF rotation produces landscape dimensions without stretching the portrait neighbour')
                    fixture.screenshot(path=str(OUT / 'pdf-rotated.png'))
                else:
                    for number in range(2, total_pages + 1, 2):
                        fixture.locator('#reader-next').click(); reader_ready(fixture, [number, number + 1 if number + 1 <= total_pages else None])
                    check(fixture.locator('#reader-next').is_disabled(), f'{name}: no duplicate end spread')
                    fixture.locator('#reader-layout').select_option('single'); reader_ready(fixture)
                    jump(fixture, 1); reader_ready(fixture, [1])
                    for number in range(2, total_pages + 1):
                        fixture.locator('#reader-next').click(); reader_ready(fixture, [number])
                    check(fixture.locator('#reader-next').is_disabled(), f'{name}: single-page traversal includes every page exactly once')
                fixture.locator('#reader-close').click(); released(fixture)
                check(True, f'{name}: closing releases texture slots, pixels, queue and active raster')
                fixture_context.close()

            for name, message in [('missing', '不存在'), ('damaged', '损坏'), ('password', '密码'), ('oversized', '尺寸')]:
                error_context = browser.new_context(viewport={'width': 1200, 'height': 800}, reduced_motion='reduce')
                fault = error_context.new_page()
                def fail(route):
                    if name == 'missing':
                        route.fulfill(status=404, body='Intentional missing PDF fixture')
                    else:
                        route.fulfill(path=str(fixtures / f'{name}.pdf'), content_type='application/pdf')
                fault.route('**/books/zh-0087_read.pdf', fail)
                ready(fault, url, expected_http_error=(name == 'missing')); open_reader(fault)
                fault.wait_for_selector('#reader[data-state="error"]')
                check(message in fault.locator('#reader-status').inner_text(), f'{name}: explicit PDF failure feedback')
                check(fault.locator('#reader-close').is_enabled() and fault.locator('#reader-original').is_visible(), f'{name}: error leaves close and original entry available')
                fault.unroute('**/books/zh-0087_read.pdf', fail)
                fault.locator('#reader-retry').click(); reader_ready(fault, [None, 1])
                check(fault.locator('#reader').get_attribute('data-total') == '10', f'{name}: retry recovers with the actual original PDF')
                fault.evaluate('document.querySelector("#reader-next").click(); document.querySelector("#reader-close").click()')
                released(fault)
                check(True, f'{name}: closing during a requested page cancels cleanly')
                error_context.close()

            # Keep an old load pending, close, then open a different response. Late bytes must not win.
            race_context = browser.new_context(viewport={'width': 1200, 'height': 800}, reduced_motion='reduce')
            race = race_context.new_page(); delayed = []
            def delay(route):
                delayed.append(route)
            race.route('**/books/zh-0087_read.pdf', delay)
            ready(race, url); open_reader(race)
            race.wait_for_function('document.querySelector("#reader").dataset.state === "loading"')
            race.wait_for_timeout(100)
            race.locator('#reader-close').click()
            for route in delayed:
                route.fulfill(path=str(fixtures / 'long.pdf'), content_type='application/pdf')
            race.unroute('**/books/zh-0087_read.pdf', delay)
            race.route('**/books/zh-0087_read.pdf', lambda route: route.fulfill(path=str(fixtures / 'single.pdf'), content_type='application/pdf'))
            open_reader(race); reader_ready(race, [None, 1]); race.wait_for_timeout(250)
            check(race.locator('#reader').get_attribute('data-total') == '1', 'Late old document cannot overwrite the replacement session')
            race.locator('#reader-close').click(); released(race); race_context.close()
            check(not external, 'No remote runtime fonts, textures, models, or API requests')
            check(not errors, 'No browser or WebGL console errors')
            result = {'status': 'passed', 'checks': len(passed), 'books': count, 'browser': browser.version,
                      'platform': platform.system(), 'passed': passed, 'errors': errors, 'external_requests': external,
                      'expected_errors': expected_errors, 'pdf_observations': pdf_observations}
            (OUT / 'results.json').write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
            print(json.dumps({k: v for k, v in result.items() if k != 'passed'}, ensure_ascii=False))
        finally:
            browser.close()
finally:
    server.shutdown()
    server.server_close()
    thread.join(timeout=5)
