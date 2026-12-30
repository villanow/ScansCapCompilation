"""Captura la portada de los sitios de web/directorio.json marcados con "leer"."""
import json
from pathlib import Path
from playwright.sync_api import sync_playwright
import re

archivo = Path("web/directorio.json")
sitios = json.loads(archivo.read_text())
Path("web/vistas").mkdir(exist_ok=True)
with sync_playwright() as p:
    nav = p.chromium.launch()
    agente = f"Mozilla/5.0 (X11; Linux x86_64) Chrome/{nav.version} Safari/537.36 ScansCapCompilation/0.1"
    for sitio in sitios:
        if not sitio.get("leer"):
            continue
        ctx = nav.new_context(user_agent=agente, viewport={"width": 1280, "height": 800})  # modo escritorio
        pagina = ctx.new_page()
        nombre = re.sub(r"[^a-z0-9]+", "-", sitio["nombre"].lower()).strip("-")
        try:
            r = pagina.goto(sitio["url"], wait_until="load", timeout=45000)
            pagina.wait_for_timeout(5000)
            if r and r.ok:
                pagina.screenshot(path=f"web/vistas/{nombre}.jpg", type="jpeg", quality=70)
                sitio["vista"] = f"vistas/{nombre}.jpg"
            else:
                print(nombre, "respondió", r and r.status)
        except Exception as error:
            print(nombre, error)
        ctx.close()
    nav.close()
archivo.write_text(json.dumps(sitios, ensure_ascii=False, indent=1) + "\n")
