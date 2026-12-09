import json
import os
import time
from playwright.sync_api import sync_playwright

os.environ.setdefault(
    "DATABASE_URL",
    "sqlite:///" + os.path.abspath(r"aether\backend\aether.db").replace("\\", "/"),
)

p10_dir = r"design-review\p10"
axe_js = r"aether\frontend\node_modules\axe-core\axe.min.js"
os.makedirs(p10_dir, exist_ok=True)


def create_temp_official(email: str, password: str):
    import sys
    sys.path.insert(0, os.path.abspath(r"aether\backend"))
    from app.api.auth import hash_password
    from app.database import SessionLocal
    from app.models import User

    db = SessionLocal()
    try:
        u = db.query(User).filter(User.email == email).first()
        if not u:
            u = User(
                email=email,
                name="P10 Official",
                role="commissioner",
                password_hash=hash_password(password),
                is_active=True,
                email_verified=True,
            )
            db.add(u)
            db.commit()
    finally:
        db.close()


def cleanup_temp_user(email: str):
    import sys
    sys.path.insert(0, os.path.abspath(r"aether\backend"))
    from app.database import SessionLocal
    from app.models import User

    db = SessionLocal()
    try:
        u = db.query(User).filter(User.email == email).first()
        if u:
            u.is_active = False
            db.commit()
    finally:
        db.close()


ts = int(time.time())
user_a_email = f"p10_user_a_{ts}@example.com"
user_b_email = f"p10_user_b_{ts}@example.com"
official_email = f"p10_comm_{ts}@example.com"
test_pass = f"P10StrongPass_{ts}"

create_temp_official(official_email, test_pass)

