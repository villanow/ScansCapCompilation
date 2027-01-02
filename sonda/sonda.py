"""Revisión única: guarda lo que entregan cuatro webs para poder escribir sus lectores.
Respeta robots.txt y no intenta pasar verificaciones ni bloqueos."""
import json, re, time, urllib.request, urllib.robotparser
from pathlib import Path
from urllib.parse import urljoin, urlparse
from playwright.sync_api import sync_playwright

AGENTE = "ScansCapCompilation/0.1 (+https://github.com/villanow/ScansCapCompilation)"
SITIOS = {"lectorxd": "https://lectorxd.com/", "manhwaweb": "https://manhwaweb.com/",
          "manhwashox": "https://manhwashox.org/", "leermanhwas": "https://leermanhwas.com/"}
TOPE = 600_000

def bajar(url):
    pedido = urllib.request.Request(url, headers={"User-Agent": AGENTE})
    with urllib.request.urlopen(pedido, timeout=30) as r:
        return r.status, r.read()

for nombre, url in SITIOS.items():
    d = Path("sonda") / nombre
    d.mkdir(parents=True, exist_ok=True)
    info = {"url": url, "paginas": [], "peticiones": []}
    robots = urllib.robotparser.RobotFileParser()
    try:
        _, cuerpo = bajar(urljoin(url, "/robots.txt"))
        (d / "robots.txt").write_bytes(cuerpo[:50_000])
        robots.parse(cuerpo.decode("utf-8", "replace").splitlines())
    except Exception as e:
        info["robots_error"] = str(e)
        if getattr(e, "code", None) != 404:
            (d / "info.json").write_text(json.dumps(info, indent=1))
            continue  # sin poder leer las reglas, no se visita
        robots.parse([])
    permitido = lambda u: robots.can_fetch(AGENTE, u)
    if not permitido(url):
        info["prohibido_por_robots"] = True
        (d / "info.json").write_text(json.dumps(info, indent=1))
        continue
    try:
        estado, cuerpo = bajar(url)
        (d / "inicio.html").write_bytes(cuerpo[:TOPE])
        info["paginas"].append({"url": url, "estado": estado, "bytes": len(cuerpo)})
    except Exception as e:
        info["error_directo"] = str(e)
        (d / "info.json").write_text(json.dumps(info, indent=1))
        continue  # si rechaza la lectura normal, se respeta
    with sync_playwright() as p:
        nav = p.chromium.launch()
        pag = nav.new_page(user_agent=AGENTE)
        def respuesta(r):
            if r.request.resource_type not in ("xhr", "fetch"):
                return
            n = len(info["peticiones"])
            if n >= 25:
                return
            info["peticiones"].append({"url": r.url, "estado": r.status, "archivo": f"dato{n}.txt"})
            try:
                if urlparse(r.url).path and permitido(r.url):
                    (d / f"dato{n}.txt").write_bytes(r.body()[:TOPE])
            except Exception:
                pass
        pag.on("response", respuesta)
        try:
            pag.goto(url, wait_until="load", timeout=45000)
            pag.wait_for_timeout(6000)
            (d / "inicio_visto.html").write_text(pag.content()[:TOPE])
            enlaces = pag.eval_on_selector_all("a[href]", "l=>l.map(a=>a.href)")
            ficha = next((h for h in enlaces if urlparse(h).netloc == urlparse(url).netloc
                          and re.search(r"/(manga|manhwa|manhua|series|serie|comic|comics|ver)/[^/]+/?$", h)
                          and permitido(h)), None)
            if ficha:
                time.sleep(2)
                pag.goto(ficha, wait_until="load", timeout=45000)
                pag.wait_for_timeout(5000)
                (d / "ficha.html").write_text(pag.content()[:TOPE])
                info["ficha"] = ficha
        except Exception as e:
            info["error_navegador"] = str(e)[:300]
        nav.close()
    (d / "info.json").write_text(json.dumps(info, indent=1))
