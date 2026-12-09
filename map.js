// Fase 3: login manual (persistido em volume), depois mapeia a interface do Flow
// (sem tentar gerar ainda) para eu entender os botoes/campos reais antes de automatizar.
import { chromium } from "playwright";
import fs from "fs";

const CDP_URL = "http://127.0.0.1:9222";
const FLOW_URL = "https://labs.google/fx/tools/flow";
const STATE_PATH = "/data/state.json";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log("[MAP]", ...a);

async function inventory(page, label) {
  try {
    const url = page.url();
    const title = await page.title();
    log(`=== ${label} ===`);
    log("url:", url.slice(0, 160));
    log("titulo:", title);
    const data = await page.evaluate(() => {
      const clean = (s) => (s || "").replace(/\s+/g, " ").trim();
      const els = Array.from(
        document.querySelectorAll(
          'button, a[role="button"], [role="button"], [role="textbox"], textarea, input, [contenteditable="true"], [role="combobox"], [role="tab"]'
        )
      );
      return els.slice(0, 80).map((e) => ({
        tag: e.tagName.toLowerCase(),
        role: e.getAttribute("role") || "",
        aria: clean(e.getAttribute("aria-label")),
        placeholder: clean(e.getAttribute("placeholder")),
        text: clean(e.innerText).slice(0, 60),
        testid: e.getAttribute("data-testid") || "",
      })).filter((e) => e.aria || e.placeholder || e.text || e.testid);
    });
    log("elementos:", JSON.stringify(data));
  } catch (e) {
    log(`inventario falhou (${label}):`, e.message);
  }
}

async function loggedInCookiePresent(context) {
  const cookies = await context.cookies(["https://google.com", "https://accounts.google.com"]).catch(() => []);
  return cookies.some((c) => ["SID", "__Secure-1PSID", "__Secure-3PSID"].includes(c.name));
}

async function main() {
  fs.mkdirSync("/data", { recursive: true });

  if (fs.existsSync(STATE_PATH)) {
    log("sessao salva ja existe em /data; pulando login manual e testando reaproveitamento direto.");
    const headless = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
    const ctx = await headless.newContext({ storageState: STATE_PATH });
    const page = await ctx.newPage();
    await page.goto(FLOW_URL, { waitUntil: "domcontentloaded", timeout: 60000 }).catch((e) => log("goto:", e.message));
    await wait(6000);
    const stillLoggedIn = !page.url().includes("accounts.google.com");
    log("sessao salva ainda funciona:", stillLoggedIn);
    await inventory(page, "pagina inicial do Flow (sessao reaproveitada)");
    await headless.close().catch(() => {});
    log("MAPEAMENTO CONCLUIDO (sessao reaproveitada).");
    return;
  }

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
  log("LOGIN DETECTADO. salvando sessao em", STATE_PATH);
  await context.storageState({ path: STATE_PATH });

  const page = await context.newPage();
  await page.goto(FLOW_URL, { waitUntil: "domcontentloaded", timeout: 60000 }).catch((e) => log("goto flow (tela visivel):", e.message));
  await wait(7000);
  await inventory(page, "Flow na tela visivel, logo apos login");
  await page.close().catch(() => {});

  log("testando reaproveitar a sessao num navegador separado, sem tela...");
  const headless = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const ctx2 = await headless.newContext({ storageState: STATE_PATH });
  const page2 = await ctx2.newPage();
  await page2.goto(FLOW_URL, { waitUntil: "domcontentloaded", timeout: 60000 }).catch((e) => log("goto flow (headless):", e.message));
  await wait(7000);
  await inventory(page2, "Flow num navegador novo e separado, sem tela");
  await headless.close().catch(() => {});

  log("MAPEAMENTO CONCLUIDO.");
}

main()
  .catch((e) => log("erro fatal:", e.message))
  .finally(() => setInterval(() => {}, 3600 * 1000));
