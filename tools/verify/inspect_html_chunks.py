import os, glob, re, gzip

base = r"aether\frontend\.next"
htmls = glob.glob(os.path.join(base, "server", "app", "**", "*.html"), recursive=True) + glob.glob(os.path.join(base, "server", "app", "*.html"))
for h in sorted(set(htmls)):
    with open(h, "r", encoding="utf-8", errors="ignore") as f:
        txt = f.read()
    # Exclude <script ... noModule ...> / polyfill scripts
    tags = re.findall(r'<script[^>]+src="([^"]+)"[^>]*>', txt)
    srcs = []
    for tag_m in re.finditer(r'<script([^>]+)>', txt):
        attrs = tag_m.group(1)
        if "nomodule" in attrs.lower():
            continue
        m = re.search(r'src="/_next/static/chunks/([^"]+\.js)"', attrs)
        if m:
            srcs.append(m.group(1))
    srcs = sorted(set(srcs))
    raw_sz = 0
    gz_sz = 0
    for s in srcs:
        p = os.path.join(base, "static", "chunks", s)
        if os.path.exists(p):
            with open(p, "rb") as jf:
                raw = jf.read()
            raw_sz += len(raw)
            gz_sz += len(gzip.compress(raw, compresslevel=6))
    rel = os.path.relpath(h, os.path.join(base, "server", "app")).replace(".html", "")
    route = "/" if rel == "index" else "/" + rel.replace("\\", "/")
    print(f"{route:20s} scripts={len(srcs):2d}  raw={raw_sz/1024:7.1f} KB  gzip={gz_sz/1024:6.1f} KB")
