// Sophia no WhatsApp: só conversa privada. Grupos são ignorados (o bot de campeonato foi descontinuado).
//
// Variáveis de ambiente:
//   BOT_NUMBER      número do WhatsApp da Sophia, só dígitos com DDI. Ex.: 5545999998888
//   ADMIN_KEY       senha da página de pareamento (abra  https://SEU-SITE/?key=SENHA )
//   DATA_DIR        pasta onde ficam login e conversas (use um volume!). Padrão: ./dados
//   PORT            porta da página web (a Railway define sozinha)
//   VENDAS_ATIVO        "nao" desliga a Sophia (padrão: ligada)
//   GEMINI_API_KEY ou ANTHROPIC_API_KEY   a IA que escreve as respostas
//   (as outras opções estão no começo de src/vendas/vendas.js)
//
// No celular do número da Sophia: escreva /bloquear numa conversa pra ela nunca mais responder ali,
// qualquer outra mensagem sua pausa a Sophia naquela conversa e /ia liga de novo.

const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const pino = require('pino');
require('./patch_baileys'); // antes do Baileys: conserta a fila de mensagens que travava
const baileys = require('@whiskeysockets/baileys');

const makeWASocket = baileys.default || baileys.makeWASocket;
const { useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion, fetchLatestWaWebVersion, Browsers, downloadMediaMessage, makeCacheableSignalKeyStore } = baileys;

const { criarVendas } = require('./vendas/vendas');
const { deveProcessar, jaVista } = require('./entrada');

const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), 'dados');
const PORT = parseInt(process.env.PORT || '3000', 10);
const BOT_NUMBER = (process.env.BOT_NUMBER || '').replace(/\D/g, '');
let ADMIN_KEY = process.env.ADMIN_KEY;
if (!ADMIN_KEY) {
  ADMIN_KEY = crypto.randomBytes(6).toString('hex');
  console.log(`ADMIN_KEY não definida. Usando uma temporária: ${ADMIN_KEY}`);
}
if (!process.env.VENDAS_PERSONA) process.env.VENDAS_PERSONA = 'sophia';
if (!process.env.VENDAS_ATIVO) process.env.VENDAS_ATIVO = 'sim';

fs.mkdirSync(DATA_DIR, { recursive: true });
const logger = pino({ level: process.env.LOG_LEVEL || 'warn' });
const mensagensVistas = new Set();

// a libsignal despeja objetos de sessão (com chaves) nos logs; aqui ficam só linhas curtas
{
  const info = console.info.bind(console);
  const erro = console.error.bind(console);
  console.info = (...a) => {
    if (typeof a[0] === 'string' && /^(Closing session|Opening session|Removing old closed session|Migrating session)/.test(a[0])) return;
    info(...a);
  };
  console.error = (...a) => {
    if (typeof a[0] === 'string' && /^(Session error|Decrypted message with closed session|Failed to decrypt)/.test(a[0])) return erro(String(a[0]).slice(0, 160));
    erro(...a);
  };
}

const reenvios = new Map();
const msgRetryCounterCache = {
  get: (k) => reenvios.get(k),
  set: (k, v) => { reenvios.set(k, v); if (reenvios.size > 2000) reenvios.delete(reenvios.keys().next().value); },
  del: (k) => { reenvios.delete(k); },
  flushAll: () => reenvios.clear(),
};

const estado = { conectado: false, codigo: null, aviso: 'Iniciando...' };
let sockAtual = null;
let reconectando = false;
let fila = Promise.resolve();

// conteúdo do que foi enviado: o WhatsApp pede reenvio quando o aparelho da pessoa não abre a mensagem
const conteudos = new Map();
function guardarConteudo(res) {
  const id = res?.key?.id;
  if (!id || !res.message) return;
  conteudos.set(id, res.message);
  if (conteudos.size > 2000) conteudos.delete(conteudos.keys().next().value);
}
const enviados = new Set();
function lembrarEnviado(res) {
  const id = res?.key?.id;
  if (!id) return;
  enviados.add(id);
  if (enviados.size > 500) enviados.delete(enviados.values().next().value);
}

const sophia = criarVendas({
  dataDir: DATA_DIR,
  lembrarEnviado,
  gerarId: () => (baileys.generateMessageIDV2 || baileys.generateMessageID)(sockAtual?.user?.id),
  baixar: (m, sock) => downloadMediaMessage(m, 'buffer', {}, { logger, reuploadRequest: sock.updateMediaMessage }),
  obterSock: () => (estado.conectado ? sockAtual : null),
});
if (!sophia.ativo) console.log('⚠️ A Sophia está DESLIGADA: coloque VENDAS_ATIVO=sim nas variáveis.');
sophia.iniciarLembretes(); // link pra quem sumiu + lembrete diário em horários quebrados

async function processar(sock, m) {
  const chatId = m.key.remoteJid;
  if (!chatId || !sophia.ehPrivado(chatId)) return; // grupos, status e canais: ignorados
  if (m.key.fromMe && enviados.has(m.key.id)) return;
  await sophia.receber(sock, m);
}

