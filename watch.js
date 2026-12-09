// Fase 2 do teste: o cliente loga manualmente numa tela de navegador remoto (noVNC).
// Este script apenas observa a sessao via CDP, detecta quando o login terminou,
// salva o estado da sessao e testa se um navegador separado (sem tela) consegue
// reaproveitar essa sessao sozinho.
import { chromium } from "playwright";
import fs from "fs";

const CDP_URL = "http://127.0.0.1:9222";
const FLOW_URL = "https://labs.google/fx/tools/flow";
const STATE_PATH = "/tmp/state.json";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log("[WATCH]", ...a);

async function snapshot(page, label) {
  try {
    const url = page.url();
    const title = await page.title();
    const text = await page.evaluate(() => (document.body?.innerText || "").replace(/\s+/g, " ").slice(0, 500));
    log(`--- ${label} ---`);
    log("url:", url.slice(0, 160));
    log("titulo:", title);
    log("texto:", text);
  } catch (e) {
    log(`snapshot falhou (${label}):`, e.message);
  }
}

async function loggedInCookiePresent(context) {
  const cookies = await context.cookies(["https://google.com", "https://accounts.google.com"]).catch(() => []);
  return cookies.some((c) => ["SID", "__Secure-1PSID", "__Secure-3PSID"].includes(c.name));
}

async function main() {
  log("aguardando login manual na tela remota (ate 15 minutos)...");
  let browser;
  for (let i = 0; i < 90; i++) {
    try {
      browser = await chromium.connectOverCDP(CDP_URL);
      break;
    } catch {
      await wait(2000);
    }
  }
  if (!browser) {
    log("nao consegui conectar ao navegador remoto via CDP. abortando.");
    return;
  }

  let loggedIn = false;
  let context;
  for (let i = 0; i < 450; i++) {
    context = browser.contexts()[0];
    if (context && (await loggedInCookiePresent(context))) {
      loggedIn = true;
      break;
    }
    await wait(2000);
  }

  if (!loggedIn) {
    log("tempo esgotado esperando login manual.");
    return;
  }
  log("LOGIN DETECTADO. salvando sessao...");
  await context.storageState({ path: STATE_PATH });
  log("sessao salva em", STATE_PATH);

  const page = await context.newPage();
  await page.goto(FLOW_URL, { waitUntil: "domcontentloaded", timeout: 60000 }).catch((e) => log("goto flow (tela visivel):", e.message));
  await wait(6000);
  await snapshot(page, "Flow na tela visivel, logo apos login");
  await page.close().catch(() => {});

  log("agora testando reaproveitar a sessao num navegador separado, sem tela...");
  const headless = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const ctx2 = await headless.newContext({ storageState: STATE_PATH });
  const page2 = await ctx2.newPage();
  await page2.goto(FLOW_URL, { waitUntil: "domcontentloaded", timeout: 60000 }).catch((e) => log("goto flow (headless):", e.message));
  await wait(6000);
  await snapshot(page2, "Flow num navegador novo e separado, reaproveitando a sessao salva");
  await headless.close().catch(() => {});

  log("TESTE CONCLUIDO.");
}

main()
  .catch((e) => log("erro fatal:", e.message))
  .finally(() => {
    setInterval(() => {}, 3600 * 1000);
  });
