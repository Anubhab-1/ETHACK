# AETHER Verification Scripts

Reusable build, performance, accessibility, and visual QA scripts for the `aether/frontend` Next.js app.

## Prerequisites

- Backend running on `http://127.0.0.1:8000`
- Production frontend built (`npm run build`) and running (`npm run start`) on `http://localhost:3000`
- Python 3 with `playwright` installed, and Node.js with `lighthouse` + `axe-core` available in `aether/frontend`

## Scripts

1. **`inspect_html_chunks.py`**
   Measures per-route initial `<script>` chunk weights (`raw` and `gzip`) from `aether/frontend/.next/server/app/*.html`, excluding `<script nomodule>` polyfills.
   ```powershell
   python tools/verify/inspect_html_chunks.py
   ```

2. **`run_lighthouse_3x.py`**
   Runs mobile Lighthouse 3 times per route (`/`, `/dashboard`, `/citizen`) and prints the median Performance, Accessibility, LCP, CLS, TBT, and total byte weight.
   ```powershell
   python tools/verify/run_lighthouse_3x.py design-review/lh-3x
   ```

3. **`verify_p4.py`**
   Runs the Playwright verification suite:
   - System `prefers-color-scheme` (`light` and `dark`) with no stored `aether_theme` + hard-refresh flash check
   - `@axe-core` WCAG 2A/2AA audits across all 5 routes + open modals/sheets/Ward Inspector
   - Failure, empty, and offline state screenshots + checks
   - Mobile `360px` & `390px` functional regression (Layers sheet, Ward Inspector, map pan)
   - Full 60-screenshot sweep (`5 routes x 6 widths x 2 themes`) into `design-review/p4/`
   ```powershell
   python tools/verify/verify_p4.py
   ```
