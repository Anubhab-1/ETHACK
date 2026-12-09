import subprocess, json, os, sys, statistics

out_dir = sys.argv[1]
os.makedirs(out_dir, exist_ok=True)
routes = [("/", "home"), ("/dashboard", "dashboard"), ("/citizen", "citizen")]

for route, name in routes:
    runs = []
    for i in range(1, 4):
        out_json = os.path.join(out_dir, f"{name}_run{i}.json")
        cmd = (
            f'npx lighthouse "http://localhost:3000{route}" '
            f'--only-categories=performance,accessibility '
            f'--output=json --output-path="{out_json}" '
            f'--chrome-flags="--headless --no-sandbox --disable-gpu" --quiet'
        )
        subprocess.run(cmd, shell=True, cwd=r"aether\frontend", check=False)
        if os.path.exists(out_json):
            with open(out_json, "r", encoding="utf-8") as f:
                d = json.load(f)
            cats = d.get("categories", {})
            aud = d.get("audits", {})
            lcp_el = aud.get("largest-contentful-paint-element", {}).get("details", {}).get("items", [])
            el_desc = None
            if lcp_el:
                node = lcp_el[0].get("node") or (lcp_el[0].get("items", [{}])[0].get("node") if lcp_el[0].get("items") else {})
                if isinstance(node, dict):
                    el_desc = node.get("snippet") or node.get("selector")
            runs.append({
                "perf": round((cats.get("performance", {}).get("score") or 0) * 100),
                "a11y": round((cats.get("accessibility", {}).get("score") or 0) * 100),
                "lcp_ms": aud.get("largest-contentful-paint", {}).get("numericValue") or 0,
                "cls": aud.get("cumulative-layout-shift", {}).get("numericValue") or 0,
                "tbt_ms": aud.get("total-blocking-time", {}).get("numericValue") or 0,
                "bytes": aud.get("total-byte-weight", {}).get("numericValue") or 0,
                "lcp_el": el_desc,
            })
    if runs:
        med = {
            "perf_med": statistics.median(r["perf"] for r in runs),
            "a11y_med": statistics.median(r["a11y"] for r in runs),
            "lcp_s_med": round(statistics.median(r["lcp_ms"] for r in runs) / 1000, 2),
            "cls_med": round(statistics.median(r["cls"] for r in runs), 4),
            "tbt_ms_med": round(statistics.median(r["tbt_ms"] for r in runs)),
            "kb_med": round(statistics.median(r["bytes"] for r in runs) / 1024, 1),
            "lcp_el": runs[0]["lcp_el"],
        }
        print(f"LH_MEDIAN_{name.upper()}:", med)
