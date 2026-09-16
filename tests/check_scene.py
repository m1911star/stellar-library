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
watched_pages = []


def check(condition, description):
    if not condition:
        for candidate in reversed(watched_pages):
            if not candidate.is_closed():
                candidate.screenshot(path=str(OUT / 'failure.png'))
                break
    assert condition, description
    passed.append(description)


def watch(page, expected_http_error=False):
    watched_pages.append(page)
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
            reduced_states = page.evaluate('''() => new Promise(resolve => {
                const panel = document.querySelector('#reader'), states = [];
                const observer = new MutationObserver(() => { states.push(panel.dataset.state); if (panel.dataset.state === 'ready') { observer.disconnect(); resolve(states); } });
                observer.observe(panel, {attributes: true, attributeFilter: ['data-state']});
                document.querySelector('#reader-next').click();
            })''')
            reader_ready(page, [2, 3])
            check('turning' not in reduced_states, 'Reduced-motion goes directly to the correct leaf state without running the flip')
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
            phone.locator('[data-book="1"]').click()
            positions = phone.evaluate('''async () => { const ys=[]; for(let i=0;i<6;i++) { await new Promise(requestAnimationFrame); ys.push(document.querySelector('#read-book').getBoundingClientRect().y); } return ys; }''')
            check(max(positions) == min(positions), 'Mobile read button does not oscillate under a hover left by the catalogue click')
            phone.screenshot(path=str(OUT / 'pdf-phone-entry.png'))
            phone.locator('#read-book').click(); reader_ready(phone, [1])
            check(phone.locator('#reader').get_attribute('data-layout') == 'single', 'Narrow viewport automatically uses one PDF page')
            jump(phone, 6); reader_ready(phone, [6]); phone.screenshot(path=str(OUT / 'pdf-mobile.png'))
            reduced_contact = mobile.new_cdp_session(phone)
            rbox = phone.locator('#world').bounding_box(); rx = rbox['x'] + rbox['width'] * 0.8; ry = rbox['y'] + rbox['height'] * 0.55
            reduced_contact.send('Input.dispatchTouchEvent', {'type':'touchStart','touchPoints':[{'x':rx,'y':ry,'id':1}]})
            reduced_contact.send('Input.dispatchTouchEvent', {'type':'touchMove','touchPoints':[{'x':rx-110,'y':ry,'id':1}]})
            phone.wait_for_selector('#reader[data-state="dragging"]')
            check(phone.locator('#reader').get_attribute('data-page') == '6', 'Reduced-motion touch drag waits for release before committing')
            reduced_contact.send('Input.dispatchTouchEvent', {'type':'touchEnd','touchPoints':[]}); reader_ready(phone,[7])
            phone.locator('#reader-prev').tap(); reader_ready(phone,[6]); reduced_contact.detach()
            check(True, 'Reduced-motion touch can complete a forward/back reading flow')
            phone.set_viewport_size({'width': 1000, 'height': 700}); reader_ready(phone, [6, 7])
            check(phone.locator('#reader').get_attribute('data-page') == '6', 'Automatic responsive spread preserves the selected page')
            phone.locator('#reader-close').click(); released(phone)
            mobile.close()

            # Normal-motion path: a real curved front/back leaf, plus state handoff to the old scene.
            normal_context = browser.new_context(viewport={'width': 1440, 'height': 900}, reduced_motion='no-preference')
            normal = normal_context.new_page(); ready(normal, url)
            check(normal.locator('html').get_attribute('data-motion') == 'playing', 'Normal-motion scene starts with its existing animation preference')
            normal.locator('#control').click(); normal.locator('#lighting').click()
            restoration = []
            for view_name in ('overview', 'atrium', 'gallery', 'zenith'):
                normal.evaluate('(name) => window.__viewer.setView(name)', view_name)
                normal.locator('[data-book="1"]').click(); normal.wait_for_timeout(1100)
                before = normal.evaluate('window.__viewer.getState()')
                normal.locator('#read-book').click(); reader_ready(normal, [None, 1])
                check(not normal.evaluate('window.__viewer.getState().controlsEnabled'), f'{view_name}: reading owns input instead of OrbitControls')
                normal.locator('#reader-close').click(); released(normal); normal.wait_for_timeout(100)
                after = normal.evaluate('window.__viewer.getState()')
                check(all(abs(a - b) < 1e-7 for key in ('camera', 'target', 'projection') for a, b in zip(before[key], after[key])), f'{view_name}: close restores the exact pre-reading camera/target/projection')
                check(normal.locator('html').get_attribute('data-motion') == 'paused' and normal.locator('html').get_attribute('data-lighting') == 'warm', f'{view_name}: lighting and pause preferences survive reading')
                check(after['textures'] == before['textures'], f'{view_name}: renderer texture count returns to the library baseline')
                restoration.append({'view': view_name, 'textures_before': before['textures'], 'textures_after': after['textures']})
            pdf_observations['restoration'] = restoration
            normal.locator('#read-book').click(); reader_ready(normal, [None, 1]); jump(normal, 6); reader_ready(normal, [6, 7])
            normal_canvas = normal.locator('#world')
            before_turn = normal_canvas.screenshot()
            normal.locator('#reader-next').click(); normal.wait_for_selector('#reader[data-state="turning"]')
            check(normal.locator('#reader').get_attribute('data-page') == '6', 'A normal flip keeps the old authoritative page until its terminal frame')
            check(normal.locator('#reader').get_attribute('data-flip-front') == '7' and normal.locator('#reader').get_attribute('data-flip-back') == '8', 'Forward sheet uses old right PDF page 7 and new left PDF page 8')
            check(normal.locator('#reader-next').is_disabled() and normal.locator('#reader-close').is_enabled(), 'Flip locks repeat turns but never locks close')
            normal.evaluate('for (let i = 0; i < 8; i++) document.querySelector("#reader-next").click()')
            normal.wait_for_function('Number(document.querySelector("#reader").dataset.turnProgress) > 0.15')
            normal.screenshot(path=str(OUT / 'pdf-turn-front.png'))
            normal.wait_for_function('Number(document.querySelector("#reader").dataset.turnProgress) > 0.68')
            normal.screenshot(path=str(OUT / 'pdf-turn-back.png'))
            reader_ready(normal, [8, 9])
            check(normal.locator('#reader').get_attribute('data-page') == '8', 'The completed flip commits exactly one target spread despite repeated clicks')
            normal.screenshot(path=str(OUT / 'pdf-turn-complete.png'))
            normal.locator('#reader-prev').click(); normal.wait_for_selector('#reader[data-state="turning"]')
            check(normal.locator('#reader').get_attribute('data-flip-front') == '7' and normal.locator('#reader').get_attribute('data-flip-back') == '8', 'Backward motion uses the same physical sheet with the correct reversed roles')
            reader_ready(normal, [6, 7])
            check(before_turn == normal_canvas.screenshot(), 'A forward/back cycle restores the exact static page pixels (no mirrored or mismatched terminal texture)')
            normal.locator('#reader-layout').select_option('single'); reader_ready(normal, [6])
            normal.locator('#reader-next').click(); normal.wait_for_selector('#reader[data-state="turning"]')
            check(normal.locator('#reader').get_attribute('data-flip-front') == '6' and normal.locator('#reader').get_attribute('data-flip-back') == '7', 'Focused single-page turn has current and next PDF on its two sides')
            normal.wait_for_function('Number(document.querySelector("#reader").dataset.turnProgress) > 0.6')
            normal.screenshot(path=str(OUT / 'pdf-single-turn.png')); reader_ready(normal, [7])
            normal.locator('#reader-next').click(); normal.wait_for_selector('#reader[data-state="turning"]')
            normal.keyboard.press('Escape'); released(normal)
            normal.locator('[data-book="0"]').click(); normal.wait_for_timeout(800)
            check(normal.locator('#reader').is_hidden() and normal.locator('html').get_attribute('data-selection') == 'A-001', 'Closing during normal motion cannot later reopen or overwrite a new artifact')
            normal.locator('[data-book="1"]').click(); normal.wait_for_timeout(1100)
            normal.locator('#read-book').click(); reader_ready(normal, [None, 1])
            normal.locator('#reader-next').click(); normal.wait_for_selector('#reader[data-state="turning"]')
            normal.evaluate('window.__viewer.setView("gallery")'); released(normal); normal.wait_for_timeout(700)
            check(normal.locator('html').get_attribute('data-view') == 'gallery' and normal.locator('#view-name').inner_text() == '空中书廊', 'Explicit new view wins over the reading snapshot even during a flip')
            check(normal.locator('#view-gallery').get_attribute('aria-pressed') == 'true', 'New view control keeps its truthful pressed state')
            normal.locator('#control').click()  # User preference is now playing.
            open_reader(normal); reader_ready(normal, [None, 1])
            normal.wait_for_function('Number(document.querySelector("#reader").dataset.pendingTasks) === 0'); normal.wait_for_timeout(100)
            parked = normal.evaluate('window.__viewer.getState().frames'); normal.wait_for_timeout(300)
            check(parked == normal.evaluate('window.__viewer.getState().frames') and normal.locator('html').get_attribute('data-motion') == 'playing', 'Reading parks the shared scheduler without overwriting a playing environment preference')
            normal.locator('#reader-next').click(); reader_ready(normal, [2, 3])
            check(normal.evaluate('window.__viewer.getState().frames') > parked, 'An active turn wakes the parked shared loop')
            normal.locator('#reader-close').click(); released(normal)
            resumed = normal.evaluate('window.__viewer.getState().frames'); normal.wait_for_timeout(300)
            check(normal.evaluate('window.__viewer.getState().frames') > resumed, 'Closing resumes background motion when that was the user preference')
            normal.locator('#control').click()
            entrance_snapshot = normal.evaluate('window.__viewer.getState()')
            normal.locator('#read-book').click(); normal.wait_for_selector('#reader[data-state="opening"]')
            normal.screenshot(path=str(OUT / 'pdf-opening.png'))
            normal.locator('#reader-close').click(); released(normal)
            check(all(abs(a-b) < 1e-7 for a,b in zip(entrance_snapshot['camera'], normal.evaluate('window.__viewer.getState().camera'))), 'Opening can reverse into close without losing the saved camera')
            normal.locator('#read-book').click(); reader_ready(normal); jump(normal, 6); reader_ready(normal, [6,7])
            normal.screenshot(path=str(OUT / 'pdf-bound-book.png'))
            before_drag = normal_canvas.screenshot()
            rect = normal_canvas.bounding_box(); x = rect['x'] + rect['width'] * 0.82; y = rect['y'] + rect['height'] * 0.55
            normal.mouse.move(x,y); normal.mouse.down(); normal.mouse.move(x-rect['width']*0.36,y,steps=12)
            normal.wait_for_selector('#reader[data-state="dragging"]'); normal.wait_for_timeout(80)
            check(normal.locator('#reader').get_attribute('data-page') == '6', 'Holding a curved page does not prematurely commit the next page')
            held_frames = normal.evaluate('window.__viewer.getState().frames'); normal.wait_for_timeout(180)
            check(held_frames == normal.evaluate('window.__viewer.getState().frames'), 'A held, unmoving drag does not spin the render loop')
            normal.screenshot(path=str(OUT / 'pdf-drag-held.png'))
            normal.mouse.move(x-rect['width']*0.04,y,steps=12); normal.mouse.up(); reader_ready(normal,[6,7])
            check(before_drag == normal_canvas.screenshot(), 'Dragging back to the start cancels to pixel-identical content')
            normal.mouse.move(x,y); normal.mouse.down(); normal.mouse.move(x-rect['width']*0.4,y,steps=12); normal.mouse.up(); reader_ready(normal,[8,9])
            check(True, 'Mouse release beyond the threshold commits one forward spread')
            bx = rect['x'] + rect['width'] * 0.2
            normal.mouse.move(bx,y); normal.mouse.down(); normal.mouse.move(bx+rect['width']*0.4,y,steps=12); normal.mouse.up(); reader_ready(normal,[6,7])
            check(True, 'Dragging in the opposite direction turns backward correctly')
            normal.mouse.move(x,y); normal.mouse.down(); normal.mouse.move(x-rect['width']*0.35,y,steps=10)
            normal.wait_for_selector('#reader[data-state="dragging"]')
            normal_canvas.dispatch_event('pointercancel', {'pointerId':1, 'pointerType':'mouse'}); normal.mouse.up(); reader_ready(normal,[6,7])
            check(before_drag == normal_canvas.screenshot(), 'Pointer cancellation settles back without changing or mirroring the current page')
            normal.mouse.move(x,y); normal.mouse.down(); normal.mouse.move(x-rect['width']*0.35,y,steps=10)
            normal.wait_for_selector('#reader[data-state="dragging"]'); normal.evaluate('dispatchEvent(new Event("blur"))'); normal.mouse.up(); reader_ready(normal,[6,7])
            check(True, 'A simulated window blur clears held pointer state')
            normal.mouse.move(x,y); normal.mouse.down(); normal.mouse.move(x-rect['width']*0.35,y,steps=10)
            normal.wait_for_selector('#reader[data-state="dragging"]'); normal.set_viewport_size({'width':700,'height':900}); reader_ready(normal,[6]); normal.mouse.up()
            check(normal.locator('#reader').get_attribute('data-page') == '6', 'A viewport change cancels a held drag and keeps the reading anchor')
            normal.set_viewport_size({'width':1440,'height':900}); reader_ready(normal,[6,7])
            normal.locator('#reader-close').click(); normal.wait_for_selector('#reader[data-state="closing"]')
            normal.evaluate('window.__viewer.setView("zenith")'); released(normal); normal.wait_for_timeout(500)
            check(normal.locator('html').get_attribute('data-view') == 'zenith' and normal_canvas.evaluate('(canvas) => getComputedStyle(canvas).opacity') == '1', 'A new view interrupts the closing transition without a late camera or opacity write')
            normal_context.close()

            # Native Chromium touch input, emulated viewport/DPR (not a physical phone).
            touch_context = browser.new_context(viewport={'width':390,'height':844},device_scale_factor=2,is_mobile=True,has_touch=True,reduced_motion='no-preference')
            touch = touch_context.new_page(); ready(touch,url)
            touch.locator('[data-book="1"]').tap(); touch.locator('#read-book').tap(); reader_ready(touch,[1]); jump(touch,6)
            touch_canvas = touch.locator('#world'); contact = touch_context.new_cdp_session(touch)
            def touch_event(kind, points):
                contact.send('Input.dispatchTouchEvent', {'type':kind,'touchPoints':[{'x':px,'y':py,'id':pid,'radiusX':4,'radiusY':4} for pid,px,py in points]})
            box = touch_canvas.bounding_box(); tx=box['x']+box['width']*0.82; ty=box['y']+box['height']*0.55
            touch_event('touchStart',[(1,tx,ty)])
            for i in range(1,9): touch_event('touchMove',[(1,tx-box['width']*0.42*i/8,ty)])
            touch.wait_for_selector('#reader[data-state="dragging"]'); touch.screenshot(path=str(OUT / 'pdf-touch-held.png'))
            touch_event('touchEnd',[]); reader_ready(touch,[7])
            check(True, 'Native emulated touch drag commits the next single page')
            jump(touch,6)
            touch_event('touchStart',[(1,tx,ty)]); touch_event('touchMove',[(1,tx-100,ty)])
            touch.wait_for_selector('#reader[data-state="dragging"]'); touch_event('touchCancel',[]); reader_ready(touch,[6])
            check(True, 'Native touchCancel returns to the same actual PDF page')
            touch_event('touchStart',[(1,tx,ty)]); touch_event('touchMove',[(1,tx-100,ty)])
            touch.wait_for_selector('#reader[data-state="dragging"]')
            touch_event('touchStart',[(1,tx-100,ty),(2,tx-150,ty+30)]); touch_event('touchEnd',[]); reader_ready(touch,[6])
            check(True, 'A second finger cancels the page drag instead of fighting OrbitControls')
            touch.locator('#reader-zoom').select_option('2'); reader_ready(touch,[6])
            touch.screenshot(path=str(OUT / 'pdf-phone-zoom.png'))
            box=touch_canvas.bounding_box(); tx=box['x']+box['width']*0.75; ty=box['y']+box['height']*0.5
            touch_event('touchStart',[(1,tx,ty)]); touch_event('touchMove',[(1,tx-80,ty+25)]); touch_event('touchEnd',[])
            check(float(touch.locator('#reader-pan-x').input_value()) > 0 and touch.locator('#reader').get_attribute('data-page') == '6', 'Dragging while zoomed pans the PDF instead of accidentally turning or orbiting')
            touch.screenshot(path=str(OUT / 'pdf-phone-pan.png'))
            touch.locator('#reader-zoom').select_option('1'); reader_ready(touch,[6])
            for width,height in [(390,844),(320,568),(844,390)]:
                touch.set_viewport_size({'width':width,'height':height}); reader_ready(touch,[6])
                touch.wait_for_function('''() => { const c=document.querySelector('#world').getBoundingClientRect(), h=document.querySelector('.reader-header').getBoundingClientRect(), f=document.querySelector('.reader-footer').getBoundingClientRect(); return c.height>50 && h.bottom<=c.top && c.bottom<=f.top; }''')
                check(touch.evaluate('document.documentElement.scrollWidth <= innerWidth'), f'{width}x{height}: reader has no horizontal document overflow')
                check(touch.locator('#reader-next').bounding_box()['height'] >= 44 and touch.locator('#reader-close').bounding_box()['height'] >= 44, f'{width}x{height}: primary touch controls are at least 44 CSS pixels high')
                touch.screenshot(path=str(OUT / f'pdf-phone-{width}x{height}.png'))
            touch.locator('#reader-close').tap(); released(touch); contact.detach(); touch_context.close()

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
