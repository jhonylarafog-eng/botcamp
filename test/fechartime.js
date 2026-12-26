// /fechar time: times com vaga ficam de fora (sem derrota) e o camp segue com os completos. Rode com: npm test
const assert = require('assert');
const { Store } = require('../src/store');
const { Bot } = require('../src/game');

const CHAT = 'grupo@g.us';
const id = (n) => `55119000000${String(n).padStart(2, '0')}@s.whatsapp.net`;

function montar(completos, parciais, cmd = '/fechar time') {
  let seed = 7;
  const rng = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
  const store = new Store(null);
  const bot = new Bot(store, { rng });
  const diz = (quem, texto, adm = false) => bot.handle({ chatId: CHAT, senderId: quem, senderName: 'x', text: texto, isAdmin: adm }).map((x) => x.text).join('\n---\n');
  const camp = () => store.data.campeonatos[store.data.ativos[CHAT]];
  diz(id(1), '/iniciarcampx2', true); diz(id(1), '7'); diz(id(1), '5'); // Serie A, 4 clubes, dupla
  const nomes = camp().clubes.map((c) => c.nome);
  let n = 10;
  for (let i = 0; i < completos; i++) { diz(id(n++), nomes[i]); diz(id(n++), nomes[i]); }
  for (let i = completos; i < completos + parciais; i++) diz(id(n++), nomes[i]);
  assert.match(diz(id(99), cmd), /Só admin/); // quem não é admin não fecha
  const t = diz(id(1), cmd, true);
  return { t, camp: camp(), nomes, store, diz };
}

{ // 2 completos + 2 com vaga: final entre os 2 completos
  const { t, camp, nomes, diz } = montar(2, 2);
  console.log(t);
  assert.strictEqual(camp.status, 'andamento');
  assert.strictEqual(camp.clubes.length, 2);
  assert.match(t, /Times fechados/);
  assert.match(t, /Ficaram de fora \(não conta derrota\)/);
  assert.match(t, new RegExp(nomes[2]));
  assert.match(t, /Final/);
  assert.strictEqual(camp.partidas.length, 1);
  assert.match(diz(id(1), '/fechar time', true), /Não tem campeonato com inscrições/);
}
{ // 3 completos + 1 com vaga: um passa direto, os outros 2 jogam
  const { t, camp } = montar(3, 1, '/fechartime');
  console.log(t);
  assert.strictEqual(camp.clubes.length, 3);
  assert.strictEqual(camp.partidas.length, 1);
  assert.strictEqual(camp.passaram.length, 1);
  assert.match(t, /Folga \(passa direto\)/);
}
{ // só 1 completo: não dá
  const { t, camp } = montar(1, 2);
  assert.match(t, /pelo menos 2 times completos/);
  assert.strictEqual(camp.status, 'inscricoes');
}
console.log('\n✅ fechartime ok');
