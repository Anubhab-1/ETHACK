import { chromium } from "playwright";

const BASE_URL = process.env.AETHER_FRONTEND_URL || "http://127.0.0.1:3000";
const ADMIN_EMAIL = process.env.AETHER_ADMIN_EMAIL || "anubhabs611@gmail.com";
const ADMIN_PASSWORD = process.env.AETHER_ADMIN_PASSWORD || "Galaxy@2006";

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await context.newPage();

const failures = [];

try {
  // 1. Admin Login flow
  await page.goto(`${BASE_URL}/login`, { waitUntil: "domcontentloaded", timeout: 20000 });
  await page.fill('input[type="email"]', ADMIN_EMAIL);
  await page.fill('input[type="password"]', ADMIN_PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL((url) => !url.pathname.includes("/login"), { timeout: 10000 }).catch(() => {});

  // 2. Account & Sessions page
  await page.goto(`${BASE_URL}/account`, { waitUntil: "domcontentloaded", timeout: 20000 });
  try {
    await page.waitForFunction(
      (email) => (document.querySelector("main")?.textContent || "").includes(email),
      ADMIN_EMAIL,
      { timeout: 10000 }
    );
  } catch {
    failures.push("/account: authenticated user email not rendered");
  }

  // 3. Dashboard deep-link ?city=Delhi
  await page.goto(`${BASE_URL}/dashboard?city=Delhi`, { waitUntil: "domcontentloaded", timeout: 20000 });
  await page.waitForTimeout(1200);
  const dashText = await page.textContent("body");
  if (!dashText || !dashText.includes("Delhi")) {
    failures.push("/dashboard?city=Delhi: Delhi not active after deep-link load");
  }

  // 4. Citizen Exposure Twin tab
  await page.goto(`${BASE_URL}/citizen`, { waitUntil: "domcontentloaded", timeout: 20000 });
  await page.getByRole("button", { name: /Exposure & Routes/i }).click();
  await page.waitForTimeout(800);
  const citizenText = await page.textContent("main");
  if (!citizenText || !citizenText.includes("Estimated Daily Inhaled PM2.5 Dose")) {
    failures.push("/citizen: Exposure Twin panel failed to render");
  }

  // 5. Analytics Ward Scorecard tab
  await page.goto(`${BASE_URL}/analytics`, { waitUntil: "domcontentloaded", timeout: 20000 });
  await page.getByRole("button", { name: /Ward Scorecard/i }).click();
  try {
    await page.waitForFunction(
      () => (document.querySelector("main")?.textContent || "").includes("Proof of Clean-Up Feed"),
      null,
      { timeout: 15000 }
    );
  } catch {
    failures.push("/analytics: Ward Scorecard failed to render");
  }

  // 6. Operations & Admin access
  await page.goto(`${BASE_URL}/operations`, { waitUntil: "domcontentloaded", timeout: 20000 });
  await page.goto(`${BASE_URL}/admin`, { waitUntil: "domcontentloaded", timeout: 20000 });
  const adminText = await page.textContent("main");
  if (!adminText || !adminText.includes("Admin")) {
    failures.push("/admin: Admin observability page failed to render");
  }

  // 7. Landing Anywhere AQI lookup ("Bengaluru")
  await page.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded", timeout: 20000 });
  await page.fill("#landing-ward-search", "Bengaluru");
  await page.press("#landing-ward-search", "Enter");
  try {
    await page.waitForFunction(
      () =>
        document
          .querySelector('[aria-label="Global city air quality lookup result"]')
          ?.textContent?.includes("Bengaluru"),
      null,
      { timeout: 45000 }
    );
  } catch {
    failures.push("/: Anywhere AQI lookup for Bengaluru did not render result card");
  }

  // 8. Citizen Pinned Global Cities + Test Digest
  await page.goto(`${BASE_URL}/citizen`, { waitUntil: "domcontentloaded", timeout: 20000 });
  const pinPreset = page.locator("button:has-text('+ Bengaluru')");
  if (await pinPreset.count()) {
    await pinPreset.click();
    try {
      await page.locator("button[aria-label='Unpin Bengaluru']").waitFor({ timeout: 15000 });
    } catch {
      failures.push("/citizen: Pinned Global Cities did not pin Bengaluru");
    }
  }
  await page.getByRole("button", { name: /AQI Alerts/i }).click();
  await page.getByRole("button", { name: /Send Test Digest Now/i }).click();
  try {
    await page.waitForFunction(
      () => document.body.innerText.includes("Digest queued"),
      { timeout: 10000 }
    );
  } catch {
    failures.push("/citizen: Send Test Digest Now did not queue digest");
  }
} finally {
  await context.close();
  await browser.close();
}

if (failures.length > 0) {
  console.error("Authenticated E2E failures:\n - " + failures.join("\n - "));
  process.exit(1);
}

console.log("Authenticated E2E workflow suite passed.");
