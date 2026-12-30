"""Lee los capítulos nuevos de cada scan y los guarda en web/data.json.
No copia capítulos. De las portadas solo guarda la dirección de la imagen en el scan."""
import hashlib, json, re, sys, time, unicodedata, urllib.parse, urllib.request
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

CONFIG = json.loads((RAIZ / "generos.json").read_text())
FICHAS = {}     # (scan, título) -> dirección de la ficha
PORTADAS = {}   # (scan, título) -> portada vista en esta revisión
TIPOS = {}      # (scan, título) -> Manga, Manhwa o Manhua

def normal(t):
    t = unicodedata.normalize("NFD", t.strip().lower())
    return " ".join("".join(c for c in t if not unicodedata.combining(c)).split())

def tipo_de(t):
    return {"manga": "Manga", "manhwa": "Manhwa", "manwha": "Manhwa", "manhua": "Manhua"}.get(normal(t))

def olympus(s):
    for carta in s.select("figure.chcard"):
        titulo = texto(carta.select_one(".chcard-title"))
        for a in carta.select("a.chchip"):
            FICHAS[("Olympus", titulo)] = a["href"].split("/capitulo/")[0]
            hora = a.select_one("time[datetime]")
            ts = datetime.fromisoformat(hora["datetime"].replace("Z", "+00:00")).timestamp() if hora else AHORA
            yield titulo, texto(a.select_one("b")), a["href"], ts, False

def raven(s):
    # El atributo datetime de esta web está mal, así que se usa el texto visible.
    for a in s.select("a.chapter_slot"):
        PORTADAS[("Raven", a["data-project"])] = a.get("data-cover")
        yield a["data-project"], a["data-chapter"], a["href"], fecha(texto(a.select_one("time"))), False

def ragna(s):
    for carta in s.select("#manga-grid .manga-card"):
        titulo = texto(carta.select_one(".manga-card__title"))
        img, ficha = carta.select_one("img.cover-img"), carta.select_one("a.cover-link")
        if img:
            PORTADAS[("Ragna", titulo)] = img["src"]
        if ficha:
            FICHAS[("Ragna", titulo)] = ficha["href"]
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
        ficha = carta.select_one('a[href^="/comics/"]')
        FICHAS[("MHScans", titulo)] = ficha["href"]
        enlace, pago = a["href"], a["href"].startswith("/auth/")
        if pago:  # los de pago llevan a la ficha de la serie, no al inicio de sesión
            enlace = urllib.parse.unquote(enlace.split("redirect=")[1])
        yield titulo, texto(partes[0]), enlace, fecha(texto(partes[-1])), pago

INFO = {}       # datos de la obra que ya vienen en la portada del scan

def samurai(s):
    # La portada trae los datos en "window.initial... = {...}".
    for guion in s.find_all("script"):
        t = guion.string or ""
        if "seriesData" not in t:
            continue
        datos = json.JSONDecoder().raw_decode(t, t.index("{", t.index("window.initial")))[0]
        for obra in datos.get("seriesData", []):
            tipo = tipo_de(str(obra.get("type", "")))
            if normal(str(obra.get("type", ""))) == "anime":   # son videos, no capítulos
                continue
            titulo, ficha = " ".join(obra["title"].split()), "/" + obra["slug"]
            INFO[("Samurai", titulo)] = {
                "generos": [g for g in [obra.get("genre"), *obra.get("tags", [])] if g],
                "adulto": bool(obra.get("isAdult")), "tipo": tipo, "ficha": ficha,
                "sinopsis": obra.get("synopsis") or "", "portada": f"/portadas/{obra['slug']}.jpg"}
            orden = sorted(obra.get("chapters", []), key=lambda c: -float(c["chapterNumber"]))
            recientes = [c for c in orden if AHORA - (c.get("publishAt") or 0) < 3 * 86400][:15]
            for c in recientes if len(recientes) > 2 else orden[:2]:
                yield (titulo, str(c["chapterNumber"]), f"{ficha}/{c['slug']}",
                       c.get("publishAt") or AHORA, bool(c.get("vipOnly")))
        return

# Ikigai no dice en su portada qué obras son +18 ni sus géneros (y su robots.txt no deja
# visitar las fichas), así que todo va en el modo +18 y se descartan títulos sospechosos.
TITULO_VETADO = re.compile(r"loli|shota|incest|herman(it|astr)|hijastr|madrastra|\bnin[ao]s?\b|colegial|primaria|secundaria")

