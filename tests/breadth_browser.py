"""Missing-data suppression through the real modal, fetch boundary and period controls."""
import functools
import http.server
import json
import pathlib
import sys
import threading
from playwright.sync_api import sync_playwright

out = pathlib.Path(sys.argv[1]).resolve()
server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(out)))
threading.Thread(target=server.serve_forever, daemon=True).start()
origin = f'http://127.0.0.1:{server.server_port}'
periods = ['1D','1W','1M','3M','6M','YTD','1Y','5Y']
keys = ['1d','1w','1m','3m','6m','ytd','1y','5y']
cases = {
    'complete': '[4,-4,0]', 'one-null': '[4,-4,null]',
    'multiple-null': '[4,null,null]', 'nan': '[4,NaN,-4]',
    'infinity': '[4,Infinity,-Infinity]', 'all-missing': '[null,NaN,Infinity]',
    'empty': '[]', 'flat': '[0,0,0]',
}
checks = 0
try:
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        for width in [390,1440]:
            for dark in [False,True]:
                page = browser.new_page(viewport={'width':width,'height':1000}, reduced_motion='reduce')
                errors=[]
                page.on('pageerror',lambda error: errors.append(str(error)))
                page.goto(origin+'/?sector&counts=25,0,8,0'+('&dark' if dark else ''))
                page.locator('[data-testid="sector-header-breadth"]').wait_for()
                row = page.locator('[data-testid="sector-return-breadth"]')
                seq=1000
                for period,key in zip(periods,keys):
                    row.locator('button').click()
                    row.locator('button').nth(periods.index(period)+1).click()
                    for name,values in cases.items():
                        seq+=1
                        # Exercise the existing request/cache path; all period fields explicitly populated.
                        page.evaluate('''([id,values])=>{const vals=Function('return '+values)();window.holdingsRequest=sector_id=>Promise.resolve({data:vals.map((v,i)=>({id:i+1,sector_id,ticker:'TEST'+i,company_name:'Test '+i,price:100,...Object.fromEntries(['day','week','month','quarter','half_year','ytd','year','five_year'].map(k=>[k+'_pct',v]))}))});window.changeSector(id)}''',[seq,values])
                        page.get_by_role('button',name='Share Technology sector snapshot').wait_for()
                        page.wait_for_function("!document.querySelector('button[aria-label=\"Share Technology sector snapshot\"]').disabled")
                        for stored in ['67','0','null','NaN','Infinity','-1','101']:
                            page.evaluate(f"window.patchSector({{breadth_{key}:{stored}}})")
                            visible = name in ['complete','flat'] and stored in ['67','0']
                            block = page.locator('[data-testid="sector-header-breadth"]')
                            assert block.count()==int(visible),(period,name,stored)
                            assert page.locator('[data-testid="holding-breadth"]').count()==int(visible)
                            if visible:
                                assert block.inner_text().endswith(stored+'% breadth')
                                assert block.evaluate('(el)=>el.offsetHeight===41')
                            else:
                                assert row.locator(':scope > *').count()==1
                                assert row.evaluate('(el)=>el.offsetHeight===el.firstElementChild.offsetHeight')
                                text=row.text_content() or ''
                                assert '↑' not in text and '↓' not in text and 'breadth' not in text.lower()
                                assert 'breadth' not in row.aria_snapshot().lower()
                            checks+=1
                        vals=page.evaluate('Function("return '+values+'")().map(v=>Number.isFinite(v)?v:null)')
                        for i,value in enumerate(vals):
                            spans=page.locator(f'[data-holding-id="{i+1}"] > span')
                            chip=spans.nth(1)
                            klass=chip.get_attribute('class') or ''
                            if value is None:
                                assert 'text-slate-400' in klass and 'rose' not in klass and 'emerald' not in klass
                                assert spans.last.text_content()=='—'
                            else:
                                assert ('text-rose-700' if value<0 else 'text-emerald-700') in klass
                                assert ('text-rose-500' if value<0 else 'text-emerald-600') in (spans.last.get_attribute('class') or '')
                # Screenshot analogues of the reported populations, selected 5Y, then complete YTD.
                row.locator('button').click(); row.locator('button').nth(8).click()
                for title,counts in [('Power','22,0,2,4'),('Semiconductors','22,0,5,6')]:
                    page.goto(origin+'/?sector&counts='+counts+('&dark' if dark else ''))
                    page.locator('[data-holding-id]').first.wait_for()
                    page.evaluate('([name,stock_count])=>window.patchSector({name,stock_count,breadth_5y:null})',[title,sum(map(int,counts.split(',')))])
                    row.locator('button').click(); row.locator('button').nth(8).click()
                    assert page.locator('[data-testid="sector-header-breadth"]').count()==0
                    page.screenshot(path=str(out/f'missing-{title}-{width}-{dark}.png'),animations='disabled')
                page.goto(origin+'/?sector&counts=25,0,8,0'+('&dark' if dark else ''))
                page.locator('[data-holding-id]').first.wait_for()
                page.evaluate("window.patchSector({name:'Semiconductors',stock_count:33,ytd_pct:27.18,breadth_ytd:76})")
                row.locator('button').click();row.locator('button').nth(6).click()
                text=row.text_content() or ''
                assert '25↑' in text and '8↓' in text and '+27.18%' in text
                assert page.locator('[data-testid="sector-header-breadth"]').evaluate('(el)=>el.offsetWidth===104&&el.offsetHeight===41')
                page.screenshot(path=str(out/f'complete-YTD-{width}-{dark}.png'),animations='disabled')
                assert not errors,errors
                page.close()
        browser.close()
    print(json.dumps({'breadth_DOM_checks':checks,'periods':8,'widths':[390,1440],'themes':2,'screenshots':12}))
finally:
    server.shutdown()
