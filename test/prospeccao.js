// Testes do modo prospecção (sem internet).
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { criarVendas } = require('../src/vendas/vendas');

const esperar = () => new Promise((r) => setTimeout(r, 40));
const jogo = { on: false };
function montar(respostas) {
  const rel = { t: new Date('2026-12-03T13:00:00Z').getTime() };
  const enviadas = []; const avisos = [];
  const fetch = async (url, o) => {
    if (url.includes('telegram')) { avisos.push(JSON.parse(o.body).text); return { ok: true }; }
    return { ok: true, json: async () => ({ content: [{ type: 'text', text: respostas.shift() || 'ok' }] }) };
  };
  const sock = { sendMessage: async (jid, c) => { enviadas.push(c.text); return {}; }, sendPresenceUpdate: async () => {}, readMessages: async () => {} };
  const v = criarVendas({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'p-')), fetch, dormir: async () => {}, log: { error() {}, log() {} },
    agora: () => new Date(rel.t), obterSock: () => sock, bloqueado: async () => jogo.on, baixar: async () => Buffer.from('x'),
    env: { VENDAS_ATIVO: 'sim', VENDAS_MODO: 'prospeccao', ANTHROPIC_API_KEY: 'k', TELEGRAM_BOT_TOKEN: 't', TELEGRAM_CHAT_ID: '1', PIX_CHAVE: 'chave-pix', VENDAS_ESPERA_MS: '0' } });
  let n = 0;
  const msg = (fromMe, message, jid = '5545999990000@s.whatsapp.net', extra = {}) => v.receber(sock, { key: { remoteJid: jid, fromMe, id: 'm' + ++n, ...extra }, message });
  const dono = async (t, j) => { await msg(true, { conversation: t }, j); await esperar(); };
  const cliente = async (t, j, e) => { await msg(false, { conversation: t }, j, e); await esperar(); };
  const midia = async () => { await msg(true, { imageMessage: {} }); await esperar(); };
  return { v, rel, enviadas, avisos, dono, cliente, midia };
}
const OI = 'Oi! Posso fazer um teste sem custo?';

(async () => {
  let a = montar([]);
  await a.cliente('oi, sou seu amigo'); assert.strictEqual(a.enviadas.length, 0); // desconhecido é ignorado

  a = montar(['Manda a foto', 'Vou preparar [[TESTE|sala vazia]]', 'São R$ 60\n\nchave-pix']);
  await a.dono(OI); assert.strictEqual(a.enviadas.length, 0);
  await a.cliente('quero'); await a.cliente('segue a foto');
  assert.strictEqual(a.avisos.length, 1); assert.strictEqual(a.enviadas.length, 2);
  await a.dono('já já te mando'); await a.midia();
  await a.v.verificarProspeccao(); assert.strictEqual(a.enviadas.length, 2); // ainda esperando
  a.rel.t += 4 * 60_000; await a.v.verificarProspeccao();
  assert.ok(a.enviadas[2].startsWith('Conseguiu ver'));
  await a.cliente('gostei, quanto é?'); assert.ok(a.enviadas.includes('chave-pix'));
  a.rel.t += 3 * 3_600_000; await a.v.verificarProspeccao();
  assert.ok(a.avisos[a.avisos.length - 1].includes('sem resposta'));

  a = montar([]);
  await a.dono(OI); await a.cliente('sem interesse'); await a.cliente('oi');
  assert.strictEqual(a.enviadas.length, 1); // despede e nunca mais fala

  a = montar(['Oi!']);
  await a.dono(OI); await a.cliente('oi', '123@lid', { senderPn: '5545999990000@s.whatsapp.net' });
  assert.strictEqual(a.enviadas.length, 1); // reconhece resposta que chega como LID

  a = montar(['Manda a foto']);
  await a.dono(OI); await a.cliente('quero'); await a.midia();
  jogo.on = true; a.rel.t += 4 * 60_000; await a.v.verificarProspeccao();
  await a.cliente('meu palpite'); a.rel.t += 30 * 3_600_000; await a.v.verificarLembretes();
  assert.strictEqual(a.enviadas.length, 1); // jogando: nada automático
  jogo.on = false; await a.v.verificarProspeccao();
  assert.strictEqual(a.enviadas.length, 2); // retoma depois do jogo

  // quem já jogou: nem a abertura registra, só avisa o dono
  jogo.on = true; a = montar([]);
  await a.dono(OI); jogo.on = false; await a.cliente('oi');
  assert.strictEqual(a.enviadas.length, 0); assert.ok(a.avisos[0].includes('já jogou'));

  // o histórico de quem jogou fica salvo depois que a partida acaba
  const { Jogos } = require('../src/jogos');
  const { Store } = require('../src/store');
  const j = new Jogos(new Store(null));
  j.marcarPartida('g@g.us', { jogadores: [{ id: '5545911112222@s.whatsapp.net' }] });
  j.apagar('g@g.us');
  assert.ok(j.jaJogou(['5545911112222@s.whatsapp.net'])); assert.ok(!j.jaJogou(['5545900000000@s.whatsapp.net']));

  console.log('✅ prospeccao: ok');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
