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
passed, errors, external, requests = [], [], [], []


def check(condition, description):
    assert condition, description
    passed.append(description)


def watch(page):
    page.on('request', lambda request: requests.append(request.url))
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.on('console', lambda message: errors.append(message.text) if message.type == 'error' else None)
    page.on('request', lambda request: external.append(request.url)
            if request.url.startswith(('http:', 'https:')) and not request.url.startswith('http://127.0.0.1:') else None)


def ready(page, url):
    watch(page)
    page.goto(url, wait_until='networkidle')
    page.wait_for_function('window.__sceneReady === true', timeout=60000)
    page.wait_for_timeout(350)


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

            # Stage 1: real Chinese/illustration PDF -> hidden raster -> shared WebGL canvas.
            page.set_viewport_size({'width': 1440, 'height': 900})
            page.locator('[data-book="0"]').click()
            check(page.locator('#document-note').inner_text() == '暂无可阅读内容' and page.locator('#read-book').is_hidden(), 'Unbound artifact has an honest no-content state')
            page.locator('[data-book="1"]').click()
            check('我喜欢看书' in page.locator('#document-note').inner_text(), 'Bound artifact names the actual independent PDF')
            page.locator('#read-book').click()
            page.wait_for_selector('#reader[data-state="ready"]', timeout=60000)
            check(page.locator('#reader-title').inner_text() == '我喜欢看书', 'Reader shows actual PDF title')
            check(page.locator('#reader').get_attribute('data-total') == '10' and page.locator('#reader').get_attribute('data-page') == '6', 'Real PDF reports ten pages and renders specified Chinese page six')
            check(page.locator('canvas').count() == 1, 'PDF raster canvas is off-DOM; display uses existing 3D canvas')
            check(page.locator('#reader-original').get_attribute('href').endswith('/books/zh-0087_read.pdf'), 'Original link uses the same local PDF file')
            check('dohliam' in page.locator('#reader-credit').inner_text() and 'Wiehan de Jager' in page.locator('#reader-credit').inner_text(), 'Reader preserves translation and illustration credits')
            initial_bytes = int(page.locator('#reader').get_attribute('data-texture-bytes'))
            check(0 < initial_bytes < 48 * 1024 * 1024 and page.locator('#reader').get_attribute('data-texture-count') == '1', 'Preview owns only one bounded page texture')
            page.screenshot(path=str(OUT / 'pdf-proof.png'))
            page.locator('#reader-zoom').click()
            page.wait_for_function("document.querySelector('#reader').dataset.state === 'ready' && Number(document.querySelector('#reader').dataset.textureBytes) > " + str(initial_bytes))
            check(int(page.locator('#reader').get_attribute('data-texture-bytes')) > initial_bytes, 'Zoom rasterizes a higher-resolution page rather than stretching old pixels')
            page.screenshot(path=str(OUT / 'pdf-proof-zoom.png'))
            page.keyboard.press('Escape')
            check(page.locator('#reader').is_hidden() and page.locator('#reader').get_attribute('data-texture-count') == '0', 'Closing preview disposes its texture and hides controls')
            check(page.locator('#read-book').evaluate('(button) => button === document.activeElement'), 'Closing preview returns focus to its trigger')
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
            mobile.close()
            check(not external, 'No remote runtime fonts, textures, models, or API requests')
            check(not errors, 'No browser or WebGL console errors')
            result = {'status': 'passed', 'checks': len(passed), 'books': count, 'browser': browser.version,
                      'platform': platform.system(), 'passed': passed, 'errors': errors, 'external_requests': external}
            (OUT / 'results.json').write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
            print(json.dumps({k: v for k, v in result.items() if k != 'passed'}, ensure_ascii=False))
        finally:
            browser.close()
finally:
    server.shutdown()
    server.server_close()
    thread.join(timeout=5)
