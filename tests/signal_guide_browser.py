"""Verify the real Signal Guide copy, compact layout and dismissal.

Run after generating the shared browser harness and compiled CSS:
    python3 tests/signal_guide_browser.py HARNESS_DIR
"""
import functools
import http.server
import pathlib
import sys
import threading

from playwright.sync_api import sync_playwright


def main():
    root = pathlib.Path(sys.argv[1]).resolve()
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(root))
    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            for width in (320, 390, 768, 1440):
                for dark in (False, True):
                    page = browser.new_page(viewport={'width': width, 'height': 844})
                    page.goto(f'http://127.0.0.1:{server.server_port}/?grid' + ('&dark' if dark else ''))
                    trigger = page.get_by_role('button', name='Open Signal Guide', exact=True)
                    trigger.click()
                    dialog = page.get_by_role('dialog', name='Signal guide', exact=True)
                    dialog.wait_for(state='visible')
                    text = dialog.inner_text()
                    for expected in ('Leadership (YTD).', 'top seven YTD sectors', 'four or more', 'Risk-ON', 'Risk-OFF', 'Otherwise, Mixed.', 'selected timeframe', 'all sectors can be up'):
                        assert expected in text, expected
                    geometry = dialog.evaluate('(el) => { const r = el.getBoundingClientRect(); return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,client:el.clientWidth,scroll:el.scrollWidth} }')
                    assert geometry['left'] >= 0 and geometry['right'] <= width + 1, geometry
                    assert geometry['top'] >= 0 and geometry['bottom'] <= 845, geometry
                    assert geometry['scroll'] <= geometry['client'] + 1, geometry
                    dialog.get_by_text('all sectors can be up', exact=False).scroll_into_view_if_needed()
                    page.screenshot(path=str(root / f'signal-guide-{width}-{ "dark" if dark else "light"}.png'))
                    page.keyboard.press('Escape')
                    assert dialog.count() == 0
                    trigger.focus()
                    trigger.click()
                    page.get_by_role('button', name='Close Signal Guide', exact=True).click()
                    assert dialog.count() == 0
                    page.wait_for_timeout(50)
                    assert trigger.evaluate('(el) => document.activeElement === el')
                    page.close()
            browser.close()
        print('PASS Signal Guide: exact leadership/breadth copy, eight width/theme layouts, no clipping, Escape/close/focus')
    finally:
        server.shutdown()
        server.server_close()


if __name__ == '__main__':
    main()
