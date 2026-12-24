// Funções que o dono liga/desliga pelo grupo. Rode com: npm test
const assert = require('assert');
const { Store } = require('../src/store');
const { Bot } = require('../src/game');
const { quais, doComando } = require('../src/funcoes');

const CHAT = 'grupo@g.us';
const DONO = '5545900000001@s.whatsapp.net';
const ADMIN = '5545900000002@s.whatsapp.net';
const ZE = '5545900000003@s.whatsapp.net';

const store = new Store(null);
const bot = new Bot(store, { donos: ['5545900000001'] });
bot.jogos.agendar = () => {};
const diz = (quem, text, extra = {}) => bot.handle({ chatId: CHAT, senderId: quem, senderName: 'x', text, isAdmin: quem !== ZE, ...extra });
const txt = (rs) => rs.map((r) => r.text || '').join('\n');

// o que cada texto liga/desliga
assert.deepStrictEqual(quais('tudo').length, 5);
assert.ok(!quais('tudo').includes('zoeira'), 'zoeira fica fora do tudo');
assert.ok(!quais('tudo').includes('castigo'), 'castigo fica fora do tudo');
assert.ok(!quais('tudo').includes('mute'), 'mutar fica fora do tudo');
assert.deepStrictEqual(quais('assistência e gol'), ['gols']);
assert.deepStrictEqual(quais('assistencia e go'), ['gols']);
assert.deepStrictEqual(quais('bem-vindo'), ['bemvindo']);
assert.deepStrictEqual(quais('boas vindas'), ['bemvindo']);
assert.strictEqual(quais('quiz'), null, 'jogo não é função');
assert.strictEqual(quais('cidade dorme'), null);
assert.strictEqual(doComando('iniciarcampx3', ''), null, 'puxar camp nunca é bloqueado');
assert.strictEqual(doComando('vitoria', ''), null);
assert.strictEqual(doComando('adicionar', '@fulano flamengo'), null, '/adicionar no time é do camp');
assert.strictEqual(doComando('adicionar', '@fulano 3 gols'), 'gols');
assert.strictEqual(doComando('iniciar', 'puskas'), 'puskas');
assert.strictEqual(doComando('iniciar', ''), null);

// tudo ligado no começo
assert.ok(bot.funcaoAtiva('bemvindo'));
assert.match(txt(diz(ZE, '/maisgay')), /mais gay|ninguém/);

// só o dono desativa
assert.match(txt(diz(ADMIN, '/desativar tudo')), /Só o dono/);
assert.ok(bot.funcaoAtiva('zoeira'));
let r = txt(diz(DONO, '/desativar tudo'));
assert.match(r, /Desativado: tudo/); assert.match(r, /campeonato/);
for (const f of ['bemvindo', 'gols', 'rankings', 'puskas', 'moderacao']) assert.ok(!bot.funcaoAtiva(f), f);
assert.ok(bot.funcaoAtiva('zoeira'), 'zoeira continua');
assert.ok(bot.funcaoAtiva('castigo'), 'castigo continua');
assert.ok(bot.funcaoAtiva('mute'), 'mutar continua');
assert.match(txt(diz(ADMIN, '/mutados')), /mutad/i);
assert.match(txt(diz(ZE, '/castigos')), /castigo/i);

// desligado: fica quieto
for (const c of ['/ranking', '/artilheiros', '/gols 2', '/ban @x', '/puskas lista', '/marcar oi']) {
  assert.strictEqual(diz(ZE, c).length, 0, `${c} devia ficar quieto`);
}
assert.strictEqual(bot.reacao({ chatId: CHAT, senderId: ZE, msgId: 'x', emoji: '👍' }).length, 0);

// camp e jogos continuam
assert.match(txt(diz(ADMIN, '/iniciarcampx3')), /liga|Liga|LIGA/);
diz(ADMIN, '/cancelar');
assert.match(txt(diz(ADMIN, '/cidadedorme')), /CIDADE DORME/);
diz(ADMIN, '/cancelarjogo');
assert.match(txt(diz(ADMIN, '/tecnico')), /TÉCNICO/);
diz(ADMIN, '/cancelarjogo');
assert.match(txt(diz(ADMIN, '/quiz')), /QUIZ/);
diz(ADMIN, '/cancelarjogo');

// ajuda mostra só o que está ligado (e o /fechar continua)
r = txt(diz(ZE, '/ajuda'));
assert.match(r, /iniciarcampx1/); assert.match(r, /cidadedorme/); assert.match(r, /\/fechar/);
assert.doesNotMatch(r, /Puskas|\/ranking|artilheiros|\/ban|\/gols 2/);
assert.match(r, /lentinho/);
assert.match(r, /\/mutar/); assert.match(r, /\/castigo/);