// ---------- conexão ----------
const VERSAO_RESERVA = [2, 3000, 1047506285];
let versaoIdx = 0;
let versaoAtual = null;
let versaoBoa = null;
async function listarVersoes() {
  const lista = [];
  const add = (v) => { if (Array.isArray(v) && v.length === 3 && v.every(Number.isFinite) && !lista.some((x) => x.join('.') === v.join('.'))) lista.push(v); };
  add(versaoBoa);
  add((process.env.WA_VERSION || '').split(/[.,\s]+/).filter(Boolean).map(Number));
  try {
    const r = await fetchLatestWaWebVersion({ timeout: 10000, headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36' } });
    if (r && r.isLatest) add(r.version);
  } catch (e) { /* segue */ }
  try { add((await fetchLatestBaileysVersion()).version); } catch (e) { /* segue */ }
  add(VERSAO_RESERVA);
  return lista;
}

async function conectar() {
  const authDir = path.join(DATA_DIR, 'auth');
  const { state, saveCreds } = await useMultiFileAuthState(authDir);
  const versoes = await listarVersoes();
  const version = versoes[versaoIdx % versoes.length];
  versaoAtual = version;
  console.log(`Versão do WhatsApp Web usada: ${version.join('.')}`);

  const sock = makeWASocket({
    version,
    auth: { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, logger) },
    msgRetryCounterCache,
    logger,
    browser: Browsers.macOS('Chrome'),
    printQRInTerminal: false,
    markOnlineOnConnect: false,
    syncFullHistory: false,
    getMessage: async (key) => conteudos.get(key.id),
  });
  const enviarOriginal = sock.sendMessage.bind(sock);
  sock.sendMessage = async (...args) => {
    const res = await enviarOriginal(...args);
    guardarConteudo(res);
    return res;
  };
  sockAtual = sock;
  let codigoPedido = false;

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', async (u) => {
    const { connection, lastDisconnect, qr } = u;
    if (qr && !sock.authState.creds.registered) {
      if (BOT_NUMBER && !codigoPedido) {
        codigoPedido = true;
        try {
          estado.codigo = await sock.requestPairingCode(BOT_NUMBER);
          estado.aviso = 'Digite o código no WhatsApp da Sophia.';
          console.log(`\n>>> CÓDIGO DE PAREAMENTO: ${estado.codigo}\n`);
        } catch (e) {
          estado.aviso = 'Falha ao gerar o código: ' + e.message;
          console.error(e);
        }
      } else if (!BOT_NUMBER) {
        estado.aviso = 'Falta a variável BOT_NUMBER (número da Sophia com 55 e DDD).';
      }
    }
    if (connection === 'open') {
      estado.conectado = true;
      estado.codigo = null;
      estado.aviso = 'Conectado ✅';
      falhasSeguidas = 0;
      versaoBoa = versaoAtual;
      versaoIdx = 0;
      console.log('✅ Sophia conectada ao WhatsApp.');
    }
    if (connection === 'close') {
      estado.conectado = false;
      const code = lastDisconnect?.error?.output?.statusCode;
      console.log('Conexão fechada. Código:', code);
      if (code === 405) versaoIdx += 1;
      if (code === DisconnectReason.loggedOut) {
        estado.aviso = 'Sessão encerrada no WhatsApp. Gerando novo pareamento...';
        fs.rmSync(authDir, { recursive: true, force: true });
      }
      agendarReconexao();
    }
  });

  sock.ev.on('messages.upsert', ({ messages, type }) => {
    for (const m of messages) {
      if (!deveProcessar(m, type) || jaVista(mensagensVistas, m)) continue;
      fila = fila.then(() => processar(sock, m)).catch((e) => console.error('Erro na fila:', e.message));
    }
  });
}

let falhasSeguidas = 0;
function agendarReconexao() {
  if (reconectando) return;
  reconectando = true;
  falhasSeguidas += 1;
  const espera = Math.min(3000 * 2 ** Math.max(0, falhasSeguidas - 1), 300_000);
  setTimeout(async () => {
    reconectando = false;
    try { await conectar(); } catch (e) { console.error('Falha ao reconectar:', e.message); agendarReconexao(); }
  }, espera);
}

// ---------- página de pareamento ----------
function pagina() {
  const codigo = estado.codigo
    ? `<p class="cod">${estado.codigo}</p>
       <ol>
         <li>Abra o WhatsApp do <b>número da Sophia</b></li>
         <li>Toque em <b>Aparelhos conectados</b> → <b>Conectar um aparelho</b></li>
         <li>Escolha <b>Conectar com número de telefone</b></li>
         <li>Digite o código acima</li>
       </ol>
       <p><small>O código vale por pouco tempo. Se expirar, a página gera outro sozinha.</small></p>`
    : '';
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="refresh" content="5">
<title>Sophia</title>
<style>
 body{font-family:system-ui,sans-serif;max-width:480px;margin:24px auto;padding:0 16px;line-height:1.5}
 .cod{font-size:42px;letter-spacing:6px;font-weight:700;text-align:center;background:#f2f2f2;border-radius:12px;padding:16px}
 .ok{color:#0a7a2f}.no{color:#b3261e}
</style></head><body>
<h2>💗 Sophia no WhatsApp</h2>
<p class="${estado.conectado ? 'ok' : 'no'}"><b>${estado.conectado ? 'Conectada ✅' : 'Desconectada'}</b></p>
<p>${estado.aviso}</p>
<p>Atendimento: <b>${sophia.ativo ? 'ligado' : 'desligado (falta VENDAS_ATIVO=sim)'}</b></p>
${codigo}
</body></html>`;
}

http
  .createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end('ok');
    }
    if (url.searchParams.get('key') !== ADMIN_KEY) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      return res.end('not found');
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(pagina());
  })
  .listen(PORT, () => console.log(`Página de pareamento na porta ${PORT}`));

conectar().catch((e) => {
  console.error('Erro ao iniciar:', e.message);
  agendarReconexao();
});

process.on('SIGTERM', () => { sophia.salvarAgora(); process.exit(0); });
process.on('unhandledRejection', (e) => console.error('unhandledRejection:', e?.message || e));
