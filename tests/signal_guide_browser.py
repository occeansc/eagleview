"""Real SectorGrid guide responsiveness, accessibility and teardown."""
import functools, http.server, pathlib, sys, threading
from playwright.sync_api import sync_playwright

def main():
    root = pathlib.Path(sys.argv[1]).resolve()
    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(root)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            for width, height in ((320,700),(375,812),(390,844),(414,896),(768,844),(1440,900),(844,390),(667,375),(568,320)):
                for dark in (False,True):
                    page=browser.new_page(viewport={'width':width,'height':height},reduced_motion='reduce' if dark else 'no-preference')
                    page.goto(f'http://127.0.0.1:{server.server_port}/?grid&guideAll'+('&dark' if dark else ''))
                    triggers=page.get_by_role('button',name='Open Signal Guide',exact=True)
                    assert triggers.count()==2
                    page.wait_for_timeout(400)
                    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
                    b=triggers.first.bounding_box()
                    assert b['width']>=44 and b['height']>=44 and b['x']+b['width']<=width
                    if width in (390,844): page.screenshot(path=str(root/f'signal-top-{width}-{dark}.png'))
                    for i in (0,1):
                        trigger=triggers.nth(i)
                        trigger.click()
                        dialog=page.get_by_role('dialog',name='Signal guide',exact=True)
                        dialog.wait_for()
                        for text in ('Leadership (YTD).','top seven YTD sectors','four or more','Risk-ON','Risk-OFF','Otherwise, Mixed.','selected timeframe','all sectors can be up','Hot','Rising','Falling','Gold','Silver','Bronze'):
                            assert text in dialog.inner_text(),text
                        assert page.locator('#root').evaluate('(el)=>el.inert')
                        assert page.evaluate('document.body.style.position')=='fixed'
                        close=page.get_by_role('button',name='Close Signal Guide',exact=True)
                        for key in ('Tab','Shift+Tab'):
                            assert close.evaluate('(el)=>el===document.activeElement')
                            page.keyboard.press(key)
                        body=page.locator('.signal-guide-body')
                        before=close.bounding_box()
                        body.evaluate('(el)=>el.scrollTop=el.scrollHeight')
                        assert close.bounding_box()==before
                        assert body.evaluate('(el)=>el.scrollWidth<=el.clientWidth && el.scrollTop+el.clientHeight>=el.scrollHeight-1')
                        b=dialog.bounding_box()
                        assert b['x']>=0 and b['y']>=0 and b['x']+b['width']<=width+1 and b['y']+b['height']<=height+1,b
                        if i==0 and width in (390,844):
                            body.evaluate('(el)=>el.scrollTop=0')
                            page.screenshot(path=str(root/f'signal-panel-{width}-{dark}.png'))
                        page.keyboard.press('Escape') if i==0 else close.click()
                        page.wait_for_timeout(40)
                        assert dialog.count()==0
                        assert trigger.evaluate('(el)=>el===document.activeElement')
                        assert not page.locator('#root').evaluate('(el)=>el.inert')
                        assert page.evaluate('document.body.style.position')==''
                    triggers.first.click()
                    page.set_viewport_size({'width':height,'height':width})
                    b=page.get_by_role('dialog').bounding_box()
                    assert b['y']>=0 and b['y']+b['height']<=width+1
                    page.locator('.signal-guide-overlay').click(position={'x':1,'y':1})
                    page.wait_for_timeout(40)
                    assert page.get_by_role('dialog').count()==0
                    assert triggers.first.evaluate('(el)=>el===document.activeElement')
                    triggers.first.click()
                    page.evaluate('window.endSession()')
                    page.wait_for_timeout(40)
                    assert page.get_by_role('dialog').count()==0
                    assert page.evaluate('document.body.style.position')==''
                    assert not page.locator('#root').evaluate('(el)=>el.inert')
                    page.close()
            page=browser.new_page(viewport={'width':320,'height':700})
            for query in ('grid&sectors=0','grid&guideAll'):
                page.goto(f'http://127.0.0.1:{server.server_port}/?{query}')
                if 'guideAll' in query: page.get_by_title('Show top 2 hot sectors',exact=True).click()
                page.evaluate("document.body.style.overflow='clip';const n=document.createElement('aside');n.id='prior-inert';n.inert=true;document.body.append(n)")
                page.get_by_role('button',name='Open Signal Guide',exact=True).first.click()
                assert page.get_by_role('dialog').count()==1
                assert page.locator('dt').count()==(2 if 'guideAll' in query else 0)
                page.keyboard.press('Escape')
                page.wait_for_timeout(40)
                assert page.evaluate('document.body.style.overflow')=='clip'
                assert page.locator('#prior-inert').evaluate('(el)=>el.inert')
            browser.close()
        print('PASS Signal Guide: 18 layouts; both entries; all/zero/filtered badges; keyboard, focus, backdrop, resizing, reduced motion, inert/scroll restoration and forced unmount')
    finally:
        server.shutdown();server.server_close()

if __name__=='__main__':main()
