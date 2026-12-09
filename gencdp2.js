// Igual ao gencdp.js, mas antes de gerar abre o seletor de modelo (que vem
// em "Nano Banana 2.1 x3", modelo de IMAGEM) e troca para um modelo de VIDEO.
// Registra tudo que aparece no menu para a gente aprender a tela.
import { chromium } from "playwright";
import fs from "fs";

const FLOW_URL = "https://labs.google/fx/tools/flow";
const PROMPT =
  process.env.TEST_PROMPT ||
  "um gato laranja andando em um parque ensolarado, estilo cinematografico, ultra realista, 4k, textura detalhada";
const log = (...a) => console.log("[GEN2]", ...a);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// lista o que esta visivel na tela (sem pegar texto de <script>)
async function visibleItems(page) {
  return page.evaluate(() => {
    const clean = (s) => (s || "").replace(/\s+/g, " ").trim();
    const out = [];
    const sel = 'button, [role="button"], [role="option"], [role="menuitem"], [role="menuitemradio"], [role="radio"], [role="tab"], [role="listbox"] *, li';
    document.querySelectorAll(sel).forEach((e) => {
      const r = e.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return;
      const t = clean(e.innerText);
      const a = clean(e.getAttribute("aria-label"));
      if (t || a) out.push(`${e.getAttribute("role") || e.tagName.toLowerCase()}|${t.slice(0, 50)}|${a.slice(0, 40)}`);
    });
    return [...new Set(out)];
  });
}

async function pageState(page) {
  return page.evaluate(() => {
    const clean = (s) => (s || "").replace(/\s+/g, " ").trim();
    const vids = [...document.querySelectorAll("video")].map((v) => v.currentSrc || v.src || v.querySelector("source")?.src || "");
    const imgs = [...document.querySelectorAll("main img, img")]
      .filter((i) => i.getBoundingClientRect().width > 80)
      .map((i) => (i.src || "").slice(0, 100));
    return { url: location.href, vids, imgs: imgs.slice(0, 6), body: clean(document.body.innerText).slice(0, 600) };
  });
}

async function main() {
  let browser;
  for (let i = 0; i < 10 && !browser; i++) {
    browser = await chromium.connectOverCDP("http://127.0.0.1:9222").catch(() => null);
    if (!browser) await wait(3000);
  }
  if (!browser) return log("sem CDP.");
  const ctx = browser.contexts()[0];
  const page = await ctx.newPage();
  await page.setViewportSize({ width: 1280, height: 800 }).catch(() => {});

  await page.goto(FLOW_URL, { waitUntil: "domcontentloaded", timeout: 60000 }).catch((e) => log("goto:", e.message));
  await wait(6000);
  if (page.url().includes("accounts.google.com")) return log("SESSAO_CAIU");

  await page.getByText(/novo projeto/i).first().click().catch((e) => log("novo projeto:", e.message));
  await wait(6000);
  log("url projeto:", page.url());

  // 1) abre o seletor de modelo
  const chip = page.getByText(/nano banana|veo|omni|x[1-4]\b/i).first();
  log("chip do modelo:", await chip.innerText().catch(() => "?"));
  const antes = await visibleItems(page);
  await chip.click().catch((e) => log("clique no chip:", e.message));
  await wait(2500);
  const depois = await visibleItems(page);
  const novos = depois.filter((x) => !antes.includes(x));
  log("MENU_MODELO (itens novos):", JSON.stringify(novos).slice(0, 3500));

  // 2) procura uma opcao de video
  const opcaoVideo = page.getByText(/v[ií]deo|veo|omni flash|omni/i).filter({ hasNot: page.locator("textarea") });
  const n = await opcaoVideo.count().catch(() => 0);
  let escolheu = false;
  for (let i = 0; i < n && !escolheu; i++) {
    const o = opcaoVideo.nth(i);
    if (!(await o.isVisible().catch(() => false))) continue;
    const txt = await o.innerText().catch(() => "");
    log("clicando opcao:", txt.slice(0, 60));
    await o.click().catch((e) => log("falhou:", e.message));
    await wait(2000);
    const agora = await visibleItems(page);
    log("depois de clicar:", JSON.stringify(agora.filter((x) => !depois.includes(x))).slice(0, 2000));
    const chipAgora = await page.getByText(/nano banana|veo|omni/i).first().innerText().catch(() => "");
    log("chip agora:", chipAgora);
    if (!/nano banana/i.test(chipAgora)) escolheu = true;
  }
  await page.keyboard.press("Escape").catch(() => {});
  await wait(1000);
  const chipFinal = await page.getByText(/nano banana|veo|omni/i).first().innerText().catch(() => "");
  log("MODELO_FINAL:", chipFinal);
  if (/nano banana/i.test(chipFinal) || !chipFinal) {
    return log("NAO_TROQUEI_PRA_VIDEO: parei sem gerar, para nao gastar credito com imagem.");
  }

  // 3) prompt + gerar
  const box = page.locator('[role="textbox"], [contenteditable="true"]').first();
  await box.click().catch(() => {});
  await page.keyboard.type(PROMPT, { delay: 15 });
  await wait(800);
  await page.getByRole("button", { name: /iniciar gera/i }).first().click().catch((e) => log("gerar:", e.message));
  log("GERACAO_INICIADA");

  // 4) espera o video
  let src = null;
  for (let i = 1; i <= 30 && !src; i++) {
    await wait(20000);
    const st = await pageState(page).catch((e) => ({ err: e.message }));
    log(`checagem ${i} (${i * 20}s):`, JSON.stringify(st).slice(0, 900));
    src = (st.vids || []).find((s) => s) || null;
  }
  if (!src) return log("VIDEO_NAO_APARECEU em 10 min.");
  log("VIDEO_SRC:", src.slice(0, 200));

  const b64 = await page.evaluate(async (u) => {
    const r = await fetch(u, { credentials: "include" });
    const buf = new Uint8Array(await r.arrayBuffer());
    let s = "";
    for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return btoa(s);
  }, src).catch((e) => (log("download falhou:", e.message), null));
  if (!b64) return;
  const bytes = Buffer.from(b64, "base64");
  const name = `teste-${Date.now()}.mp4`;
  fs.mkdirSync("/data/videos", { recursive: true });
  fs.writeFileSync(`/data/videos/${name}`, bytes);
  fs.mkdirSync("/usr/share/novnc/videos", { recursive: true });
  fs.copyFileSync(`/data/videos/${name}`, `/usr/share/novnc/videos/${name}`);
  log("VIDEO_SALVO:", name, "bytes:", bytes.length, "LINK_PATH: /videos/" + name);
  log("CONCLUIDO.");
}

main()
  .catch((e) => log("erro fatal:", e.message))
  .finally(() => setInterval(() => {}, 3600 * 1000));
