"""Lee los capítulos nuevos de cada scan y los guarda en web/data.json.
Solo guarda título, número, fecha y enlace. No copia páginas ni portadas."""
import json, re, sys, time, urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urljoin, urlparse
from bs4 import BeautifulSoup

AGENTE = "ScansCapCompilation/0.1 (+https://github.com/villanow/ScansCapCompilation)"
AHORA = time.time()
RAIZ = Path(__file__).parent

def texto(nodo):
    return " ".join(nodo.get_text(" ", strip=True).split()) if nodo else ""

def fecha(t):
    """Convierte '20m', '1sem', '8 minutos antes' o '14/12/2026' en segundos Unix."""
    t = t.strip().lower()
    m = re.fullmatch(r"(\d{1,2})/(\d{1,2})/(\d{4})", t)
    if m:
        d, mes, a = map(int, m.groups())
        return datetime(a, mes, d, 12, tzinfo=timezone(timedelta(hours=-6))).timestamp()
    m = re.match(r"(\d+|una?)\s*(seg|s\b|sem|w|mes|mo|min|m\b|h|d|a|y)", t)
    if not m:
        return AHORA
    n = 1 if m[1].startswith("un") else int(m[1])
    seg = {"seg": 1, "s": 1, "min": 60, "m": 60, "h": 3600, "d": 86400, "sem": 604800,
           "w": 604800, "mes": 2592000, "mo": 2592000, "a": 31536000, "y": 31536000}[m[2]]
    return AHORA - n * seg

def olympus(s):
    for carta in s.select("figure.chcard"):
        titulo = texto(carta.select_one(".chcard-title"))
        for a in carta.select("a.chchip"):
            hora = a.select_one("time[datetime]")
            ts = datetime.fromisoformat(hora["datetime"].replace("Z", "+00:00")).timestamp() if hora else AHORA
            yield titulo, texto(a.select_one("b")), a["href"], ts, False

def raven(s):
    # El atributo datetime de esta web está mal, así que se usa el texto visible.
    for a in s.select("a.chapter_slot"):
        yield a["data-project"], a["data-chapter"], a["href"], fecha(texto(a.select_one("time"))), False

def ragna(s):
    for carta in s.select("#manga-grid .manga-card"):
        titulo = texto(carta.select_one(".manga-card__title"))
        for a in carta.select("a.chapter-row"):
            yield titulo, texto(a.select_one(".chapter-num")), a["href"], fecha(texto(a.select_one(".chapter-time"))), False

def mhscans(s):
    for a in s.select('a[href^="/leer/"], a[href^="/auth/login?redirect=%2Fcomics"]'):
        partes = a.find_all("span", recursive=False)
        if len(partes) < 2 or "Cap." not in texto(partes[0]):
            continue
        carta = a
        while carta and not carta.select_one('a[href^="/comics/"]'):
            carta = carta.parent
        if not carta:
            continue
        titulo = next((texto(x) for x in carta.select('a[href^="/comics/"]') if texto(x)), "")
        enlace, pago = a["href"], a["href"].startswith("/auth/")
        if pago:  # los de pago llevan a la ficha de la serie, no al inicio de sesión
            enlace = urllib.parse.unquote(enlace.split("redirect=")[1])
        yield titulo, texto(partes[0]), enlace, fecha(texto(partes[-1])), pago

SCANS = {
    "Olympus": ("https://olympusxyz.com/", olympus),
    "Raven": ("https://raventard.xyz/", raven),
    "Ragna": ("https://lector.ragnascan.xyz/index.php", ragna),
    "MHScans": ("https://mhscans.com/", mhscans),
}

def descargar(url):
    pedido = urllib.request.Request(url, headers={"User-Agent": AGENTE})
    with urllib.request.urlopen(pedido, timeout=30) as r:
        return r.read().decode("utf-8", "replace")

def main(carpeta_prueba=None):
    archivo = RAIZ / "web" / "data.json"
    viejos = json.loads(archivo.read_text()) if archivo.exists() else []
    todos = {(e["s"], e["t"], e["c"]): e for e in viejos}
    estado = {}
    for nombre, (url, leer) in SCANS.items():
        try:
            if carpeta_prueba:
                html = (Path(carpeta_prueba) / f"{nombre.lower()}.html").read_text(errors="replace")
            else:
                html = descargar(url)
            cuantos = 0
            for titulo, cap, enlace, ts, pago in leer(BeautifulSoup(html, "html.parser")):
                num = re.search(r"\d+(\.\d+)?", cap)
                enlace = urljoin(url, enlace)
                if not titulo or not num or urlparse(enlace).netloc != urlparse(url).netloc:
                    continue
                c = re.sub(r"\.0+$", "", num[0])
                clave = (nombre, titulo, c)
                previo = todos.get(clave)
                # La fecha se fija la primera vez que se ve el capítulo.
                todos[clave] = {"s": nombre, "t": titulo, "c": c, "u": enlace,
                                "f": previo["f"] if previo else int(ts), "p": pago}
                cuantos += 1
            estado[nombre] = cuantos
        except Exception as error:
            print(f"{nombre}: {error}", file=sys.stderr)
            estado[nombre] = 0
    print(estado)
    if not any(estado.values()):
        sys.exit("No se pudo leer ninguna web")
    lista = sorted(todos.values(), key=lambda e: (-e["f"], e["s"], e["t"]))[:3000]
    archivo.write_text(json.dumps(lista, ensure_ascii=False, indent=0))
    (RAIZ / "web" / "estado.json").write_text(json.dumps({"hora": int(AHORA), "scans": estado}))

if __name__ == "__main__":
    main(*sys.argv[1:])
