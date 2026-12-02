// /ban, advertências, rankings marcando pessoas, embaralhar de verdade e abertura do grupo nas inscrições. Rode com: npm test
const assert = require('assert');
const { Store } = require('../src/store');
const { Bot } = require('../src/game');

const CHAT = 'grupo@g.us';
const id = (n) => `55119000000${String(n).padStart(2, '0')}@s.whatsapp.net`;
const ADM = id(1); const MEMBRO = id(2); const ALVO = id(3); const DONO = '5511988887777@s.whatsapp.net';

function novo(seedIni = 7) {
  let seed = seedIni;
  const rng = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
  const store = new Store(null);
  const bot = new Bot(store, { rng, protegidos: ['5511988887777'] });
  const diz = (quem, texto, extra = {}) =>
    bot.handle({ chatId: CHAT, senderId: quem, senderName: 'n' + quem.slice(-2), text: texto, isAdmin: quem === ADM || quem === DONO, mentions: [], ...extra });
  const txt = (rs) => rs.map((r) => r.text || '').join('\n');
  return { store, bot, diz, txt };
}

// ---------- /ban ----------
{
  const h = novo();
  assert.match(h.txt(h.diz(MEMBRO, '/ban', { mentions: [ALVO] })), /Só admin/);
  assert.match(h.txt(h.diz(ADM, '/ban')), /Marque a pessoa/);
  assert.match(h.txt(h.diz(ADM, '/ban @eu', { mentions: [ADM] })), /si mesmo/);
  assert.match(h.txt(h.diz(ADM, '/ban @dono', { mentions: [DONO] })), /protegido/);
  assert.ok(!h.diz(ADM, '/ban @dono', { mentions: [DONO] }).some((r) => r.banir), 'protegido não é banido');
  const rs = h.diz(ADM, '/ban @fulano mandou spam no grupo', { mentions: [ALVO] });
  const b = rs.find((r) => r.banir).banir;
  assert.deepStrictEqual(b.alvos.map((a) => a.id), [ALVO]);
  assert.strictEqual(b.por, ADM);
  assert.strictEqual(b.motivo, 'mandou spam no grupo', 'o motivo sai sem a marcação');
  // respondendo a mensagem da pessoa também vale
  assert.ok(h.diz(ADM, '/ban', { quoted: { senderId: ALVO } }).some((r) => r.banir));
}

// ---------- advertência por escrito ----------
{
  const h = novo();
  assert.match(h.txt(h.diz(MEMBRO, '/advertencia @a falou feio', { mentions: [ALVO] })), /Só admin/);
  assert.match(h.txt(h.diz(ADM, '/advertencia')), /Marque a pessoa/);
  assert.match(h.txt(h.diz(ADM, '/advertencia @a', { mentions: [ALVO] })), /Escreva o motivo/);
  assert.match(h.txt(h.diz(ADM, '/advertencia @dono xingou', { mentions: [DONO] })), /protegido/);
  const rs = h.diz(ADM, '/advertência @a ofendeu outro jogador', { mentions: [ALVO] }); // com acento também
  const t = h.txt(rs);
  assert.match(t, /ADVERTÊNCIA/);
  assert.match(t, /Motivo:\* ofendeu outro jogador/);
  assert.match(t, /Total:\* 1 advertência/);
  assert.deepStrictEqual(rs[0].mentions, [ALVO, ADM]);
  assert.match(h.txt(h.diz(ADM, '/advertencia @a de novo', { mentions: [ALVO] })), /Total:\* 2 advertências/);
  // qualquer um vê a lista e o histórico, marcando as pessoas
  const lista = h.diz(MEMBRO, '/advertencias');
  assert.match(h.txt(lista), /2 advertências/);
  assert.ok(lista[0].mentions.includes(ALVO));
  const hist = h.diz(MEMBRO, '/advertencias @a', { mentions: [ALVO] });
  assert.match(h.txt(hist), /1\).*ofendeu outro jogador/);
  assert.match(h.txt(hist), /2\).*de novo/);
  // admin tira a última
  assert.match(h.txt(h.diz(ADM, '/removeradvertencia @a', { mentions: [ALVO] })), /Agora: 1 advertência/);
  assert.match(h.txt(h.diz(ADM, '/removeradvertencia @a', { mentions: [ALVO] })), /Agora: 0 advertências/);
  assert.match(h.txt(h.diz(MEMBRO, '/advertencias')), /Ninguém tem advertência/);
  // fica salvo
  h.diz(ADM, '/advertencia @a volta', { mentions: [ALVO] });
  assert.strictEqual(Object.keys(h.store.data.advertencias[CHAT]).length, 1);
}

