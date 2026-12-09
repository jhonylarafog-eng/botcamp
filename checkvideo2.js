// Verifica se o video terminou: inventario completo (igual ao generate.js,
// que ja provou funcionar) + busca especifica por video/imagem/thumbnail/
// botao de download, sem exigir tamanho minimo de imagem (Flow pode usar
// imagens pequenas ou background-image via CSS).
import { chromium } from "playwright";
import fs from "fs";

const FLOW_URL = "https://labs.google/fx/tools/flow";
const STATE_PATH = "/data/state.json";
const PROJECT_URL = process.env.PROJECT_URL || "https://flow.google.com/project/67256939-0fbc-4232-9f02-43cc3f7a1e65";
const log = (...a) => console.log("[CHK2]", ...a);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function inventory(page, label) {
  try {
    const data = await page.evaluate(() => {
      const clean = (s) => (s || "").replace(/\s+/g, " ").trim();
      const out = [];
      // elementos interativos (igual ao generate.js que funcionou)
      document.querySelectorAll('button, a[role="button"], [role="button"], [role="textbox"], textarea, input, [contenteditable="true"], [role="combobox"], [role="tab"]').forEach((e) => {
        const t = clean(e.innerText || e.value || "");
        const aria = clean(e.getAttribute("aria-label"));
        if (t || aria) out.push({ tag: e.tagName.toLowerCase(), text: t.slice(0, 60), aria: aria.slice(0, 60) });
      });
      // qualquer video
      document.querySelectorAll("video").forEach((e) => out.push({ tag: "video", src: (e.currentSrc || e.src || "").slice(0, 150) }));
      // qualquer imagem, sem filtro de tamanho
      document.querySelectorAll("img").forEach((e) => out.push({ tag: "img", src: (e.src || e.getAttribute("srcset") || "").slice(0, 150), w: e.naturalWidth, h: e.naturalHeight }));
      // elementos com background-image via CSS (thumbnails costumam usar isso)
      document.querySelectorAll("div, span").forEach((e) => {
        const bg = getComputedStyle(e).backgroundImage;
        if (bg && bg !== "none" && bg.includes("http")) {
          out.push({ tag: "bg-image", style: bg.slice(0, 150) });
        }
      });
      // body text completo resumido (primeiros 1500 chars) pra ver se a pagina tem conteudo real
      out.push({ tag: "BODY_TEXT_SAMPLE", text: clean(document.body.innerText).slice(0, 1500) });
      out.push({ tag: "PAGE_URL", url: location.href });
      return out;
    });
    log(`=== ${label} === total elementos: ${data.length}`);
    log(JSON.stringify(data).slice(0, 4000));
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

  await page.goto(FLOW_URL, { waitUntil: "domcontentloaded", timeout: 60000 }).catch((e) => log("goto home erro:", e.message));
  await wait(4000);
  await inventory(page, "home");

  await page.goto(PROJECT_URL, { waitUntil: "domcontentloaded", timeout: 60000 }).catch((e) => log("goto projeto erro:", e.message));
  await wait(6000);
  await inventory(page, "projeto");

  await browser.close().catch(() => {});
  log("CONCLUIDO.");
}

main()
  .catch((e) => log("erro fatal:", e.message))
  .finally(() => setInterval(() => {}, 3600 * 1000));
