"""Optional browser regression: installed Python Playwright + Chrome required.
Run after tests/share-browser-harness.cjs and Tailwind compilation.
All network is local or explicitly intercepted; fixture prices are not live.
"""
import base64
import functools
import http.server
import json
import pathlib
import re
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
            sheet = page.get_by_role('dialog', name=re.compile('^Share '))
            sheet.wait_for()
            download = sheet.get_by_role('button', name='Download image')
            download.wait_for(state='visible')
            page.wait_for_function("!document.querySelector('[role=dialog][aria-label^=Share] button:last-of-type').disabled")
            # Wait specifically for the generated blob and enabled export.
            page.wait_for_function("!!document.querySelector('[role=dialog][aria-label^=Share] img') && [...document.querySelectorAll('[role=dialog][aria-label^=Share] button')].some(b=>b.textContent.includes('Download')&&!b.disabled)")
            assert sheet.evaluate('(el)=>el.contains(document.activeElement)')
            assert page.locator('[inert]:not(#benchmark-more)').count() == 1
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
            page.wait_for_function("[...document.querySelectorAll('[role=dialog][aria-label^=Share] button')].some(b=>b.textContent.includes('Download')&&!b.disabled)")
            with page.expect_download() as dl:
                download.click()
            dl.value.save_as(out / ('mobile-dark.png' if mobile else 'desktop-dark.png'))
            page.screenshot(path=str(out / ('mobile-sheet.png' if mobile else 'desktop-sheet.png')))
            assert sheet.evaluate('(el)=>el.scrollWidth<=window.innerWidth')
            sheet.get_by_role('button', name='1D', exact=True).click()
            sheet.get_by_role('button', name='YTD', exact=True).click()
            page.wait_for_function("[...document.querySelectorAll('[role=dialog][aria-label^=Share] button')].some(b=>b.textContent.includes('Download')&&!b.disabled)")
            with page.expect_download() as dl:
                download.click()
            assert dl.value.suggested_filename == 'eagleview-AAPL-YTD.png'
            sheet.get_by_role('button', name='5Y', exact=True).click()
            sheet.get_by_text('Chart unavailable', exact=False).wait_for()
            page.wait_for_function("[...document.querySelectorAll('[role=dialog][aria-label^=Share] button')].some(b=>b.textContent.includes('Download')&&!b.disabled)")
            with page.expect_download() as dl:
                download.click()
            dl.value.save_as(out / 'unavailable.png')
            page.keyboard.press('Escape')
            sheet.wait_for(state='detached')
            page.wait_for_function("document.activeElement?.getAttribute('aria-label')==='Share AAPL snapshot'")
            assert page.locator('[inert]:not(#benchmark-more)').count() == 0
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
        page.wait_for_function("[...document.querySelectorAll('[role=dialog][aria-label^=Share] button')].some(b=>b.textContent.trim()==='Share'&&!b.disabled)")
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
        page.get_by_role('dialog', name=re.compile('^Share ')).wait_for(state='detached')
        context.close()
        # Shared display cap exercised through both real components, not source matching.
        for target in ['sector&header', 'card']:
            context = browser.new_context()
            page = context.new_page()
            page.goto(origin + '/?' + target)
            page.wait_for_function('!!window.patchSector')
            for value, expected in [(5, '5'), (499, '499'), (500, '500'), (501, '500+'), (1565, '500+')]:
                page.evaluate('(streak)=>window.patchSector({streak})', value)
                page.get_by_text(expected + (' syncs' if target.startswith('sector') else ''), exact=True).wait_for()
                assert page.evaluate('document.body.textContent.includes("1565")') is False
            context.close()
        for width in [320, 390, 768, 1440]:
            for theme in ['light', 'dark']:
                context = browser.new_context(viewport={'width': width, 'height': 1000}, reduced_motion='reduce')
                page = context.new_page()
                page.goto(origin + '/?sector&header' + ('&dark' if theme == 'dark' else ''))
                page.get_by_text('33↑', exact=True).wait_for()
                page.get_by_text('0↓', exact=True).wait_for()
                for badges in [0, 1, 2]:
                    page.evaluate('(n)=>window.patchSector({name:"Semiconductors",stock_count:33,streak:n?1565:0,prev_quarter_pct:n===2?22.82:null,breadth_3m:100})', badges)
                    assert page.locator('[data-testid="sector-header-badges"] > span').count() == badges
                    for value in [24.62, 123456.78, -123456.78]:
                        page.evaluate('(quarter_pct)=>window.patchSector({quarter_pct})', value)
                        row = page.locator('[data-testid="sector-return-breadth"]')
                        assert row.evaluate('(el)=>el.scrollWidth<=el.clientWidth'), (width, theme, badges, value)
                        assert page.locator('[data-testid="sector-header-breadth"]').evaluate('(el)=>el.offsetWidth===104')
                        assert row.evaluate('(el)=>{const pill=el.firstElementChild.getBoundingClientRect(),breadth=el.lastElementChild.getBoundingClientRect(); return breadth.top>=pill.bottom || breadth.left>=pill.right}'), 'Breadth must wrap, never overlap the return'
                        assert page.locator('[data-testid="sector-header-badges"]').evaluate('(el)=>el.getBoundingClientRect().top>=el.previousElementSibling.getBoundingClientRect().bottom')
                        if badges == 2 and value == -123456.78:
                            page.screenshot(path=str(out / f'header-long-{width}-{theme}.png'), animations='disabled')
                        toggle = page.locator('button[aria-controls="benchmark-more"]')
                        toggle.click(); assert toggle.get_attribute('aria-expanded') == 'true'
                        toggle.click(); assert toggle.get_attribute('aria-expanded') == 'false'
                page.evaluate('window.patchSector({quarter_pct:24.62})')
                page.screenshot(path=str(out / f'header-{width}-{theme}.png'), animations='disabled')
                context.close()
        print('Header: both real streak consumers, cap boundaries, 33/0 breadth, 0/1/2 badges, signed long returns, four widths and two themes passed')
        # Inline flat counts: real CSS geometry, including overflow and missing states.
        inline_cases = [(10, 1, 11, 0), (10, 1, 11, 1), (33, 0, 0, 0),
                        (33, 33, 33, 0), (333, 333, 333, 0), (0, 23, 0, 0),
                        (0, 0, 0, 23), (0, 0, 0, 0)]
        for width in [320, 390, 768, 1440]:
            for theme in ['light', 'dark']:
                context = browser.new_context(viewport={'width': width, 'height': 1000}, reduced_motion='reduce')
                page = context.new_page()
                for up, flat, down, missing in inline_cases:
                    page.goto(origin + '/?sector&counts=' + ','.join(map(str, (up, flat, down, missing))) + ('&dark' if theme == 'dark' else ''))
                    page.wait_for_function('!!window.patchSector')
                    if not up + flat + down + missing:
                        page.get_by_text('No stock data yet', exact=True).wait_for()
                        assert page.locator('[data-testid="sector-header-breadth"]').count() == 0
                        continue
                    block = page.locator('[data-testid="sector-header-breadth"]')
                    block.wait_for()
                    for name, value in [('EV', 24.62), ('Electric Vehicles and Advanced Transportation Infrastructure', 123456.78), ('Very Long Multiline Sector Title for Emerging Global Transportation and Energy Infrastructure', -123456.78)]:
                        page.evaluate('([name,quarter_pct,breadth_3m])=>window.patchSector({name,quarter_pct,breadth_3m})', [name, value, None if not up + flat + down else 67])
                        page.wait_for_timeout(180)  # Finish the sheet entrance before measuring/capturing.
                        geometry = block.evaluate('''el=>{
                            const r=e=>{const b=e.getBoundingClientRect();return {top:b.top,bottom:b.bottom,left:b.left,right:b.right}};
                            return {width:el.offsetWidth, height:el.offsetHeight, rows:el.children.length, counts:[...el.firstElementChild.children].map(r),
                                lines:[...el.children].map(r), fits:el.scrollWidth<=el.clientWidth,
                                texts:[...el.firstElementChild.children].map(e=>e.textContent)};
                        }''')
                        assert geometry['texts'] == [str(up)+'↑'] + ([str(flat)+' flat'] if flat else []) + [str(down)+'↓'], geometry
                        assert geometry['rows'] == 3, geometry  # Counts, bar, caption; never a fourth line.
                        assert [round(r['bottom'] - r['top']) for r in geometry['lines'][:3]] == [13, 6, 10], geometry  # Exact no-flat baseline heights.
                        assert round(geometry['lines'][2]['bottom'] - geometry['lines'][0]['top']) == 41, geometry
                        assert geometry['height'] == 41, geometry
                        assert all(a['bottom'] < b['top'] for a, b in zip(geometry['lines'], geometry['lines'][1:])), geometry
                        assert geometry['fits'], geometry
                        tops = [r['top'] for r in geometry['counts']]
                        assert max(tops) - min(tops) < 1, geometry
                        for left, right in zip(geometry['counts'], geometry['counts'][1:]):
                            assert left['right'] <= right['left'], geometry
                        if max(up, flat, down) <= 33 and flat <= 1:
                            assert geometry['width'] == 104, geometry
                        caption = block.locator(':scope > span').last
                        assert caption.evaluate('''el=>{const range=document.createRange();range.selectNodeContents(el);const t=range.getBoundingClientRect(),b=el.previousElementSibling.getBoundingClientRect();return Math.abs((t.left+t.right-b.left-b.right)/2)<1}'''), 'Caption text midpoint must match bar midpoint'
                        base = 'Breadth n/a' if not up + flat + down else '67%'
                        expected = base + (f' · {missing} n/a' if missing else ' breadth')
                        assert caption.inner_text() == expected
                        if missing:
                            description = f'{missing} ' + ('asset has' if missing == 1 else 'assets have') + ' no data for this period'
                            assert caption.get_attribute('title') == description
                            assert caption.get_attribute('aria-label') == ('Breadth n/a' if not up + flat + down else '67% breadth') + '; ' + description
                            assert description in caption.aria_snapshot()
                        else:
                            assert caption.get_attribute('title') is None
                            assert caption.get_attribute('aria-label') is None
                        row = page.locator('[data-testid="sector-return-breadth"]')
                        assert row.evaluate('(el)=>el.scrollWidth<=el.clientWidth')
                        assert row.evaluate('(el)=>{const a=el.firstElementChild.getBoundingClientRect(),b=el.lastElementChild.getBoundingClientRect();return b.top>=a.bottom || b.left>=a.right}')
                        title = page.locator('h2')
                        assert title.evaluate('(el)=>el.scrollWidth<=el.clientWidth')
                        assert title.evaluate('(el)=>el.getBoundingClientRect().bottom<=el.nextElementSibling.getBoundingClientRect().top')
                        assert title.evaluate('(el)=>{const range=document.createRange();range.selectNodeContents(el);const t=range.getBoundingClientRect(),b=el.parentElement.querySelector("button").getBoundingClientRect();return t.right<=b.left || t.top>=b.bottom}')
                        bars = page.locator('[data-testid="holding-breadth"] > span').evaluate_all('(els)=>els.map(e=>parseFloat(e.style.width))')
                        total = up + flat + down + missing
                        assert abs(bars[0] - up / total * 100) < 0.001 and abs(bars[1] - down / total * 100) < 0.001
                        if (up, flat, down, missing) in [(10, 1, 11, 0), (10, 1, 11, 1)]:
                            page.screenshot(path=str(out / f'inline-{width}-{theme}-{value}-missing{missing}.png'), animations='disabled')
                context.close()
        print('Inline flat: 8 population cases × 3 titles/returns × 4 widths × 2 themes; count top alignment, exactly three 41px rows, accessible integrated missing caption, neutral ratios, title/pill/count non-overlap passed')
        # Signed formatting and symmetric raw momentum boundaries, actual components.
        for theme in ['light', 'dark']:
            context = browser.new_context(viewport={'width':390,'height':1000}, reduced_motion='reduce')
            page = context.new_page()
            page.goto(origin + '/?sector&holdingReturn=-0.04' + ('&dark' if theme == 'dark' else ''))
            page.locator('[data-benchmark-row]').first.wait_for()
            asset = page.get_by_role('button').filter(has_text='AAPL').first
            assert '0.0%' in asset.inner_text() and '−0.0%' not in asset.inner_text()
            assert '−12.0%' in page.get_by_role('button').filter(has_text='DOWN').first.inner_text()
            page.evaluate("window.updateSector([{ticker:'^GSPC',name:'S&P 500',quarter_pct:-0.15},{ticker:'^IXIC',name:'Nasdaq',quarter_pct:0.15}])")
            assert '−0.2%' in page.locator('[data-benchmark-row="S&P 500"]').inner_text()
            assert '+0.2%' in page.locator('[data-benchmark-row="Nasdaq"]').inner_text()
            for value, text in [(-0.004,'0.00%'),(0.004,'0.00%'),(-0.005,'−0.01%'),(0.005,'+0.01%'),(-0.02,'−0.02%')]:
                page.evaluate('(v)=>window.patchSector({quarter_pct:v,prev_quarter_pct:null})', value)
                assert text in page.locator('[data-testid="sector-return-breadth"] button').inner_text()
                if value == -0.02:
                    assert '0.0%' in page.locator('[data-benchmark-row="Sector avg"]').inner_text()
            for value in [-0.051,-0.05,-0.049,0,0.049,0.05,0.051]:
                page.evaluate('(v)=>window.patchSector({quarter_pct:v,prev_quarter_pct:0,streak:0})',value)
                badge = page.locator('[data-testid="sector-header-badges"] > span')
                flat = abs(value)<0.05
                expected = 'Mom Flat' if flat else ('Mom Down ↓ −0.1%' if value<0 else 'Mom Up ↑ +0.1%')
                assert (badge.text_content() or '').strip() == expected, (value,badge.text_content())
                classes = badge.get_attribute('class') or ''
                assert ('text-slate-600' if flat else 'text-rose-800' if value<0 else 'text-emerald-800') in classes
                page.screenshot(path=str(out / f'signed-{theme}-{value}.png'),animations='disabled')
            page.evaluate('window.patchSector({quarter_pct:Infinity,prev_quarter_pct:0})')
            assert '—' in page.locator('[data-testid="sector-return-breadth"] button').inner_text()
            assert page.locator('[data-testid="sector-header-badges"] > span').count() == 0
            context.close()
        print('Signed polish: true minus across popup/benchmark/list, zero suppression at both precisions, original row precision, symmetric strict momentum boundaries and matching colors passed')
        # Sector popup polish: real DOM, keyboard, stable geometry, responsive screenshots.
        for width in [320, 390, 768, 1440]:
            for theme in ['light', 'dark']:
                context = browser.new_context(viewport={'width': width, 'height': 1000}, reduced_motion='reduce')
                page = context.new_page()
                page.goto(origin + '/?sector' + ('&dark' if theme == 'dark' else ''))
                toggle = page.locator('button[aria-controls="benchmark-more"]')
                toggle.wait_for()
                page.locator('[data-testid="sector-header-breadth"]').get_by_text('67% · 1 n/a', exact=True).wait_for()
                assert page.locator('[data-benchmark-row]:not(#benchmark-more [data-benchmark-row])').count() == 3
                assert page.locator('#benchmark-more').get_attribute('inert') == ''
                assert page.locator('#benchmark-more').get_attribute('aria-hidden') == 'true'
                assert page.locator('#benchmark-more').evaluate('(el)=>getComputedStyle(el).transitionProperty === "none"')
                assert page.locator('#benchmark-more button, #benchmark-more a, #benchmark-more [tabindex]').count() == 0
                assert page.get_by_text('10↑', exact=True).is_visible()
                assert page.get_by_text('11↓', exact=True).is_visible()
                assert page.get_by_text('1 flat', exact=False).is_visible()
                widths = page.locator('[data-benchmark-row="S&P 500"] [data-return-bar]').evaluate_all('(els)=>els.map(el=>el.style.width)')
                page.screenshot(path=str(out / f'popup-{width}-{theme}-collapsed.png'), animations='disabled')
                toggle.focus(); page.keyboard.press('Enter')
                assert toggle.get_attribute('aria-expanded') == 'true'
                assert page.locator('#benchmark-more').get_attribute('inert') is None
                assert page.locator('[data-benchmark-row]:visible').count() == 7
                assert widths == page.locator('[data-benchmark-row="S&P 500"] [data-return-bar]').evaluate_all('(els)=>els.map(el=>el.style.width)')
                assert page.locator('[data-benchmark-row]').evaluate_all('(rows)=>rows.every(r=>r.getBoundingClientRect().right<=innerWidth)')
                page.screenshot(path=str(out / f'popup-{width}-{theme}-expanded.png'))
                page.keyboard.press('Space')
                assert toggle.get_attribute('aria-expanded') == 'false'
                assert toggle.evaluate('(el)=>el===document.activeElement')
                # Sector identity and period transitions remount comparison state.
                toggle.click(); page.evaluate('window.changeSector(2)')
                assert toggle.get_attribute('aria-expanded') == 'false'
                toggle.click()
                page.get_by_role('button').filter(has_text='3M Avg').click()
                page.get_by_role('button', name='1 Day', exact=True).click()
                assert toggle.get_attribute('aria-expanded') == 'false'
                toggle.click(); page.keyboard.press('Escape')
                page.get_by_text('Parent closed', exact=True).wait_for()
                page.evaluate('window.reopenSector()')
                assert toggle.get_attribute('aria-expanded') == 'false'
                # Missing either preferred index falls back to input order, deduped.
                page.evaluate("window.updateSector([{ticker:'OTHER',name:'Other',quarter_pct:-4},{ticker:'^IXIC',name:'Nasdaq',quarter_pct:2},{ticker:'OTHER',name:'Duplicate',quarter_pct:1}])")
                assert page.locator('[data-benchmark-row]').count() == 3
                assert page.get_by_role('button', name='Show 4 more benchmarks').count() == 0
                page.evaluate('window.updateSector([])')
                assert page.locator('[data-benchmark-row]').count() == 0
                page.evaluate("window.updateSector([{ticker:'ONE',name:'One',quarter_pct:0}])")
                assert page.locator('[data-benchmark-row]').count() == 2
                context.close()
        print('popup: 320/390/768/1440 light/dark, 23 holdings, six benchmarks, keyboard, counts, fixed scale, fallback, resets passed')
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
            sheet = page.get_by_role('dialog', name=re.compile('^Share '))
            sheet.wait_for()
            page.wait_for_function("[...document.querySelectorAll('[role=dialog][aria-label^=Share] button')].some(b=>b.textContent.includes('Download')&&!b.disabled)")
            assert page.locator('[inert]:not(#benchmark-more)').count() == 1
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
                    page.wait_for_function("[...document.querySelectorAll('[role=dialog][aria-label^=Share] button')].some(b=>b.textContent.includes('Download')&&!b.disabled)")
            page.screenshot(path=str(out / ('sector-mobile-sheet.png' if mobile else 'sector-desktop-sheet.png')))
            for period in ['1D', '1W', '1M', '3M', '6M', 'YTD', '1Y', '5Y']:
                sheet.get_by_role('button', name=period, exact=True).click()
                page.wait_for_function("[...document.querySelectorAll('[role=dialog][aria-label^=Share] button')].some(b=>b.textContent.includes('Download')&&!b.disabled)")
            page.keyboard.press('Escape')
            sheet.wait_for(state='detached')
            page.wait_for_function("document.activeElement?.getAttribute('aria-label')==='Share Technology sector snapshot'")
            assert page.locator('[inert]:not(#benchmark-more)').count() == 0
            assert page.evaluate("document.body.style.position==='fixed'")
            row = page.get_by_role('button').filter(has_text='AAPL')
            row.focus(); page.keyboard.press('Enter')
            page.get_by_role('button', name='Share AAPL snapshot').wait_for()
            assert page.locator('[inert]:not(#benchmark-more)').count() == 1
            page.get_by_role('button', name='Share AAPL snapshot').click()
            page.get_by_role('dialog', name=re.compile('^Share ')).wait_for()
            assert page.locator('[inert]:not(#benchmark-more)').count() == 2
            page.keyboard.press('Escape')
            page.get_by_role('dialog', name=re.compile('^Share ')).wait_for(state='detached')
            page.keyboard.press('Escape')
            page.get_by_role('button', name='Share AAPL snapshot').wait_for(state='detached')
            assert trigger.is_visible()
            assert page.evaluate("document.body.style.position==='fixed'")
            # Simulate session expiry/unmount with child modal still mounted.
            row.click()
            page.get_by_role('button', name='Share AAPL snapshot').click()
            page.get_by_role('dialog', name=re.compile('^Share ')).wait_for()
            page.evaluate('window.endSession()')
            page.get_by_text('Parent closed', exact=True).wait_for()
            assert page.get_by_role('dialog', name=re.compile('^Share ')).count() == 0
            assert page.locator('[inert]:not(#benchmark-more)').count() == 0
            assert page.evaluate("document.body.style.position==='' && document.body.style.overflow===''")
            assert not errors, errors
            context.close()
            print(('mobile' if mobile else 'desktop') + ': sector PNG light/dark, all eight periods, focus/inert, nested asset Escape, scroll and session teardown passed')
        # Individual Market Pulse: real six-card component, sheet and canvas.
        pulse_names = ['S&P 500', 'Nasdaq', 'Dow', 'Intl Dev', 'BTC', 'DXY']
        pulse_symbols = ['^GSPC', '^IXIC', '^DJI', 'EFA', 'BTC-USD', 'DX-Y.NYB']
        pulse_slugs = ['gspc', 'ixic', 'dji', 'efa', 'btc-usd', 'dx-y.nyb']
        pulse_prices = ['6,123.45', '20,123.40', '44,123.00', '$98.10', '$102,345.67', '103.45']
        instrumentation = """
          window.activeBlobs=new Set();window.canvasTexts=[];
          const create=URL.createObjectURL.bind(URL), revoke=URL.revokeObjectURL.bind(URL);
          URL.createObjectURL=b=>{const u=create(b);activeBlobs.add(u);return u};
          URL.revokeObjectURL=u=>{activeBlobs.delete(u);revoke(u)};
          const context=HTMLCanvasElement.prototype.getContext;
          HTMLCanvasElement.prototype.getContext=function(...args){const c=context.apply(this,args);if(c&&!c.recorded){c.recorded=true;const text=[];window.canvasTexts.push(text);const fill=c.fillText.bind(c);c.fillText=(s,...a)=>{text.push(s);fill(s,...a)}}return c};
          const blob=HTMLCanvasElement.prototype.toBlob;
          HTMLCanvasElement.prototype.toBlob=function(cb,...a){blob.call(this,b=>setTimeout(()=>cb(b),window.renderDelay||0),...a)};
        """
        for mobile in [False, True]:
            context = browser.new_context(viewport={'width': 375 if mobile else 1280, 'height': 812 if mobile else 1000}, accept_downloads=True)
            context.add_init_script(instrumentation)
            page = context.new_page()
            errors, requests = [], []
            page.on('pageerror', lambda err: errors.append(str(err)))
            page.on('request', lambda request: requests.append(request.url))
            page.goto(origin + '/?pulse')
            cards = page.locator('.bench-tile')
            assert cards.count() == 6
            original = cards.all_text_contents()
            assert [card.split('Share ')[-1] for card in cards.evaluate_all('(els)=>els.map(el=>el.getAttribute("aria-label"))')] == [n+' market pulse snapshot' for n in pulse_names]
            if mobile:
                boxes = [box for i in range(6) if (box := cards.nth(i).bounding_box()) is not None]
                assert len(boxes) == 6
                assert boxes[0]['y'] == boxes[1]['y'] < boxes[2]['y'] == boxes[3]['y'] < boxes[4]['y'] == boxes[5]['y']
            for i, name in enumerate(pulse_names):
                trigger = page.get_by_role('button', name='Share '+name+' market pulse snapshot', exact=True)
                trigger.focus()
                page.keyboard.press('Enter' if i % 2 == 0 else 'Space')
                sheet = page.get_by_role('dialog', name='Share '+name+' market pulse snapshot', exact=True)
                sheet.wait_for()
                assert page.get_by_role('dialog', name=re.compile('^Share ')).count() == 1
                assert page.locator('#root').evaluate('(el)=>el.inert')
                assert page.evaluate("document.body.style.position==='fixed'")
                page.wait_for_function("!!document.querySelector('[role=dialog][aria-label^=Share] img') && [...document.querySelectorAll('[role=dialog][aria-label^=Share] button')].some(b=>b.textContent.includes('Download')&&!b.disabled)")
                assert sheet.evaluate('(el)=>el.contains(document.activeElement)')
                buttons = sheet.get_by_role('button')
                buttons.last.focus(); page.keyboard.press('Tab')
                assert sheet.get_by_role('button', name='Close', exact=True).evaluate('(el)=>el===document.activeElement')
                for theme in ['light', 'dark']:
                    texts = page.evaluate('window.canvasTexts.at(-1)')
                    assert name in texts and pulse_prices[i] in texts
                    assert pulse_symbols[i] not in texts
                    for symbol in pulse_symbols:
                        if symbol != pulse_symbols[i]: assert symbol not in texts
                    assert ('Data timestamp unavailable' in texts) == (i == 5)
                    with page.expect_download() as dl:
                        sheet.get_by_role('button', name='Download image').click()
                    assert dl.value.suggested_filename == 'eagleview-market-pulse-'+pulse_slugs[i]+'-3M.png'
                    dl.value.save_as(out / ('pulse-'+('mobile-' if mobile else 'desktop-')+pulse_slugs[i]+'-'+theme+'.png'))
                    if mobile and i == 0:
                        page.screenshot(path=str(out / ('pulse-mobile-sheet-'+theme+'.png')))
                    if theme == 'light':
                        sheet.get_by_role('button', name='Toggle snapshot theme').click()
                        page.wait_for_function("[...document.querySelectorAll('[role=dialog][aria-label^=Share] button')].some(b=>b.textContent.includes('Download')&&!b.disabled)")
                for period in ['1D','1W','1M','3M','6M','YTD','1Y','5Y']:
                    sheet.get_by_role('button', name=period, exact=True).click()
                    page.wait_for_function("[...document.querySelectorAll('[role=dialog][aria-label^=Share] button')].some(b=>b.textContent.includes('Download')&&!b.disabled)")
                    assert pulse_prices[i] in page.evaluate('window.canvasTexts.at(-1)')
                    assert cards.all_text_contents() == original
                # Render races must hide old previews and disable old exports.
                page.evaluate('window.renderDelay=250')
                sheet.get_by_role('button', name='1D', exact=True).click()
                assert sheet.get_by_role('button', name='Download image').is_disabled()
                assert sheet.locator('img').count() == 0
                sheet.get_by_role('button', name='1W', exact=True).click()
                sheet.get_by_role('button', name='YTD', exact=True).click()
                page.wait_for_function("[...document.querySelectorAll('[role=dialog][aria-label^=Share] button')].some(b=>b.textContent.includes('Download')&&!b.disabled)")
                with page.expect_download() as dl:
                    sheet.get_by_role('button', name='Download image').click()
                assert dl.value.suggested_filename.endswith('-YTD.png')
                page.evaluate('window.renderDelay=0')
                page.keyboard.press('Escape')
                sheet.wait_for(state='detached')
                page.wait_for_function('(label)=>document.activeElement?.getAttribute("aria-label")===label', arg='Share '+name+' market pulse snapshot')
                assert page.locator('[inert]:not(#benchmark-more)').count() == 0
                assert page.evaluate("document.body.style.position==='' && document.body.style.overflow==='' && activeBlobs.size===0")
                assert cards.all_text_contents() == original
            # Full session teardown during a pending render releases locks/URLs.
            cards.first.click()
            page.get_by_role('dialog', name=re.compile('^Share ')).wait_for()
            page.evaluate('window.renderDelay=350')
            page.get_by_role('button', name='1D', exact=True).click()
            page.evaluate('window.endSession()')
            page.get_by_text('Parent closed', exact=True).wait_for()
            page.wait_for_timeout(450)
            assert page.get_by_role('dialog', name=re.compile('^Share ')).count() == 0 and page.locator('[inert]:not(#benchmark-more)').count() == 0
            assert page.evaluate("document.body.style.position==='' && document.body.style.overflow==='' && activeBlobs.size===0")
            assert not [u for u in requests if '/api/' in u], requests
            assert not errors, errors
            context.close()
            print(('mobile' if mobile else 'desktop')+': all six independent Pulse exports in both themes; keyboard, eight periods, units, invariant dashboard, races, focus/scroll/URL/session cleanup passed')
        context = browser.new_context(viewport={'width':375,'height':812}, accept_downloads=True)
        context.add_init_script(instrumentation)
        page = context.new_page()
        page.goto(origin+'/?pulse-dark')
        page.locator('.bench-tile').first.click()
        sheet=page.get_by_role('dialog', name=re.compile('^Share '))
        sheet.wait_for()
        page.wait_for_function("!!document.querySelector('[role=dialog][aria-label^=Share] img')")
        assert (sheet.get_by_role('button',name='Toggle snapshot theme').text_content() or '').strip()=='Dark'
        page.screenshot(path=str(out/'pulse-mobile-dark-app-sheet.png'))
        page.evaluate("Object.defineProperty(navigator,'clipboard',{value:{write:async()=>{throw Error('Permission denied')}}})")
        with page.expect_download() as dl: sheet.get_by_role('button',name='Copy image').click()
        assert dl.value.suggested_filename=='eagleview-market-pulse-gspc-3M.png'
        page.wait_for_function("[...document.querySelectorAll('[role=dialog][aria-label^=Share] button')].some(b=>b.textContent.includes('Download')&&!b.disabled)")
        # Input refresh, same instrument and period: no export of prior data.
        page.evaluate("window.renderDelay=250;window.updatePulse(window.pulseFixture.map(row=>({...row,price:null,quarter_pct:Infinity,updated_at:null})))")
        assert sheet.get_by_role('button',name='Download image').is_disabled()
        assert sheet.locator('img').count()==0
        page.wait_for_function("!!document.querySelector('[role=dialog][aria-label^=Share] img')")
        texts=page.evaluate('window.canvasTexts.at(-1)')
        assert 'N/A' in texts and 'Data timestamp unavailable' in texts and '6,123.45' not in texts
        with page.expect_download() as dl: sheet.get_by_role('button',name='Download image').click()
        dl.value.save_as(out/'pulse-missing.png')
        # A canvas failure must disable export, and a later valid render recovers.
        page.evaluate("window.savedContext=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=()=>null")
        sheet.get_by_role('button',name='1D',exact=True).click()
        page.get_by_role('alert').wait_for()
        assert sheet.get_by_role('button',name='Download image').is_disabled()
        page.evaluate('HTMLCanvasElement.prototype.getContext=window.savedContext;window.renderDelay=0')
        sheet.get_by_role('button',name='1W',exact=True).click()
        page.wait_for_function("!!document.querySelector('[role=dialog][aria-label^=Share] img')")
        assert sheet.get_by_role('button',name='Download image').is_enabled()
        sheet.get_by_role('button',name='Close',exact=True).click()
        sheet.wait_for(state='detached')
        assert page.evaluate("activeBlobs.size===0 && document.body.style.position==='' && !document.querySelector('[inert]')")
        context.close()
        print('Pulse dark app theme, same-instrument input refresh, missing data, canvas failure/recovery passed')
        # Native cancel, busy operation and auth unmount on shared stored sheet.
        context = browser.new_context(accept_downloads=True)
        context.add_init_script(instrumentation + "Object.defineProperty(navigator,'canShare',{value:()=>true});Object.defineProperty(navigator,'share',{configurable:true,value:()=>new Promise((resolve,reject)=>{window.rejectShare=reject})});")
        page = context.new_page()
        downloads=[]
        page.on('download', lambda value: downloads.append(value))
        page.goto(origin+'/?pulse')
        page.locator('.bench-tile').first.click()
        share=page.get_by_role('button',name='Share',exact=True)
        share.wait_for()
        page.wait_for_function("[...document.querySelectorAll('[role=dialog][aria-label^=Share] button')].some(b=>b.textContent.trim()==='Share'&&!b.disabled)")
        share.click()
        assert share.is_disabled()
        assert page.get_by_role('button',name='1D',exact=True).is_disabled()
        page.evaluate("window.rejectShare(new DOMException('Cancelled','AbortError'))")
        page.wait_for_function("[...document.querySelectorAll('[role=dialog][aria-label^=Share] button')].some(b=>b.textContent.trim()==='Share'&&!b.disabled)")
        assert not downloads
        page.evaluate("Object.defineProperty(navigator,'share',{value:async()=>{throw Error('Unavailable')},configurable:true})")
        with page.expect_download() as dl: share.click()
        assert dl.value.suggested_filename=='eagleview-market-pulse-gspc-3M.png'
        page.wait_for_function("[...document.querySelectorAll('[role=dialog][aria-label^=Share] button')].some(b=>b.textContent.trim()==='Share'&&!b.disabled)")
        page.evaluate("Object.defineProperty(navigator,'share',{value:()=>new Promise((resolve,reject)=>{window.rejectShare=reject})})")
        share.click()
        page.evaluate("window.updatePulse(window.pulseFixture.map(row=>({...row,quarter_pct:123})))")
        page.wait_for_function("!!document.querySelector('[role=dialog][aria-label^=Share] img')")
        page.evaluate("window.rejectShare(Error('Unavailable after input refresh'))")
        page.wait_for_function("[...document.querySelectorAll('[role=dialog][aria-label^=Share] button')].some(b=>b.textContent.trim()==='Share'&&!b.disabled)")
        assert len(downloads)==1, 'Input refresh must not download stale action content'
        share.click()
        page.evaluate('window.endSession()')
        page.get_by_text('Parent closed',exact=True).wait_for()
        page.evaluate("window.rejectShare(Error('Unavailable after logout'))")
        page.wait_for_timeout(100)
        assert len(downloads)==1
        assert page.evaluate("activeBlobs.size===0 && document.body.style.position==='' && !document.querySelector('[inert]')")
        context.close()
        print('Pulse native cancel/busy/fallback and post-unmount action isolation passed')
        # Exercise the real canvas methods with extreme signed data and long names.
        context = browser.new_context()
        page = context.new_page()
        page.goto(origin + '/?pulse')
        for missing in [False, True]:
            for theme in ['light', 'dark']:
                images = page.evaluate('''async ({missing,theme})=>{
                    const s=req('lib/sectorSnapshot.ts'), b=req('lib/benchmarkSnapshot.ts');
                    const values=missing?Array(8).fill(null):[125.25,-345.67,0.01,-0.02,null,1234567.89,-98765.43,9999999.99];
                    const returns=s.SECTOR_PERIODS.map((label,i)=>({label,value:values[i],selected:i===7}));
                    const data={name:'Very long sector name with multiple investment categories',periodLabel:'5Y',periodName:'5 Years',returns,value:values[7],rank:null,rankChange:null,momentum:null,breadth:null,up:0,down:0,alpha:null,leaders:[],laggards:[],theme,asOf:null};
                    const blobs=[await s.renderSectorSnapshot(data),await b.renderBenchmarkSnapshot({...data,ticker:'BTC-USD',unit:'Bitcoin price · USD',price:'$102,345.67'})];
                    return await Promise.all(blobs.map(blob=>new Promise(resolve=>{const r=new FileReader();r.onload=()=>resolve(r.result.split(',')[1]);r.readAsDataURL(blob)})));
                }''', {'missing': missing, 'theme': theme})
                for kind, image in zip(['sector', 'pulse'], images):
                    (out / f'{kind}-{"missing" if missing else "extreme"}-{theme}.png').write_bytes(base64.b64decode(image))
        context.close()
        print('Real canvas extreme signed/long-label/large-5Y and all-missing exports generated in both themes')
        context = browser.new_context(timezone_id='Asia/Tokyo')
        context.add_init_script("""window.assetDraws=[];const fill=CanvasRenderingContext2D.prototype.fillText;CanvasRenderingContext2D.prototype.fillText=function(s,x,y,...args){window.assetDraws.push({s,x,y,width:this.measureText(s).width,font:this.font});return fill.call(this,s,x,y,...args)}""")
        page = context.new_page()
        page.goto(origin)
        for name, price, baseline in [('positive',41.72,41),('negative',41.72,42.44),('long',12345.67,12000),('penny',0.1234,0.12),('small',3.72,3),('intel',6669.83,6669),('boundary',0.99999,0.99),('huge',999999999999999.9,999999999999999.9),('missing',None,None)]:
            for theme in ['light','dark']:
                image = page.evaluate('''async ({name,price,baseline,theme})=>{
                    window.assetDraws=[];
                    const t=Date.parse('2026-12-08T03:30:00Z')/1000;
                    const blob=await window.renderSnapshot({ticker:name==='long'?'LONGTICKER'.repeat(10):name.toUpperCase(),company:name==='long'?'Very long international company name '.repeat(8):name==='intel'?'Intel Corporation':'International diversified investment company group name!',sector:'Technology and diversified international investment sector',range:'1D',fallbackPrice:null,history:price===null?null:{range:'1D',timezone:'Asia/Tokyo',price,previousClose:baseline,points:[[t-120,baseline],[t-60,price*1.01],[t,price]]},theme,perf:['1D','1W','1M','3M','6M','YTD'].map(label=>({label,value:1.23})),date:new Date()});
                    return await new Promise(resolve=>{const r=new FileReader();r.onload=()=>resolve(r.result.split(',')[1]);r.readAsDataURL(blob)});
                }''', dict(name=name,price=price,baseline=baseline,theme=theme))
                (out / f'asset-{name}-{theme}.png').write_bytes(base64.b64decode(image))
                assert page.evaluate('''price=>{
                    const d=window.assetDraws;
                    const expected=price===null?'—':price.toLocaleString('en-US',{minimumFractionDigits:price>=1?2:4,maximumFractionDigits:price>=1?2:4});
                    const hero=d.find(t=>t.s===expected&&t.y>230&&t.y<340), sign=d.find(t=>t.s==='$');
                    return !!hero&&hero.x+hero.width<=1008.01&&(!sign||sign.x+sign.width<hero.x)&&d.filter(t=>t.y===104).every(t=>t.x+t.width<=938)&&d.filter(t=>/^(High|Low) /.test(t.s)).every(t=>t.y>476&&t.y<1024)&&d.filter(t=>t.y===1070).length===(price===null?0:3);
                }''', price), (name, theme)
        context.close()
        print('Asset positive/negative/long/56-character company/penny/3.72/6669.83/raw-boundary/huge/missing real exports and measured drawing bounds, both themes, Tokyo browser timezone passed')
        browser.close()
        print('Mock native cancellation, share/copy rejection download fallbacks, canvas failure recovery passed')
finally:
    server.shutdown()
