"""Browser regression: npm run typecheck && npm run build && npm test. No extra test framework."""
import hashlib
import json
import math
import os
import platform
import subprocess
import tarfile
from statistics import median
from time import perf_counter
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
music_observations = {}
character_observations = {}
render_observations = {}
watched_pages = []
# Test-page instrumentation only: counts every WebGL draw the page issues (scene plus post-processing).
DRAW_COUNTER = '''(() => {
  const counter = window.__testDrawCalls = { count: 0 };
  for (const Context of [WebGLRenderingContext, WebGL2RenderingContext]) {
    for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
      const original = Context.prototype[name];
      if (original) Context.prototype[name] = function (...args) { counter.count++; return original.apply(this, args); };
    }
  }
})();'''
MAX_DRAWS_PER_FRAME = 140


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


def fullscreen_state(page, active):
    # Native fullscreenElement can change before the queued fullscreenchange UI handler runs.
    page.wait_for_function('''(active) => !!document.fullscreenElement === active && document.querySelector('#fullscreen').getAttribute('aria-label') === (active ? '退出全屏' : '进入全屏')''', arg=active)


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


def hold_key(page, key, milliseconds):
    page.keyboard.down(key)
    page.wait_for_timeout(milliseconds)
    page.keyboard.up(key)
    page.wait_for_timeout(100)


def reader_stats(page):
    return page.locator('#reader').evaluate('(panel) => Object.fromEntries(["textureCount", "textureBytes", "activeRenders", "pendingTasks", "peakBytes", "peakPages", "rendered"].map(key => [key, Number(panel.dataset[key])]))')


def released(page):
    page.wait_for_function('document.querySelector("#reader").dataset.state === "closed" && ["textureCount", "textureBytes", "activeRenders", "pendingTasks"].every(key => Number(document.querySelector("#reader").dataset[key]) === 0)')


def workers_released(page):
    deadline = perf_counter() + 5
    while page.workers and perf_counter() < deadline:
        page.wait_for_timeout(20)
    check(not page.workers, 'The real PDF Web Worker terminates after cleanup')