// ---------- rankings marcam as pessoas ----------
{
  const h = novo();
  const { store } = h;
  store.data.partidas = {
    1: { id: 1, chatId: CHAT, estado: 'finalizada', vencedor: 'A', timeA: { clube: 'A', jogadores: [id(5), id(6)] }, timeB: { clube: 'B', jogadores: [id(7), id(8)] }, stats: { [id(5)]: { gols: 2, assist: 1 } } },
    2: { id: 2, chatId: CHAT, estado: 'finalizada', vencedor: 'A', timeA: { clube: 'A', jogadores: [id(5), id(6)] }, timeB: { clube: 'B', jogadores: [id(7), id(8)] }, stats: {} },
  };
  store.data.campeonatos = { 9: { id: 9, chatId: CHAT, status: 'fim', campeaoJogadores: [id(5), id(6)], viceJogadores: [id(7), id(8)] } };
  for (const c of ['/ranking', '/trofeus', '/artilharia', '/derrotas', '/duplas', '/meuperfil']) {
    const rs = h.diz(id(5), c);
    const t = h.txt(rs);
    const marcados = rs.flatMap((r) => r.mentions || []);
    assert.ok(marcados.length >= 1, `${c} marca alguém`);
    for (const m of marcados) assert.ok(t.includes('@' + m.split('@')[0]), `${c}: o texto traz o @ de quem foi marcado`);
  }
  const r = h.diz(id(9), '/ranking');
  assert.ok(r[0].mentions.includes(id(5)) && r[0].mentions.includes(id(8)), 'ranking marca todo mundo que aparece');
  assert.doesNotMatch(h.txt(r), /n05|n06/, 'sem nome solto: só marcação');
}

// ---------- embaralhar de verdade ----------
function sortear(camp, listas) {
  camp.clubes.forEach((c, i) => { c.jogadores = listas[i] ? [...listas[i]] : []; });
}
const pares = (listas) => listas.flatMap((l) => l.flatMap((a, i) => l.slice(i + 1).map((b) => [a, b].sort().join('|'))));
{
  // X3: 2 times de 3 (eu + 2 contra 3). Depois de embaralhar, ninguém repete o time de antes e só sobra o mínimo de parceiros iguais
  const h = novo();
  h.diz(ADM, '/iniciarcampx3'); h.diz(ADM, '7'); h.diz(ADM, '5');
  const camp = h.store.data.campeonatos[h.store.data.ativos[CHAT]];
  const antes = [[id(11), id(12), id(13)], [id(14), id(15), id(16)]];
  sortear(camp, antes);
  const velhos = new Set(pares(antes));
  const rs = h.diz(ADM, '/embaralhar');
  assert.match(h.txt(rs), /embaralhados/);
  const depois = camp.clubes.filter((c) => c.jogadores.length).map((c) => c.jogadores);
  assert.strictEqual(depois.length, 2);
  assert.strictEqual(depois.flat().length, 6);
  for (const t of depois) assert.ok(!antes.some((a) => a.every((j) => t.includes(j))), 'nenhum time igual a um de antes');
  const mantidos = pares(depois).filter((p) => velhos.has(p)).length;
  assert.strictEqual(mantidos, 2, 'com 2 times de 3, o mínimo possível é manter 2 duplas (2+1 de cada lado)');
}
{
  // X2 com 4 times: dá pra separar TODO MUNDO de quem jogava junto, e várias vezes seguidas
  for (let seed = 1; seed <= 20; seed++) {
    const h = novo(seed);
    h.diz(ADM, '/iniciarcampx2'); h.diz(ADM, '7'); h.diz(ADM, '5');
    const camp = h.store.data.campeonatos[h.store.data.ativos[CHAT]];
    let atual = [[id(21), id(22)], [id(23), id(24)], [id(25), id(26)], [id(27), id(28)]];
    sortear(camp, atual);
    for (let vez = 0; vez < 3; vez++) {
      const velhos = new Set(pares(atual));
      h.diz(ADM, '/embaralhar');
      const novos = camp.clubes.map((c) => c.jogadores);
      assert.strictEqual(pares(novos).filter((p) => velhos.has(p)).length, 0, `seed ${seed} vez ${vez}: ninguém repete parceiro`);
      assert.strictEqual(novos.flat().length, 8);
      atual = novos;
    }
  }
}

