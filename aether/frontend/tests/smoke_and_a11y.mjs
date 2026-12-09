import { chromium } from "playwright";

const BASE_URL = process.env.AETHER_FRONTEND_URL || "http://127.0.0.1:3000";
const PUBLIC_ROUTES = ["/", "/dashboard", "/dashboard?city=Delhi", "/analytics", "/citizen", "/about", "/login", "/signup"];

const browser = await chromium.launch({ headless: true });
const failures = [];

for (const route of PUBLIC_ROUTES) {
  const context = await browser.newContext({ viewport: { width: 320, height: 640 } });
  const page = await context.newPage();
  const unauthorizedResponses = [];

  page.on("response", (res) => {
    if (res.status() === 401) {
      unauthorizedResponses.push(`${res.status()} ${res.url()}`);
    }
  });

  await page.goto(`${BASE_URL}${route}`, { waitUntil: "domcontentloaded", timeout: 20000 });
  await page.waitForTimeout(1000);

  const audit = await page.evaluate(() => {
    const htmlLang = document.documentElement.getAttribute("lang");
    const title = document.title;
    const scrollWidth = document.documentElement.scrollWidth;
    const clientWidth = document.documentElement.clientWidth;
    const hasMain = Boolean(document.querySelector("main"));
    const imgsMissingAlt = Array.from(document.querySelectorAll("img"))
      .filter((img) => img.getAttribute("alt") === null)
      .map((img) => img.getAttribute("src") || "img");
    const buttonsWithoutLabel = Array.from(document.querySelectorAll("button"))
      .filter((btn) => {
        const text = (btn.textContent || "").trim();
        const aria = (btn.getAttribute("aria-label") || btn.getAttribute("title") || "").trim();
        return !text && !aria;
      })
      .map((btn) => btn.outerHTML.slice(0, 80));

    return { htmlLang, title, scrollWidth, clientWidth, hasMain, imgsMissingAlt, buttonsWithoutLabel };
  });

  if (!audit.htmlLang) failures.push(`${route}: missing html[lang]`);
  if (!audit.title) failures.push(`${route}: empty document.title`);
  if (!audit.hasMain) failures.push(`${route}: missing <main> landmark`);
  if (audit.scrollWidth > audit.clientWidth + 1) {
    failures.push(`${route}: 320px horizontal overflow (${audit.scrollWidth} > ${audit.clientWidth})`);
  }
  if (audit.imgsMissingAlt.length > 0) {
    failures.push(`${route}: images missing alt (${audit.imgsMissingAlt.length})`);
  }
  if (audit.buttonsWithoutLabel.length > 0) {
    failures.push(`${route}: unlabeled buttons (${audit.buttonsWithoutLabel.length}): ${audit.buttonsWithoutLabel[0]}`);
  }
  if (unauthorizedResponses.length > 0) {
    failures.push(`${route}: unauthenticated 401 responses: ${unauthorizedResponses.join(", ")}`);
  }

  await context.close();
}

await browser.close();

if (failures.length > 0) {
  console.error("A11y/320px Smoke Failures:\n" + failures.join("\n"));
  process.exit(1);
}
console.log(`PASS: ${PUBLIC_ROUTES.length}/${PUBLIC_ROUTES.length} public routes passed 320px + WCAG baseline + zero-401 checks.`);
