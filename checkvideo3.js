// A sessao caiu em "Signed out" no account chooser do Google. Isso NAO e
// digitar senha nem codigo: e so clicar na propria conta ja listada (que
// usa os cookies salvos) pra ver se o Google reconfirma sozinho e deixa
// passar pro Flow, ou se exige senha/2FA (nesse caso, paro e aviso o
// usuario que precisa logar de novo manualmente via noVNC).
import { chromium } from "playwright";
import fs from "fs";

const FLOW_URL = "https://labs.google/fx/tools/flow";
const STATE_PATH = "/data/state.json";
const log = (...a) => console.log("[CHK3]", ...a);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function snapshot(page, label) {
  const data = await page.evaluate(() => {
    const clean = (s) => (s || "").replace(/\s+/g, " ").trim();
    const out = [];
    document.querySelectorAll('button, a[role="button"], [role="button"], [role="textbox"], [contenteditable="true"]').forEach((e) => {
      const t = clean(e.innerText || "");
      if (t) out.push({ tag: e.tagName.toLowerCase(), text: t.slice(0, 60) });
    });
    out.push({ tag: "PAGE_URL", url: location.href });
    out.push({ tag: "BODY_SAMPLE", text: clean(document.body.innerText).slice(0, 500) });
    return out;
  });
  log(`=== ${label} ===`, JSON.stringify(data).slice(0, 2500));
  return data;
}

async function main() {
  if (!fs.existsSync(STATE_PATH)) {
    log("sem sessao salva.");
    return;
  }
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const ctx = await browser.newContext({ storageState: STATE_PATH, viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();

  await page.goto(FLOW_URL, { waitUntil: "domcontentloaded", timeout: 60000 }).catch((e) => log("goto erro:", e.message));
  await wait(4000);
  const before = await snapshot(page, "antes do clique");

  const url = page.url();
  if (url.includes("accounts.google.com")) {
    log("caiu no account chooser, tentando clicar na conta salva...");
    const clicked = await page
      .getByText(/rosemarfernandesdelara2|rosemar fernandes/i)
      .first()
      .click({ timeout: 8000 })
      .then(() => true)
      .catch((e) => {
        log("falha ao clicar na conta:", e.message);
        return false;
      });
    log("clique na conta:", clicked);
    await wait(6000);
    await snapshot(page, "depois do clique");
  } else {
    log("nao caiu no account chooser desta vez, url atual:", url);
  }

  await browser.close().catch(() => {});
  log("CONCLUIDO.");
}

main()
  .catch((e) => log("erro fatal:", e.message))
  .finally(() => setInterval(() => {}, 3600 * 1000));
