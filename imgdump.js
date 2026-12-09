// Debug v2: entra pela home do Flow primeiro (aquecendo a sessao), so depois
// navega para o projeto especifico, pra evitar o seletor de conta do Google
// que aparece em deep-link direto. Tira um screenshot e manda em base64.
import { chromium } from "playwright";
import fs from "fs";

const FLOW_URL = "https://labs.google/fx/tools/flow";
const STATE_PATH = "/data/state.json";
const PROJECT_URL = process.env.PROJECT_URL || "https://flow.google.com/project/67256939-0fbc-4232-9f02-43cc3f7a1e65";
const log = (...a) => console.log("[IMG]", ...a);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function dumpShot(page, label) {
  const buf = await page.screenshot({ type: "jpeg", quality: 35 });
  const b64 = buf.toString("base64");
  log(`tamanho_base64 (${label}):`, b64.length);
  const chunkSize = 1800;
  const total = Math.ceil(b64.length / chunkSize);
  for (let i = 0; i < total; i++) {
    log(`CHUNK ${label} ${i + 1}/${total}:`, b64.slice(i * chunkSize, (i + 1) * chunkSize));
  }
  log(`FIM_DUMP ${label}`);
}

async function main() {
  if (!fs.existsSync(STATE_PATH)) {
    log("sem sessao salva.");
    return;
  }
  const browser = await chromium.launch({
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-features=FedCm,FedCmIdpSigninStatus,FedCmIframeSupport,IdentityConsentDialog",
    ],
  });
  const ctx = await browser.newContext({ storageState: STATE_PATH, viewport: { width: 900, height: 600 } });
  const page = await ctx.newPage();

  log("abrindo home do flow primeiro...");
  await page.goto(FLOW_URL, { waitUntil: "domcontentloaded", timeout: 60000 }).catch((e) => log("goto home:", e.message));
  await wait(5000);
  await page.keyboard.press("Escape").catch(() => {});
  await wait(500);
  await dumpShot(page, "home");

  log("agora navegando para o projeto especifico...");
  await page.goto(PROJECT_URL, { waitUntil: "domcontentloaded", timeout: 60000 }).catch((e) => log("goto projeto:", e.message));
  await wait(6000);
  await page.keyboard.press("Escape").catch(() => {});
  await wait(500);
  await dumpShot(page, "projeto");

  await browser.close().catch(() => {});
  log("CONCLUIDO.");
}

main()
  .catch((e) => log("erro fatal:", e.message))
  .finally(() => setInterval(() => {}, 3600 * 1000));
