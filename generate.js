// Fase 4: usando a sessao ja salva (headless, sem tela), entra no Flow,
// cria um projeto novo e tenta gerar um video de teste, mapeando cada
// tela no caminho para eu descobrir os seletores reais.
import { chromium } from "playwright";
import fs from "fs";

const FLOW_URL = "https://labs.google/fx/tools/flow";
const STATE_PATH = "/data/state.json";
const TEST_PROMPT = "um gato laranja andando em um parque ensolarado, estilo cinematografico";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log("[GEN]", ...a);

async function inventory(page, label) {
  try {
    const url = page.url();
    const title = await page.title().catch(() => "");
    log(`=== ${label} ===`);
    log("url:", url.slice(0, 200));
    log("titulo:", title);
    const data = await page.evaluate(() => {
      const clean = (s) => (s || "").replace(/\s+/g, " ").trim();
      const els = Array.from(
        document.querySelectorAll(
          'button, a[role="button"], [role="button"], [role="textbox"], textarea, input, [contenteditable="true"], [role="combobox"], [role="tab"], [role="slider"], video, [role="progressbar"]'
        )
      );
      return els.slice(0, 120).map((e) => ({
        tag: e.tagName.toLowerCase(),
        role: e.getAttribute("role") || "",
        aria: clean(e.getAttribute("aria-label")),
        placeholder: clean(e.getAttribute("placeholder")),
        text: clean(e.innerText).slice(0, 60),
        testid: e.getAttribute("data-testid") || "",
        visible: !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length),
      })).filter((e) => (e.aria || e.placeholder || e.text || e.testid) && e.visible);
    });
    log("elementos:", JSON.stringify(data));
    return data;
  } catch (e) {
    log(`inventario falhou (${label}):`, e.message);
    return [];
  }
}

async function screenshot(page, name) {
  try {
    await page.screenshot({ path: `/data/${name}.png` }).catch(() => {});
    log("screenshot salvo:", `/data/${name}.png`);
  } catch {}
}

async function main() {
  if (!fs.existsSync(STATE_PATH)) {
    log("nao existe sessao salva em /data/state.json. rode map.js primeiro.");
    return;
  }

  log("abrindo navegador headless com a sessao salva...");
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const ctx = await browser.newContext({ storageState: STATE_PATH, viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();

  await page.goto(FLOW_URL, { waitUntil: "domcontentloaded", timeout: 60000 }).catch((e) => log("goto flow:", e.message));
  await wait(5000);
  await inventory(page, "pagina inicial do Flow");
  await screenshot(page, "1-home");

  // tenta clicar em "Novo projeto"
  log("procurando botao de novo projeto...");
  let clicked = false;
  const novoProjetoCandidates = [
    () => page.getByRole("button", { name: /novo projeto/i }),
    () => page.getByText(/novo projeto/i),
    () => page.locator('button:has-text("Novo projeto")'),
  ];
  for (const cand of novoProjetoCandidates) {
    try {
      const loc = cand().first();
      if (await loc.count() > 0) {
        await loc.click({ timeout: 8000 });
        clicked = true;
        log("cliquei em novo projeto.");
        break;
      }
    } catch (e) {
      log("tentativa de clique falhou:", e.message);
    }
  }
  if (!clicked) {
    log("nao consegui achar/clicar no botao novo projeto. abortando esta etapa.");
    await browser.close().catch(() => {});
    return;
  }

  await wait(6000);
  await inventory(page, "apos clicar em novo projeto");
  await screenshot(page, "2-apos-novo-projeto");

  // tenta achar o campo de prompt (textarea / contenteditable / input de texto)
  log("procurando campo de prompt...");
  let promptBox = null;
  const promptCandidates = [
    () => page.locator('textarea'),
    () => page.locator('[contenteditable="true"]'),
    () => page.getByRole("textbox"),
    () => page.locator('input[type="text"]'),
  ];
  for (const cand of promptCandidates) {
    try {
      const loc = cand().first();
      if (await loc.count() > 0 && await loc.isVisible().catch(() => false)) {
        promptBox = loc;
        log("campo de prompt encontrado com seletor:", cand.toString().slice(0, 60));
        break;
      }
    } catch (e) {
      log("tentativa de achar prompt falhou:", e.message);
    }
  }

  if (!promptBox) {
    log("nao encontrei campo de prompt visivel. parando aqui para eu analisar o inventario.");
    await browser.close().catch(() => {});
    return;
  }

  try {
    await promptBox.click({ timeout: 8000 });
    await promptBox.fill(TEST_PROMPT, { timeout: 8000 });
    log("prompt de teste digitado:", TEST_PROMPT);
  } catch (e) {
    log("falhou ao digitar prompt:", e.message);
    await browser.close().catch(() => {});
    return;
  }

  await wait(2000);
  await inventory(page, "apos digitar o prompt");
  await screenshot(page, "3-prompt-digitado");

  // tenta achar botao de gerar/enviar
  log("procurando botao de gerar...");
  let generated = false;
  const generateCandidates = [
    () => page.getByRole("button", { name: /gerar|generate|criar|enviar|send/i }),
    () => page.locator('button[aria-label*="gerar" i]'),
    () => page.locator('button[aria-label*="generate" i]'),
    () => page.locator('button[aria-label*="send" i]'),
    () => page.locator('button[aria-label*="enviar" i]'),
  ];
  for (const cand of generateCandidates) {
    try {
      const loc = cand().first();
      if (await loc.count() > 0 && await loc.isVisible().catch(() => false)) {
        await loc.click({ timeout: 8000 });
        generated = true;
        log("cliquei no botao de gerar.");
        break;
      }
    } catch (e) {
      log("tentativa de clicar em gerar falhou:", e.message);
    }
  }

  if (!generated) {
    log("nao encontrei/cliquei no botao de gerar. parando aqui para eu analisar o inventario.");
    await browser.close().catch(() => {});
    return;
  }

  // poll por ate 5 minutos esperando o video aparecer
  log("aguardando geracao (ate 5 minutos), checando a cada 20s...");
  let videoFound = false;
  for (let i = 0; i < 15; i++) {
    await wait(20000);
    const data = await inventory(page, `checagem ${i + 1} apos gerar`);
    const hasVideo = data.some((e) => e.tag === "video");
    log(`checagem ${i + 1}: video encontrado =`, hasVideo);
    if (hasVideo) {
      videoFound = true;
      await screenshot(page, "4-video-pronto");
      break;
    }
  }

  if (!videoFound) {
    log("nao detectei elemento de video apos 5 minutos de espera. pode ainda estar processando, ou o seletor de deteccao esta errado.");
    await screenshot(page, "5-timeout");
  } else {
    log("VIDEO DETECTADO NA TELA. geracao parece ter funcionado.");
  }

  await browser.close().catch(() => {});
  log("TESTE DE GERACAO CONCLUIDO.");
}

main()
  .catch((e) => log("erro fatal:", e.message))
  .finally(() => setInterval(() => {}, 3600 * 1000));