def ikigai(s):
    objs = json.loads(s.select_one('script[type="qwik/json"]').string)["objs"]
    def valor(ref):
        v = objs[int(ref.rstrip("!~*"), 36)]
        if isinstance(v, list):
            return [valor(x) for x in v]
        return {k: valor(x) for k, x in v.items()} if isinstance(v, dict) else v
    for o in objs:
        if not (isinstance(o, dict) and {"name", "slug", "last_chapters", "cover", "type"} <= set(o)):
            continue
        titulo = " ".join(str(valor(o["name"])).split())
        if valor(o["type"]) != "comic" or TITULO_VETADO.search(normal(titulo)):
            continue
        ficha = f"/series/{valor(o['slug'])}/"
        INFO[("Ikigai", titulo)] = {"generos": [], "adulto": True, "tipo": None, "ficha": ficha,
                                    "sinopsis": "", "portada": valor(o["cover"])}
        for c in valor(o["last_chapters"]):
            hora = datetime.fromisoformat(c["published_at"]).replace(tzinfo=timezone.utc).timestamp()
            yield titulo, str(c["name"]), ficha, min(hora, AHORA), False

SCANS = {
    "Olympus": ("https://olympusxyz.com/", olympus),
    "Raven": ("https://raventard.xyz/", raven),
    "Ragna": ("https://lector.ragnascan.xyz/index.php", ragna),
    "MHScans": ("https://mhscans.com/", mhscans),
    "Samurai": ("https://samuraiscan.com/", samurai),
    "Ikigai": ("https://visualikigai.cmpunjabrashancard.pk/", ikigai),
}

def descargar(url):
    pedido = urllib.request.Request(url, headers={"User-Agent": AGENTE})
    with urllib.request.urlopen(pedido, timeout=30) as r:
        return r.read().decode("utf-8", "replace")

# Las fichas de Raven no se visitan: su robots.txt lo prohíbe.
def og_titulo(s):
    m = s.select_one('meta[property="og:title"]')
    return m["content"] if m else ""

def leer_ficha(scan, html):
    s = BeautifulSoup(html, "html.parser")
    og = s.select_one('meta[property="og:image"]')
    portada, generos, adulto = (og["content"] if og else ""), [], False
    od = s.select_one('meta[property="og:description"]')
    sinopsis, tipo = (od["content"] if od else ""), None
    if scan == "Olympus":
        datos = json.loads(s.select_one("#__NUXT_DATA__").string)
        ficha = next(v for v in datos if isinstance(v, dict) and "genres" in v and "cover" in v)
        for i in datos[ficha["genres"]]:
            g = datos[i]
            generos.append(datos[g["name"]] if isinstance(g, dict) else g)
        adulto = bool(datos[ficha["is_mature"]])
        sinopsis = datos[ficha["summary"]] if "summary" in ficha else sinopsis
    elif scan == "Ragna":
        generos = [a.get_text(strip=True) for a in s.select('a[href*="genero="]')]
        m = re.search(r"\bTIPO\s+(manga|manhwa|manhua)\b", s.get_text(" ", strip=True), re.I)
        tipo = tipo_de(m[1]) if m else None
    else:
        sinopsis = ""
        m = re.search(r"Leer (Manga|Manhwa|Manhua) en", og_titulo(s), re.I)
        tipo = tipo_de(m[1]) if m else None
        for bloque in s.select('script[type="application/ld+json"]'):
            d = json.loads(bloque.string)
            if d.get("@type") == "ComicSeries":
                generos = d.get("genre", [])
                generos += [a.get_text(strip=True) for a in s.select('a[href^="/tag/"]') if normal(a.get_text()) in CONFIG["excluir"]]
                portada = d.get("image") or portada
                sinopsis = d.get("description", "")
    sinopsis = extracto(sinopsis)
    if not portada and not generos:
        raise ValueError("la ficha llegó vacía; se conservan los datos anteriores")
    return portada, generos, adulto, tipo, sinopsis

def extracto(t):
    """Solo un extracto; el texto completo está en el scan."""
    t = " ".join(str(t).split())
    return t[:220].rsplit(" ", 1)[0] + "…" if len(t) > 220 else t

