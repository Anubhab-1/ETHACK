# 🎬 AETHER — Demo Video Script
### 3–4 Minute Walkthrough · ET AI Hackathon 2026

> **Format:** Screen recording + voiceover  
> **Target Duration:** 3 min 40 sec  
> **Pacing:** ~120 words/minute · speak deliberately, not rushed  
> **Tone:** Confident, urgent — like a product launch, not a tutorial  
> **Recording:** 1920×1080, Chrome full-screen, all pages pre-loaded, no extensions visible  

---

## ⏱️ SCENE 1 — Hook (0:00–0:18) · *18 sec*

**[SCREEN: ethack-delta.vercel.app — the landing page hero loads. Animated stat counters tick up. Live AQI dots pulse on the city selector.]**

**VOICEOVER:**
> "Every year, air pollution kills 1.7 million Indians.  
> Cities know it's bad — but they don't know *where*, *why*, or *what to do* — fast enough.  
>
> This is **AETHER**: a full-stack AI intervention engine that takes a city from pollution spike to enforcement action in minutes."

*[Scroll down slowly — show the 6 feature cards: Situation Room, 72-Hour Forecast, Enforcement, Multi-City, Advisory, AI Agents]*

---

## ⏱️ SCENE 2 — Live Dashboard: Situation Room (0:18–0:55) · *37 sec*

**[SCREEN: Click "Situation Room" → `/dashboard`. The AQI heatmap glows to life — colored ward bubbles pulse on the Leaflet map of Kolkata.]**

**VOICEOVER:**
> "This is the Situation Room — a live, hyper-local AQI heatmap of Kolkata,  
> updated hourly from CPCB ground stations and calibrated by Sentinel-5P satellite NO₂ data.  
>
> Every ward is color-coded by risk — green to severe red."

**[SCREEN: Click on a ward — the Ward Intelligence sidebar slides open from the right. Point to each section as you narrate:]**

> "Click any ward and instantly get: current AQI and category, PM2.5, PM10, NO₂ readings,  
> the dominant pollution source — vehicle emissions, industrial, road dust —  
> and the social vulnerability index showing who is most at risk.  
>
> Below that, a source attribution breakdown — powered by Gaussian Plume modelling —  
> showing exactly which source type is responsible for how much."

**[SCREEN: Scroll the sidebar to show the attribution bar chart. Then point to the weather strip at the top: temp, humidity, wind speed. Point to the "WAQI/CPCB Live" badge.]**

> "The weather strip at the top confirms live data: temperature, humidity, wind conditions.  
> The green badge — WAQI/CPCB Live — tells you this is real data, not simulation."

---

## ⏱️ SCENE 3 — 72-Hour AI Forecast (0:55–1:30) · *35 sec*

**[SCREEN: Click top-nav → `/forecast`. The ward selector and forecast chart appear.]**

**VOICEOVER:**
> "Knowing where pollution is *right now* isn't enough.  
> AETHER forecasts 72 hours into the future using a Spatio-Temporal Graph Neural Network  
> combined with XGBoost — trained on ward-level weather and historical AQI data."

**[SCREEN: Point to the GRAP stage banner at the top of the chart (e.g., "Stage II — Action Required").]**

> "The GRAP stage badge at the top tells the commissioner exactly which  
> emergency measures are legally required under India's Graded Response Action Plan."

**[SCREEN: Click the "Run ST-GCN AI Compute" button — watch the progress animation and results re-render.]**

> "Hit AI Compute — the model re-runs on the latest sensor data.  
> The shaded confidence bands give 95% prediction intervals.  
> That's a 3-day head start — before the crisis peaks."

---

## ⏱️ SCENE 4 — Commissioner Intelligence Dashboard (1:30–2:00) · *30 sec*

**[SCREEN: Navigate to `/commissioner`. Show the city-wide KPI cards at the top: avg AQI, response time, active interventions, health savings.]**

**VOICEOVER:**
> "The Commissioner's Intelligence Dashboard gives city leadership a single command view:  
> average AQI across all stations, response SLA performance, active interventions, and  
> estimated health savings in crore rupees from completed actions."

**[SCREEN: Scroll to the Policy ROI table — highlight a row like "Heavy Vehicle Ban: 2.5L cost → 14.2L health savings, ROI 5.7x".]**

> "The Policy ROI simulator computes: for each intervention, what is the cost,  
> the expected AQI drop, the health savings, and the return on investment.  
> Evidence-based policy — not gut feel."

**[SCREEN: Click "Run Agent Committee" — the Agent Committee modal opens. Show the 3 agents: Health Officer, Traffic Director, Climate Scientist deliberating.]**

> "One click — the AI Agent Committee fires. Three specialized agents deliberate the ward  
> and produce a consensus enforcement recommendation with scientific justification."

---

## ⏱️ SCENE 5 — Enforcement Command Center (2:00–2:28) · *28 sec*

**[SCREEN: Navigate to `/enforcement`. Show the ranked enforcement queue — P1 CRITICAL in red at top, then P2 HIGH, P3, etc.]**

**VOICEOVER:**
> "The Enforcement Command Center shows every open violation — ranked by AI priority score.  
> Each card shows the pollution source type, the ward, the AQI at time of detection,  
> and the priority — P1 Critical down to P4 Low."

**[SCREEN: Click "Deploy" on a P1 action — it transitions from red Open to blue Deployed. Then click "Export PDF Notice" — a show-cause notice PDF pops in the browser.]**

