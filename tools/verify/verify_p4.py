import os
import json
from playwright.sync_api import sync_playwright

p4_dir = r"design-review\p4"
flash_dir = r"design-review\p4\theme-flash"
states_dir = r"design-review\p4\states"
axe_js = r"aether\frontend\node_modules\axe-core\axe.min.js"

os.makedirs(p4_dir, exist_ok=True)
os.makedirs(flash_dir, exist_ok=True)
os.makedirs(states_dir, exist_ok=True)

routes = [
    ("/", "home"),
    ("/dashboard", "dashboard"),
    ("/operations", "operations"),
    ("/analytics", "analytics"),
    ("/citizen", "citizen"),
]


def run_axe(page, label, summary):
    page.add_script_tag(path=axe_js)
    res = page.evaluate("async () => await axe.run(document, { runOnly: ['wcag2a', 'wcag2aa'] })")
    crit = [v for v in res.get("violations", []) if v.get("impact") == "critical"]
    ser = [v for v in res.get("violations", []) if v.get("impact") == "serious"]
    print(f"AXE {label}: critical={len(crit)} serious={len(ser)}")
    if crit or ser:
        summary.append({
            "label": label,
            "violations": [
                {
                    "id": v["id"],
                    "impact": v["impact"],
                    "nodes": [n.get("html", "")[:100] for n in v["nodes"][:4]],
                }
                for v in crit + ser
            ],
        })


def login_commissioner(page):
    # Sign in via UI AuthModal using prefilled Commissioner demo account
    sign_in_btn = page.get_by_role("button", name="Sign In")
    if sign_in_btn.count() > 0 and sign_in_btn.first.is_visible():
        sign_in_btn.first.click()
        page.wait_for_timeout(300)
        page.locator("form button[type='submit']").first.click()
        try:
            page.wait_for_function("() => !!localStorage.getItem('aether_token')", timeout=5000)
        except Exception:
            pass
        page.wait_for_timeout(400)


