// Teste de viabilidade: entra no Google Flow com e-mail e senha e registra o que acontece.
// Credenciais vêm só de variáveis de ambiente. A senha nunca é impressa.
import { chromium } from "playwright";

const EMAIL = process.env.FLOW_EMAIL || "";
const PASSWORDS = (process.env.FLOW_PASSWORDS || "").split("||").filter(Boolean);
const FLOW_URL = "https://labs.google/fx/tools/flow";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log("[TESTE]", ...a);

async function snapshot(page, label) {
  try {
    const url = page.url();
    const title = await page.title();
    const text = await page.evaluate(() => (document.body?.innerText || "").replace(/\s+/g, " ").slice(0, 700));
    const buttons = await page.evaluate(() =>
      Array.from(document.querySelectorAll("button, a[role=button], [role=button]"))
        .map((b) => (b.innerText || b.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim())
        .filter(Boolean)
        .slice(0, 25)
    );
    log(`--- ${label} ---`);
    log("url:", url);
    log("titulo:", title);
    log("texto:", text);
    log("botoes:", JSON.stringify(buttons));
    const inputs = await page.evaluate(() =>
      Array.from(document.querySelectorAll("input")).map((i) => `${i.type}|${i.name}|${i.id}|${i.autocomplete}`)
    );
    log("inputs:", JSON.stringify(inputs));
  } catch (e) {
    log(`snapshot falhou (${label}):`, e.message);
  }
}

async function main() {
  log("iniciando; email definido:", Boolean(EMAIL), "| senhas candidatas:", PASSWORDS.length);
  const browser = await chromium.launch({
    headless: true,
    args: ["--no-sandbox", "--disable-blink-features=AutomationControlled"],
  });
  const context = await browser.newContext({
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
    viewport: { width: 1366, height: 800 },
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  });
  const page = await context.newPage();

  // 1) Abre a tela de login do Google, voltando para o Flow depois.
  await page.goto("https://accounts.google.com/", { waitUntil: "domcontentloaded", timeout: 60000 });
  await wait(2500);
  await snapshot(page, "1 tela de login");

  // 2) E-mail
  try {
    const emailBox = page
      .locator('input[type="email"], #identifierId, input[name="identifier"], input[autocomplete="username"]')
      .first();
    await emailBox.waitFor({ state: "visible", timeout: 30000 });
    await emailBox.fill(EMAIL);
    await page.getByRole("button", { name: /avan|next/i }).first().click({ timeout: 15000 });
  } catch (e) {
    log("falha ao preencher e-mail:", e.message);
  }
  await wait(4000);
  await snapshot(page, "2 depois do e-mail");

  // 3) Senha (tenta cada candidata, no máximo uma vez cada)
  let loggedIn = false;
  for (let i = 0; i < PASSWORDS.length; i++) {
    try {
      await page.waitForSelector('input[type="password"], input[name="Passwd"]', { state: "visible", timeout: 20000 });
    } catch {
      log("campo de senha nao apareceu (provavel desafio/captcha/verificacao antes da senha)");
      break;
    }
    await page.locator('input[type="password"], input[name="Passwd"]').first().fill(PASSWORDS[i]);
    await page.getByRole("button", { name: /avan|next/i }).first().click();
    await wait(5000);
    await snapshot(page, `3 depois da senha candidata ${i + 1}`);
    const url = page.url();
    const stillOnLogin = url.includes("accounts.google.com");
    const wrongPwd = await page
      .evaluate(() => /senha incorreta|wrong password|incorrect/i.test(document.body?.innerText || ""))
      .catch(() => false);
    if (!stillOnLogin) {
      loggedIn = true;
      log("login parece ter passado com a candidata", i + 1);
      break;
    }
    if (!wrongPwd) {
      log("ainda na pagina do Google sem erro de senha: provavel verificacao extra");
      break;
    }
    log("senha candidata", i + 1, "recusada");
  }

  // 4) Flow
  if (loggedIn) {
    await page.goto(FLOW_URL, { waitUntil: "domcontentloaded", timeout: 60000 }).catch((e) => log("goto flow:", e.message));
    await wait(8000);
    await snapshot(page, "4 flow depois do login");
  } else {
    log("login nao concluido; nao segui para o Flow");
  }

  log("FIM DA ETAPA 1. Processo fica vivo para evitar reinicios.");
  await browser.close().catch(() => {});
  while (true) await wait(3600 * 1000);
}

main().catch((e) => {
  console.log("[TESTE] erro fatal:", e.message);
  setInterval(() => {}, 3600 * 1000);
});
