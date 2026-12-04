import sys, json, os, tempfile, base64
SHOTS=os.path.join(tempfile.gettempdir(),'civiclens-shots'); os.makedirs(SHOTS,exist_ok=True)
"""Browser smoke test (optional): python -m pip install playwright && playwright install chromium
Usage: python tests/e2e/ui_smoke.py [admin officer citizen]   (app must be running on :3000 with seeded data)"""
from playwright.sync_api import sync_playwright
BASE='http://localhost:3000'
ROLE={'admin':('admin@civiclens.in',['app','complaints','map','analytics','intelligence','users','reports','activity','settings','notifications']),
      'officer':('aravind.k@civiclens.in',['app','complaints','map','notifications']),
      'citizen':('ananya.krishnan@example.com',['app','new','complaints','notifications'])}
only=sys.argv[1:] or list(ROLE)
errs=[]
with sync_playwright() as p:
    b=p.chromium.launch()
    # landing + auth
    pg=b.new_page(viewport={'width':1360,'height':900})
    pg.on('pageerror',lambda e:errs.append(('landing pageerror',str(e))))
    pg.on('console',lambda m:m.type=='error' and 'tile.openstreetmap' not in m.text and errs.append(('landing console',m.text[:200])))
    pg.goto(BASE); pg.wait_for_timeout(1200); pg.screenshot(path=SHOTS+'/landing.png')
    pg.goto(BASE+'/#/login'); pg.wait_for_timeout(500); pg.screenshot(path=SHOTS+'/login.png')
    for role in only:
        email,pages=ROLE[role]
        ctx=b.new_context(viewport={'width':1360,'height':900}); pg=ctx.new_page()
        pg.on('pageerror',lambda e,r=role:errs.append((r+' pageerror',str(e))))
        pg.on('console',lambda m,r=role:m.type=='error' and 'tile.openstreetmap' not in m.text and 'ERR_' not in m.text and errs.append((r+' console',m.text[:200])))
        pg.on('response',lambda r,ro=role:r.status>=400 and 'tile.' not in r.url and errs.append((ro+' http',f'{r.status} {r.url}')))
        pg.goto(BASE+'/#/login'); pg.fill('#email',email); pg.fill('#password','CivicLens@2026'); pg.click('#go')
        pg.wait_for_selector('.shell',timeout=8000)
        for pname in pages:
            pg.goto(f'{BASE}/#/{pname}'); pg.wait_for_timeout(2500 if pname in('analytics','intelligence','map') else 1200)
            pg.screenshot(path=SHOTS+f'/{role}_{pname}.png')
        ctx.close()
    b.close()

# end-to-end: a citizen submits a complaint through the real form
PNG=base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==')
png=os.path.join(tempfile.gettempdir(),'e2e.png'); open(png,'wb').write(PNG)
with sync_playwright() as p:
    b=p.chromium.launch(); pg=b.new_page(viewport={'width':1360,'height':900})
    pg.goto(BASE+'/#/login'); pg.fill('#email','ananya.krishnan@example.com'); pg.fill('#password','CivicLens@2026'); pg.click('#go'); pg.wait_for_selector('.shell')
    pg.goto(BASE+'/#/new'); pg.wait_for_selector('#title')
    pg.click('#submit'); pg.wait_for_timeout(300); assert pg.inner_text('#e-title'), 'validation message expected'
    pg.fill('#title','Deep pothole near Pallavaram flyover'); pg.fill('#description','There is a large pothole near the flyover on GST Road that is dangerous for two wheelers at night.')
    pg.wait_for_timeout(1800)
    pg.fill('#locationName','GST Road, Pallavaram'); pg.click('#pick',position={'x':200,'y':120}); pg.set_input_files('#files',png)
    pg.click('#submit'); pg.wait_for_selector('.kv',timeout=15000)
    assert 'Roads' in pg.inner_text('body'); print('E2E submit OK ->', pg.inner_text('h1'))
    b.close()
print(json.dumps(errs,indent=1)[:3000] if errs else 'NO ERRORS')
