"""Revisión única: guarda lo que entregan cinco webs para poder escribir sus lectores.
Respeta robots.txt y no intenta pasar verificaciones ni bloqueos."""
import json, re, time, urllib.request, urllib.robotparser
from pathlib import Path
from urllib.parse import urljoin, urlparse
from playwright.sync_api import sync_playwright

AGENTE = "ScansCapCompilation/0.1 (+https://github.com/villanow/ScansCapCompilation)"
NUESTRA = "https://villanow.github.io/"
SITIOS = {"shademanga": "https://shademanga.com/", "yupmanga": "https://www.yupmanga.com/",
          "lectornova": "https://lectornova.com/", "mexicomanga": "https://mexicomanga.com/",
          "omniscan": "https://omniscan.site/"}
TOPE = 900_000

def bajar(url, cabeceras=None):
    pedido = urllib.request.Request(url, headers={"User-Agent": AGENTE, **(cabeceras or {})})
    with urllib.request.urlopen(pedido, timeout=30) as r:
        return r.status, r.read()

for nombre, url in SITIOS.items():
    d = Path("sonda") / nombre
    d.mkdir(parents=True, exist_ok=True)
    info = {"url": url, "paginas": [], "peticiones": [], "portadas": []}
    def guardar():
        (d / "info.json").write_text(json.dumps(info, indent=1, ensure_ascii=False))
    robots = urllib.robotparser.RobotFileParser()
    try:
        _, cuerpo = bajar(urljoin(url, "/robots.txt"))
        (d / "robots.txt").write_bytes(cuerpo[:50_000])
        robots.parse(cuerpo.decode("utf-8", "replace").splitlines())
    except Exception as e:
        info["robots_error"] = str(e)
        if getattr(e, "code", None) != 404:
            guardar()
            continue  # sin poder leer las reglas, no se visita
        robots.parse([])
    permitido = lambda u: robots.can_fetch(AGENTE, u)
    if not permitido(url):
        info["prohibido_por_robots"] = True
        guardar()
        continue
    try:
        estado, cuerpo = bajar(url)
        (d / "inicio.html").write_bytes(cuerpo[:TOPE])
        info["paginas"].append({"url": url, "estado": estado, "bytes": len(cuerpo)})
    except Exception as e:
        info["error_directo"] = str(e)
        guardar()
        continue  # si rechaza la lectura normal, se respeta
    with sync_playwright() as p:
        nav = p.chromium.launch()
        pag = nav.new_page(user_agent=AGENTE)
        imagenes = []
        def respuesta(r):
            if r.request.resource_type == "image":
                imagenes.append(r.url)
            if r.request.resource_type not in ("xhr", "fetch"):
                return
            n = len(info["peticiones"])
            if n >= 25:
                return
            info["peticiones"].append({"url": r.url, "estado": r.status, "archivo": f"dato{n}.txt"})
            try:
                if permitido(r.url):
                    (d / f"dato{n}.txt").write_bytes(r.body()[:TOPE])
            except Exception:
                pass
        pag.on("response", respuesta)
        def ver(destino, archivo):
            try:
                pag.goto(destino, wait_until="load", timeout=45000)
                pag.wait_for_timeout(2000)
                for _ in range(6):
                    pag.mouse.wheel(0, 2500)
                    pag.wait_for_timeout(700)
                (d / archivo).write_text(pag.content()[:TOPE])
                info["paginas"].append({"url": destino, "archivo": archivo})
                return pag.eval_on_selector_all("a[href]", "l=>l.map(a=>a.href)")
            except Exception as e:
                info.setdefault("errores", []).append(f"{destino}: {str(e)[:200]}")
                return []
            finally:
                time.sleep(2)
        propios = lambda l: [h for h in dict.fromkeys(l) if urlparse(h).netloc == urlparse(url).netloc and permitido(h)]
        enlaces = propios(ver(url, "inicio_visto.html"))
        info["enlaces"] = enlaces[:200]
        listas = [h for h in enlaces if re.search(r"recient|actualiz|ultim|latest|nuev|adulto|updates|catalog|director", h, re.I)][:3]
        for i, h in enumerate(listas):
            ver(h, f"lista{i}.html")
        fichas = [h for h in enlaces if re.search(r"/(manga|manhwa|manhua|series|serie|comics?|obra|ver)/[^/]+/?$|series\.php\?id=", h)]
        for i, h in enumerate(fichas[:2]):
            ver(h, f"ficha{i}.html")
        nav.close()
    # ¿Se dejan mostrar las portadas desde nuestra web? Se pide con nuestro origen real y sin origen.
    vistos = set()
    for img in imagenes:
        if not re.search(r"cover|portada|thumb|upload|poster|storage|media", img, re.I) or img.startswith("data:"):
            continue
        h = urlparse(img).netloc
        if sum(1 for v in vistos if urlparse(v).netloc == h) >= 2:
            continue
        vistos.add(img)
        r = {"url": img}
        for caso, cab in (("nuestra", {"Referer": NUESTRA}), ("sin_origen", {}), ("propia", {"Referer": url})):
            try:
                r[caso] = bajar(img, cab)[0]
            except Exception as e:
                r[caso] = str(e)[:80]
        info["portadas"].append(r)
        if len(vistos) >= 6:
            break
    guardar()
