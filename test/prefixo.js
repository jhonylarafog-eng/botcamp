// Entrar no time escrevendo só as 3 primeiras letras do nome. Rode com: npm test
const assert = require('assert');
const { acharClube, clubesPorPrefixo } = require('../src/text');
const { Store } = require('../src/store');
const { Bot } = require('../src/game');

const cl = (nome, apelidos = []) => ({ nome, apelidos, cores: [], jogadores: [] });
const CLUBES = [cl('Flamengo', ['mengão', 'mengao']), cl('Palmeiras', ['verdão']), cl('Manchester City', ['city']), cl('Manchester United', ['united']), cl('Real Madrid')];

// 3 letras (ou mais) bastam quando só um time começa assim
assert.strictEqual(acharClube('fla', CLUBES).nome, 'Flamengo');
assert.strictEqual(acharClube('FLA', CLUBES).nome, 'Flamengo');
assert.strictEqual(acharClube('pal', CLUBES).nome, 'Palmeiras');
assert.strictEqual(acharClube('palmei', CLUBES).nome, 'Palmeiras');
assert.strictEqual(acharClube('Flamengo', CLUBES).nome, 'Flamengo'); // nome completo continua valendo
assert.strictEqual(acharClube('eng', CLUBES), null, 'só vale o começo do nome ou do apelido');
assert.strictEqual(acharClube('meng', CLUBES).nome, 'Flamengo', 'começo de apelido também vale');
assert.strictEqual(acharClube('rea', CLUBES).nome, 'Real Madrid');
assert.strictEqual(acharClube('real mad', CLUBES).nome, 'Real Madrid');
assert.strictEqual(acharClube('realm', CLUBES).nome, 'Real Madrid', 'sem o espaço também');
// com 2 letras ou menos, não
assert.strictEqual(acharClube('fl', CLUBES), null);
assert.strictEqual(acharClube('pa', CLUBES), null);
// dois times começam igual: não escolhe por conta própria
assert.strictEqual(acharClube('man', CLUBES), null);
assert.strictEqual(clubesPorPrefixo('man', CLUBES).length, 2);
assert.strictEqual(acharClube('manchester c', CLUBES).nome, 'Manchester City');
// frase longa de conversa não conta
assert.strictEqual(acharClube('fla fla fla fla fla', CLUBES), null);

// no bot: inscrições
{
  const store = new Store(null);
  const bot = new Bot(store, { rng: () => 0.5 });
  const CHAT = 'grupo@g.us';
  const id = (n) => `55119000000${String(n).padStart(2, '0')}@s.whatsapp.net`;
  const diz = (quem, texto, isAdmin = false) => bot.handle({ chatId: CHAT, senderId: quem, senderName: 'x', text: texto, isAdmin, mentions: [] });
  const txt = (rs) => rs.map((r) => r.text).join('\n');
  diz(id(1), '/iniciarcampx2', true);
  diz(id(1), '7');
  diz(id(1), '5');
  const camp = store.data.campeonatos[store.data.ativos[CHAT]];
  assert.strictEqual(camp.status, 'inscricoes');
  const alvo = camp.clubes[0];
  const tres = alvo.nome.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z]/g, '').slice(0, 3).toLowerCase();
  const igual = camp.clubes.filter((c) => c !== alvo && c.nome.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z]/g, '').toLowerCase().startsWith(tres));
  if (!igual.length) {
    const t = txt(diz(id(2), tres));
    assert.match(t, /entrou no time/);
    assert.ok(alvo.jogadores.includes(id(2)), `entrou no ${alvo.nome} só com "${tres}"`);
  }
}
console.log('✅ prefixo: ok');