def clasificar(crudos):
    """Unifica nombres. Un género desconocido se muestra tal cual."""
    limpios, tipo, adulto, excluir = [], None, False, False
    for g in crudos:
        n = normal(g)
        tipo = tipo or tipo_de(n)
        adulto = adulto or n in CONFIG["adultos"]
        excluir = excluir or n in CONFIG["excluir"]
        if not n or n in CONFIG["ignorar"] or n in CONFIG["adultos"]:
            continue
        nombre = CONFIG["equivalencias"].get(n, g.strip().capitalize())
        if nombre not in limpios:
            limpios.append(nombre)
    return limpios, tipo, adulto, excluir

def biblioteca(carpeta_prueba, caidos=()):
    """Portadas y tipos de las bibliotecas de Raven y Ragna."""
    for scan, url, archivo in (("Raven", "https://raventard.xyz/comics", "raven_lib"),
                               ("Ragna", "https://lector.ragnascan.xyz/directorio.php", "ragna_lib")):
        if scan in caidos:
            continue
        try:
            paginas = []
            for n in range(1, 2 if carpeta_prueba else 4):
                if carpeta_prueba:
                    paginas.append((Path(carpeta_prueba) / f"{archivo}.html").read_text(errors="replace"))
                    break
                if paginas and f"?page={n}" not in paginas[-1]:
                    break
                try:
                    html = descargar(url if n == 1 else f"{url}?page={n}")
                except Exception:
                    if not paginas:
                        raise
                    break
                paginas.append(html)
                time.sleep(0.5)
            s = BeautifulSoup("".join(paginas), "html.parser")
            if scan == "Raven":
                for carta in s.select("figure"):
                    titulo, img = texto(carta.select_one("figcaption")), carta.select_one("img")
                    if titulo and img:
                        PORTADAS.setdefault((scan, titulo), img.get("src"))
                        enlace = carta.select_one('a[href*="/sr2/"]')
                        if enlace:
                            FICHAS.setdefault((scan, titulo), enlace["href"])
                        for div in carta.select("div"):
                            if tipo_de(texto(div)):
                                TIPOS[(scan, titulo)] = tipo_de(texto(div))
            else:
                for carta in s.select("a.mod-card"):
                    titulo, img = texto(carta.select_one(".mod-card-title")), carta.select_one("img")
                    PORTADAS.setdefault((scan, titulo), img and img.get("src"))
                    FICHAS.setdefault((scan, titulo), carta["href"])
                    tipo = tipo_de(texto(carta.select_one(".mod-badge")))
                    if tipo:
                        TIPOS[(scan, titulo)] = tipo
        except Exception as error:
            print(f"biblioteca {scan}: {error}", file=sys.stderr)

def clave_enlace(scan, enlace):
    """Parte del enlace que identifica a la obra dentro de su scan."""
    if not enlace:
        return ""
    u = urlparse(enlace)
    if scan == "Ragna":
        m = re.search(r"\bid=(\d+)", u.query)
        return m[1] if m else ""
    ultimo = u.path.rstrip("/").split("/")[-1]
    return re.sub(r"-\d{8}-\d+$", "", ultimo) if scan == "Olympus" else ultimo

def asignar_ids(series):
    """Identificador fijo por obra y scan. Se crea una vez y no se vuelve a calcular.
    Si un scan cambia el título pero no el enlace, la obra conserva su identificador."""
    conocidos = {}
    for clave, d in series.items():
        scan = clave.split("|")[0]
        if d.get("id") and clave_enlace(scan, d.get("h")):
            conocidos[(scan, clave_enlace(scan, d.get("h")))] = d["id"]
    for clave, d in series.items():
        if d.get("id"):
            continue
        scan = clave.split("|")[0]
        e = clave_enlace(scan, d.get("h"))
        d["id"] = (e and conocidos.get((scan, e))) or f"{scan.lower()}-{hashlib.sha1(clave.encode()).hexdigest()[:10]}"
        if e:
            conocidos[(scan, e)] = d["id"]

