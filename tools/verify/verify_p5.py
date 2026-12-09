import asyncio
import os
from playwright.async_api import async_playwright

p5_dir = r"design-review\p5"
slow_dir = r"design-review\p5\slow"
mock_dir = r"design-review\p5\mock"
os.makedirs(p5_dir, exist_ok=True)
os.makedirs(slow_dir, exist_ok=True)
os.makedirs(mock_dir, exist_ok=True)


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch()

        # 1. Verify preconnect / dns-prefetch in <head>
        ctx = await browser.new_context(viewport={"width": 1440, "height": 900})
        page = await ctx.new_page()
        await page.goto("http://localhost:3000/dashboard", wait_until="domcontentloaded", timeout=25000)
        links = await page.evaluate(
            """() => Array.from(document.querySelectorAll('head link[rel="preconnect"], head link[rel="dns-prefetch"]'))
            .map(l => ({ rel: l.getAttribute('rel'), href: l.getAttribute('href') }))"""
        )
        print("HEAD_PRECONNECT_LINKS:", links)
        await ctx.close()

        # 2. Mock Fallback UI labeling (when API fails -> client.ts engages mockFallback)
        for theme in ["dark", "light"]:
            for w in [390, 1440]:
                h = 800 if w == 390 else 900
                mctx = await browser.new_context(viewport={"width": w, "height": h})
                await mctx.add_init_script(f"localStorage.setItem('aether_theme', '{theme}');")
                mp = await mctx.new_page()

                await mp.route("**/api/**", lambda r: r.abort())

                await mp.goto("http://localhost:3000/dashboard", wait_until="load", timeout=25000)
                await mp.evaluate(f"document.documentElement.setAttribute('data-theme', '{theme}')")
                await mp.wait_for_timeout(1200)
                dash_has_demo = await mp.locator("text=Demo").count() > 0
                await mp.screenshot(path=os.path.join(mock_dir, f"mock_dashboard_{w}px_{theme}.png"))

                await mp.goto("http://localhost:3000/citizen", wait_until="load", timeout=25000)
                await mp.evaluate(f"document.documentElement.setAttribute('data-theme', '{theme}')")
                await mp.wait_for_timeout(1000)
                cit_has_demo = await mp.locator("text=Demo data").count() > 0
                await mp.screenshot(path=os.path.join(mock_dir, f"mock_citizen_{w}px_{theme}.png"))

                print(f"MOCK_FALLBACK [{w}px {theme}]: dash_demo_label={dash_has_demo}, citizen_demo_label={cit_has_demo}")
                await mctx.close()

        # 3. Slow Request (8s delay) -> 0s, 4.5s, 8.5s captures on /dashboard and /citizen
        sctx = await browser.new_context(viewport={"width": 1440, "height": 900})
        await sctx.add_init_script("localStorage.setItem('aether_theme', 'dark');")
        sp = await sctx.new_page()

        async def delay_8s(route):
            await asyncio.sleep(8.0)
            await route.continue_()

        await sp.route("**/api/aqi/heatmap**", delay_8s)
        await sp.route("**/api/aqi/live**", delay_8s)

        # /dashboard slow load
        await sp.goto("http://localhost:3000/dashboard", wait_until="domcontentloaded", timeout=25000)
        await sp.wait_for_timeout(300)
        await sp.screenshot(path=os.path.join(slow_dir, "dash_slow_0s.png"))
        await sp.wait_for_timeout(4200)
        dash_waking = await sp.locator("text=Waking up the server").count() > 0
        await sp.screenshot(path=os.path.join(slow_dir, "dash_slow_4s.png"))
        await sp.wait_for_timeout(4200)
        await sp.screenshot(path=os.path.join(slow_dir, "dash_slow_8s.png"))
        print("SLOW_DASHBOARD_4S_MSG:", dash_waking)

        # /citizen slow load
        await sp.goto("http://localhost:3000/citizen", wait_until="domcontentloaded", timeout=25000)
        await sp.wait_for_timeout(300)
        await sp.screenshot(path=os.path.join(slow_dir, "citizen_slow_0s.png"))
        await sp.wait_for_timeout(4200)
        cit_waking = await sp.locator("text=Waking up the server").count() > 0
        await sp.screenshot(path=os.path.join(slow_dir, "citizen_slow_4s.png"))
        await sp.wait_for_timeout(4200)
        await sp.screenshot(path=os.path.join(slow_dir, "citizen_slow_8s.png"))
        print("SLOW_CITIZEN_4S_MSG:", cit_waking)

        await sctx.close()
        await browser.close()


asyncio.run(main())
print("VERIFY_P5_DONE")