// ---------- camp: na hora de escolher o time, marca todo mundo e abre o grupo ----------
{
  const h = novo();
  h.diz(ADM, '/iniciarcampx2');
  h.diz(ADM, '7');
  const rs = h.diz(ADM, '5'); // escolheu quantos clubes: começam as inscrições
  const abrir = rs.find((r) => r.grupoManual === 'abrir');
  assert.ok(abrir && abrir.silencioso, 'abre o grupo, sem aviso extra');
  const anuncio = rs.find((r) => r.text && /escreve o nome do time/.test(r.text));
  assert.ok(anuncio && anuncio.todos === true, 'a mensagem das inscrições marca todo mundo');
  assert.ok(rs.indexOf(abrir) < rs.indexOf(anuncio), 'abre antes de anunciar');
}
// ---------- modo aleatório: ao fechar as inscrições, o sorteio muda os times por completo ----------
for (let seed = 1; seed <= 15; seed++) {
  const h = novo(seed);
  h.diz(ADM, '/iniciarcampx2 aleatorio'); h.diz(ADM, '7'); h.diz(ADM, '5');
  const camp = h.store.data.campeonatos[h.store.data.ativos[CHAT]];
  assert.ok(camp.aleatorio);
  const antes = [[id(31), id(32)], [id(33), id(34)], [id(35), id(36)], [id(37), id(38)]];
  sortear(camp, antes);
  const velhos = new Set(pares(antes));
  h.diz(ADM, '/comecar');
  const depois = camp.clubes.map((c) => c.jogadores);
  assert.strictEqual(depois.flat().length, 8, `seed ${seed}: ninguém sumiu`);
  assert.strictEqual(pares(depois).filter((p) => velhos.has(p)).length, 0, `seed ${seed}: o aleatório não repete parceiros`);
}
console.log('✅ punicoes/ban/embaralhar: ok');

// ---------- /historiadeamor (brincadeira) ----------
{
  const h = novo();
  assert.match(h.txt(h.diz(MEMBRO, '/historiadeamor')), /Marque a pessoa/);
  assert.match(h.txt(h.diz(MEMBRO, '/historiadeamor @eu', { mentions: [MEMBRO] })), /outra pessoa/);
  const rs = h.diz(MEMBRO, '/história de amor @a', { mentions: [ALVO] });
  const t = h.txt(rs);
  assert.match(t, /HISTÓRIA DE AMOR/);
  assert.ok(t.includes('@' + MEMBRO.split('@')[0]) && t.includes('@' + ALVO.split('@')[0]));
  assert.match(t, /Mas acabou porque @5511900000003/);
  assert.deepStrictEqual(rs[0].mentions.sort(), [MEMBRO, ALVO].sort());
  assert.ok(!/\{[AB]\}/.test(t), 'sem marcador solto');
  // respondendo a mensagem também vale
  assert.match(h.txt(h.diz(MEMBRO, '/historiadeamor', { quoted: { senderId: ALVO } })), /HISTÓRIA DE AMOR/);
  // sempre uma diferente: nenhum final se repete até passar por todos
  const { FINAIS } = require('../src/historias');
  const h2 = novo(11);
  const vistos = new Set();
  for (let i = 0; i < FINAIS.length; i++) {
    const m = h2.txt(h2.diz(MEMBRO, '/historiadeamor @a', { mentions: [ALVO] })).match(/Mas acabou porque @\d+ (.*)\n/)[1];
    assert.ok(!vistos.has(m), 'final repetido antes da hora: ' + m);
    vistos.add(m);
  }
  assert.strictEqual(vistos.size, FINAIS.length);
}
console.log('✅ historiadeamor: ok');