with sync_playwright() as p:
    browser = p.chromium.launch()

    # 1. Theme correctness with NO stored aether_theme
    print("=== 1. SYSTEM THEME PREFERENCE (NO localStorage aether_theme) ===")
    for scheme in ["light", "dark"]:
        ctx = browser.new_context(viewport={"width": 1440, "height": 900}, color_scheme=scheme)
        page = ctx.new_page()
        page.goto("http://localhost:3000/dashboard", wait_until="domcontentloaded", timeout=25000)
        dom_theme = page.evaluate("() => document.documentElement.getAttribute('data-theme')")
        if scheme == "light":
            page.screenshot(path=os.path.join(flash_dir, "light_f1_domcontentloaded.png"))
        page.wait_for_load_state("load")
        page.wait_for_timeout(600)
        settled_theme = page.evaluate("() => document.documentElement.getAttribute('data-theme')")
        if scheme == "light":
            page.screenshot(path=os.path.join(flash_dir, "light_f2_settled.png"))
        print(f"SYSTEM_THEME [{scheme}] /dashboard: domcontentloaded={dom_theme}, settled={settled_theme}")

        # Verify landing page wrapper is dark-only
        page.goto("http://localhost:3000/", wait_until="load", timeout=25000)
        home_theme = page.evaluate("() => document.querySelector('[data-theme=\"dark\"]') !== null")
        print(f"SYSTEM_THEME [{scheme}] / landing dark-only wrapper: {home_theme}")
        ctx.close()

    # 2. @axe-core WCAG 2A/2AA across 5 routes + open modals/sheets/inspector
    print("=== 2. AXE-CORE AUDIT ===")
    axe_summary = []
    for theme in ["dark", "light"]:
        ctx = browser.new_context(viewport={"width": 1440, "height": 900})
        ctx.add_init_script(f"localStorage.setItem('aether_theme', '{theme}');")
        page = ctx.new_page()
        for route, name in routes:
            page.goto(f"http://localhost:3000{route}", wait_until="load", timeout=25000)
            page.evaluate(f"document.documentElement.setAttribute('data-theme', '{theme}')")
            page.wait_for_timeout(1000)
            run_axe(page, f"{route} [{theme}]", axe_summary)

        # Open-state: /dashboard Ward Inspector (desktop)
        page.goto("http://localhost:3000/dashboard", wait_until="load", timeout=25000)
        page.evaluate(f"document.documentElement.setAttribute('data-theme', '{theme}')")
        page.wait_for_selector(".leaflet-overlay-pane canvas", timeout=15000)
        page.wait_for_timeout(1000)
        box = page.locator(".leaflet-container").bounding_box()
        if box:
            for dx, dy in [(0.55, 0.50), (0.50, 0.45), (0.60, 0.55)]:
                page.mouse.click(box["x"] + box["width"] * dx, box["y"] + box["height"] * dy)
                page.wait_for_timeout(800)
                if page.locator("h2", has_text="Ward Intelligence").is_visible():
                    break
        run_axe(page, f"/dashboard WardInspector-1440 [{theme}]", axe_summary)

        # Open-state: AuthModal
        sign_in_btn = page.get_by_role("button", name="Sign In")
        if sign_in_btn.count() > 0 and sign_in_btn.first.is_visible():
            sign_in_btn.first.click()
            page.wait_for_timeout(400)
            run_axe(page, f"AuthModal [{theme}]", axe_summary)
            # Sign in as Commissioner for /operations open-state modals
            page.locator("form button[type='submit']").first.click()
            page.wait_for_timeout(1200)

        # Open-state: /operations authenticated + AgentCommitteeModal + BroadcastModal
        page.goto("http://localhost:3000/operations", wait_until="load", timeout=25000)
        page.evaluate(f"document.documentElement.setAttribute('data-theme', '{theme}')")
        page.wait_for_timeout(1200)
        run_axe(page, f"/operations-authed [{theme}]", axe_summary)

        # Open AgentCommitteeModal (inside AI Committee tab) and BroadcastModal (inside Action Queue tab)
        bcast_btn = page.locator("button[title='Broadcast advisory to citizens']")
        if bcast_btn.count() > 0 and bcast_btn.first.is_visible():
            bcast_btn.first.click()
            page.wait_for_timeout(600)
            run_axe(page, f"BroadcastModal [{theme}]", axe_summary)
            page.keyboard.press("Escape")
            page.wait_for_timeout(300)

        comm_tab = page.locator("button", has_text="AI Committee")
        if comm_tab.count() > 0 and comm_tab.first.is_visible():
            comm_tab.first.click()
            page.wait_for_timeout(400)
            comm_btn = page.locator("button", has_text="Convene")
            if comm_btn.count() == 0:
                comm_btn = page.locator("button", has_text="Committee").last
            if comm_btn.count() > 0 and comm_btn.first.is_visible():
                comm_btn.first.click()
                page.wait_for_timeout(600)
                run_axe(page, f"AgentCommitteeModal [{theme}]", axe_summary)
                page.keyboard.press("Escape")
                page.wait_for_timeout(300)

        ctx.close()

        # Mobile 390px open-state: Ward Inspector + Layers sheet
        mctx = browser.new_context(viewport={"width": 390, "height": 800})
        mctx.add_init_script(f"localStorage.setItem('aether_theme', '{theme}');")
        mp = mctx.new_page()
        mp.goto("http://localhost:3000/dashboard", wait_until="load", timeout=25000)
        mp.evaluate(f"document.documentElement.setAttribute('data-theme', '{theme}')")
        mp.wait_for_selector(".leaflet-overlay-pane canvas", timeout=15000)
        mp.wait_for_timeout(1000)
        mp.get_by_role("button", name="Layers").click()
        mp.wait_for_timeout(400)
        run_axe(mp, f"/dashboard LayersSheet-390 [{theme}]", axe_summary)
        mp.keyboard.press("Escape")
        mp.wait_for_timeout(300)
        mbox = mp.locator(".leaflet-container").bounding_box()
        if mbox:
            for dx, dy in [(0.55, 0.50), (0.50, 0.45), (0.60, 0.55)]:
                mp.mouse.click(mbox["x"] + mbox["width"] * dx, mbox["y"] + mbox["height"] * dy)
                mp.wait_for_timeout(800)
                if mp.locator("h2", has_text="Ward Intelligence").is_visible():
                    break
        run_axe(mp, f"/dashboard WardInspector-390 [{theme}]", axe_summary)
        mctx.close()

    print("AXE_SUMMARY_JSON:", json.dumps(axe_summary))

    # 3. Failure, empty, and offline states + Retry recovery
    print("=== 3. FAILURE, EMPTY & OFFLINE STATES ===")
    for theme in ["dark", "light"]:
        for w in [390, 1440]:
            h = 800 if w == 390 else 900
            ctx = browser.new_context(viewport={"width": w, "height": h})
            ctx.add_init_script(f"localStorage.setItem('aether_theme', '{theme}');")
            page = ctx.new_page()

            # 3a. /dashboard API failure -> resilient mockFallback mode
            def abort_dash(route):
                route.abort()

            page.route("**/api/aqi/heatmap**", abort_dash)
            page.route("**/api/aqi/live**", abort_dash)
            page.goto("http://localhost:3000/dashboard", wait_until="load", timeout=25000)
            page.evaluate(f"document.documentElement.setAttribute('data-theme', '{theme}')")
            page.wait_for_timeout(1000)
            page.screenshot(path=os.path.join(states_dir, f"dash_error_{w}px_{theme}.png"))
            has_canvas = page.locator(".leaflet-overlay-pane canvas").count() > 0
            page.unroute("**/api/aqi/heatmap**", abort_dash)
            page.unroute("**/api/aqi/live**", abort_dash)
            print(f"STATE dash_error [{w}px {theme}] fallback_map_rendered={has_canvas}")

            # 3b. /citizen heatmap error -> resilient mockFallback mode
            page.route("**/api/aqi/heatmap**", abort_dash)
            page.goto("http://localhost:3000/citizen", wait_until="load", timeout=25000)
            page.evaluate(f"document.documentElement.setAttribute('data-theme', '{theme}')")
            page.wait_for_timeout(900)
            page.screenshot(path=os.path.join(states_dir, f"citizen_error_{w}px_{theme}.png"))
            page.unroute("**/api/aqi/heatmap**", abort_dash)
            has_snap = page.locator("text=WARD HEALTH SNAPSHOT").count() > 0 or page.locator("text=Ward Health Snapshot").count() > 0
            print(f"STATE citizen_error [{w}px {theme}] fallback_snapshot_rendered={has_snap}")

            # 3c. /citizen empty community feed
            page.route("**/api/reports?*", lambda route: route.fulfill(status=200, content_type="application/json", body="[]"))
            page.goto("http://localhost:3000/citizen", wait_until="load", timeout=25000)
            page.evaluate(f"document.documentElement.setAttribute('data-theme', '{theme}')")
            page.wait_for_timeout(900)
            empty_el = page.locator("text=No reports in")
            if empty_el.count() > 0:
                empty_el.first.scroll_into_view_if_needed()
                page.wait_for_timeout(200)
            page.screenshot(path=os.path.join(states_dir, f"citizen_empty_feed_{w}px_{theme}.png"))
            print(f"STATE citizen_empty_feed [{w}px {theme}] visible={empty_el.count() > 0}")
            page.unroute("**/api/reports?*")

            # 3d. /analytics forecast error -> resilient mockFallback mode
            page.route("**/api/forecast**", abort_dash)
            page.goto("http://localhost:3000/analytics", wait_until="load", timeout=25000)
            page.evaluate(f"document.documentElement.setAttribute('data-theme', '{theme}')")
            page.wait_for_timeout(900)
            page.screenshot(path=os.path.join(states_dir, f"analytics_error_{w}px_{theme}.png"))
            page.unroute("**/api/forecast**", abort_dash)

            # 3e. /operations empty queue (authed)
            page.goto("http://localhost:3000/dashboard", wait_until="load", timeout=25000)
            login_commissioner(page)
            page.route("**/api/enforcement?*", lambda route: route.fulfill(status=200, content_type="application/json", body="[]"))
            page.goto("http://localhost:3000/operations", wait_until="load", timeout=25000)
            page.evaluate(f"document.documentElement.setAttribute('data-theme', '{theme}')")
            page.wait_for_timeout(1000)
            page.screenshot(path=os.path.join(states_dir, f"operations_empty_queue_{w}px_{theme}.png"))
            page.unroute("**/api/enforcement?*")

            # 3f. Offline mode on /dashboard (go offline after shell loads, then trigger refresh)
            page.goto("http://localhost:3000/dashboard", wait_until="load", timeout=25000)
            page.evaluate(f"document.documentElement.setAttribute('data-theme', '{theme}')")
            page.wait_for_timeout(600)
            ctx.set_offline(True)
            refresh_btn = page.locator("button[title*='Refresh']")
            if refresh_btn.count() > 0 and refresh_btn.first.is_visible():
                refresh_btn.first.click()
            page.wait_for_timeout(1200)
            page.screenshot(path=os.path.join(states_dir, f"dash_offline_{w}px_{theme}.png"))
            ctx.set_offline(False)

            ctx.close()

    # 4. Mobile 360 & 390px functional suite + Leaflet/Recharts tooltip checks
    print("=== 4. MOBILE 360/390 SUITE & TOOLTIPS ===")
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

    # 5. Full 60-screenshot sweep (5 routes x 6 widths x 2 themes)
    print("=== 5. 60-SCREENSHOT SWEEP ===")
    for theme in ["dark", "light"]:
        for w in [360, 390, 768, 1024, 1440, 1920]:
            h = 800 if w < 768 else 900
            ctx = browser.new_context(viewport={"width": w, "height": h})
            ctx.add_init_script(f"localStorage.setItem('aether_theme', '{theme}');")
            page = ctx.new_page()
            for route, name in routes:
                page.goto(f"http://localhost:3000{route}", wait_until="load", timeout=25000)
                page.evaluate(f"document.documentElement.setAttribute('data-theme', '{theme}')")
                page.evaluate("() => document.fonts.ready")
                page.wait_for_timeout(850)
                page.screenshot(path=os.path.join(p4_dir, f"{name}_{w}px_{theme}.png"))
            ctx.close()

    browser.close()
print("VERIFY_P4_DONE")