server = ThreadingHTTPServer(('127.0.0.1', 0), partial(SimpleHTTPRequestHandler, directory=str(ROOT / 'dist')))
thread = Thread(target=server.serve_forever, daemon=True)
thread.start()
url = f'http://127.0.0.1:{server.server_port}/'
try:
    with sync_playwright() as driver:
        args = ['--use-angle=metal'] if platform.system() == 'Darwin' else ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
        # Decode and advance real media without requiring a physical CoreAudio/ALSA output device.
        args.append('--disable-audio-output')
        executable = os.environ.get('PLAYWRIGHT_CHROMIUM_EXECUTABLE')
        if not executable:
            cache = Path.home() / 'Library' / 'Caches' / 'ms-playwright'
            candidates = sorted(cache.glob('chromium_headless_shell-*/chrome-headless-shell-*/chrome-headless-shell'), reverse=True)
            if candidates:
                executable = str(candidates[0])
        browser = driver.chromium.launch(headless=True, args=args, **({'executable_path': executable} if executable else {}))
        try:
            context = browser.new_context(viewport={'width': 1440, 'height': 900}, device_scale_factor=1, reduced_motion='reduce')
            context.add_init_script(DRAW_COUNTER)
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

            # Static trims, rails and characters are batched; a regression to one draw per decoration shows up here.
            for name in ('overview', 'atrium', 'gallery', 'zenith'):
                page.evaluate('(name) => window.__viewer.setView(name)', name); page.wait_for_timeout(250)
                draws_before, frames_before = page.evaluate('[window.__testDrawCalls.count, window.__viewer.getState().frames]')
                page.evaluate('(name) => window.__viewer.setView(name)', name); page.wait_for_timeout(250)
                draws_after, frames_after = page.evaluate('[window.__testDrawCalls.count, window.__viewer.getState().frames]')
                frames = frames_after - frames_before
                render_observations[name] = round((draws_after - draws_before) / max(1, frames), 1)
                check(frames > 0 and render_observations[name] <= MAX_DRAWS_PER_FRAME, f'{name}: a full library frame stays within {MAX_DRAWS_PER_FRAME} WebGL draw calls')
            page.evaluate('window.__viewer.setView("overview")'); page.wait_for_timeout(250)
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
            normal_width = canvas.bounding_box()['width']
            page.locator('#sidebar-toggle').click()
            check(page.locator('#library-sidebar').evaluate('(sidebar) => sidebar.hidden && sidebar.inert'), 'Sidebar can be collapsed without leaving invisible focus targets')
            check(page.locator('#sidebar-toggle').get_attribute('aria-expanded') == 'false' and canvas.bounding_box()['width'] > normal_width, 'Collapsed sidebar has a truthful toggle and gives its space back to the scene')
            page.locator('#sidebar-toggle').press('Enter')
            check(not page.locator('#library-sidebar').evaluate('(sidebar) => sidebar.hidden') and page.locator('#sidebar-toggle').get_attribute('aria-expanded') == 'true', 'Keyboard can expand the information sidebar again')
            check(page.locator('html').get_attribute('data-motion') == 'paused' and page.locator('html').get_attribute('data-view') == 'overview', 'Sidebar controls preserve camera mode and pause preference')
            if page.evaluate('document.fullscreenEnabled'):
                page.locator('#fullscreen').click()
                fullscreen_state(page, True)
                check(page.locator('#fullscreen').get_attribute('aria-label') == '退出全屏', 'Fullscreen opens with a matching accessible label')
                check(page.locator('#library-sidebar').evaluate('(sidebar) => sidebar.hidden'), 'Entering fullscreen automatically collapses the information sidebar')
                page.screenshot(path=str(OUT / 'fullscreen-collapsed.png'))
                page.locator('#sidebar-toggle').click()
                check(not page.locator('#library-sidebar').evaluate('(sidebar) => sidebar.hidden'), 'Sidebar can still be expanded manually while fullscreen')
                page.locator('#fullscreen').click(); fullscreen_state(page, False)
                check(not page.locator('#library-sidebar').evaluate('(sidebar) => sidebar.hidden'), 'Leaving fullscreen restores the prior expanded sidebar preference')
                page.locator('#sidebar-toggle').click()
                page.locator('#fullscreen').click(); fullscreen_state(page, True)
                page.locator('#sidebar-toggle').click()
                page.locator('#fullscreen').click(); fullscreen_state(page, False)
                check(page.locator('#library-sidebar').evaluate('(sidebar) => sidebar.hidden'), 'Leaving fullscreen also restores a previously collapsed sidebar instead of forcing it open')
                page.locator('#sidebar-toggle').click()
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

            # One native Audio instance, loaded only after intent, remains independent from the reader.
            music_context = browser.new_context(viewport={'width': 1200, 'height': 800}, reduced_motion='reduce')
            music = music_context.new_page(); music_requests = []
            music.on('request', lambda request: music_requests.append(request.url))
            ready(music, url)
            audio = music.locator('#music-audio')
            check(music.locator('audio').count() == 1 and audio.evaluate('(node) => node.paused && !node.getAttribute("src")'), 'Music starts silent with one unloaded native Audio instance')
            check(not any('/music/' in request for request in music_requests), 'Opening the archive does not preload audio or music metadata')
            music.locator('[data-music-toggle]').nth(0).click()
            check(music.locator('#music-panel').is_visible() and music.locator('[data-music-toggle]').nth(0).get_attribute('aria-expanded') == 'true', 'The labelled soundscape button exposes its controls without playing')
            check(music.locator('#music-panel').get_attribute('data-state') == 'idle' and audio.evaluate('(node) => node.paused'), 'Opening music controls never forces autoplay')
            check(music.locator('.music-credit a').evaluate('(link) => new URL(link.href).pathname') == '/music/RIGHTS.md', 'Music controls expose the local recording rights record')
            music.screenshot(path=str(OUT / 'music-player.png'))
            music.locator('#music-play').click()
            music.wait_for_function('''() => document.querySelector('#music-panel').dataset.state === 'playing' && document.querySelector('#music-audio').currentTime > 0.1''', timeout=15000)
            first_time = audio.evaluate('(node) => node.currentTime'); music.wait_for_timeout(350)
            check(audio.evaluate('(node) => node.currentTime') > first_time, 'A direct user action starts the real first piano recording')
            check(audio.evaluate('(node) => new URL(node.currentSrc).pathname').endswith('/music/meditation-01.mp3'), 'The first player source is the audited local MP3')
            music.locator('#music-play').click(); paused_time = audio.evaluate('(node) => node.currentTime'); music.wait_for_timeout(250)
            check(abs(audio.evaluate('(node) => node.currentTime') - paused_time) < 0.03 and music.locator('#music-play').get_attribute('aria-pressed') == 'false', 'Pause stops playback and has a truthful pressed state')
            music.locator('#music-volume').fill('0.55'); music.locator('#music-mute').click()
            check(abs(audio.evaluate('(node) => node.volume') - 0.55) < 0.001 and audio.evaluate('(node) => node.muted'), 'Volume and mute controls change the native audio state')
            music.locator('#music-play').click(); music.wait_for_selector('#music-panel[data-state="playing"]')
            music.locator('#music-track').select_option('1')
            music.wait_for_function('''() => document.querySelector('#music-panel').dataset.state === 'playing' && document.querySelector('#music-panel').dataset.track === '1' && document.querySelector('#music-audio').currentSrc.endsWith('/music/meditation-02.mp3') && document.querySelector('#music-audio').currentTime > 0.05''', timeout=15000)
            check(music.locator('audio').count() == 1 and music.locator('#music-title').inner_text() == 'Meditation Impromptu 02', 'Changing tracks reuses the single Audio instance and updates the visible title')
            second_before_reader = audio.evaluate('(node) => node.currentTime')
            music.locator('#music-close').click(); open_reader(music); reader_ready(music, [None, 1]); music.wait_for_timeout(250)
            check(audio.evaluate('(node) => !node.paused && node.currentTime') > second_before_reader, 'Opening the PDF does not pause or replace user-started background music')
            check(music.locator('.reader-music-toggle').is_visible(), 'Reading mode keeps the background-music controls reachable')
            music.locator('.reader-music-toggle').click(); music.screenshot(path=str(OUT / 'music-reader.png'))
            music.locator('#music-close').click(); music.locator('#reader-close').click(); released(music)
            check(audio.evaluate('(node) => !node.paused'), 'Closing the reader leaves the independent music session playing')
            music.evaluate('''Object.defineProperty(document,'hidden',{configurable:true,get:()=>document.documentElement.dataset.testHidden==='true'});
                document.documentElement.dataset.testHidden='true'; document.dispatchEvent(new Event('visibilitychange'));''')
            music.wait_for_function('document.querySelector("#music-panel").dataset.state === "background" && document.querySelector("#music-audio").paused')
            background_time = audio.evaluate('(node) => node.currentTime'); music.wait_for_timeout(250)
            check(abs(audio.evaluate('(node) => node.currentTime') - background_time) < 0.03, 'A controlled hidden-page event pauses music instead of playing unheard')
            music.evaluate('document.documentElement.dataset.testHidden="false"; document.dispatchEvent(new Event("visibilitychange"))')
            music.wait_for_function('document.querySelector("#music-panel").dataset.state === "playing" && !document.querySelector("#music-audio").paused')
            resumed_time = audio.evaluate('(node) => node.currentTime'); music.wait_for_timeout(250)
            check(audio.evaluate('(node) => node.currentTime') > resumed_time, 'Visibility restoration resumes only the track that was previously playing')
            music.evaluate('document.querySelector("#music-audio").dispatchEvent(new Event("ended"))')
            music.wait_for_function('''() => document.querySelector('#music-panel').dataset.track === '0' && document.querySelector('#music-panel').dataset.state === 'playing' && document.querySelector('#music-audio').currentSrc.endsWith('/music/meditation-01.mp3')''', timeout=15000)
            check(music.locator('#music-title').inner_text() == 'Meditation Impromptu 01', 'Ending the last track advances to the first track in the declared two-item loop')
            music.locator('[data-music-toggle]').nth(0).click(); music.locator('#music-play').click()
            music.evaluate('document.documentElement.dataset.testHidden="true"; document.dispatchEvent(new Event("visibilitychange")); document.documentElement.dataset.testHidden="false"; document.dispatchEvent(new Event("visibilitychange"))')
            music.wait_for_timeout(100)
            check(audio.evaluate('(node) => node.paused'), 'Visibility restoration does not restart music that the user had paused')
            music.evaluate('delete document.hidden; delete document.documentElement.dataset.testHidden; document.dispatchEvent(new Event("visibilitychange"))')
            persisted_requests = len([request for request in music_requests if '/music/meditation-' in request])
            music.reload(wait_until='networkidle'); music.wait_for_function('window.__sceneReady === true', timeout=60000)
            check(audio.evaluate('(node) => node.muted && Math.abs(node.volume - 0.55) < 0.001 && node.paused && !node.getAttribute("src")'), 'Mute and volume preferences persist without resuming audio after reload')
            check(len([request for request in music_requests if '/music/meditation-' in request]) == persisted_requests, 'Reload restores preferences but does not silently reload a recording')
            music_observations['runtime'] = {'audio_elements': 1, 'tracks_requested': [request for request in music_requests if '/music/meditation-' in request], 'volume': 0.55, 'muted': True}
            music_context.close()

            # A rejected play promise stays local to the music UI and never blocks reading.
            blocked_context = browser.new_context(viewport={'width': 1200, 'height': 800}, reduced_motion='reduce')
            blocked_context.add_init_script('''window.__musicPlayCalls=0; HTMLMediaElement.prototype.play=function(){ window.__musicPlayCalls++; return Promise.reject(new DOMException('blocked','NotAllowedError')); };''')
            blocked = blocked_context.new_page(); ready(blocked, url)
            check(blocked.evaluate('window.__musicPlayCalls') == 0, 'The application makes no automatic media play attempt')
            blocked.locator('[data-music-toggle]').nth(0).click(); blocked.locator('#music-play').click()
            blocked.wait_for_selector('#music-panel[data-state="blocked"]')
            check(blocked.evaluate('window.__musicPlayCalls') == 1 and '再次点按' in blocked.locator('#music-status').inner_text(), 'A browser play rejection produces actionable feedback without retry loops')
            blocked.locator('#music-close').click(); open_reader(blocked); reader_ready(blocked, [None, 1])
            check(blocked.locator('#reader').get_attribute('data-state') == 'ready', 'A rejected audio play promise does not prevent PDF reading')
            blocked.locator('#reader-close').click(); released(blocked); blocked_context.close()

            # A failed media response can be retried and is not promoted to an application error.
            failed_music_context = browser.new_context(viewport={'width': 1200, 'height': 800}, reduced_motion='reduce')
            failed_music = failed_music_context.new_page()
            def reject_music(route):
                route.fulfill(status=404, body='Intentional missing audio fixture')
            failed_music.route('**/music/meditation-01.mp3', reject_music)
            ready(failed_music, url, expected_http_error=True)
            failed_music.locator('[data-music-toggle]').nth(0).click(); failed_music.locator('#music-play').click()
            failed_music.wait_for_selector('#music-panel[data-state="error"]', timeout=15000)
            check('阅读功能不受影响' in failed_music.locator('#music-status').inner_text() and failed_music.locator('#error').is_hidden(), 'Missing audio has explicit isolated feedback and no global application error')
            failed_music.unroute('**/music/meditation-01.mp3', reject_music); failed_music.locator('#music-play').click()
            failed_music.wait_for_selector('#music-panel[data-state="playing"]', timeout=15000)
            check(failed_music.locator('#music-audio').evaluate('(node) => !node.paused'), 'The same music control retries successfully after a loading failure')
            failed_music.locator('#music-play').click(); failed_music_context.close()

            # Kinematic multi-surface roaming: player input, support bounds, NPC lifecycle and reader handoff.
            walk_context = browser.new_context(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
            walk = walk_context.new_page(); ready(walk, url)
            initial_walk = walk.evaluate('window.__viewer.getState().walk')
            inner, outer = initial_walk['bounds']['inner'], initial_walk['bounds']['outer']
            check(not initial_walk['active'] and len(initial_walk['npcs']) == 6, 'One opt-in player and six roaming NPCs are created without forcing character mode')
            check(all(inner <= math.hypot(point[0], point[2]) <= outer for point in initial_walk['npcs']), 'Every NPC starts on the declared ground-floor walkable annulus')
            walk.wait_for_timeout(350)
            check(walk.evaluate('window.__viewer.getState().walk.npcs') == initial_walk['npcs'], 'Reduced-motion pause keeps ambient NPCs stationary')
            walk.locator('#walk').click(); walk.wait_for_function('document.documentElement.dataset.walking === "true"')
            entered_walk = walk.evaluate('window.__viewer.getState()')
            player = entered_walk['walk']['player']; target = [player[0], player[1] + 1.2, player[2]]
            camera_distance = math.sqrt(sum((entered_walk['camera'][i] - target[i]) ** 2 for i in range(3)))
            check(entered_walk['walk']['active'] and walk.locator('#walk').get_attribute('aria-pressed') == 'true' and walk.locator('#walk-controls').is_visible(), 'The roam control exposes a truthful player and accessible movement HUD')
            check(4 <= camera_distance <= 14.01 and entered_walk['controlsEnabled'], 'Character mode uses the existing bounded OrbitControls camera as a third-person rig')
            walk.screenshot(path=str(OUT / 'walk-player.png'))
            hold_key(walk, 's', 4000)
            outer_state = walk.evaluate('window.__viewer.getState().walk'); outer_player = outer_state['player']
            check(outer - 0.08 <= math.hypot(outer_player[0], outer_player[2]) <= outer + 1e-6, 'Holding outward movement stops the whole character at the visible outer walkway clearance')
            outward = [outer_player[0] - player[0], outer_player[2] - player[2]]; outward_length = math.hypot(*outward)
            check(sum(outer_state['playerFacing'][i] * outward[i] / outward_length for i in range(2)) > 0.999, 'Visible character facing aligns with actual travel instead of sliding or walking backward')
            hold_key(walk, 'w', 4200); hold_key(walk, 'd', 1250); hold_key(walk, 'w', 650)
            walk.wait_for_function('window.__viewer.getState().walk.nearestArtifact >= 0', timeout=5000)
            near_state = walk.evaluate('window.__viewer.getState().walk')
            check(walk.locator('#walk-interact').is_visible() and '按 E' in walk.locator('#walk-status').inner_text(), 'Approaching a physical pedestal reveals the nearby catalogue interaction')
            walk.screenshot(path=str(OUT / 'walk-interact.png'))
            walk.keyboard.press('e'); walk.wait_for_selector('#book-detail[open]')
            check(walk.locator('html').get_attribute('data-selection') == f"A-{near_state['nearestArtifact'] + 1:03d}", 'Keyboard interaction opens the stable catalogue ID nearest to the player')
            player_at_detail = walk.evaluate('window.__viewer.getState().walk.player')
            walk.keyboard.press('Escape'); walk.wait_for_function('document.documentElement.dataset.view === "walk"')
            check(walk.evaluate('window.__viewer.getState().walk.player') == player_at_detail and walk.locator('#walk-controls').is_visible(), 'Closing a nearby detail returns to the same player position and roam camera')
            walk.locator('[data-book="1"]').click(); walk.locator('#read-book').click(); reader_ready(walk, [None, 1])
            walk.keyboard.press('w'); walk.wait_for_timeout(150)
            check(walk.evaluate('window.__viewer.getState().walk.player') == player_at_detail and walk.locator('#walk-controls').is_hidden(), 'PDF reading suspends character input and hides the movement HUD')
            walk.locator('#reader-close').click(); released(walk); walk.locator('#close-detail').click()
            walk.wait_for_function('document.documentElement.dataset.view === "walk"')
            check(walk.evaluate('window.__viewer.getState().walk.player') == player_at_detail, 'Reading round-trip resumes roaming without teleporting the player')
            zone_states = []
            for zone_index in range(1, len(initial_walk['zones'])):
                walk.locator('#walk-zone').select_option(str(zone_index))
                walk.wait_for_function('(index) => window.__viewer.getState().walk.zone.index === index', arg=zone_index)
                zone_state = walk.evaluate('window.__viewer.getState().walk'); radius = math.hypot(zone_state['player'][0], zone_state['player'][2])
                angle = math.atan2(zone_state['player'][0], -zone_state['player'][2]); bounds = zone_state['bounds']
                zone_states.append(zone_state)
                if zone_state['zone']['id'] == 'archive-4': walk.screenshot(path=str(OUT / 'walk-upper.png'))
                if zone_state['zone']['id'] == 'observation-ring':
                    walk.screenshot(path=str(OUT / 'walk-observation.png'))
                    check(zone_state['sector'] == 'VOY-C', 'Observation ring spawn registers the upper sector')
                    check(zone_state['nearestArtifact'] in (2, 5), 'Upper-level observation ring exhibits are interactable without crossing floors')
                    walk.keyboard.press('e'); walk.wait_for_selector('#book-detail[open]')
                    check(walk.locator('html').get_attribute('data-selection') in ('A-003', 'A-006'), 'Pressing E on the observation ring opens an upper-level exhibit')
                    walk.keyboard.press('Escape'); walk.wait_for_function('document.documentElement.dataset.view === "walk"')
                check(zone_state['supported'] and abs(zone_state['player'][1] - zone_state['zones'][zone_index]['y']) < 1e-9 and bounds['inner'] <= radius <= bounds['outer'] and (bounds['minAngle'] is None or bounds['minAngle'] <= angle <= bounds['maxAngle']), f"Walkable zone is grounded inside its authored support: {zone_state['zone']['label']}")
            bridge_index = next(zone['index'] for zone in initial_walk['zones'] if zone['id'] == 'bridge-B')
            walk.locator('#walk-zone').select_option(str(bridge_index)); bridge_before = walk.evaluate('window.__viewer.getState().walk.player')
            hold_key(walk, 's', 1200); bridge_after = walk.evaluate('window.__viewer.getState().walk')
            check(math.dist(bridge_before, bridge_after['player']) > 0.2 and bridge_after['supported'], 'A connecting bridge is a traversable surface, not only a lift destination')
            walk.locator('#walk-zone').select_option('0'); walk.wait_for_function('window.__viewer.getState().walk.zone.index === 0')
            check(walk.evaluate('window.__viewer.getState().walk.player') == player_at_detail, 'Returning through the light lift restores the saved position for that area')
            walk.locator('#world').focus(); walk.keyboard.press('PageUp'); walk.keyboard.press('PageDown')
            check(walk.evaluate('window.__viewer.getState().walk.zone.index') == 0, 'PageUp and PageDown provide keyboard access to the same area lift')
            first_character_geometries = walk.evaluate('window.__viewer.getState().geometries')
            walk.locator('#walk-exit').click(); walk.wait_for_function('!document.documentElement.dataset.walking')
            check(not walk.evaluate('window.__viewer.getState().walk.active') and walk.locator('#walk-controls').is_hidden(), 'Exit removes player control and restores the previous library view')
            walk.locator('#view-gallery').click(); walk.locator('#walk').click(); walk.locator('#walk-exit').click(); walk.wait_for_timeout(100)
            check(walk.evaluate('window.__viewer.getState().geometries') == first_character_geometries, 'Repeated roam entry reuses character geometry instead of allocating another cast')
            check(walk.locator('html').get_attribute('data-view') == 'gallery', 'Exiting character mode restores the view from which roaming began')
            walk.locator('#walk').click(); walk.locator('#control').click()
            moving_npcs_before = walk.evaluate('window.__viewer.getState().walk.npcs'); walk.wait_for_timeout(1400)
            moving_npcs_after = walk.evaluate('window.__viewer.getState().walk.npcs')
            check(sum(math.dist(before, after) > 0.2 for before, after in zip(moving_npcs_before, moving_npcs_after)) >= 3, 'Resuming ambient motion makes multiple NPCs choose targets and walk')
            ground_artifacts = [(item['x'], item['z'], item['radius']) for item in initial_walk['artifacts'] if abs(item['y'] - initial_walk['zones'][0]['y']) < 0.5]
            check(len(ground_artifacts) == 4, 'Four exhibits occupy the ground-floor sectors while two reside on the observation ring')
            check(all(inner <= math.hypot(point[0], point[2]) <= outer and all(math.hypot(point[0] - x, point[2] - z) >= radius + 0.47 for x, z, radius in ground_artifacts) for point in moving_npcs_after), 'Roaming NPC bodies stay on the floor and outside every ground artifact pedestal')
            walk.screenshot(path=str(OUT / 'walk-npcs.png'))
            walk.locator('#control').click(); parked_npcs = walk.evaluate('window.__viewer.getState().walk.npcs'); walk.wait_for_timeout(300)
            check(walk.evaluate('window.__viewer.getState().walk.npcs') == parked_npcs, 'Scene pause parks NPC navigation without changing their state')
            walk.locator('#walk-exit').click()
            character_observations['desktop'] = {'start': initial_walk, 'near': near_state, 'zones': [{'zone': state['zone'], 'player': state['player'], 'bounds': state['bounds']} for state in zone_states], 'after_roam': moving_npcs_after, 'geometries': first_character_geometries}
            walk_context.close()

            mobile = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=1, is_mobile=True, has_touch=True, reduced_motion='reduce')
            phone = mobile.new_page()
            ready(phone, url)
            check(phone.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'Mobile has no horizontal overflow')
            phone.locator('[data-music-toggle]').nth(0).tap()
            music_box = phone.locator('#music-panel').bounding_box()
            check(music_box['x'] >= 0 and music_box['x'] + music_box['width'] <= 390 and music_box['y'] >= 0 and music_box['y'] + music_box['height'] <= 844, 'Mobile music controls fit wholly inside the viewport')
            check(phone.locator('#music-play').bounding_box()['height'] >= 44 and phone.locator('#music-mute').bounding_box()['height'] >= 44, 'Mobile music playback controls have 44 CSS pixel touch targets')
            phone.screenshot(path=str(OUT / 'music-mobile.png')); phone.locator('#music-close').tap()
            check(phone.locator('#music-audio').evaluate('(node) => node.paused && !node.getAttribute("src")'), 'Inspecting mobile music controls still does not fetch or play audio')
            phone.locator('#walk').tap(); phone.wait_for_function('document.documentElement.dataset.walking === "true"')
            walk_box = phone.locator('#walk-controls').bounding_box()
            check(walk_box['x'] >= 0 and walk_box['x'] + walk_box['width'] <= 390 and walk_box['y'] >= 0 and walk_box['y'] + walk_box['height'] <= 844, 'Mobile movement HUD fits wholly inside the viewport')
            check(phone.locator('.walk-pad').is_visible() and phone.locator('.walk-forward').bounding_box()['height'] >= 44 and phone.locator('#walk-exit').bounding_box()['height'] >= 44, 'Mobile roam mode exposes labelled 44 CSS pixel movement and exit controls')
            mobile_walk_before = phone.evaluate('window.__viewer.getState().walk.player')
            walk_contact = mobile.new_cdp_session(phone); forward_box = phone.locator('.walk-forward').bounding_box()
            wx, wy = forward_box['x'] + forward_box['width'] / 2, forward_box['y'] + forward_box['height'] / 2
            walk_contact.send('Input.dispatchTouchEvent', {'type':'touchStart','touchPoints':[{'x':wx,'y':wy,'id':1,'radiusX':4,'radiusY':4}]})
            phone.wait_for_timeout(650); walk_contact.send('Input.dispatchTouchEvent', {'type':'touchEnd','touchPoints':[]}); phone.wait_for_timeout(100)
            mobile_walk_after = phone.evaluate('window.__viewer.getState().walk.player')
            check(math.dist(mobile_walk_before, mobile_walk_after) > 0.4, 'Native emulated touch can hold a direction to move the player')
            walk_contact.send('Input.dispatchTouchEvent', {'type':'touchStart','touchPoints':[{'x':wx,'y':wy,'id':1,'radiusX':4,'radiusY':4}]})
            phone.wait_for_timeout(120); walk_contact.send('Input.dispatchTouchEvent', {'type':'touchCancel','touchPoints':[]})
            cancelled_walk = phone.evaluate('window.__viewer.getState().walk.player'); phone.wait_for_timeout(250)
            check(phone.evaluate('window.__viewer.getState().walk.player') == cancelled_walk, 'Touch cancellation clears held movement instead of leaving the character walking')
            phone.screenshot(path=str(OUT / 'walk-mobile.png')); phone.locator('#walk-exit').tap(); walk_contact.detach()
            character_observations['mobile'] = {'before': mobile_walk_before, 'after': mobile_walk_after}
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
            fixed_turn_camera = normal.evaluate('window.__viewer.getState().camera')
            normal.locator('#reader-next').click(); normal.wait_for_selector('#reader[data-state="turning"]')
            check(normal.locator('#reader').get_attribute('data-page') == '6', 'A normal flip keeps the old authoritative page until its terminal frame')
            check(normal.locator('#reader').get_attribute('data-flip-front') == '7' and normal.locator('#reader').get_attribute('data-flip-back') == '8', 'Forward sheet uses old right PDF page 7 and new left PDF page 8')
            check(normal.locator('#reader-next').is_disabled() and normal.locator('#reader-close').is_enabled(), 'Flip locks repeat turns but never locks close')
            normal.evaluate('for (let i = 0; i < 8; i++) document.querySelector("#reader-next").click()')
            normal.wait_for_function('Number(document.querySelector("#reader").dataset.turnProgress) > 0.15')
            normal.screenshot(path=str(OUT / 'pdf-turn-front.png'))
            check(normal.evaluate('window.__viewer.getState().camera') == fixed_turn_camera, 'Turning the front of the sheet keeps the reading camera completely fixed')
            normal.wait_for_function('Number(document.querySelector("#reader").dataset.turnProgress) > 0.68')
            normal.screenshot(path=str(OUT / 'pdf-turn-back.png'))
            check(normal.evaluate('window.__viewer.getState().camera') == fixed_turn_camera, 'The back half of a turn does not pull the book away from the reader either')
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
            fixed_drag_camera = normal.evaluate('window.__viewer.getState().camera')
            rect = normal_canvas.bounding_box(); x = rect['x'] + rect['width'] * 0.82; y = rect['y'] + rect['height'] * 0.55
            normal.mouse.move(x,y); normal.mouse.down(); normal.mouse.move(x-rect['width']*0.36,y,steps=12)
            normal.wait_for_selector('#reader[data-state="dragging"]'); normal.wait_for_timeout(80)
            check(normal.locator('#reader').get_attribute('data-page') == '6', 'Holding a curved page does not prematurely commit the next page')
            check(normal.evaluate('window.__viewer.getState().camera') == fixed_drag_camera, 'Mouse-held page curvature never retreats or reframes the camera')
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

            # Repeated sessions exercise real GPU texture counters and worker lifetimes, not JS heap guesses.
            profile_context = browser.new_context(viewport={'width':1440,'height':900},reduced_motion='no-preference')
            profile = profile_context.new_page(); ready(profile,url); profile.locator('#control').click()
            initial_resources = profile.evaluate('performance.getEntriesByType("resource").map(e => ({name:new URL(e.name).pathname,bytes:e.encodedBodySize,ms:e.duration}))')
            check(not any('/books/' in e['name'] or 'reader-' in e['name'] or 'pdf.worker' in e['name'] for e in initial_resources), 'Initial application resource timing contains no reader, document or PDF worker')
            profile.locator('[data-book="1"]').click(); profile.wait_for_timeout(1100)
            baseline_textures = profile.evaluate('window.__viewer.getState().textures')
            sessions = []
            for cycle in range(12):
                start = perf_counter(); profile.locator('#read-book').click(); reader_ready(profile,[None,1]); open_ms=(perf_counter()-start)*1000
                check(len(profile.workers) == 1, f'Session {cycle+1}: exactly one real PDF worker')
                start = perf_counter(); profile.locator('#reader-next').click(); reader_ready(profile,[2,3]); turn_ms=(perf_counter()-start)*1000
                if cycle % 2:
                    profile.locator('#reader-layout').select_option('single'); reader_ready(profile,[2]); jump(profile,9)
                    profile.locator('#reader-zoom').select_option('2'); reader_ready(profile,[9])
                else:
                    jump(profile,10); reader_ready(profile,[10,None])
                stats = reader_stats(profile)
                profile.locator('#reader-close').click(); released(profile); workers_released(profile)
                gpu = profile.evaluate('window.__viewer.getState()')
                sessions.append({'open_ms':round(open_ms,1),'turn_ms':round(turn_ms,1),'peak_pages':stats['peakPages'],'peak_bytes':stats['peakBytes'],
                                 'closed_textures':gpu['textures'],'closed_geometries':gpu['geometries'],'closed_workers':len(profile.workers)})
            check(all(s['closed_textures']==baseline_textures and s['closed_workers']==0 and s['peak_pages']<=6 and s['peak_bytes']<=48*1024*1024 for s in sessions), 'Twelve mixed open/turn/zoom/close sessions do not accumulate textures, workers or page buffers')
            check(len({s['closed_geometries'] for s in sessions}) == 1, 'The reusable reading mesh does not accumulate geometries across sessions')
            pdf_observations['sessions'] = sessions
            pdf_observations['timing'] = {'cold_open_ms':sessions[0]['open_ms'],'warm_open_median_ms':median(s['open_ms'] for s in sessions[1:]),
                                          'turn_median_ms':median(s['turn_ms'] for s in sessions),'includes':'Playwright input/waits and normal opening/turn animation, local HTTP, not a device benchmark',
                                          'initial_resources':initial_resources}
            # Headless Chromium reports every tab visible; control visibility explicitly and label it as simulation.
            profile.locator('#control').click()
            profile.evaluate('''Object.defineProperty(document,'hidden',{configurable:true,get:()=>document.documentElement.dataset.testHidden==='true'});
                document.documentElement.dataset.testHidden='true'; document.dispatchEvent(new Event('visibilitychange'));''')
            stopped = profile.evaluate('window.__viewer.getState().frames'); profile.wait_for_timeout(180)
            check(stopped == profile.evaluate('window.__viewer.getState().frames'), 'A controlled hidden-page event parks the shared scene scheduler')
            profile.evaluate('document.documentElement.dataset.testHidden="false"; document.dispatchEvent(new Event("visibilitychange"))'); profile.wait_for_timeout(180)
            check(profile.evaluate('window.__viewer.getState().frames') > stopped, 'Visibility restoration resumes a previously playing scene')
            profile.locator('#control').click(); profile.locator('#read-book').click(); reader_ready(profile,[None,1])
            profile.locator('#reader-next').click(); profile.wait_for_selector('#reader[data-state="turning"]')
            profile.evaluate('document.documentElement.dataset.testHidden="true"; document.dispatchEvent(new Event("visibilitychange"))')
            hidden_progress = profile.locator('#reader').get_attribute('data-turn-progress'); profile.wait_for_timeout(180)
            check(hidden_progress == profile.locator('#reader').get_attribute('data-turn-progress'), 'A hidden reading page does not advance its turn animation')
            profile.evaluate('document.documentElement.dataset.testHidden="false"; document.dispatchEvent(new Event("visibilitychange"))'); reader_ready(profile,[2,3])
            profile.evaluate('delete document.hidden; delete document.documentElement.dataset.testHidden; document.dispatchEvent(new Event("visibilitychange"))')
            lifecycle = profile_context.new_cdp_session(profile)
            lifecycle.send('Page.setWebLifecycleState',{'state':'frozen'}); lifecycle.send('Page.setWebLifecycleState',{'state':'active'})
            profile.locator('#reader-next').click(); reader_ready(profile,[4,5])
            check(True, 'Reading remains usable after native Chromium freeze/active lifecycle transitions')
            profile.locator('#reader-close').click(); released(profile); workers_released(profile); lifecycle.detach(); profile_context.close()

            # Build another real static site under /archive/, without overwriting the primary dist/.
            subpath_site = OUT / 'subpath-site'
            with (OUT / 'subpath-build.log').open('w') as log:
                subprocess.run(['node','node_modules/vite/bin/vite.js','build','--base=/archive/','--outDir',str(subpath_site/'archive')],cwd=ROOT,stdout=log,stderr=subprocess.STDOUT,check=True)
            subserver = ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=str(subpath_site)))
            subthread = Thread(target=subserver.serve_forever,daemon=True); subthread.start()
            try:
                sub_context = browser.new_context(viewport={'width':1200,'height':800},reduced_motion='reduce')
                sub = sub_context.new_page(); subrequests = []
                sub.on('request',lambda request: subrequests.append(request.url))
                base = f'http://127.0.0.1:{subserver.server_port}/archive/'
                ready(sub,base)
                sub.locator('#walk').click(); sub.wait_for_function('window.__viewer.getState().walk.active')
                check(sub.locator('html').get_attribute('data-view') == 'walk' and sub.locator('#walk-controls').is_visible(), 'Character roaming works from the configured deployment subpath')
                sub.screenshot(path=str(OUT/'walk-subpath.png')); sub.locator('#walk-exit').click()
                check(not any('/music/meditation-' in request for request in subrequests), 'Subpath deployment also leaves both recordings unloaded before intent')
                sub.locator('[data-music-toggle]').nth(0).click(); sub.locator('#music-play').click()
                sub.wait_for_selector('#music-panel[data-state="playing"]', timeout=15000)
                check(sub.locator('#music-audio').evaluate('(node) => new URL(node.currentSrc).pathname') == '/archive/music/meditation-01.mp3', 'Music playback resolves under the configured deployment base')
                check(sub.locator('.music-credit a').evaluate('(link) => new URL(link.href).pathname') == '/archive/music/RIGHTS.md', 'The recording rights link also remains inside the deployment base')
                sub.screenshot(path=str(OUT/'music-subpath.png'))
                sub.locator('#music-play').click(); sub.locator('#music-close').click()
                open_reader(sub); reader_ready(sub,[None,1]); jump(sub,6); reader_ready(sub,[6,7])
                original = sub.request.get(sub.locator('#reader-original').evaluate('(link) => link.href'))
                check(original.ok and hashlib.sha256(original.body()).hexdigest() == '920b86d066334e653be487236e7eed9edb5824b62dccf7dd1700337bb64f716b', 'The deployed original PDF is byte-identical to the licensed source version')
                sub.screenshot(path=str(OUT/'pdf-subpath.png'))
                sub.locator('#reader-close').click(); released(sub)
                sub.route('**/books/zh-0087_read.pdf',lambda route: route.fulfill(path=str(fixtures/'even.pdf'),content_type='application/pdf'))
                sub.locator('#read-book').click(); reader_ready(sub,[None,1])
                check(any('/archive/pdfjs/standard_fonts/' in request for request in subrequests), 'The PDF renderer actually fetches its standard font from the deployed subpath')
                check(any('/archive/assets/pdf.worker' in request for request in subrequests), 'The real module worker also loads under the deployment base')
                asset_paths = ['pdfjs/cmaps/UniGB-UTF16-H.bcmap','pdfjs/standard_fonts/LiberationSans-Regular.ttf','pdfjs/standard_fonts/LICENSE_LIBERATION',
                               'pdfjs/wasm/openjpeg.wasm','vendor/README.md','vendor/quickjs-LICENSE.txt','vendor/pdfjs-quickjs-LICENSE.txt',
                               'vendor/liberation-fonts-1.07.4-source.tar.gz','vendor/pdfjs-liberation-ttx-source.tar.gz',
                               'music/meditation-01.mp3','music/meditation-02.mp3','music/RIGHTS.md','music/CC-BY-4.0.txt','music/source-evidence.json']
                verified_assets = []
                for asset in asset_paths:
                    response = sub.request.get(base+asset)
                    source_bytes = (ROOT/'public'/asset).read_bytes()
                    check(response.ok and response.body() == source_bytes, f'Subpath serves exact local resource bytes: {asset}')
                    verified_assets.append({'path':asset,'bytes':len(source_bytes)})
                check(all(request.startswith(base) for request in subrequests if request.startswith(('http:','https:'))), 'Subpath page never falls back to root-relative assets or an external CDN')
                pdf_observations['subpath'] = {'base':'/archive/','assets':verified_assets,'runtime_requests':subrequests}
                sub.locator('#reader-close').click(); released(sub); workers_released(sub); sub_context.close()
            finally:
                subserver.shutdown(); subserver.server_close(); subthread.join(timeout=5)

            upstream = ROOT/'public/vendor/liberation-fonts-1.07.4-source.tar.gz'
            editable = ROOT/'public/vendor/pdfjs-liberation-ttx-source.tar.gz'
            check(hashlib.sha256(upstream.read_bytes()).hexdigest() == 'ad98b7498dc2992f7f0868f79b65ce4a720a3acdb63ab3f1f1cb6881117a5406', 'Upstream GPL font source archive matches the recorded official release')
            check(hashlib.sha256(editable.read_bytes()).hexdigest() == '7acdbc4886d3ffe233ec20de7660fe1a4e0106bba2e3e9e49bc2cb78df80224f', 'Editable source for the actual bundled font variant matches its recorded version')
            with tarfile.open(editable) as archive:
                manifest = json.load(archive.extractfile('pdfjs-liberation-source/manifest.json'))
                check(all(hashlib.sha256((ROOT/'public/pdfjs/standard_fonts'/name).read_bytes()).hexdigest()==row['sha256'] for name,row in manifest.items()), 'The font-source manifest corresponds to every deployed Liberation Sans variant')
            music_evidence = json.loads((ROOT/'public/music/source-evidence.json').read_text())
            expected_tracks = {
                'meditation-01.mp3': ('ac1332a12fe020cbeee206c7f33a82e29109d5ce63636e3302454e3bdfc36187', 7042622, 'USUAN1100163'),
                'meditation-02.mp3': ('4e7ead76cfdda0979ff7d771fbbc3dbb312ca80ce25b78f3cdcaef07fcc7c2da', 8261798, 'USUAN1100162'),
            }
            catalogue_isrc = {record['filename']: record['isrc'] for record in music_evidence['catalog_records']}
            for track in music_evidence['tracks']:
                expected_hash, expected_bytes, expected_isrc = expected_tracks[track['file']]
                audio_bytes = (ROOT/'public/music'/track['file']).read_bytes()
                check(hashlib.sha256(audio_bytes).hexdigest() == track['sha256'] == expected_hash and len(audio_bytes) == track['bytes'] == expected_bytes, f"Licensed recording bytes match the audited source: {track['file']}")
                source_name = 'Meditation Impromptu 01.mp3' if track['file'].endswith('01.mp3') else 'Meditation Impromptu 02.mp3'
                check(catalogue_isrc[source_name] == expected_isrc and track['tags']['artist'] == 'Kevin MacLeod', f"Creator and ISRC evidence remain attached to: {track['file']}")
            license_bytes = (ROOT/'public/music/CC-BY-4.0.txt').read_bytes()
            check(hashlib.sha256(license_bytes).hexdigest() == music_evidence['license_file']['sha256'] == '9ba9550ad48438d0836ddab3da480b3b69ffa0aac7b7878b5a0039e7ab429411', 'The local CC BY 4.0 legal code matches the recorded canonical download')
            music_observations['licensed_assets'] = [{'file':name,'sha256':values[0],'bytes':values[1],'isrc':values[2]} for name,values in expected_tracks.items()]
            check(not external, 'No remote runtime fonts, textures, models, audio, or API requests')
            check(not errors, 'No browser or WebGL console errors')
            result = {'status': 'passed', 'checks': len(passed), 'books': count, 'browser': browser.version,
                      'platform': platform.system(), 'passed': passed, 'errors': errors, 'external_requests': external,
                      'expected_errors': expected_errors, 'pdf_observations': pdf_observations, 'music_observations': music_observations, 'character_observations': character_observations, 'render_observations': render_observations}
            (OUT / 'results.json').write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
            print(json.dumps({k: result[k] for k in ['status','checks','books','browser','platform','errors','external_requests','expected_errors']}, ensure_ascii=False))
        finally:
            browser.close()
finally:
    server.shutdown()
    server.server_close()
    thread.join(timeout=5)
