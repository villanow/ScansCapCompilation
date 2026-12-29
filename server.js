import express from "express";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { actualizar } from "./actualizar.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.join(__dirname, "web");
const ESTADO_FILE = path.join(WEB_DIR, "estado.json");
const DATA_FILE = path.join(WEB_DIR, "data.json");

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = "0.0.0.0";

let actualizando = false;

app.get("/estado.json", async (_req, res) => {
  try {
    const raw = await fs.readFile(ESTADO_FILE, "utf-8");
    res.type("application/json").send(raw);
    return;
  } catch {
    // Fallback derived from existing web/data.json when estado.json has not been generated yet.
  }

  try {
    const dataRaw = await fs.readFile(DATA_FILE, "utf-8");
    const items = JSON.parse(dataRaw);
    const scans = {};
    let hora = 0;
    for (const item of items) {
      if (item?.s) scans[item.s] = (scans[item.s] || 0) + 1;
      if (typeof item?.f === "number" && item.f > hora) hora = item.f;
    }
    res.json({ hora: hora || Math.floor(Date.now() / 1000), scans });
  } catch {
    res.status(404).json({ error: "No estado available" });
  }
});

app.post("/api/actualizar", async (_req, res) => {
  if (actualizando) {
    res.status(409).json({ error: "Actualización en curso" });
    return;
  }
  actualizando = true;
  try {
    const estado = await actualizar();
    res.json({ ok: true, estado });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(502).json({ error: message });
  } finally {
    actualizando = false;
  }
});

app.use(express.static(WEB_DIR));

app.get("/", (_req, res) => {
  res.sendFile(path.join(WEB_DIR, "index.html"));
});

app.listen(PORT, HOST, () => {
  console.log(`ScansCapCompilation listening on http://${HOST}:${PORT}`);
});