try:
    with sync_playwright() as p:
        browser = p.chromium.launch()

        # 1. @axe-core on /login and /signup (dark & light) + screenshots
        axe_summary = []
        for theme in ["light", "dark"]:
            for w in [390, 1440]:
                h = 800 if w == 390 else 900
                ctx = browser.new_context(viewport={"width": w, "height": h})
                ctx.add_init_script(f"localStorage.setItem('aether_theme', '{theme}');")
                page = ctx.new_page()
                for route, name in [("/login", "login"), ("/signup", "signup")]:
                    page.goto(f"http://localhost:3000{route}", wait_until="domcontentloaded", timeout=25000)
                    page.evaluate(f"document.documentElement.setAttribute('data-theme', '{theme}')")
                    page.wait_for_timeout(600)
                    page.screenshot(path=os.path.join(p10_dir, f"{name}_{w}px_{theme}.png"))
                    if w == 1440:
                        page.add_script_tag(path=axe_js)
                        res = page.evaluate("async () => await axe.run(document, { runOnly: ['wcag2a', 'wcag2aa'] })")
                        crit = [v for v in res.get("violations", []) if v.get("impact") == "critical"]
                        ser = [v for v in res.get("violations", []) if v.get("impact") == "serious"]
                        print(f"AXE_P10 {route} [{theme}]: critical={len(crit)} serious={len(ser)}")
                        if crit or ser:
                            axe_summary.append({
                                "route": route,
                                "theme": theme,
                                "violations": [{"id": v["id"], "impact": v["impact"], "nodes": [n.get("html", "")[:90] for n in v["nodes"][:3]]} for v in crit + ser],
                            })
                ctx.close()
        print("AXE_P10_SUMMARY:", json.dumps(axe_summary))

        # 2. E2E Flow: invalid login -> signup -> post -> delete own -> user B cannot delete -> official can delete -> logout -> 401/403
        ctx = browser.new_context(viewport={"width": 1440, "height": 900})
        page = ctx.new_page()

        # 2a. Protected route /operations while signed out -> 401 gate
        page.goto("http://localhost:3000/operations", wait_until="domcontentloaded", timeout=25000)
        page.wait_for_timeout(700)
        ops_401 = page.locator("text=401").count() > 0 and page.locator("text=Sign in to access Operations").count() > 0
        page.screenshot(path=os.path.join(p10_dir, "operations_401_1440px.png"))

        # 2b. Invalid credentials message on /login
        page.goto("http://localhost:3000/login", wait_until="domcontentloaded", timeout=25000)
        page.fill("#auth-email", "nonexistent_p10@example.com")
        page.fill("#auth-password", "WrongPassword123")
        page.click("button[type='submit']")
        page.wait_for_timeout(900)
        invalid_msg = page.locator("text=Invalid email or password").count() > 0

        # 2b-bis. Open Redirect protection check on /login?next=... (2 live Playwright checks to stay under auth rate limit)
        open_redirect_blocked = {}
        for bad_next in [
            "https://evil.com",
            "/%5cevil.com",
        ]:
            from urllib.parse import quote
            page.goto(f"http://localhost:3000/login?next={quote(bad_next, safe='')}", wait_until="domcontentloaded", timeout=25000)
            page.fill("#auth-email", official_email)
            page.fill("#auth-password", test_pass)
            page.click("button[type='submit']")
            page.wait_for_timeout(1200)
            open_redirect_blocked[bad_next] = page.url.startswith("http://localhost:3000/") and "evil" not in page.url
            # Sign out for next check
            if page.locator("button[aria-label='Account menu']").count() > 0:
                page.click("button[aria-label='Account menu']")
                page.wait_for_timeout(150)
                page.click("button:has-text('Sign out')")
                page.wait_for_timeout(400)
        print("OPEN_REDIRECT_BLOCKED:", open_redirect_blocked)

        # Check storage has zero auth tokens and check security headers
        hdr_resp = page.goto("http://localhost:3000/login", wait_until="domcontentloaded", timeout=25000)
        sec_headers = {
            k: hdr_resp.headers.get(k)
            for k in ["x-content-type-options", "referrer-policy", "x-frame-options", "permissions-policy"]
        } if hdr_resp else {}
        storage_keys = page.evaluate("() => ({ ls: Object.keys(localStorage), ss: Object.keys(sessionStorage) })")
        print("FRONTEND_SEC_HEADERS:", sec_headers)
        print("STORAGE_KEYS_ON_LOGIN:", storage_keys)

        # 2c. Signup User A -> redirects to /citizen
        page.goto("http://localhost:3000/signup", wait_until="domcontentloaded", timeout=25000)
        page.fill("#auth-name", "User Alpha")
        page.fill("#auth-email", user_a_email)
        page.fill("#auth-password", test_pass)
        page.click("button[type='submit']")
        page.wait_for_url("**/citizen**", timeout=15000)
        page.wait_for_timeout(900)

        # Citizen accessing /operations -> 403 screen
        page.goto("http://localhost:3000/operations", wait_until="domcontentloaded", timeout=25000)
        page.wait_for_timeout(700)
        ops_403 = page.locator("text=403").count() > 0 and page.locator("text=don't have access").count() > 0
        page.screenshot(path=os.path.join(p10_dir, "operations_403_1440px.png"))

        # Back to /citizen -> post Report 1 and delete own report
        page.goto("http://localhost:3000/citizen", wait_until="domcontentloaded", timeout=25000)
        page.wait_for_timeout(900)
        desc1 = f"P10 smoke test report {ts}"
        page.fill("textarea", desc1)
        page.click("button:has-text('Submit Report')")
        page.wait_for_timeout(1200)
        posted1 = page.locator(f"text={desc1}").count() > 0

        # Open '...' menu on Report 1 and delete via in-page dialog
        card1 = page.locator("div.surface-card", has_text=desc1).first
        card1.locator("button[aria-label^='Report actions']").click()
        page.wait_for_timeout(200)
        page.click("button:has-text('Delete')")
        page.wait_for_timeout(250)
        page.screenshot(path=os.path.join(p10_dir, "citizen_delete_confirm_1440px.png"))
        page.click("button:has-text('Delete report')")
        page.wait_for_timeout(1000)
        deleted1 = page.locator(f"text={desc1}").count() == 0

        # Post Report 2 for cross-user / official test
        desc2 = f"P10 cross user report {ts}"
        page.fill("textarea", desc2)
        page.click("button:has-text('Submit Report')")
        page.wait_for_timeout(1200)

        # Logout User A via AvatarMenu
        page.click("button[aria-label='Account menu']")
        page.wait_for_timeout(200)
        page.click("button:has-text('Sign out')")
        page.wait_for_timeout(700)

        # Signup User B -> verify User B cannot see Delete on Report 2
        page.goto("http://localhost:3000/signup", wait_until="domcontentloaded", timeout=25000)
        page.fill("#auth-name", "User Beta")
        page.fill("#auth-email", user_b_email)
        page.fill("#auth-password", test_pass)
        page.click("button[type='submit']")
        page.wait_for_url("**/citizen**", timeout=15000)
        page.wait_for_timeout(900)
        card2_b = page.locator("div.surface-card", has_text=desc2).first
        b_has_delete_menu = card2_b.locator("button[aria-label^='Report actions']").count() > 0

        # Logout User B
        page.click("button[aria-label='Account menu']")
        page.wait_for_timeout(200)
        page.click("button:has-text('Sign out')")
        page.wait_for_timeout(700)

        # Login Official -> role redirect to /operations -> then go to /citizen and delete Report 2
        page.goto("http://localhost:3000/login", wait_until="domcontentloaded", timeout=25000)
        page.fill("#auth-email", official_email)
        page.fill("#auth-password", test_pass)
        page.click("button[type='submit']")
        page.wait_for_url("**/operations**", timeout=15000)
        page.wait_for_timeout(800)
        official_redirected = "/operations" in page.url

        page.goto("http://localhost:3000/citizen", wait_until="domcontentloaded", timeout=25000)
        page.wait_for_timeout(900)
        card2_off = page.locator("div.surface-card", has_text=desc2).first
        card2_off.locator("button[aria-label^='Report actions']").click()
        page.wait_for_timeout(200)
        page.click("button:has-text('Delete')")
        page.wait_for_timeout(200)
        page.click("button:has-text('Delete report')")
        page.wait_for_timeout(1000)
        official_deleted = page.locator(f"text={desc2}").count() == 0

        print("E2E_FLOW:", {
            "ops_401": ops_401,
            "invalid_msg": invalid_msg,
            "ops_403": ops_403,
            "posted1": posted1,
            "deleted1": deleted1,
            "b_has_delete_menu": b_has_delete_menu,
            "official_redirected": official_redirected,
            "official_deleted": official_deleted,
        })
        ctx.close()

        # 3. Mobile 360 & 390px regression suite on /dashboard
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
finally:
    cleanup_temp_user(user_a_email)
    cleanup_temp_user(user_b_email)
    cleanup_temp_user(official_email)

print("VERIFY_P10_DONE")
