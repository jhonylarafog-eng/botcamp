// Quais mensagens o bot trata (lote "append" misturado com "notify"). Rode com: npm test
const assert = require('assert');
const { deveProcessar, jaVista, recente } = require('../src/entrada');

const agora = 1_800_000_000_000; // ms
const sec = agora / 1000;
const msg = (id, ts, texto = 'oi') => ({ key: { remoteJid: 'g@g.us', id }, messageTimestamp: ts, message: { conversation: texto } });

// "notify": sempre trata
assert.strictEqual(deveProcessar(msg('1', sec - 5000), 'notify', agora), true, 'notify vale mesmo atrasada (bot voltou de uma queda)');
// o bug: a mensagem da pessoa veio no lote "append" (junto do eco de uma mensagem do bot) — recente: tem que tratar
assert.strictEqual(deveProcessar(msg('2', sec - 2), 'append', agora), true, 'append recente é tratada');
assert.strictEqual(deveProcessar(msg('3', { low: sec - 1, high: 0 }), 'append', agora), true, 'hora no formato Long também');
assert.strictEqual(deveProcessar(msg('4', { toNumber: () => sec - 3 }), 'append', agora), true);
// eco do que o próprio bot enviou (append, fromMe) não é tratado
assert.strictEqual(deveProcessar({ ...msg('e', sec - 1), key: { remoteJid: 'g@g.us', id: 'e', fromMe: true } }, 'append', agora), false);
// histórico antigo (append) continua ignorado
assert.strictEqual(deveProcessar(msg('5', sec - 3600), 'append', agora), false, 'append antiga é histórico');
assert.strictEqual(deveProcessar(msg('6', undefined), 'append', agora), false, 'sem hora, append não vale');
// sem conteúdo
assert.strictEqual(deveProcessar({ key: { id: '7' }, messageTimestamp: sec }, 'notify', agora), false);
assert.strictEqual(recente(msg('8', sec - 30), agora), true);
assert.strictEqual(recente(msg('9', sec - 500), agora), false);

// duas pessoas no mesmo instante, no mesmo lote "append": as duas são tratadas
const lote = [msg('a', sec), msg('b', sec), msg('c', sec)];
assert.deepStrictEqual(lote.filter((m) => deveProcessar(m, 'append', agora)).map((m) => m.key.id), ['a', 'b', 'c']);

// nunca trata a mesma mensagem duas vezes (chegou como notify e depois como append)
const vistas = new Set();
assert.strictEqual(jaVista(vistas, msg('x', sec)), false);
assert.strictEqual(jaVista(vistas, msg('x', sec)), true);
assert.strictEqual(jaVista(vistas, msg('y', sec)), false);
// o conjunto não cresce sem parar
const pequeno = new Set();
for (let i = 0; i < 50; i++) jaVista(pequeno, msg('m' + i, sec), 10);
assert.ok(pequeno.size <= 10);
console.log('✅ entrada de mensagens (lote append/notify): ok');
