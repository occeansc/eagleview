"""Optional browser regression: installed Python Playwright + Chrome required.
Run after tests/share-browser-harness.cjs and Tailwind compilation.
All network is local or explicitly intercepted; fixture prices are not live.
"""
import base64
import functools
import http.server
import json
import pathlib
import sys
import threading
from playwright.sync_api import sync_playwright

out = pathlib.Path(sys.argv[1]).resolve()
server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(out)))
thread = threading.Thread(target=server.serve_forever, daemon=True)
thread.start()
origin = f'http://127.0.0.1:{server.server_port}'
fixture = dict(symbol='AAPL', range='3M', points=[[1770000000, 100], [1770100000, 110], [1770200000, 105]], price=105, previousClose=90, currency='USD', timezone='America/New_York')
try:
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True, args=['--no-sandbox'])
        for mobile in [False, True]:
            context = browser.new_context(viewport={'width': 375 if mobile else 1280, 'height': 812 if mobile else 1000}, is_mobile=mobile, has_touch=mobile, accept_downloads=True)
            page = context.new_page()
            errors = []
            page.on('pageerror', lambda err: errors.append(str(err)))
            page.route('**/api/ticker-info/**', lambda route: route.fulfill(json=dict(description='Offline browser fixture', priceToBook=2, twoHundredDayAverage=99)))
            def history(route):
                from urllib.parse import urlparse, parse_qs
                r = parse_qs(urlparse(route.request.url).query)['range'][0]
                if r == '5Y':
                    route.fulfill(status=502, json={'error': 'offline fixture unavailable'})
                else:
                    route.fulfill(json={**fixture, 'range': r})
            page.route('**/api/history/**', history)
            page.goto(origin)
            trigger = page.get_by_role('button', name='Share AAPL snapshot')
            trigger.click()
            sheet = page.get_by_role('dialog')
            sheet.wait_for()
            download = sheet.get_by_role('button', name='Download image')
            download.wait_for(state='visible')
            page.wait_for_function("!document.querySelector('[role=dialog] button:last-of-type').disabled")
            # Wait specifically for the generated blob and enabled export.
            page.wait_for_function("!!document.querySelector('[role=dialog] img') && [...document.querySelectorAll('[role=dialog] button')].some(b=>b.textContent.includes('Download')&&!b.disabled)")
            assert sheet.evaluate('(el)=>el.contains(document.activeElement)')
            assert page.locator('[inert]').count() == 1
            buttons = sheet.get_by_role('button')
            buttons.last.focus(); page.keyboard.press('Tab')
            assert sheet.get_by_role('button', name='Close', exact=True).evaluate('(el)=>el===document.activeElement')
            page.keyboard.press('Shift+Tab')
            assert buttons.last.evaluate('(el)=>el===document.activeElement')
            with page.expect_download() as dl:
                download.click()
            assert dl.value.suggested_filename == 'eagleview-AAPL-3M.png'
            dl.value.save_as(out / ('mobile-light.png' if mobile else 'desktop-light.png'))
            sheet.get_by_role('button', name='Toggle snapshot theme').click()
            page.wait_for_function("[...document.querySelectorAll('[role=dialog] button')].some(b=>b.textContent.includes('Download')&&!b.disabled)")
            with page.expect_download() as dl:
                download.click()
            dl.value.save_as(out / ('mobile-dark.png' if mobile else 'desktop-dark.png'))
            page.screenshot(path=str(out / ('mobile-sheet.png' if mobile else 'desktop-sheet.png')))
            assert sheet.evaluate('(el)=>el.scrollWidth<=window.innerWidth')
            sheet.get_by_role('button', name='1D', exact=True).click()
            sheet.get_by_role('button', name='YTD', exact=True).click()
            page.wait_for_function("[...document.querySelectorAll('[role=dialog] button')].some(b=>b.textContent.includes('Download')&&!b.disabled)")
            with page.expect_download() as dl:
                download.click()
            assert dl.value.suggested_filename == 'eagleview-AAPL-YTD.png'
            sheet.get_by_role('button', name='5Y', exact=True).click()
            sheet.get_by_text('Chart unavailable', exact=False).wait_for()
            page.wait_for_function("[...document.querySelectorAll('[role=dialog] button')].some(b=>b.textContent.includes('Download')&&!b.disabled)")
            with page.expect_download() as dl:
                download.click()
            dl.value.save_as(out / 'unavailable.png')
            page.keyboard.press('Escape')
            sheet.wait_for(state='detached')
            page.wait_for_function("document.activeElement?.getAttribute('aria-label')==='Share AAPL snapshot'")
            assert page.locator('[inert]').count() == 0
            assert page.get_by_text('P/B Ratio', exact=True).is_visible()
            assert page.get_by_text('200D MA', exact=True).is_visible()
            page.keyboard.press('Escape')
            page.get_by_text('Parent closed', exact=True).wait_for()
            assert not errors, errors
            print(('mobile' if mobile else 'desktop') + ': real modal/sheet, PNGs, range/theme, failure, focus trap/restore, Escape passed')
            context.close()
        # Native-share cancellation is mocked, never a real OS share/post.
        context = browser.new_context(accept_downloads=True)
        context.add_init_script("""Object.defineProperty(navigator,'canShare',{value:()=>true}); Object.defineProperty(navigator,'share',{configurable:true,value:async()=>{window.shareCalls=(window.shareCalls||0)+1;throw new DOMException('Cancelled','AbortError')}});""")
        page = context.new_page()
        page.route('**/api/ticker-info/**', lambda route: route.fulfill(json={}))
        page.route('**/api/history/**', lambda route: route.fulfill(json=fixture))
        downloads = []
        page.on('download', lambda value: downloads.append(value))
        page.goto(origin)
        page.get_by_role('button', name='Share AAPL snapshot').click()
        share = page.get_by_role('button', name='Share', exact=True)
        share.wait_for()
        page.wait_for_function("[...document.querySelectorAll('[role=dialog] button')].some(b=>b.textContent.trim()==='Share'&&!b.disabled)")
        share.click()
        page.wait_for_function('window.shareCalls===1')
        page.wait_for_timeout(100)
        assert not downloads, 'User cancellation must not download'
        page.evaluate("Object.defineProperty(navigator,'share',{value:async()=>{throw new Error('Mock share unavailable')}})")
        with page.expect_download() as dl:
            share.click()
        assert dl.value.suggested_filename == 'eagleview-AAPL-3M.png'
        # Denied clipboard write must offer the same file via download.
        page.evaluate("Object.defineProperty(navigator,'clipboard',{value:{write:async()=>{throw new Error('Mock permission denied')}}})")
        with page.expect_download() as dl:
            page.get_by_role('button', name='Copy image').click()
        assert dl.value.suggested_filename == 'eagleview-AAPL-3M.png'
        context.close()
        context = browser.new_context()
        context.add_init_script("HTMLCanvasElement.prototype.getContext=()=>null")
        page = context.new_page()
        page.route('**/api/ticker-info/**', lambda route: route.fulfill(json={}))
        page.route('**/api/history/**', lambda route: route.fulfill(json=fixture))
        page.goto(origin)
        page.get_by_role('button', name='Share AAPL snapshot').click()
        page.get_by_role('alert').wait_for()
        assert page.get_by_role('button', name='Download image').is_disabled()
        page.keyboard.press('Escape')
        page.get_by_role('dialog').wait_for(state='detached')
        context.close()
        # Sector uses real HoldingsModal, child TickerModal and both real sheets.
        for mobile in [False, True]:
            context = browser.new_context(viewport={'width': 375 if mobile else 1280, 'height': 812 if mobile else 1000}, accept_downloads=True)
            page = context.new_page()
            errors = []
            page.on('pageerror', lambda err: errors.append(str(err)))
            page.route('**/api/ticker-info/**', lambda route: route.fulfill(json={}))
            page.route('**/api/history/**', lambda route: route.fulfill(json=fixture))
            page.goto(origin + '/?sector')
            trigger = page.get_by_role('button', name='Share Technology sector snapshot')
            trigger.click()
            sheet = page.get_by_role('dialog')
            sheet.wait_for()
            page.wait_for_function("[...document.querySelectorAll('[role=dialog] button')].some(b=>b.textContent.includes('Download')&&!b.disabled)")
            assert page.locator('[inert]').count() == 1
            assert page.evaluate("document.body.style.position==='fixed'")
            buttons = sheet.get_by_role('button')
            buttons.last.focus(); page.keyboard.press('Tab')
            assert sheet.get_by_role('button', name='Close', exact=True).evaluate('(el)=>el===document.activeElement')
            for theme in ['light', 'dark']:
                with page.expect_download() as dl:
                    sheet.get_by_role('button', name='Download image').click()
                assert dl.value.suggested_filename == 'eagleview-sector-technology-3M.png'
                dl.value.save_as(out / ('sector-' + ('mobile-' if mobile else 'desktop-') + theme + '.png'))
                if theme == 'light':
                    sheet.get_by_role('button', name='Toggle snapshot theme').click()
                    page.wait_for_function("[...document.querySelectorAll('[role=dialog] button')].some(b=>b.textContent.includes('Download')&&!b.disabled)")
            page.screenshot(path=str(out / ('sector-mobile-sheet.png' if mobile else 'sector-desktop-sheet.png')))
            for period in ['1D', '1W', '1M', '3M', '6M', 'YTD', '1Y', '5Y']:
                sheet.get_by_role('button', name=period, exact=True).click()
                page.wait_for_function("[...document.querySelectorAll('[role=dialog] button')].some(b=>b.textContent.includes('Download')&&!b.disabled)")
            page.keyboard.press('Escape')
            sheet.wait_for(state='detached')
            page.wait_for_function("document.activeElement?.getAttribute('aria-label')==='Share Technology sector snapshot'")
            assert page.locator('[inert]').count() == 0
            assert page.evaluate("document.body.style.position==='fixed'")
            row = page.get_by_role('button').filter(has_text='AAPL')
            row.focus(); page.keyboard.press('Enter')
            page.get_by_role('button', name='Share AAPL snapshot').wait_for()
            assert page.locator('[inert]').count() == 1
            page.get_by_role('button', name='Share AAPL snapshot').click()
            page.get_by_role('dialog').wait_for()
            assert page.locator('[inert]').count() == 2
            page.keyboard.press('Escape')
            page.get_by_role('dialog').wait_for(state='detached')
            page.keyboard.press('Escape')
            page.get_by_role('button', name='Share AAPL snapshot').wait_for(state='detached')
            assert trigger.is_visible()
            assert page.evaluate("document.body.style.position==='fixed'")
            # Simulate session expiry/unmount with child modal still mounted.
            row.click()
            page.get_by_role('button', name='Share AAPL snapshot').click()
            page.get_by_role('dialog').wait_for()
            page.evaluate('window.endSession()')
            page.get_by_text('Parent closed', exact=True).wait_for()
            assert page.get_by_role('dialog').count() == 0
            assert page.locator('[inert]').count() == 0
            assert page.evaluate("document.body.style.position==='' && document.body.style.overflow===''")
            assert not errors, errors
            context.close()
            print(('mobile' if mobile else 'desktop') + ': sector PNG light/dark, all eight periods, focus/inert, nested asset Escape, scroll and session teardown passed')
        browser.close()
        print('Mock native cancellation, share/copy rejection download fallbacks, canvas failure recovery passed')
finally:
    server.shutdown()
