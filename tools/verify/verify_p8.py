import json
import os
from playwright.sync_api import sync_playwright

p8_dir = r"design-review\p8"
axe_js = r"aether\frontend\node_modules\axe-core\axe.min.js"
os.makedirs(p8_dir, exist_ok=True)

routes = [("/", "home"), ("/about", "about")]

with sync_playwright() as p:
    browser = p.chromium.launch()

    # 1. Verify Light theme is default on / when no aether_theme is stored
    dctx = browser.new_context(viewport={"width": 1440, "height": 900})
    dp = dctx.new_page()
    dp.goto("http://localhost:3000/", wait_until="load", timeout=25000)
    default_theme = dp.evaluate("() => document.documentElement.getAttribute('data-theme')")
    print("DEFAULT_THEME_NO_STORAGE:", default_theme)
    dctx.close()

    # 2. @axe-core WCAG 2A/2AA on / and /about (dark & light)
    axe_summary = []
    for theme in ["light", "dark"]:
        ctx = browser.new_context(viewport={"width": 1440, "height": 900})
        ctx.add_init_script(f"localStorage.setItem('aether_theme', '{theme}');")
        page = ctx.new_page()
        for route, name in routes:
            page.goto(f"http://localhost:3000{route}", wait_until="load", timeout=25000)
            page.evaluate(f"document.documentElement.setAttribute('data-theme', '{theme}')")
            page.wait_for_timeout(800)
            page.add_script_tag(path=axe_js)
            res = page.evaluate("async () => await axe.run(document, { runOnly: ['wcag2a', 'wcag2aa'] })")
            crit = [v for v in res.get("violations", []) if v.get("impact") == "critical"]
            ser = [v for v in res.get("violations", []) if v.get("impact") == "serious"]
            print(f"AXE_P8 {route} [{theme}]: critical={len(crit)} serious={len(ser)}")
            if crit or ser:
                axe_summary.append({
                    "route": route,
                    "theme": theme,
                    "violations": [{"id": v["id"], "impact": v["impact"], "nodes": [n.get("html", "")[:100] for n in v["nodes"][:4]]} for v in crit + ser],
                })
        ctx.close()
    print("AXE_P8_SUMMARY:", json.dumps(axe_summary))

    # 3. Screenshots of / and /about at 390, 768, 1440, 1920px x light & dark
    for theme in ["light", "dark"]:
        for w in [390, 768, 1440, 1920]:
            h = 800 if w == 390 else 900
            ctx = browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=1)
            ctx.add_init_script(f"localStorage.setItem('aether_theme', '{theme}');")
            page = ctx.new_page()
            for route, name in routes:
                page.goto(f"http://localhost:3000{route}", wait_until="load", timeout=25000)
                page.evaluate(f"document.documentElement.setAttribute('data-theme', '{theme}')")
                page.evaluate("() => document.fonts.ready")
                page.wait_for_timeout(700)
                page.screenshot(path=os.path.join(p8_dir, f"{name}_{w}px_{theme}.png"))
            ctx.close()

    # 4. Mobile 360 & 390px regression suite on /dashboard
    for mw in [360, 390]:
        mctx = browser.new_context(viewport={"width": mw, "height": 800})
        mp = mctx.new_page()
        mp.goto("http://localhost:3000/dashboard", wait_until="load", timeout=25000)
        mp.wait_for_selector(".leaflet-overlay-pane canvas", timeout=15000)
        mp.wait_for_timeout(1000)
        mp.get_by_role("button", name="Layers").click()
        mp.wait_for_timeout(350)
        layers_vis = mp.locator("h2", has_text="Map Layers & AQI Legend").is_visible()
        mp.keyboard.press("Escape")
        mp.wait_for_timeout(300)
        layers_closed = not mp.locator("h2", has_text="Map Layers & AQI Legend").is_visible()
        box = mp.locator(".leaflet-container").bounding_box()
        ward_opened = False
        if box:
            for dx, dy in [(0.55, 0.50), (0.50, 0.45), (0.60, 0.55)]:
                mp.mouse.click(box["x"] + box["width"] * dx, box["y"] + box["height"] * dy)
                mp.wait_for_timeout(800)
                if mp.locator("h2", has_text="Ward Intelligence").is_visible():
                    ward_opened = True
                    break
        mp.keyboard.press("Escape")
        mp.wait_for_timeout(300)
        ward_closed = not mp.locator("h2", has_text="Ward Intelligence").is_visible()
        pan_changed = False
        if box:
            before_tf = mp.evaluate("() => document.querySelector('.leaflet-map-pane')?.style.transform || ''")
            cx, cy = box["x"] + box["width"] * 0.5, box["y"] + box["height"] * 0.5
            mp.mouse.move(cx, cy)
            mp.mouse.down()
            mp.mouse.move(cx + 80, cy + 50, steps=6)
            mp.mouse.up()
            mp.wait_for_timeout(300)
            after_tf = mp.evaluate("() => document.querySelector('.leaflet-map-pane')?.style.transform || ''")
            pan_changed = before_tf != after_tf
        print(f"MOBILE_{mw}px:", {
            "layers_vis": layers_vis,
            "layers_closed": layers_closed,
            "ward_opened": ward_opened,
            "ward_closed": ward_closed,
            "pan_changed": pan_changed,
        })
        mctx.close()

    browser.close()
print("VERIFY_P8_DONE")