def completar_series(lista, carpeta_prueba, caidos=()):
    archivo = RAIZ / "web" / "series.json"
    series = json.loads(archivo.read_text()) if archivo.exists() else {}
    visitas = 0
    for scan, titulo in dict.fromkeys((e["s"], e["t"]) for e in lista):
        clave = f"{scan}|{titulo}"
        d = series.get(clave, {"g": [], "i": "", "k": None, "a": False, "v": 0})
        info = INFO.get((scan, titulo))
        if info:
            base = SCANS[scan][0]
            g, k, a, x = clasificar(info["generos"])
            d.update(g=g, k=info["tipo"] or k, a=a or info["adulto"], x=x, ver=2, v=int(AHORA),
                     d=extracto(info["sinopsis"]), i=urljoin(base, info["portada"]),
                     h=urljoin(base, info["ficha"]))
            series[clave] = d
            continue
        ficha = FICHAS.get((scan, titulo)) or d.get("h")
        portada = PORTADAS.get((scan, titulo))
        # Las portadas de Ragna caducan a las 6 horas.
        caducada = scan == "Ragna" and not portada and AHORA - d["v"] > 18000
        reintento = d.get("ver") != 2 and (d.get("ok") or AHORA - d["v"] > 21600)
        if scan != "Raven" and scan not in caidos and ficha and (reintento or caducada) and visitas < 25 and not carpeta_prueba:
            visitas += 1
            d["v"], d["h"] = int(AHORA), ficha
            d.pop("ok", None)
            try:
                imagen, crudos, adulto, tipo, sinopsis = leer_ficha(scan, descargar(urljoin(SCANS[scan][0], ficha)))
                g, k, a, x = clasificar(crudos)
                d.update(g=g, k=tipo or k or d["k"], a=a or adulto, x=x, ver=2, d=sinopsis,
                         i=urljoin(SCANS[scan][0], imagen) if imagen else "")
            except Exception as error:
                print(f"ficha {scan} {titulo}: {error}", file=sys.stderr)
            time.sleep(1)
        if portada:
            d["i"] = portada
        if ficha:
            d["h"] = urljoin(SCANS[scan][0], ficha)
        d["k"] = TIPOS.get((scan, titulo)) or d["k"]
        d["g"] = clasificar(d["g"])[0]   # aplica cambios de generos.json
        series[clave] = d
    asignar_ids(series)
    archivo.write_text(json.dumps(series, ensure_ascii=False, indent=0))
    print("series:", len(series), "fichas visitadas:", visitas)
    return series

def icono_de(s, url):
    """Dirección del icono que declara la web; si no declara ninguno, /favicon.ico."""
    for selector in ('link[rel="apple-touch-icon"]', 'link[rel~="icon"]'):
        nodo = s.select_one(selector)
        if nodo and nodo.get("href"):
            icono = urljoin(url, nodo["href"])
            if icono.startswith("https://"):
                return icono
    return urljoin(url, "/favicon.ico")

def vistas_directorio():
    """Imagen de vista previa (la que cada web publica para compartir). Solo lee la portada."""
    archivo = RAIZ / "web" / "directorio.json"
    sitios = json.loads(archivo.read_text())
    for sitio in sitios:
        if not sitio.get("leer") or ("imagen" in sitio and "icono" in sitio):
            continue
        try:
            s = BeautifulSoup(descargar(sitio["url"]), "html.parser")
            og = s.select_one('meta[property="og:image"], meta[name="twitter:image"]')
            imagen = urljoin(sitio["url"], og["content"]) if og and og.get("content") else ""
            sitio["imagen"] = imagen if imagen.startswith("https://") else ""
            sitio["icono"] = icono_de(s, sitio["url"])
        except Exception as error:
            print(f"vista {sitio['nombre']}: {error}", file=sys.stderr)
    archivo.write_text(json.dumps(sitios, ensure_ascii=False, indent=1) + "\n")

MESES = "enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre".split()

def capitulos_ragna(html, ficha):
    """Todos los capítulos de la página de una serie: (número, enlace, fecha)."""
    for a in BeautifulSoup(html, "html.parser").select('a[href*="capitulo"]'):
        t = texto(a)
        num = re.search(r"cap[ií]tulo\s+(\d+(\.\d+)?)", t, re.I)
        f = re.search(r"(\d{1,2})\s+([a-z]+),?\s+(\d{4})", normal(t + " " + texto(a.parent)))
        if not num or not f or f[2] not in MESES:
            continue
        dia = datetime(int(f[3]), MESES.index(f[2]) + 1, int(f[1]), 12, tzinfo=timezone(timedelta(hours=-6)))
        yield re.sub(r"\.0+$", "", num[1]), urljoin(ficha, a["href"]), min(dia.timestamp(), AHORA)

