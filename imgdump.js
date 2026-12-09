// Debug: reabre o projeto ja criado com a sessao salva, tira um screenshot
// pequeno/comprimido e imprime em base64 nos logs (em pedacos) para eu
// conseguir reconstruir e olhar a imagem, ja que nao tenho acesso visual
// direto ao container.
import { chromium } from "playwright";
import fs from "fs";

const STATE_PATH = "/data/state.json";
const PROJECT_URL = process.env.PROJECT_URL || "https://flow.google.com/project/67256939-0fbc-4232-9f02-43cc3f7a1e65";
const log = (...a) => console.log("[IMG]", ...a);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  if (!fs.existsSync(STATE_PATH)) {
    log("sem sessao salva.");
    return;
  }
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const ctx = await browser.newContext({ storageState: STATE_PATH, viewport: { width: 900, height: 600 } });
  const page = await ctx.newPage();
  await page.goto(PROJECT_URL, { waitUntil: "domcontentloaded", timeout: 60000 }).catch((e) => log("goto:", e.message));
  await wait(6000);

  const buf = await page.screenshot({ type: "jpeg", quality: 35 });
  const b64 = buf.toString("base64");
  log("tamanho_base64:", b64.length);
  const chunkSize = 1800;
  const total = Math.ceil(b64.length / chunkSize);
  for (let i = 0; i < total; i++) {
    log(`CHUNK ${i + 1}/${total}:`, b64.slice(i * chunkSize, (i + 1) * chunkSize));
  }
  log("FIM_DUMP");

  await browser.close().catch(() => {});
}

main()
  .catch((e) => log("erro fatal:", e.message))
  .finally(() => setInterval(() => {}, 3600 * 1000));