// comandos colados e religar só uma
assert.match(txt(diz(DONO, '/ativarbemvindo')), /Ativado: Boas-vindas/);
assert.ok(bot.funcaoAtiva('bemvindo')); assert.ok(!bot.funcaoAtiva('gols'));
assert.match(txt(diz(DONO, '/ativar assistência e gol')), /Ativado: Gols e assistências/);
assert.ok(bot.funcaoAtiva('gols'));
assert.match(txt(diz(DONO, '/desativar assistencia e gol')), /Desativado: Gols/);
assert.match(txt(diz(DONO, '/desativar bem vindo')), /Desativado: Boas-vindas/);
assert.match(txt(diz(ZE, '/funcoes')), /🔴 \*Boas-vindas/);
// /desativar de jogo continua indo pro jogos.js
assert.match(txt(diz(DONO, '/desativar quiz')), /Desativado pelo dono: Quiz/);
assert.match(txt(diz(DONO, '/ativar tudo')), /Ativado: tudo/);
assert.match(txt(diz(DONO, '/desativar zoeira')), /Desativado: Zoeira/);
assert.strictEqual(diz(ZE, '/maisgay').length, 0);
assert.match(txt(diz(DONO, '/ativar tudo')), /Ativado: tudo/);
assert.ok(!bot.funcaoAtiva('zoeira'), 'ativar tudo não mexe na zoeira');
diz(DONO, '/ativar zoeira');
assert.ok(bot.funcaoAtiva('zoeira'));
// /manteradm: quem nunca perde o admin no /fechar grupo eu (só o dono)
assert.match(txt(diz(ADMIN, '/manteradm @5564900000009', { mentions: ['5564900000009@s.whatsapp.net'] })), /Só o dono/);
assert.match(txt(diz(DONO, '/manteradm @5564900000009 @5524900000008', { mentions: ['5564900000009@s.whatsapp.net', '5524900000008@s.whatsapp.net'] })), /não perdem mais/);
assert.deepStrictEqual(store.data.manterAdm, ['5564900000009', '5524900000008']);
assert.match(txt(diz(DONO, '/manteradms')), /5524900000008/);
assert.match(txt(diz(DONO, '/tirarmanteradm @5524900000008', { mentions: ['5524900000008@s.whatsapp.net'] })), /volta a perder/);
assert.deepStrictEqual(store.data.manterAdm, ['5564900000009']);
// o /fechar grupo eu foi removido: não faz nada
diz(DONO, '/desativar tudo');
assert.strictEqual(diz(ADMIN, '/fechar grupo eu').length, 0);
assert.ok(diz(ADMIN, '/fechar').some((r) => r.grupoManual === 'fechar'), 'o /fechar normal continua');
// /bloquearfechar (só o dono)
assert.match(txt(diz(ADMIN, '/bloquearfechar @5567900000007', { mentions: ['5567900000007@s.whatsapp.net'] })), /Só o dono/);
assert.match(txt(diz(DONO, '/bloquearfechar @5567900000007', { mentions: ['5567900000007@s.whatsapp.net'] })), /não pode mais usar/);
assert.deepStrictEqual(store.data.bloqueadosFechar, ['5567900000007']);
assert.match(txt(diz(DONO, '/bloqueadosfechar')), /5567900000007/);
assert.match(txt(diz(DONO, '/desbloquearfechar @5567900000007', { mentions: ['5567900000007@s.whatsapp.net'] })), /pode usar de novo/);
assert.deepStrictEqual(store.data.bloqueadosFechar, []);
// chave geral: /desligarbot e /ligarbot (só o dono)
diz(DONO, '/ativar tudo');
assert.match(txt(diz(ADMIN, '/desligarbot')), /Só o dono/);
assert.ok(!bot.botDesligado());
assert.match(txt(diz(DONO, '/desligar bot')), /Bot desligado/);
assert.ok(bot.botDesligado());
assert.strictEqual(diz(ZE, '/maisgay').length, 0, 'desligado: não responde');
assert.strictEqual(diz(ADMIN, '/cidadedorme').length, 0, 'desligado: jogos também param');
assert.strictEqual(diz(ADMIN, '/desligarbot').length, 0, 'desligado: quem não é dono nem recebe resposta');
assert.ok(!bot.funcaoAtiva('bemvindo'), 'desligado: boas-vindas paradas');
assert.strictEqual(bot.privado({ tentativas: [{ chatId: CHAT, formas: [ZE] }], text: '/meupapel' }), null);
assert.match(txt(diz(ZE, '/statusbot')), /desligado/);
assert.match(txt(diz(DONO, '/ligarbot')), /Bot ligado/);
assert.ok(!bot.botDesligado() && bot.funcaoAtiva('bemvindo'));
assert.match(txt(diz(ZE, '/maisgay')), /./);
console.log('✅ funções liga/desliga: ok');

// ao escolher o time: mostra o time dele e todos os outros (com vaga e preenchidos), marcando todo mundo do camp
{
  const b2 = new Bot(new Store(null), { rng: () => 0.3 });
  const d2 = (n, t, adm) => b2.handle({ chatId: 'c@g.us', senderId: `551190000000${n}@s.whatsapp.net`, senderName: 'N' + n, text: t, isAdmin: !!adm });
  d2(1, '/iniciarcampx2', true); d2(1, '1', true); d2(1, '4', true);
  d2(3, 'san'); d2(4, 'san');
  const r = d2(5, 'fla')[0];
  assert.match(r.text, /FLAMENGO\* ▸ @5511900000005/);
  assert.match(r.text, /TIMES COM VAGA/); assert.match(r.text, /TIMES PREENCHIDOS[\s\S]*SANTOS\* ▸ @5511900000003 & @5511900000004/);
  assert.deepStrictEqual([...r.mentions].sort(), ['5511900000003', '5511900000004', '5511900000005'].map((n) => `${n}@s.whatsapp.net`).sort());
  console.log('✅ escolher time mostra todos os times: ok');
}
