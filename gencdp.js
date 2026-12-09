// Gera um video no Flow usando o MESMO Chrome em que o usuario fez login
// (via CDP), espera ficar pronto, baixa o arquivo para /data/videos e
// copia para a pasta publica do noVNC, para dar pra baixar pelo link.
import { chromium } from "playwright";
import fs from "fs";
import { execSync } from "child_process";

const FLOW_URL = "https://labs.google/fx/tools/flow";
const PROMPT =
  process.env.TEST_PROMPT ||
  "um gato laranja andando em um parque ensolarado, estilo cinematografico, ultra realista, 4k, textura detalhada";
const log = (...a) => console.log("[GENCDP]", ...a);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function firstVisible(cands) {
  for (const c of cands) {
    try {
      const loc = c();
      if ((await loc.count()) > 0 && (await loc.first().isVisible())) return loc.first();
    } catch {}
  }
  return null;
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

  await page.goto(FLOW_URL, { waitUntil: "domcontentloaded", timeout: 60000 }).catch((e) => log("goto:", e.message));
  await wait(6000);
  log("url home:", page.url());
  if (page.url().includes("accounts.google.com")) return log("SESSAO_CAIU: precisa logar de novo pelo noVNC.");

  const novo = await firstVisible([
    () => page.getByRole("button", { name: /novo projeto/i }),
    () => page.getByText(/novo projeto/i),
  ]);
  if (!novo) return log("nao achei 'Novo projeto'.");
  await novo.click();
  await wait(6000);
  log("url projeto:", page.url());

  const box = await firstVisible([
    () => page.locator('[role="textbox"]'),
    () => page.locator('[contenteditable="true"]'),
    () => page.locator("textarea"),
  ]);
  if (!box) return log("nao achei a caixa de prompt.");
  await box.click();
  await page.keyboard.type(PROMPT, { delay: 15 });
  await wait(1000);

  const gerar = await firstVisible([
    () => page.getByRole("button", { name: /iniciar gera|gerar|generate|criar/i }),
    () => page.locator('[aria-label*="gera" i]'),
  ]);
  if (!gerar) return log("nao achei o botao de gerar.");
  await gerar.click();
  log("GERACAO_INICIADA prompt:", PROMPT);

  let src = null;
  for (let i = 1; i <= 36 && !src; i++) {
    await wait(20000);
    const st = await page
      .evaluate(() => {
        const clean = (s) => (s || "").replace(/\s+/g, " ").trim();
        const vids = [...document.querySelectorAll("video")].map((v) => v.currentSrc || v.src || v.querySelector("source")?.src || "");
        const pct = [...document.querySelectorAll("body *")]
          .filter((e) => e.children.length === 0 && /\d+\s?%|falh|erro|n[aã]o foi poss/i.test(e.textContent || ""))
          .map((e) => clean(e.textContent).slice(0, 60))
          .slice(0, 5);
        return { vids, pct };
      })
      .catch((e) => ({ err: e.message }));
    log(`checagem ${i} (${i * 20}s):`, JSON.stringify(st));
    if (st.vids && st.vids.find((s) => s)) src = st.vids.find((s) => s);
  }
  if (!src) return log("VIDEO_NAO_APARECEU em 12 minutos.");
  log("VIDEO_SRC:", src.slice(0, 200));

  // baixa o arquivo de dentro da propria pagina (mesmos cookies do login)
  const b64 = await page.evaluate(async (u) => {
    const r = await fetch(u, { credentials: "include" });
    const buf = new Uint8Array(await r.arrayBuffer());
    let s = "";
    for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return btoa(s);
  }, src);
  const bytes = Buffer.from(b64, "base64");
  fs.mkdirSync("/data/videos", { recursive: true });
  const name = `teste-${Date.now()}.mp4`;
  fs.writeFileSync(`/data/videos/${name}`, bytes);
  fs.mkdirSync("/usr/share/novnc/videos", { recursive: true });
  fs.copyFileSync(`/data/videos/${name}`, `/usr/share/novnc/videos/${name}`);
  log("VIDEO_SALVO:", name, "bytes:", bytes.length);
  try {
    log("tipo:", execSync(`file /data/videos/${name}`).toString().trim());
  } catch {}
  log("LINK_PATH: /videos/" + name);
  await page.close().catch(() => {});
  log("CONCLUIDO.");
}

main()
  .catch((e) => log("erro fatal:", e.message))
  .finally(() => setInterval(() => {}, 3600 * 1000));
