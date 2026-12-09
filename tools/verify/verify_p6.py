import asyncio
import os
import time
from playwright.async_api import async_playwright

p6_dir = r"design-review\p6"
os.makedirs(p6_dir, exist_ok=True)


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch()

        # 1. Partial-failure mock label test: abort ONLY /api/aqi/heatmap while weather & liveAQI succeed
        print("=== 1. PARTIAL FAILURE & RECOVERY ===")
        for theme in ["dark", "light"]:
            for w in [390, 1440]:
                h = 800 if w == 390 else 900
                ctx = await browser.new_context(viewport={"width": w, "height": h})
                await ctx.add_init_script(f"localStorage.setItem('aether_theme', '{theme}');")
                page = await ctx.new_page()

                await page.route("**/api/aqi/heatmap**", lambda r: r.abort())
                await page.goto("http://localhost:3000/dashboard", wait_until="load", timeout=25000)
                await page.evaluate(f"document.documentElement.setAttribute('data-theme', '{theme}')")
                await page.wait_for_timeout(1200)
                dash_demo = await page.locator("text=Demo data").count() > 0 or await page.locator("text=DEMO FALLBACK").count() > 0
                await page.screenshot(path=os.path.join(p6_dir, f"partial_fail_dashboard_{w}px_{theme}.png"))

                # Recovery check on 1440px dark (same page, unroute + visible Refresh)
                if w == 1440 and theme == "dark":
                    await page.unroute("**/api/aqi/heatmap**")
                    rec_btn = page.locator("button[title*='Refresh']:visible")
                    if await rec_btn.count() > 0:
                        await rec_btn.first.click()
                    await page.wait_for_timeout(1500)
                    still_demo = await page.locator("text=Demo data").count() > 0 or await page.locator("text=DEMO FALLBACK").count() > 0
                    live_wards = await page.locator("text=145 wards").count() > 0
                    await page.screenshot(path=os.path.join(p6_dir, "recovered_dashboard_1440px_dark.png"))
                    print(f"RECOVERY [1440px dark]: still_demo={still_demo}, live_145_wards={live_wards}")
                    await page.route("**/api/aqi/heatmap**", lambda r: r.abort())

                await page.goto("http://localhost:3000/citizen", wait_until="load", timeout=25000)
                await page.evaluate(f"document.documentElement.setAttribute('data-theme', '{theme}')")
                await page.wait_for_timeout(1000)
                cit_demo = await page.locator("text=Demo data").count() > 0
                await page.screenshot(path=os.path.join(p6_dir, f"partial_fail_citizen_{w}px_{theme}.png"))

                print(f"PARTIAL_FAIL [{w}px {theme}]: dash_demo={dash_demo}, citizen_demo={cit_demo}")
                await ctx.close()

        # 2. Cold-start simulation (20s and 40s backend wake-up)
        print("=== 2. COLD START SIMULATION (20s & 40s) ===")
        for cold_sec in [20, 40]:
            cctx = await browser.new_context(viewport={"width": 1440, "height": 900})
            await cctx.add_init_script("localStorage.setItem('aether_theme', 'dark');")
            cp = await cctx.new_page()
            start_ts = time.monotonic()

            async def cold_handler(route):
                elapsed = time.monotonic() - start_ts
                if elapsed < cold_sec:
                    await asyncio.sleep(max(0.1, cold_sec - elapsed))
                await route.continue_()

            await cp.route("**/api/aqi/**", cold_handler)
            await cp.route("**/api/health/data-sources**", cold_handler)

            await cp.goto("http://localhost:3000/dashboard", wait_until="domcontentloaded", timeout=25000)
            states = {}
            for mark in [0, 4, 10, 25, 45]:
                wait_s = mark - (time.monotonic() - start_ts)
                if wait_s > 0:
                    await asyncio.sleep(wait_s)
                waking = await cp.locator("text=Waking up the server").count() > 0
                demo = await cp.locator("text=Demo data").count() > 0 or await cp.locator("text=DEMO FALLBACK").count() > 0
                live = await cp.locator("text=145 wards").count() > 0
                states[f"{mark}s"] = {"waking": waking, "demo": demo, "live_145": live}
            print(f"COLD_START_{cold_sec}S:", states)
            await cctx.close()

        # 3. Mobile 360 & 390px regression suite
        print("=== 3. MOBILE 360/390 SUITE ===")
        for mw in [360, 390]:
            mctx = await browser.new_context(viewport={"width": mw, "height": 800})
            mp = await mctx.new_page()
            await mp.goto("http://localhost:3000/dashboard", wait_until="load", timeout=25000)
            await mp.wait_for_selector(".leaflet-overlay-pane canvas", timeout=15000)
            await mp.wait_for_timeout(1000)
            await mp.get_by_role("button", name="Layers").click()
            await mp.wait_for_timeout(350)
            layers_vis = await mp.locator("h2", has_text="Map Layers & AQI Legend").is_visible()
            await mp.keyboard.press("Escape")
            await mp.wait_for_timeout(300)
            layers_closed = not await mp.locator("h2", has_text="Map Layers & AQI Legend").is_visible()
            box = await mp.locator(".leaflet-container").bounding_box()
            ward_opened = False
            if box:
                for dx, dy in [(0.55, 0.50), (0.50, 0.45), (0.60, 0.55)]:
                    await mp.mouse.click(box["x"] + box["width"] * dx, box["y"] + box["height"] * dy)
                    await mp.wait_for_timeout(800)
                    if await mp.locator("h2", has_text="Ward Intelligence").is_visible():
                        ward_opened = True
                        break
            await mp.keyboard.press("Escape")
            await mp.wait_for_timeout(300)
            ward_closed = not await mp.locator("h2", has_text="Ward Intelligence").is_visible()
            pan_changed = False
            if box:
                before_tf = await mp.evaluate("() => document.querySelector('.leaflet-map-pane')?.style.transform || ''")
                cx, cy = box["x"] + box["width"] * 0.5, box["y"] + box["height"] * 0.5
                await mp.mouse.move(cx, cy)
                await mp.mouse.down()
                await mp.mouse.move(cx + 80, cy + 50, steps=6)
                await mp.mouse.up()
                await mp.wait_for_timeout(300)
                after_tf = await mp.evaluate("() => document.querySelector('.leaflet-map-pane')?.style.transform || ''")
                pan_changed = before_tf != after_tf
            print(f"MOBILE_{mw}px:", {
                "layers_vis": layers_vis,
                "layers_closed": layers_closed,
                "ward_opened": ward_opened,
                "ward_closed": ward_closed,
                "pan_changed": pan_changed,
            })
            await mctx.close()

        await browser.close()


asyncio.run(main())
print("VERIFY_P6_DONE")