> "Deploy an inspector with one click. Then export a legally valid show-cause notice  
> under the Air Act 1981 — as a PDF — no paperwork, no delays."

**[SCREEN: Click the "Broadcast" button — BroadcastModal opens showing multi-channel options: SMS, WhatsApp, Email, IVR for 10,000+ recipients.]**

> "And broadcast emergency alerts to over 10,000 residents via SMS, WhatsApp, and IVR —  
> simultaneously, from the same screen."

---

## ⏱️ SCENE 6 — Field Officer Mobile HUD (2:28–2:48) · *20 sec*

**[SCREEN: Navigate to `/field-officer`. The mobile-style card layout appears — task queue, priority badges, GPS coordinates.]**

**VOICEOVER:**
> "In the field, officers use the AETHER mobile HUD — accessible from any phone browser.  
> Live enforcement tasks, sorted by priority, with real ward GPS coordinates."

**[SCREEN: Click on a task → expand it. Click "Evidence Collected" → the status updates to green. Click the Route tab — show the Leaflet dispatch map with waypoints.]**

> "Officers mark evidence collected, add field notes, and the status updates in real time —  
> from Pending → In Progress → Evidence Collected → Completed.  
> The Commissioner sees every state change live."

---

## ⏱️ SCENE 7 — Citizen Advisory and Report Portal (2:48–3:15) · *27 sec*

**[SCREEN: Navigate to `/advisory`. Split-screen loads: mini AQI map on the left, chat interface on the right.]**

**VOICEOVER:**
> "AETHER isn't just for officials. Citizens get a conversational health advisory —  
> in English, Hindi, or Bengali."

**[SCREEN: Click a quick question button — e.g., "Is it safe to go jogging today?" — the AI response streams in with health guidance.]**

> "Questions stream back with personalized guidance based on the live AQI in their area."

**[SCREEN: Quickly navigate to `/reports`. Show the citizen incident report form with the AI CV scan feature — select a photo preset and click Scan.]**

> "Citizens can also file pollution reports — and our computer vision scanner  
> analyses the photo and auto-classifies the violation type and severity.  
> Garbage fire? CV detects it at 96% confidence."

---

## ⏱️ SCENE 8 — Multi-City Intelligence (3:15–3:25) · *10 sec*

**[SCREEN: Navigate to `/compare`. The leaderboard shows Kolkata vs Delhi vs Mumbai side by side — AQI rankings, radar charts, ward distribution bars.]**

**VOICEOVER:**
> "Simultaneously monitor Kolkata, Delhi, and Mumbai —  
> ranked by average AQI, with source attribution radar charts and ward distribution.  
> One platform. Three cities. Real time."

---

## ⏱️ SCENE 9 — The Close (3:25–3:40) · *15 sec*

**[SCREEN: Return to the landing page. Scroll slowly to show the animated stats: "27 API endpoints · 68 tests · 3 cities · 5 AI agents · 3 languages"]**

**VOICEOVER:**
> "AETHER is not a dashboard.  
> It's an intervention engine —  
> that **predicts** the crisis, **dispatches** the response, and **proves** the intervention worked.  
>
> **AETHER — because clean air is a right, not a privilege.**"

**[SCREEN: Slow fade to black. URL appears: ethack-delta.vercel.app]**

---

## 📋 Pre-Recording Checklist

| # | Action |
|---|--------|
| 1 | Open `ethack-delta.vercel.app` in Chrome, **full-screen (F11)**, hide bookmarks bar |
| 2 | **Pre-load all pages** in separate tabs: `/dashboard`, `/forecast`, `/commissioner`, `/enforcement`, `/field-officer`, `/advisory`, `/reports`, `/compare` |
| 3 | On `/dashboard`: click a ward first so the sidebar is ready to snap open on cue |
| 4 | On `/enforcement`: filter to **"Open" status** so the ranked P1/P2 list is visible |
| 5 | Use a **cursor highlighter** (Loom or OBS cursor glow effect) |
| 6 | Record voice separately at **120 words/min**, sync in post |
| 7 | Add **subtle ambient music** (lo-fi, -20dB under voice) |
| 8 | Add **English captions** for accessibility |

---

## ⏲️ Timing Reference

| # | Scene | Duration | Cumulative |
|---|-------|----------|------------|
| 1 | Hook — Landing Page | 18 sec | 0:18 |
| 2 | Live Dashboard — Situation Room | 37 sec | 0:55 |
| 3 | 72-Hour AI Forecast | 35 sec | 1:30 |
| 4 | Commissioner Intelligence Dashboard | 30 sec | 2:00 |
| 5 | Enforcement Command Center | 28 sec | 2:28 |
| 6 | Field Officer Mobile HUD | 20 sec | 2:48 |
| 7 | Citizen Advisory + Report Portal | 27 sec | 3:15 |
| 8 | Multi-City Intelligence | 10 sec | 3:25 |
| 9 | Close | 15 sec | 3:40 |

**Total: ~3 min 40 sec** ✅

---

## 🎯 Key Lines to Nail (Practice These First)

1. *"From pollution spike to enforcement action — in minutes, not hours."*
2. *"Click any ward and instantly get the dominant pollution source and who is most at risk."*
3. *"That's a 3-day head start — before the crisis peaks."*
4. *"Evidence-based policy — not gut feel."*
5. *"AETHER is not a dashboard. It's an intervention engine."*

---

*AETHER Demo Script — ET AI Hackathon 2026 · ethack-delta.vercel.app*