def hay_hueco(numeros):
    """¿Falta algún número entero entre los capítulos más nuevos?"""
    n = sorted({int(float(x)) for x in numeros}, reverse=True)[:8]
    return any(a - b > 1 for a, b in zip(n, n[1:]))

def repasar_ragna(todos, nuevas):
    """La portada solo enseña 3 capítulos por serie: se completa con la página de la serie."""
    visitas = 0
    for (scan, titulo), ficha in list(FICHAS.items()):
        if scan != "Ragna" or visitas >= 15:
            continue
        numeros = [c for s, t, c in todos if s == scan and t == titulo]
        if not numeros or not (titulo in nuevas or hay_hueco(numeros)):
            continue
        visitas += 1
        base = SCANS[scan][0]
        ficha = urljoin(base, ficha)
        try:
            for c, enlace, ts in capitulos_ragna(descargar(ficha), ficha):
                if (scan, titulo, c) not in todos and AHORA - ts < 30 * 86400 and urlparse(enlace).netloc == urlparse(base).netloc:
                    todos[(scan, titulo, c)] = {"s": scan, "t": titulo, "c": c, "u": enlace, "f": int(ts), "p": False}
        except Exception as error:
            print(f"repaso {titulo}: {error}", file=sys.stderr)
        time.sleep(1)
    print("Ragna: series repasadas:", visitas)

def main(carpeta_prueba=None):
    archivo = RAIZ / "web" / "data.json"
    viejos = json.loads(archivo.read_text()) if archivo.exists() else []
    todos = {(e["s"], e["t"], e["c"]): e for e in viejos}
    estado, nuevas = {}, set()
    ruta_iconos = RAIZ / "web" / "iconos.json"
    iconos = json.loads(ruta_iconos.read_text()) if ruta_iconos.exists() else {}
    for nombre, (url, leer) in SCANS.items():
        try:
            if carpeta_prueba:
                html = (Path(carpeta_prueba) / f"{nombre.lower()}.html").read_text(errors="replace")
            else:
                html = descargar(url)
            cuantos = 0
            pagina = BeautifulSoup(html, "html.parser")
            iconos[nombre] = icono_de(pagina, url)
            for titulo, cap, enlace, ts, pago in leer(pagina):
                num = re.search(r"\d+(\.\d+)?", cap)
                enlace = urljoin(url, enlace)
                if not titulo or not num or urlparse(enlace).netloc != urlparse(url).netloc:
                    continue
                c = re.sub(r"\.0+$", "", num[0])
                clave = (nombre, titulo, c)
                previo = todos.get(clave)
                if nombre == "Ragna" and not previo:
                    nuevas.add(titulo)
                # La fecha se fija la primera vez que se ve el capítulo.
                todos[clave] = {"s": nombre, "t": titulo, "c": c, "u": enlace,
                                "f": previo["f"] if previo else int(ts), "p": pago}
                cuantos += 1
            estado[nombre] = cuantos
        except Exception as error:
            print(f"{nombre}: {error}", file=sys.stderr)
            estado[nombre] = 0
    print(estado)
    if estado.get("Ragna") and not carpeta_prueba:
        repasar_ragna(todos, nuevas)
    if not any(estado.values()):
        sys.exit("No se pudo leer ninguna web")
    lista = sorted(todos.values(), key=lambda e: (-e["f"], e["s"], e["t"]))[:3000]
    caidos = {n for n, cuantos in estado.items() if not cuantos}
    biblioteca(carpeta_prueba, caidos)
    series = completar_series(lista, carpeta_prueba, caidos)
    lista = [e for e in lista if not series.get(f"{e['s']}|{e['t']}", {}).get("x")]
    archivo.write_text(json.dumps(lista, ensure_ascii=False, indent=0))
    if not carpeta_prueba:
        vistas_directorio()
        ruta_iconos.write_text(json.dumps(iconos, ensure_ascii=False, indent=1) + "\n")
    (RAIZ / "web" / "estado.json").write_text(json.dumps({"hora": int(AHORA), "scans": estado}))

if __name__ == "__main__":
    main(*sys.argv[1:])
