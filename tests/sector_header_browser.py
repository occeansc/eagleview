"""Real-component/CSS header fit regression; generate share harness first.
Usage: python3 tests/sector_header_browser.py OUT [--baseline]
"""
import functools
import http.server
import json
import pathlib
import sys
import threading
from typing import Any
from playwright.sync_api import sync_playwright

out = pathlib.Path(sys.argv[1]).resolve()
baseline = '--baseline' in sys.argv
server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(out)))
threading.Thread(target=server.serve_forever, daemon=True).start()
origin = f'http://127.0.0.1:{server.server_port}'
periods = dict(zip(['1D','1W','1M','3M','6M','YTD','1Y','5Y'], ['day','week','month','quarter','half_year','ytd','year','five_year']))
measure = '''el=>{const rect=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom}};return {row:rect(el),pill:rect(el.querySelector('button')),breadth:rect(el.lastElementChild),overflow:el.scrollWidth>el.clientWidth}}'''
checks = 0
try:
    with sync_playwright() as p:
        engines: list[tuple[str, Any, dict[str, Any]]] = [('chromium',p.chromium,dict(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']))]
        if pathlib.Path(p.webkit.executable_path).exists():
            engines.append(('webkit',p.webkit,{}))
        else:
            print('WebKit unavailable: installed Playwright has no WebKit binary; physical Safari not verified')
        for engine, launcher, opts in engines:
            browser = launcher.launch(headless=True, **opts)
            for width in ([390] if baseline else [320,375,390,414,768,1440]):
                for dark in ([False] if baseline else [False,True]):
                    page = browser.new_page(viewport=dict(width=width,height=1000),reduced_motion='reduce')
                    errors=[]
                    page.on('pageerror',lambda error: errors.append(str(error)))
                    page.goto(origin+'/?sector&header&counts=25,0,8,0'+('&dark' if dark else ''))
                    page.locator('[data-testid="sector-header-breadth"]').wait_for()
                    page.evaluate("window.patchSector({name:'Semiconductors',stock_count:33,quarter_pct:27.18,ytd_pct:27.18,prev_ytd_pct:28.08,prev_quarter_pct:28.08,...Object.fromEntries(['1d','1w','1m','3m','6m','ytd','1y','5y'].map(p=>['breadth_'+p,76])),streak:1565})")
                    row=page.locator('[data-testid="sector-return-breadth"]')
                    row.locator('button').click()
                    row.locator('button').nth(6).click()
                    page.wait_for_timeout(220)
                    geometry=row.evaluate(measure)
                    if width == 390:
                        print(('BASELINE' if baseline else 'AFTER')+' '+json.dumps(geometry), flush=True)
                    page.screenshot(path=str(out/f'{engine}-exact-{width}-{ "dark" if dark else "light"}.png'))
                    if baseline:
                        print('BASELINE '+json.dumps(geometry))
                        assert geometry['breadth']['y']>=geometry['pill']['bottom'], geometry
                        continue
                    assert geometry['breadth']['width']==104 and geometry['breadth']['height']==41,geometry
                    assert '+27.18%' in row.locator('button').text_content()
                    assert 'YTD Avg' in row.locator('button').text_content()
                    assert '25↑' in row.text_content() and '8↓' in row.text_content()
                    assert '76% breadth' in row.text_content()
                    assert 'Mom Down ↓ −0.9%' in page.locator('[data-testid="sector-header-badges"]').text_content()
                    assert '500+ syncs' in page.locator('[data-testid="sector-header-badges"]').text_content()
                    for period,field in periods.items():
                        row.locator('button').click()
                        row.locator('button').nth(list(periods).index(period)+1).click()
                        for value in [0,10.18,-10.18,27.18,-27.18,100.18,-100.18,1000.18,-1000.18,123456789.18,-123456789.18]:
                            page.evaluate('([field,value])=>window.patchSector({[field+"_pct"]:value})',[field,value])
                            g=row.evaluate(measure)
                            assert not g['overflow'],(width,period,value,g)
                            a,b=g['pill'],g['breadth']
                            same=abs((a['y']+a['height']/2)-(b['y']+b['height']/2))<1
                            # Four-digit returns can intentionally wrap at the narrowest width.
                            if abs(value)<100 or (width>=375 and abs(value)<1000) or (width>=414 and abs(value)<10000):
                                assert same,(engine,width,period,value,g)
                            assert b['y']>=a['bottom'] or b['x']>=a['right'],g
                            assert page.locator('[data-testid="sector-header-badges"]').evaluate('(el)=>el.getBoundingClientRect().top>=el.previousElementSibling.getBoundingClientRect().bottom')
                            checks+=1
                    # Explicit missing/flat and intrinsic large-population fallback fixtures.
                    for counts in ['10,1,11,1','333,333,333,1','0,0,0,23','333,333,333,0']:
                        page.goto(origin+'/?sector&counts='+counts+('&dark' if dark else ''))
                        row.wait_for()
                        page.locator('[data-holding-id]').first.wait_for()
                        page.wait_for_timeout(220)  # Finish desktop scale entrance before DOMRect checks.
                        for badges in [0,1,2]:
                            page.evaluate('(n)=>window.patchSector({name:"Very Long Multiline Sector Title for Global Transportation Infrastructure",quarter_pct:-27.18,prev_quarter_pct:n===2?-26.28:null,streak:n?1565:0})',badges)
                            assert page.locator('[data-testid="sector-header-badges"] > span').count()==badges
                            g=row.evaluate(measure)
                            assert not g['overflow'],g
                            if counts.endswith(',0'):
                                assert abs(g['breadth']['height']-41)<0.01,g
                            else:
                                assert page.locator('[data-testid="sector-header-breadth"]').count()==0
                                assert row.locator(':scope > *').count()==1
                            checks+=1
                    assert not errors,errors
                    page.close()
            browser.close()
    print(f'Header geometry checks passed: {checks}')
finally:
    server.shutdown()
