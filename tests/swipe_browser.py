"""Real Chromium CDP touch integration; use the isolated share harness output."""
import functools
import http.server
import pathlib
import sys
import threading
from playwright.sync_api import sync_playwright

out = pathlib.Path(sys.argv[1]).resolve()
server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(out)))
threading.Thread(target=server.serve_forever, daemon=True).start()
origin = f'http://127.0.0.1:{server.server_port}'
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    context = browser.new_context(viewport={'width':390,'height':844}, is_mobile=True, has_touch=True)
    page = context.new_page()
    page.route('**/api/ticker-info/**', lambda r:r.fulfill(json={'description':'Offline fixture'}))
    cdp = context.new_cdp_session(page)
    def swipe(x,y,dx,dy=0):
        cdp.send('Input.dispatchTouchEvent', {'type':'touchStart','touchPoints':[{'x':x,'y':y}]})
        for i in range(1,7):
            cdp.send('Input.dispatchTouchEvent', {'type':'touchMove','touchPoints':[{'x':x+dx*i/6,'y':y+dy*i/6}]})
            page.wait_for_timeout(20)
        cdp.send('Input.dispatchTouchEvent', {'type':'touchEnd','touchPoints':[]})
        page.wait_for_timeout(300)
    page.goto(origin+'/?sector')
    rows = page.locator('[data-holding-id]')
    rows.first.wait_for()
    order = rows.evaluate_all('(els)=>els.map(e=>e.getAttribute("data-holding-id"))')
    # Start on the noninteractive sector title, not an editable/control target.
    title = page.get_by_role('heading',name='Technology',exact=True)
    b = title.bounding_box(); assert b
    # Sector view: a left swipe moves to the NEXT SECTOR (assets open by tapping a row).
    pager=page.get_by_test_id('ticker-pager')
    rows.first.click()
    pager.wait_for()
    assert '1 / 23' in pager.inner_text()
    sheet=page.get_by_role('dialog',name='FIX18 asset')
    sheet.wait_for()
    sheet.evaluate('(e)=>window.originalSheet=e')
    page.keyboard.press('ArrowRight')
    assert '2 / 23' in pager.inner_text()
    assert page.get_by_role('dialog',name='FIX16 asset').evaluate('(e)=>e===window.originalSheet')
    page.keyboard.press('Escape')
    page.wait_for_timeout(100)
    assert page.evaluate('document.activeElement?.getAttribute("data-holding-id")') == order[1]
    page.keyboard.press('Enter')
    pager.wait_for()
    assert '2 / 23' in pager.inner_text()
    page.keyboard.press('ArrowLeft')
    page.keyboard.press('ArrowLeft')
    assert pager.count()==0
    # Sector ⇄ sector: swipe, arrows, bounded ends, stable sheet, fresh data, no asset opened.
    def title_pt():
        t=page.locator('[role=dialog][aria-label$=" sector"]').get_by_role('heading').first.bounding_box(); assert t
        return t['y']+t['height']/2
    def sector_name(): return page.locator('[role=dialog][aria-label$=" sector"]').get_attribute('aria-label')
    page.locator('[role=dialog][aria-label$=" sector"]').evaluate('(e)=>window.originalSector=e')
    assert sector_name()=='Technology sector'
    swipe(280,title_pt(),-140)
    assert sector_name()=='Energy sector' and pager.count()==0
    assert page.locator('[role=dialog][aria-label$=" sector"]').evaluate('(e)=>e===window.originalSector')
    page.get_by_role('heading',name='Energy',exact=True).wait_for()
    assert page.locator('[data-sector-scroll]').evaluate('(e)=>e.scrollTop')==0
    swipe(280,title_pt(),-140)
    assert sector_name()=='Health Care sector'
    swipe(280,title_pt(),-140)               # last sector: bounded, never wraps
    assert sector_name()=='Health Care sector'
    assert page.get_by_role('button',name='Next sector').is_disabled()
    swipe(60,title_pt(),140)
    assert sector_name()=='Energy sector'
    page.wait_for_timeout(450)              # the click guard that follows a completed swipe has lapsed
    page.get_by_role('button',name='Previous sector').click()
    assert sector_name()=='Technology sector'
    assert page.get_by_role('button',name='Previous sector').is_disabled()
    swipe(60,title_pt(),140)                # first sector: bounded
    assert sector_name()=='Technology sector'
    page.locator('[role=dialog][aria-label$=" sector"]').focus()
    page.keyboard.press('ArrowRight')
    assert sector_name()=='Energy sector'
    page.keyboard.press('ArrowLeft')
    assert sector_name()=='Technology sector'
    # An open asset owns the gesture: it pages assets, the sector underneath does not move.
    rows.first.click(); pager.wait_for(); page.wait_for_timeout(500)   # let the asset sheet finish rising
    swipe(250,page.get_by_role('dialog',name='FIX18 asset').bounding_box()['y']+120,-140)
    assert '2 / 23' in pager.inner_text() and sector_name()=='Technology sector'
    page.keyboard.press('Escape'); page.keyboard.press('Escape') if pager.count() else None
    page.wait_for_timeout(100)
    assert pager.count()==0
    # Native vertical scrolling of many actual holding rows, without page movement.
    scroll=page.locator('[data-sector-scroll]')
    sb=scroll.bounding_box(); assert sb
    swipe(200,sb['y']+min(sb['height']-30,260),0,-180)
    assert scroll.evaluate('(e)=>e.scrollTop')>0
    assert page.evaluate('window.scrollY')==0
    # A genuinely scrollable horizontal nested region keeps native touch panning.
    scroll.evaluate('''e=>{e.scrollTop=0;const d=document.createElement('div');d.id='native-horizontal';d.dataset.noSwipe='';d.style.cssText='overflow-x:auto;width:280px;height:60px;touch-action:auto';d.innerHTML='<div style="width:1200px;height:55px;background:#ddd">Native horizontal fixture</div>';e.prepend(d)}''')
    page.wait_for_timeout(500)
    scroll.evaluate('(e)=>e.scrollTop=0')
    page.wait_for_timeout(100)
    h=page.locator('#native-horizontal');hb=h.bounding_box(); assert hb
    swipe(hb['x']+230,hb['y']+25,-150)
    assert h.evaluate('(e)=>e.scrollLeft')>0
    assert pager.count()==0
    # Edge starts (OS back gesture) are left alone.
    swipe(6,b['y']+10,-140)
    assert pager.count()==0 and sector_name()=='Technology sector'
    # Capture actual sector and actual pager, not supplied previews.
    page.locator('#native-horizontal').evaluate('(e)=>e.remove()')
    for width in [320,390,768,1440]:
        page.set_viewport_size({'width':width,'height':1000})
        for dark in [False,True]:
            page.evaluate('(dark)=>document.documentElement.classList.toggle("dark",dark)',dark)
            page.wait_for_timeout(400)
            page.screenshot(path=str(out/f'swipe-sector-{width}-{"dark" if dark else "light"}.png'))
            rows.first.click()
            pager.wait_for()
            page.wait_for_timeout(400)
            page.screenshot(path=str(out/f'swipe-asset-{width}-{"dark" if dark else "light"}.png'))
            page.keyboard.press('Escape')
    page.emulate_media(reduced_motion='reduce')
    rows.first.click()
    page.keyboard.press('ArrowRight')
    assert page.locator('[data-ticker-scroll]').evaluate('(e)=>e.getAnimations().length')==0
    # Last item is bounded; never wraps.
    for _ in range(30): page.keyboard.press('ArrowRight')
    assert '23 / 23' in pager.inner_text()
    assert pager.get_by_role('button',name='Next asset').is_disabled()
    page.keyboard.press('Escape')
    page.keyboard.press('Escape')
    assert page.evaluate('document.body.style.position')==''
    page.goto(origin)
    page.get_by_role('button',name='Share AAPL snapshot').wait_for()
    assert page.get_by_test_id('ticker-pager').count()==0
    assert page.get_by_text('Eagleview v4.6.4').count()==1
    # Deliberately resolve an aborted old request after switching assets.
    page.add_init_script('''window.pendingInfo={};const originalFetch=window.fetch;window.fetch=(url,opts)=>String(url).includes('/api/ticker-info/')?new Promise(resolve=>{window.pendingInfo[String(url).split('/').pop().split('?')[0]]=description=>resolve({json:async()=>({description})})}):originalFetch(url,opts)''')
    page.goto(origin+'/?sector')
    page.locator('[data-holding-id]').first.click()
    page.wait_for_function('!!window.pendingInfo.FIX18')
    page.get_by_test_id('ticker-pager').get_by_role('button',name='Next asset').click()
    page.wait_for_function('!!window.pendingInfo.FIX16')
    page.evaluate("window.pendingInfo.FIX18('OLD ASSET RESPONSE')")
    page.wait_for_timeout(50)
    assert page.get_by_text('OLD ASSET RESPONSE',exact=True).count()==0
    page.evaluate("window.pendingInfo.FIX16('CURRENT ASSET RESPONSE')")
    page.get_by_text('CURRENT ASSET RESPONSE',exact=True).wait_for()
    for count in [0,1]:
        page.goto(origin+f'/?sector&counts={count},0,0,0')
        page.wait_for_timeout(300)
        assert page.locator('[data-holding-id]').count()==count
        if count:
            page.locator('[data-holding-id]').first.click()
            pager.wait_for()
            assert '1 / 1' in pager.inner_text()
            assert pager.get_by_role('button',name='Next asset').is_disabled()
            page.keyboard.press('ArrowLeft')
            assert pager.count()==0
    # Actual hosts, not a mock list: filtered grid order and rank-sorted heatmap.
    for host,first,second in [('grid','Energy','Health Care'),('heatmap','Health Care','Technology')]:
        page.goto(origin+'/?'+host)
        if host=='grid': page.get_by_role('button',name='Hot',exact=True).click()
        page.get_by_text(first,exact=True).first.click()
        page.get_by_role('dialog',name=first+' sector').wait_for()
        page.get_by_role('button',name='Next sector').click()
        page.get_by_role('dialog',name=second+' sector').wait_for()
        if host=='heatmap':
            page.get_by_role('button',name='Next sector').click()
            page.get_by_role('dialog',name='Energy sector').wait_for()
        assert page.get_by_role('button',name='Next sector').is_disabled()
        page.keyboard.press('Escape')
    for count in [0,1]:
        page.goto(origin+f'/?sector&sectors={count}')
        page.get_by_role('dialog',name='Technology sector').wait_for()
        assert page.get_by_role('button',name='Next sector').count()==0
    # Keep disclosure open across sectors; close sort dropdown and reset scroll.
    page.goto(origin+'/?sector')
    page.locator('[data-holding-id]').first.wait_for()
    more=page.get_by_role('button',name='Show 4 more benchmarks')
    more.click()
    page.get_by_role('button').filter(has_text='Ranked by').click()
    assert page.get_by_role('button',name='1 Day',exact=True).count()==1
    page.locator('[data-sector-scroll]').evaluate('(e)=>e.scrollTop=150')
    page.get_by_role('button',name='Next sector').click()
    assert page.get_by_role('button',name='1 Day',exact=True).count()==0
    assert page.locator('[data-sector-scroll]').evaluate('(e)=>e.scrollTop')==0
    assert page.get_by_role('dialog',name='Energy sector').evaluate('(e)=>e.firstElementChild.getAnimations().length')==0
    assert page.get_by_role('button',name='Show fewer benchmarks').count()==1
    page.get_by_role('button',name='Previous sector').click()
    assert page.get_by_role('button',name='Show fewer benchmarks').count()==1
    # Delayed transport ignores abort, cached rows remain immediate on return,
    # rejected refresh retains data and its original timestamp, not empty success.
    page.evaluate('''()=>{window.pendingHoldings={};window.holdingsRequest=id=>new Promise((resolve,reject)=>window.pendingHoldings[id]={resolve,reject})}''')
    page.get_by_role('button',name='Next sector').click()
    page.wait_for_function('!!window.pendingHoldings[101]')
    page.get_by_role('button',name='Previous sector').click()
    assert page.locator('[data-holding-id]').count()==23
    page.evaluate("window.pendingHoldings[101].resolve({data:[{sector_id:101,id:999,ticker:'WRONG',quarter_pct:9}]})")
    page.evaluate("window.pendingHoldings[1].reject(new Error('Offline'))")
    page.get_by_text('Refresh failed',exact=False).wait_for()
    assert page.locator('[data-holding-id]').count()==23
    assert page.get_by_text('WRONG',exact=True).count()==0
    assert page.get_by_role('button',name='Share Technology sector snapshot').is_disabled()
    print('PASS CDP touch: navigation, memory, stable sheet, focus, vertical scroll, native horizontal opt-out, edges; 16 screenshots, reduced motion, final boundary, standalone, teardown; stale fetch race and zero/single holding')
    browser.close()
server.shutdown()
