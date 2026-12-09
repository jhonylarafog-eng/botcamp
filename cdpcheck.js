// Conecta via CDP no MESMO Chrome em que o usuario fez login pelo noVNC
// (perfil persistente em /data/profile), sem copiar cookies para outro
// navegador. Abre o Flow numa aba nova e mostra onde a pagina caiu.
import { chromium } from "playwright";

const FLOW_URL = "https://labs.google/fx/tools/flow";
const log = (...a) => console.log("[CDP]", ...a);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function snapshot(page, label) {
  const data = await page.evaluate(() => {
    const clean = (s) => (s || "").replace(/\s+/g, " ").trim();
    const out = [];
    document.querySelectorAll('button, [role="button"], [role="textbox"], [contenteditable="true"]').forEach((e) => {
      const t = clean(e.innerText || "");
      const aria = clean(e.getAttribute("aria-label"));
      if (t || aria) out.push({ t: t.slice(0, 50), a: aria.slice(0, 50) });
    });
    return { url: location.href, body: clean(document.body.innerText).slice(0, 400), els: out.slice(0, 40) };
  });
  log(`=== ${label} ===`, JSON.stringify(data).slice(0, 3000));
  return data;
}

async function main() {
  let browser;
  for (let i = 0; i < 10; i++) {
    try {
      browser = await chromium.connectOverCDP("http://127.0.0.1:9222");
      break;
    } catch (e) {
      log("CDP ainda nao respondeu, tentando de novo...", e.message);
      await wait(3000);
    }
  }
  if (!browser) {
    log("nao consegui conectar no Chrome via CDP.");
    return;
  }
  const ctx = browser.contexts()[0];
  log("abas abertas:", ctx.pages().map((p) => p.url()).join(" | "));
  const page = await ctx.newPage();
  await page.goto(FLOW_URL, { waitUntil: "domcontentloaded", timeout: 60000 }).catch((e) => log("goto erro:", e.message));
  await wait(8000);
  await snapshot(page, "flow no chrome real");
  log("CONCLUIDO.");
}

main()
  .catch((e) => log("erro fatal:", e.message))
  .finally(() => setInterval(() => {}, 3600 * 1000));
