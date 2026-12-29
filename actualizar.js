/**
 * Lee los capítulos nuevos de cada scan y los guarda en web/data.json.
 * No copia capítulos. De las portadas solo guarda la dirección de la imagen en el scan.
 */
import * as cheerio from "cheerio";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const AGENTE =
  "ScansCapCompilation/0.1 (+https://github.com/villanow/ScansCapCompilation)";
const RAIZ = path.dirname(fileURLToPath(import.meta.url));

function texto($, nodo) {
  if (!nodo || nodo.length === 0) return "";
  return $(nodo).text().replace(/\s+/g, " ").trim();
}

function normal(t) {
  return String(t || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ");
}

function tipoDe(t) {
  return (
    { manga: "Manga", manhwa: "Manhwa", manwha: "Manhwa", manhua: "Manhua" }[
      normal(t)
    ] || null
  );
}

function fecha(t, ahora) {
  const limpio = String(t || "").trim().toLowerCase();
  const abs = limpio.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (abs) {
    const [, d, mes, a] = abs;
    const iso = `${a}-${mes.padStart(2, "0")}-${d.padStart(2, "0")}T12:00:00-06:00`;
    const ms = Date.parse(iso);
    if (!Number.isNaN(ms)) return ms / 1000;
  }
  const rel = limpio.match(
    /^(\d+|una?)\s*(seg|s\b|sem|w|mes|mo|min|m\b|h|d|a|y)/
  );
  if (!rel) return ahora;
  const n = rel[1].startsWith("un") ? 1 : Number(rel[1]);
  const seg = {
    seg: 1,
    s: 1,
    min: 60,
    m: 60,
    h: 3600,
    d: 86400,
    sem: 604800,
    w: 604800,
    mes: 2592000,
    mo: 2592000,
    a: 31536000,
    y: 31536000,
  }[rel[2]];
  return ahora - n * seg;
}

function leerOlympus($, ctx) {
  const items = [];
  $("figure.chcard").each((_, carta) => {
    const $carta = $(carta);
    const titulo = texto($, $carta.find(".chcard-title").first());
    $carta.find("a.chchip").each((__, a) => {
      const $a = $(a);
      const href = $a.attr("href");
      if (!href) return;
      ctx.fichas.set(`Olympus|${titulo}`, href.split("/capitulo/")[0]);
      const dt = $a.find("time[datetime]").first().attr("datetime");
      const parsed = dt ? Date.parse(dt) : NaN;
      const ts = Number.isNaN(parsed) ? ctx.ahora : parsed / 1000;
      items.push({
        titulo,
        cap: texto($, $a.find("b").first()),
        enlace: href,
        ts,
        pago: false,
      });
    });
  });
  return items;
}

function leerRaven($, ctx) {
  // El atributo datetime de esta web está mal, así que se usa el texto visible.
  const items = [];
  $("a.chapter_slot").each((_, a) => {
    const $a = $(a);
    const titulo = $a.attr("data-project");
    const cap = $a.attr("data-chapter");
    const href = $a.attr("href");
    const cover = $a.attr("data-cover");
    if (titulo && cover) ctx.portadas.set(`Raven|${titulo}`, cover);
    if (!titulo || !cap || !href) return;
    items.push({
      titulo,
      cap,
      enlace: href,
      ts: fecha(texto($, $a.find("time").first()), ctx.ahora),
      pago: false,
    });
  });
  return items;
}

function leerRagna($, ctx) {
  const items = [];
  $("#manga-grid .manga-card").each((_, carta) => {
    const $carta = $(carta);
    const titulo = texto($, $carta.find(".manga-card__title").first());
    const imgSrc = $carta.find("img.cover-img").first().attr("src");
    const fichaHref = $carta.find("a.cover-link").first().attr("href");
    if (imgSrc) ctx.portadas.set(`Ragna|${titulo}`, imgSrc);
    if (fichaHref) ctx.fichas.set(`Ragna|${titulo}`, fichaHref);
    $carta.find("a.chapter-row").each((__, a) => {
      const $a = $(a);
      const href = $a.attr("href");
      if (!href) return;
      items.push({
        titulo,
        cap: texto($, $a.find(".chapter-num").first()),
        enlace: href,
        ts: fecha(texto($, $a.find(".chapter-time").first()), ctx.ahora),
        pago: false,
      });
    });
  });
  return items;
}

function leerMHScans($, ctx) {
  const items = [];
  $('a[href^="/leer/"], a[href^="/auth/login?redirect=%2Fcomics"]').each(
    (_, a) => {
      const $a = $(a);
      const partes = $a.children("span");
      if (partes.length < 2) return;
      const primera = texto($, partes.eq(0));
      if (!primera.includes("Cap.")) return;

      let carta = $a;
      while (carta.length > 0 && carta.find('a[href^="/comics/"]').length === 0) {
        carta = carta.parent();
      }
      if (carta.length === 0) return;

      const links = carta.find('a[href^="/comics/"]');
      let titulo = "";
      links.each((__, el) => {
        if (!titulo) {
          const t = texto($, $(el));
          if (t) titulo = t;
        }
      });
      const fichaHref = links.first().attr("href");
      if (titulo && fichaHref) ctx.fichas.set(`MHScans|${titulo}`, fichaHref);

      let enlace = $a.attr("href") || "";
      const pago = enlace.startsWith("/auth/");
      if (pago) {
        const redirectPart = enlace.split("redirect=")[1] || "";
        enlace = decodeURIComponent(redirectPart);
      }

      const ultima = texto($, partes.eq(partes.length - 1));
      items.push({
        titulo,
        cap: primera,
        enlace,
        ts: fecha(ultima, ctx.ahora),
        pago,
      });
    }
  );
  return items;
}

const SCANS = {
  Olympus: { url: "https://olympusxyz.com/", leer: leerOlympus },
  Raven: { url: "https://raventard.xyz/", leer: leerRaven },
  Ragna: { url: "https://lector.ragnascan.xyz/index.php", leer: leerRagna },
  MHScans: { url: "https://mhscans.com/", leer: leerMHScans },
};

async function descargar(url) {
  const res = await fetch(url, {
    headers: { "User-Agent": AGENTE },
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

function leerFicha(scan, html, config) {
  const $ = cheerio.load(html);
  let portada = $('meta[property="og:image"]').first().attr("content") || "";
  let generos = [];
  let adulto = false;

  if (scan === "Olympus") {
    const raw = $("#__NUXT_DATA__").first().text();
    const datos = JSON.parse(raw);
    const ficha = datos.find(
      (v) => v && typeof v === "object" && !Array.isArray(v) && "genres" in v && "cover" in v
    );
    if (ficha) {
      for (const i of datos[ficha.genres] || []) {
        const g = datos[i];
        generos.push(g && typeof g === "object" ? datos[g.name] : g);
      }
      adulto = Boolean(datos[ficha.is_mature]);
    }
  } else if (scan === "Ragna") {
    $('a[href*="genero="]').each((_, a) => {
      const t = $(a).text().trim();
      if (t) generos.push(t);
    });
  } else {
    $('script[type="application/ld+json"]').each((_, el) => {
      try {
        const d = JSON.parse($(el).text());
        if (d && d["@type"] === "ComicSeries") {
          const g = Array.isArray(d.genre) ? d.genre : d.genre ? [d.genre] : [];
          generos = [...g];
          $('a[href^="/tag/"]').each((__, a) => {
            const txt = $(a).text().trim();
            if (config.excluir.includes(normal(txt))) generos.push(txt);
          });
          if (d.image) portada = d.image;
        }
      } catch {
        // Ignorar bloques JSON-LD inválidos
      }
    });
  }

  return { portada, generos, adulto };
}

function clasificar(crudos, config) {
  const limpios = [];
  let tipo = null;
  let adulto = false;
  let excluir = false;
  const ignorar = new Set(config.ignorar);
  const adultos = new Set(config.adultos);
  const excluidos = new Set(config.excluir);

  for (const g of crudos) {
    const n = normal(g);
    tipo = tipo || tipoDe(n);
    adulto = adulto || adultos.has(n);
    excluir = excluir || excluidos.has(n);
    if (!n || ignorar.has(n) || adultos.has(n)) continue;
    const rawCap = String(g).trim();
    const nombre =
      config.equivalencias[n] ||
      (rawCap.charAt(0).toUpperCase() + rawCap.slice(1).toLowerCase());
    if (!limpios.includes(nombre)) limpios.push(nombre);
  }
  return { limpios, tipo, adulto, excluir };
}

async function biblioteca(ctx, carpetaPrueba) {
  const fuentes = [
    ["Raven", "https://raventard.xyz/comics", "raven_lib"],
    ["Ragna", "https://lector.ragnascan.xyz/directorio.php", "ragna_lib"],
  ];
  for (const [scan, url, archivo] of fuentes) {
    try {
      const html = carpetaPrueba
        ? await fs.readFile(path.join(carpetaPrueba, `${archivo}.html`), "utf-8")
        : await descargar(url);
      const $ = cheerio.load(html);
      if (scan === "Raven") {
        $("figure").each((_, carta) => {
          const $carta = $(carta);
          const titulo = texto($, $carta.find("figcaption").first());
          const src = $carta.find("img").first().attr("src");
          if (titulo && src) {
            if (!ctx.portadas.has(`${scan}|${titulo}`)) {
              ctx.portadas.set(`${scan}|${titulo}`, src);
            }
            $carta.find("div").each((__, div) => {
              const t = tipoDe(texto($, $(div)));
              if (t) ctx.tipos.set(`${scan}|${titulo}`, t);
            });
          }
        });
      } else {
        $("a.mod-card").each((_, carta) => {
          const $carta = $(carta);
          const titulo = texto($, $carta.find(".mod-card-title").first());
          const src = $carta.find("img").first().attr("src");
          const href = $carta.attr("href");
          if (titulo && src && !ctx.portadas.has(`${scan}|${titulo}`)) {
            ctx.portadas.set(`${scan}|${titulo}`, src);
          }
          if (titulo && href && !ctx.fichas.has(`${scan}|${titulo}`)) {
            ctx.fichas.set(`${scan}|${titulo}`, href);
          }
          const t = tipoDe(texto($, $carta.find(".mod-badge").first()));
          if (titulo && t) ctx.tipos.set(`${scan}|${titulo}`, t);
        });
      }
    } catch (err) {
      console.error(`biblioteca ${scan}:`, err instanceof Error ? err.message : err);
    }
  }
}

function esperar(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function completarSeries(lista, ctx, config, carpetaPrueba) {
  const archivo = path.join(RAIZ, "web", "series.json");
  let series = {};
  try {
    series = JSON.parse(await fs.readFile(archivo, "utf-8"));
  } catch {
    series = {};
  }

  const unicos = new Set();
  let visitas = 0;

  for (const e of lista) {
    const clave = `${e.s}|${e.t}`;
    if (unicos.has(clave)) continue;
    unicos.add(clave);

    const d = series[clave] || { g: [], i: "", k: null, a: false, v: 0 };
    const ficha = ctx.fichas.get(clave) || d.h;
    const portada = ctx.portadas.get(clave);
    // Las portadas de Ragna caducan a las 6 horas.
    const caducada = e.s === "Ragna" && !portada && ctx.ahora - d.v > 18000;
    const reintento = !d.ok && ctx.ahora - d.v > 21600;

    if (
      e.s !== "Raven" &&
      ficha &&
      (reintento || caducada) &&
      visitas < 150 &&
      !carpetaPrueba
    ) {
      visitas += 1;
      d.v = Math.floor(ctx.ahora);
      d.h = ficha;
      try {
        const fichaUrl = new URL(ficha, SCANS[e.s].url).href;
        const { portada: img, generos, adulto } = leerFicha(
          e.s,
          await descargar(fichaUrl),
          config
        );
        const { limpios, tipo, adulto: adultoGen, excluir } = clasificar(
          generos,
          config
        );
        d.g = limpios;
        d.k = tipo || d.k;
        d.a = Boolean(adultoGen || adulto);
        d.x = excluir;
        d.ok = true;
        d.i = img ? new URL(img, SCANS[e.s].url).href : "";
      } catch (err) {
        console.error(`ficha ${e.s} ${e.t}:`, err instanceof Error ? err.message : err);
      }
      await esperar(500);
    }

    if (portada) d.i = portada;
    d.k = ctx.tipos.get(clave) || d.k;
    d.g = clasificar(d.g || [], config).limpios;
    series[clave] = d;
  }

  await fs.writeFile(archivo, JSON.stringify(series, null, 0), "utf-8");
  console.log("series:", Object.keys(series).length, "fichas visitadas:", visitas);
  return series;
}

export async function actualizar(carpetaPrueba = null) {
  const ahora = Date.now() / 1000;
  const config = JSON.parse(
    await fs.readFile(path.join(RAIZ, "generos.json"), "utf-8")
  );
  const ctx = {
    ahora,
    fichas: new Map(),
    portadas: new Map(),
    tipos: new Map(),
  };

  const archivo = path.join(RAIZ, "web", "data.json");
  let viejos = [];
  try {
    viejos = JSON.parse(await fs.readFile(archivo, "utf-8"));
  } catch {
    viejos = [];
  }

  const todos = new Map();
  for (const e of viejos) {
    todos.set(`${e.s}|${e.t}|${e.c}`, e);
  }

  const estado = {};
  for (const [nombre, { url, leer }] of Object.entries(SCANS)) {
    try {
      const html = carpetaPrueba
        ? await fs.readFile(
            path.join(carpetaPrueba, `${nombre.toLowerCase()}.html`),
            "utf-8"
          )
        : await descargar(url);
      let cuantos = 0;
      const baseHost = new URL(url).host;
      for (const item of leer(cheerio.load(html), ctx)) {
        const num = String(item.cap).match(/\d+(\.\d+)?/);
        let enlace;
        try {
          enlace = new URL(item.enlace, url);
        } catch {
          continue;
        }
        if (!item.titulo || !num || enlace.host !== baseHost) continue;
        const c = num[0].replace(/\.0+$/, "");
        const clave = `${nombre}|${item.titulo}|${c}`;
        const previo = todos.get(clave);
        todos.set(clave, {
          s: nombre,
          t: item.titulo,
          c,
          u: enlace.href,
          f: previo ? previo.f : Math.floor(item.ts),
          p: item.pago,
        });
        cuantos += 1;
      }
      estado[nombre] = cuantos;
    } catch (err) {
      console.error(`${nombre}:`, err instanceof Error ? err.message : err);
      estado[nombre] = 0;
    }
  }

  console.log(estado);
  if (!Object.values(estado).some(Boolean)) {
    throw new Error("No se pudo leer ninguna web");
  }

  let lista = [...todos.values()]
    .sort((a, b) => {
      if (b.f !== a.f) return b.f - a.f;
      if (a.s !== b.s) return a.s.localeCompare(b.s);
      return a.t.localeCompare(b.t);
    })
    .slice(0, 3000);

  await biblioteca(ctx, carpetaPrueba);
  const series = await completarSeries(lista, ctx, config, carpetaPrueba);
  lista = lista.filter((e) => !series[`${e.s}|${e.t}`]?.x);

  await fs.writeFile(archivo, JSON.stringify(lista, null, 0), "utf-8");
  const resumen = { hora: Math.floor(ahora), scans: estado };
  await fs.writeFile(
    path.join(RAIZ, "web", "estado.json"),
    JSON.stringify(resumen),
    "utf-8"
  );
  return resumen;
}

const isMain =
  process.argv[1] &&
  path.resolve(fileURLToPath(import.meta.url)) === path.resolve(process.argv[1]);

if (isMain) {
  actualizar(process.argv[2] || null).catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
