// Verifica se o video gerado realmente terminou: reabre o projeto, procura
// o item na biblioteca, clica nele pra abrir/expandir e inspeciona o DOM
// (nao so screenshot) atras de <video>, <img> de thumbnail, texto de duracao,
// botao de download etc.
import { chromium } from "playwright";
import fs from "fs";

const FLOW_URL = "https://labs.google/fx/tools/flow";
const STATE_PATH = "/data/state.json";
const PROJECT_URL = process.env.PROJECT_URL || "https://flow.google.com/project/67256939-0fbc-4232-9f02-43cc3f7a1e65";
const log = (...a) => console.log("[CHK]", ...a);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function fullInventory(page, label) {
  try {
    log(`=== ${label} ===`);
    const data = await page.evaluate(() => {
      const clean = (s) => (s || "").replace(/\s+/g, " ").trim();
      const out = [];
      document.querySelectorAll("video").forEach((e) => out.push({ tag: "video", src: e.currentSrc || e.src || "", readyState: e.readyState }));
      document.querySelectorAll("img").forEach((e) => {
        if (e.offsetWidth > 40 && e.offsetHeight > 40) {
          out.push({ tag: "img", src: (e.src || "").slice(0, 120), alt: clean(e.alt) });
        }
      });
      document.querySelectorAll('[aria-label*="Baixar" i], [aria-label*="Download" i], [aria-label*="download" i]').forEach((e) => {
        out.push({ tag: "download-btn", aria: clean(e.getAttribute("aria-label")) });
      });
      // qualquer texto que pareça percentual ou status de progresso
      const all = document.querySelectorAll("body *");
      for (const e of all) {
        if (e.children.length === 0) {
          const t = clean(e.innerText || e.textContent);
          if (/%|gerando|processando|falhou|erro|concluíd|conclu[ií]do|pronto/i.test(t) && t.length < 80) {
            out.push({ tag: "status-text", text: t });
          }
        }
      }
      return out;
    });
    log("achados:", JSON.stringify(data).slice(0, 3000));
    return data;
  } catch (e) {
    log("inventario falhou:", e.message);
    return [];
  }
}

async function main() {
  if (!fs.existsSync(STATE_PATH)) {
    log("sem sessao salva.");
    return;
  }
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const ctx = await browser.newContext({ storageState: STATE_PATH, viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();

  await page.goto(FLOW_URL, { waitUntil: "domcontentloaded", timeout: 60000 }).catch((e) => log("goto home:", e.message));
  await wait(4000);
  await page.goto(PROJECT_URL, { waitUntil: "domcontentloaded", timeout: 60000 }).catch((e) => log("goto projeto:", e.message));
  await wait(5000);

  await fullInventory(page, "estado inicial do projeto");

  // tenta clicar no primeiro item visivel da biblioteca (geralmente uma thumbnail)
  log("procurando item da biblioteca para abrir...");
  const itemCandidates = [
    () => page.locator('[class*="library"] img').first(),
    () => page.locator('[class*="item"] img').first(),
    () => page.locator("img").first(),
  ];
  for (const cand of itemCandidates) {
    try {
      const loc = cand();
      if ((await loc.count()) > 0 && (await loc.isVisible().catch(() => false))) {
        await loc.click({ timeout: 5000 }).catch((e) => log("clique no item falhou:", e.message));
        log("cliquei num item de midia.");
        break;
      }
    } catch (e) {
      log("tentativa de achar item falhou:", e.message);
    }
  }

  await wait(4000);
  await fullInventory(page, "apos tentar abrir o item");

  await browser.close().catch(() => {});
  log("CONCLUIDO.");
}

main()
  .catch((e) => log("erro fatal:", e.message))
  .finally(() => setInterval(() => {}, 3600 * 1000));
