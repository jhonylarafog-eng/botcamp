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

// ---------- /meuperfil, /meudesempenho, /historico ----------
{
  const h = novo();
  const agora = Date.now();
  const ontem = agora - 36 * 3600_000;
  const [a, b, c, d] = [id(41), id(42), id(43), id(44)];
  const jogo = (n, venceuA, quando) => ({ id: n, chatId: CHAT, estado: 'finalizada', vencedor: venceuA ? 'A' : 'B', finalizadaEm: quando,
    timeA: { clube: 'A', jogadores: [a, b] }, timeB: { clube: 'B', jogadores: [c, d] }, stats: {} });
  // a/b: perdeu ontem, depois ganhou 3 hoje (sequência atual 3 vitórias; maior sequência de derrotas 1)
  h.store.data.partidas = { 1: jogo(1, false, ontem), 2: jogo(2, true, agora), 3: jogo(3, true, agora), 4: jogo(4, true, agora) };
  h.store.data.campeonatos = {
    7: { id: 7, chatId: CHAT, status: 'fim', modo: 'x2', competicao: 'x', campeao: 'Juventus', campeaoJogadores: [a, b], viceJogadores: [c, d], encerradoEm: agora },
    6: { id: 6, chatId: CHAT, status: 'fim', modo: 'x3', campeao: 'Milan', campeaoJogadores: [c, d], viceJogadores: [a, b], encerradoEm: ontem },
    5: { id: 5, chatId: 'outro@g.us', status: 'fim', modo: 'x2', campeao: 'Roma', campeaoJogadores: [a], viceJogadores: [b], encerradoEm: agora },
  };
  const eu = h.txt(h.diz(a, '/meuperfil'));
  assert.match(eu, /3 vitória\(s\) seguida\(s\)/);
  assert.match(eu, /Melhor sequência de vitórias: 3/);
  assert.match(eu, /Maior sequência de derrotas: 1/);
  assert.match(eu, /4 \(3V 1D — 75%\)/);
  // marcando outra pessoa (ou respondendo a mensagem) mostra o perfil dela
  const outro = h.diz(a, '/meuperfil @c', { mentions: [c] });
  assert.match(h.txt(outro), /3 derrota\(s\) seguida\(s\)|derrota/);
  assert.ok(outro[0].mentions.includes(c));
  assert.match(h.txt(h.diz(a, '/meuperfil', { quoted: { senderId: d } })), new RegExp('@' + d.split('@')[0]));
  // desempenho de hoje (não conta o jogo de ontem)
  const dsp = h.txt(h.diz(a, '/meudesempenho'));
  assert.match(dsp, /Vitórias: 3/); assert.match(dsp, /Derrotas: 0/); assert.match(dsp, /100%/);
  assert.match(h.txt(h.diz(a, '/meudesempenho @x', { mentions: [id(99)] })), /ainda não jogou hoje/);
  // os comandos antigos deixaram de existir
  assert.strictEqual(h.diz(a, '/perfil').length, 0);
  assert.strictEqual(h.diz(a, '/desempenho').length, 0);
  // histórico: só deste grupo, mais recente primeiro, com os campeões marcados
  const hist = h.diz(MEMBRO, '/historico');
  const t = h.txt(hist);
  assert.ok(t.indexOf('Juventus') < t.indexOf('Milan'), 'mais recente primeiro');
  assert.ok(!t.includes('Roma'), 'não mistura outros grupos');
  assert.match(t, /X2/); assert.match(t, /X3/);
  assert.ok(hist[0].mentions.includes(a) && hist[0].mentions.includes(c));
  const vazio = novo();
  assert.match(vazio.txt(vazio.diz(MEMBRO, '/historico')), /Nenhum campeonato terminou/);
}
console.log('✅ perfil/desempenho/historico: ok');

// ---------- /confronto @fulano ----------
{
  const h = novo();
  const [a, b, c] = [id(51), id(52), id(53)];
  const j = (n, tA, tB, venceuA) => ({ id: n, chatId: CHAT, estado: 'finalizada', vencedor: venceuA ? 'A' : 'B', finalizadaEm: Date.now(),
    timeA: { clube: 'A', jogadores: tA }, timeB: { clube: 'B', jogadores: tB }, stats: {} });
  h.store.data.partidas = {
    1: j(1, [a], [b], true),        // a venceu b
    2: j(2, [a], [b], false),       // b venceu a
    3: j(3, [b, c], [a], true),     // b venceu a de novo (b+c contra a)
    4: j(4, [a, b], [c], true),     // a e b jogaram juntos e ganharam
    5: j(5, [a], [c], true),        // não envolve b
  };
  assert.match(h.txt(h.diz(a, '/confronto')), /Marque a pessoa/);
  assert.match(h.txt(h.diz(a, '/confronto @eu', { mentions: [a] })), /outra pessoa/);
  const rs = h.diz(a, '/confronto @b', { mentions: [b] });
  const t = h.txt(rs);
  assert.match(t, /Partidas: 3/);
  assert.match(t, new RegExp('Vitórias de @' + a.split('@')[0] + ': 1'));
  assert.match(t, new RegExp('Vitórias de @' + b.split('@')[0] + ': 2'));
  assert.match(t, /33%/);
  assert.match(t, /Já jogaram juntos: 1 partida\(s\), 1 vitória\(s\)/);
  assert.deepStrictEqual(rs[0].mentions.sort(), [a, b].sort());
  // visto do outro lado, os números se invertem; respondendo a mensagem também vale
  assert.match(h.txt(h.diz(b, '/confronto', { quoted: { senderId: a } })), /Partidas: 3/);
  // quem nunca se enfrentou
  assert.match(h.txt(h.diz(b, '/confronto @c', { mentions: [id(99)] })), /Ainda não se enfrentaram/);
}
console.log('✅ confronto: ok');

// ---------- /reserva ----------
{
  const ADMr = 'adminr@s.whatsapp.net';
  const mk = () => {
    const h = novo(5);
    const dz = (quem, texto, extra = {}) => h.bot.handle({ chatId: CHAT, senderId: quem, senderName: 'n', text: texto, isAdmin: quem === ADMr, mentions: [], ...extra });
    const tx = (rs) => rs.map((r) => r.text || '').join('\n');
    return { ...h, dz, tx, camp: () => h.store.data.campeonatos[h.store.data.ativos[CHAT]] };
  };
  const todos = (camp) => camp.clubes.flatMap((c) => c.jogadores);

  // 1) inscrições com vaga: pede pra entrar de verdade; time cheio -> reserva entra no lugar de quem o admin tirar
  {
    const h = mk();
    h.dz(ADMr, '/iniciarcampx2'); h.dz(ADMr, '7'); h.dz(ADMr, '5'); // Serie A, 4 clubes de 2
    const camp = h.camp();
    assert.match(h.tx(h.dz(id(60), '/reserva')), /ainda tem vaga livre/, 'com vaga livre, não vira reserva');
    assert.strictEqual((camp.reservas || []).length, 0);
    const nomes = camp.clubes.map((c) => c.nome);
    for (let i = 0; i < 7; i++) h.dz(id(70 + i), nomes[Math.floor(i / 2)]); // 7 de 8 (um time com vaga)
    assert.match(h.tx(h.dz(id(60), '/reserva')), /ainda tem vaga livre/);
    h.dz(id(77), nomes[3]); // completa: o camp começa
    assert.strictEqual(h.camp().status, 'andamento');
    // em andamento: /reserva entra na fila
    assert.match(h.tx(h.dz(id(60), '/reserva')), /entrou como \*reserva\* \(1º da fila\)/);
    assert.match(h.tx(h.dz(id(60), '/reserva')), /já é reserva/);
    assert.match(h.tx(h.dz(id(70), '/reserva')), /já está jogando/);
    h.dz(id(61), '/reserva');
    assert.match(h.tx(h.dz(id(62), '/reservas')), /1\. @5511900000060[\s\S]*2\. @5511900000061/);
    // admin tira o jogador 70: o 1º reserva (60) entra no mesmo clube, inclusive nas partidas
    const clube = h.camp().clubes.find((c) => c.jogadores.includes(id(70)));
    const rs = h.dz(ADMr, '/removertime @x', { mentions: [id(70)] });
    assert.match(h.tx(rs), /entrou no lugar/);
    assert.ok(clube.jogadores.includes(id(60)) && !clube.jogadores.includes(id(70)));
    assert.deepStrictEqual(h.camp().reservas, [id(61)]);
    const partida = Object.values(h.store.data.partidas).find((p) => [p.timeA, p.timeB].some((t) => t.clube === clube.nome));
    const lado = [partida.timeA, partida.timeB].find((t) => t.clube === clube.nome);
    assert.ok(lado.jogadores.includes(id(60)) && !lado.jogadores.includes(id(70)), 'a partida também ganhou o reserva');
    // sem reserva: o time joga com menos gente
    h.dz(ADMr, '/removertime @x', { mentions: [id(61)] }); // era reserva: só sai da fila
    assert.strictEqual(h.camp().reservas.length, 0);
    const clube2 = h.camp().clubes.find((c) => c.jogadores.includes(id(71)));
    assert.match(h.tx(h.dz(ADMr, '/removertime @x', { mentions: [id(71)] })), /removido do/);
    assert.ok(!clube2.jogadores.includes(id(71)));
    // sair da fila
    h.dz(id(80), '/reserva');
    assert.match(h.tx(h.dz(id(80), '/sairreserva')), /saiu da lista de reservas/);
  }

  // 2) camp aberto: quem sobra vira reserva, e o reserva entra se alguém sair antes de fechar
  {
    const h = mk();
    h.dz(ADMr, '/campabertox2'); h.dz(ADMr, '7'); h.dz(ADMr, '5'); // 4 clubes x 2 = 8 vagas
    const camp = h.camp();
    assert.strictEqual(camp.status, 'inscricoes');
    for (let i = 0; i < 7; i++) h.dz(id(90 + i), 'vou jogar');
    assert.strictEqual(camp.inscritos.length, 7);
    assert.match(h.tx(h.dz(id(40), '/reserva')), /ainda tem vaga livre/);
    h.dz(id(97), 'vou jogar'); // 8/8: fecha e sorteia
    assert.strictEqual(h.camp().status, 'andamento');
    assert.strictEqual(todos(h.camp()).length, 8);
    h.dz(id(40), '/reserva');
    const alvo = todos(h.camp())[0];
    h.dz(ADMr, '/removertime @x', { mentions: [alvo] });
    assert.ok(todos(h.camp()).includes(id(40)), 'o reserva entrou no time de quem saiu');
  }
}
console.log('✅ reservas: ok');

// ---------- /listatimes depois do camp fechar + /votacao bloqueada com camp rolando ----------
{
  const ADMl = 'adminl@s.whatsapp.net';
  const h = novo(9);
  const dz = (quem, texto, extra = {}) => h.bot.handle({ chatId: CHAT, senderId: quem, senderName: 'n', text: texto, isAdmin: quem === ADMl, mentions: [], ...extra });
  const tx = (rs) => rs.map((r) => r.text || '').join('\n');
  // sem camp: /votacao abre normalmente e /listatimes avisa
  assert.match(tx(dz(MEMBRO, '/listatimes')), /Não tem campeonato rolando/);
  dz(ADMl, '/iniciarcampx2'); dz(ADMl, '7'); dz(ADMl, '5');
  const camp = () => h.store.data.campeonatos[h.store.data.ativos[CHAT]];
  // em configuração/inscrições: votação bloqueada
  assert.match(tx(dz(ADMl, '/votacao')), /tem campeonato rolando/);
  assert.ok(!dz(ADMl, '/votacao').some((r) => r.enquete || r.grupoManual), 'nada de enquete nem de fechar o grupo');
  const nomes = camp().clubes.map((c) => c.nome);
  for (let i = 0; i < 8; i++) dz(id(100 + i), nomes[Math.floor(i / 2)]);
  assert.strictEqual(camp().status, 'andamento');
  // inscrições fechadas: /listatimes e /listacamp mostram os jogos, com os jogadores marcados
  for (const c of ['/listatimes', '/listacamp']) {
    const rs = dz(MEMBRO, c);
    const t = tx(rs);
    assert.match(t, /jogos? em aberto/);
    assert.match(t, /⏳ \*1\)\*/);
    assert.match(t, /esperando alguém mandar \*cria\*/);
    assert.ok(rs[0].mentions.length === 8 && rs[0].mentions.includes(id(100)), `${c} marca quem joga`);
  }
  // a votação continua bloqueada, agora citando os jogos sem vitória confirmada
  assert.match(tx(dz(ADMl, '/votacao')), /2 jogo\(s\) sem vitória confirmada/);
  // com o camp cancelado, a votação volta a abrir
  dz(ADMl, '/cancelar');
  assert.ok(dz(ADMl, '/votacao').some((r) => r.enquete), 'sem camp, a votação abre');
}
console.log('✅ listatimes em andamento / votacao bloqueada: ok');

// ---------- /removertime eu (admin sai do próprio time) ----------
{
  const ADMe = 'admine@s.whatsapp.net';
  const h = novo(13);
  const dz = (quem, texto, extra = {}) => h.bot.handle({ chatId: CHAT, senderId: quem, senderName: 'n', text: texto, isAdmin: quem === ADMe, mentions: [], ...extra });
  const tx = (rs) => rs.map((r) => r.text || '').join('\n');
  dz(ADMe, '/iniciarcampx2'); dz(ADMe, '7'); dz(ADMe, '5');
  const camp = () => h.store.data.campeonatos[h.store.data.ativos[CHAT]];
  const nomes = camp().clubes.map((c) => c.nome);
  dz(ADMe, nomes[0]); dz(id(120), nomes[0]); dz(id(121), nomes[1]);
  assert.ok(camp().clubes[0].jogadores.includes(ADMe));
  assert.match(tx(dz(id(120), '/removertime eu')), /Só admin/, 'não-admin continua sem poder');
  const rs = dz(ADMe, '/removertime eu');
  assert.match(tx(rs), /saiu do/);
  assert.ok(!camp().clubes[0].jogadores.includes(ADMe) && camp().clubes[0].jogadores.includes(id(120)));
  assert.match(tx(dz(ADMe, '/removertime eu')), /não está em nenhum time/);
  // atalho /RM (maiúsculas também): remove os outros e a si mesmo
  assert.match(tx(dz(ADMe, '/RM @x', { mentions: [id(121)] })), /removido do/);
  assert.ok(!camp().clubes.some((c) => c.jogadores.includes(id(121))));
  dz(ADMe, nomes[1]);
  assert.ok(camp().clubes[1].jogadores.includes(ADMe));
  assert.match(tx(dz(ADMe, '/rm eu')), /saiu do/);
  assert.ok(!camp().clubes[1].jogadores.includes(ADMe));
  assert.match(tx(dz(id(120), '/RM @x', { mentions: [id(120)] })), /Só admin/);
}
console.log('✅ removertime eu: ok');

// ---------- camp com 3 times (triangular) + /completar ----------
{
  const ADMc = 'admc@s.whatsapp.net';
  const h = novo(14);
  const dz = (quem, texto, extra = {}) => h.bot.handle({ chatId: CHAT, senderId: quem, senderName: 'n', text: texto, isAdmin: quem === ADMc, mentions: [], ...extra });
  const tx = (rs) => rs.map((r) => r.text || '').join('\n');
  dz(ADMc, '/iniciarcampx3'); dz(ADMc, '7'); dz(ADMc, '7');
  const camp = () => h.store.data.campeonatos[h.store.data.ativos[CHAT]];
  assert.equal(camp().clubes.length, 3, 'opção 7 = 3 times');
  const nomes = camp().clubes.map((c) => c.nome);
  [200, 201, 202].forEach((n) => dz(id(n), nomes[0]));
  [203, 204, 205].forEach((n) => dz(id(n), nomes[1]));
  // quem já falou no grupo e quem tem histórico não entram; o bot só pega quem nunca falou
  h.bot.contarMensagem(CHAT, id(300)); h.bot.contarMensagem(CHAT, id(301));
  const membros = [200, 201, 202, 203, 204, 205, 300, 301, 400, 401, 402].map((n) => ({ id: id(n), formas: [id(n)] }));
  assert.match(tx(dz(id(200), '/completar', { membros })), /Só quem iniciou/, 'jogador comum não completa');
  const rs = dz(ADMc, '/completar', { membros });
  const t3 = camp().clubes[2].jogadores.map((j) => j.split('@')[0]).sort();
  assert.deepEqual(t3, [id(400), id(401), id(402)].map((j) => j.split('@')[0]).sort(), 'só entram os 3 sem histórico');
  assert.equal(camp().status, 'andamento', 'completou e começou');
  assert.match(tx(rs), /Completei 3 vagas/);
  assert.equal(camp().partidas.length + 0, 1, 'com 3 times: 1 jogo e 1 folga');
  assert.equal(camp().passaram.length, 1);
  // vitória confirmada: marca o time que ganhou e o que perdeu; a lista marca os classificados (inclusive quem folgou)
  {
    const pt = h.store.data.partidas[camp().partidas[0]] || camp().partidas[0];
    // antes de acabar o jogo: o time que folgou já está classificado e a lista marca todos os jogadores dele
    const folgou = camp().clubes.find((c) => c.nome === camp().passaram[0]);
    const l = dz(ADMc, '/listatimes').find((r) => /Já classificados/.test(r.text || ''));
    assert.ok(l, 'lista mostra os classificados');
    for (const j of folgou.jogadores) {
      assert.ok(l.mentions.includes(j) && l.text.includes('@' + j.split('@')[0]), 'marca quem já está classificado');
    }
    const ganhador = pt.timeA.jogadores[0];
    const rv = dz(ADMc, '/vitoria @x', { mentions: [ganhador] });
    const fim = rv.find((r) => /FIM DE JOGO/.test(r.text || ''));
    assert.ok(fim, 'mensagem de fim de jogo');
    for (const j of [...pt.timeA.jogadores, ...pt.timeB.jogadores]) {
      assert.ok(fim.mentions.includes(j), 'marca todo mundo dos dois times');
      assert.ok(fim.text.includes('@' + j.split('@')[0]), 'e escreve a marcação no texto');
    }
    assert.match(fim.text, /Eliminado/);
  }
  // sem gente suficiente sem histórico: não completa
  const h2 = novo(15);
  const dz2 = (quem, texto, extra = {}) => h2.bot.handle({ chatId: CHAT, senderId: quem, senderName: 'n', text: texto, isAdmin: quem === ADMc, mentions: [], ...extra });
  dz2(ADMc, '/iniciarcampx3'); dz2(ADMc, '7'); dz2(ADMc, '7');
  const c2 = () => h2.store.data.campeonatos[h2.store.data.ativos[CHAT]];
  const n2 = c2().clubes.map((c) => c.nome);
  [200, 201, 202].forEach((n) => dz2(id(n), n2[0])); [203, 204, 205].forEach((n) => dz2(id(n), n2[1]));
  h2.bot.contarMensagem(CHAT, id(400));
  const m2 = [200, 201, 202, 203, 204, 205, 400, 401, 402].map((n) => ({ id: id(n), formas: [id(n)] }));
  assert.match(tx(dz2(ADMc, '/completar', { membros: m2 })), /só tem 2 pessoas/);
  assert.equal(c2().status, 'inscricoes');
}
console.log('✅ camp com 3 times + /completar: ok');

// ---------- /preencherboot: escreve "/at @fulano time" do outro bot ----------
{
  const ADMb = 'admb@s.whatsapp.net';
  const h = novo(16);
  const dz = (quem, texto, extra = {}) => h.bot.handle({ chatId: CHAT, senderId: quem, senderName: quem === ADMb ? 'adm' : undefined, text: texto, isAdmin: quem === ADMb, mentions: [], ...extra });
  const tx = (rs) => rs.map((r) => r.text || '').join('\n');
  h.bot.contarMensagem(CHAT, id(500));
  const membros = [ADMb, id(500), id(600), id(601), id(602)].map((x) => ({ id: x, formas: [x] }));
  assert.match(tx(dz(id(600), '/preencherboot 2 Flamengo', { membros })), /Só admin/);
  assert.match(tx(dz(ADMb, '/preencherboot', { membros })), /Use assim/);
  const rs = dz(ADMb, '/preencher boot 2 Real Madrid', { membros });
  const ats = rs.filter((r) => /^\/at /.test(r.text || ''));
  assert.equal(ats.length, 2, 'um /at por vaga');
  assert.ok(rs.findIndex((r) => r.grupoManual === 'fechar') === 0, 'fecha o grupo antes de mandar os /at');
  for (const a of ats) {
    assert.match(a.text, /^\/at @\S+ Real Madrid$/);
    assert.equal(a.mentions.length, 1);
    assert.ok(a.espera > 0, 'pausa entre as mensagens');
    assert.ok([id(600), id(601), id(602)].includes(a.mentions[0]), 'só quem não tem histórico (nem o admin, nem quem já falou)');
  }
  assert.notEqual(ats[0].mentions[0], ats[1].mentions[0]);
  // quem já foi colocado não é sorteado de novo
  const r2 = dz(ADMb, '/preencherboot 2 Real Madrid', { membros });
  assert.match(tx(r2), /só achei 1/);
  assert.equal(rs.concat(r2).filter((r) => /^\/at /.test(r.text || '')).length, 2);
}
console.log('✅ /preencherboot: ok');

// ---------- /adicionar (alguém num time) e /voltar ----------
{
  const ADMa = 'adma@s.whatsapp.net';
  const h = novo(17);
  const dz = (quem, texto, extra = {}) => h.bot.handle({ chatId: CHAT, senderId: quem, senderName: 'n', text: texto, isAdmin: quem === ADMa, mentions: [], ...extra });
  const tx = (rs) => rs.map((r) => r.text || '').join('\n');
  dz(ADMa, '/iniciarcampx2'); dz(ADMa, '7'); dz(ADMa, '5');
  const camp = () => h.store.data.campeonatos[h.store.data.ativos[CHAT]];
  const nomes = camp().clubes.map((c) => c.nome);
  const em = (i) => camp().clubes[i].jogadores;
  dz(ADMa, nomes[0]); dz(id(130), nomes[0]); dz(id(131), nomes[1]);
  assert.match(tx(dz(id(131), '/adicionar @x ' + nomes[1], { mentions: [id(132)] })), /Só admin/);
  assert.match(tx(dz(ADMa, '/adicionar @x ' + nomes[1], { mentions: [id(132)] })), /adicionado ao/);
  assert.deepEqual(em(1), [id(131), id(132)]);
  assert.match(tx(dz(ADMa, '/adicionar @x ' + nomes[2], { mentions: [id(132)] })), /já está no/);
  assert.match(tx(dz(ADMa, '/adicionar @x ' + nomes[1], { mentions: [id(133)] })), /completo/);
  // /adicionar com gols continua sendo a soma de estatísticas
  assert.doesNotMatch(tx(dz(ADMa, '/adicionar @x 2 gols', { mentions: [id(133)] })), /adicionado ao/);
  // sair do próprio time e voltar
  assert.match(tx(dz(id(150), '/voltar')), /não saiu de nenhum/);
  dz(ADMa, '/removertime eu');
  assert.ok(!em(0).includes(ADMa));
  assert.match(tx(dz(ADMa, '/voltar')), /voltou pro/);
  assert.ok(em(0).includes(ADMa));
  // tirado por um admin: também pode voltar sozinho (mesmo time) ou escolher outro com vaga
  dz(ADMa, '/RM @x', { mentions: [id(130)] });
  assert.match(tx(dz(id(130), '/voltar')), /voltou pro/);
  assert.ok(em(0).includes(id(130)));
  dz(ADMa, '/RM @x', { mentions: [id(130)] });
  assert.match(tx(dz(id(130), '/voltar ' + nomes[1])), /completo/); // outro time, mas sem vaga
  assert.match(tx(dz(id(130), '/voltar ' + nomes[2])), /entrou no/);
  assert.ok(em(2).includes(id(130)) && !em(0).includes(id(130)), 'escolheu outro time');
  assert.match(tx(dz(ADMa, '/adicionar @x ' + nomes[0], { mentions: [id(130)] })), /já está no/);
  dz(ADMa, '/RM @x', { mentions: [id(130)] });
  assert.match(tx(dz(ADMa, '/adicionar @x', { mentions: [id(130)] })), /adicionado ao/); // admin devolve ao último time
  assert.ok(em(2).includes(id(130)));
  dz(ADMa, '/RM @x', { mentions: [id(130)] }); dz(id(130), '/voltar ' + nomes[0]);
  assert.ok(em(0).includes(id(130)), 'volta pro primeiro time de novo');
  // vaga ocupada: não volta
  dz(ADMa, '/removertime eu'); dz(id(140), nomes[0]);
  assert.match(tx(dz(ADMa, '/voltar')), /está completo/);
  dz(ADMa, '/RM @x', { mentions: [id(140)] });
  dz(ADMa, '/voltar');
  assert.ok(em(0).includes(ADMa));
  // fecha os outros times e começa; depois, com o camp rolando, tira e devolve alguém
  dz(id(134), nomes[2]); dz(id(135), nomes[2]); dz(id(136), nomes[3]); dz(id(137), nomes[3]);
  assert.equal(camp().status, 'andamento');
  dz(ADMa, '/RM @x', { mentions: [id(136)] });
  assert.ok(!em(3).includes(id(136)));
  const rs = dz(ADMa, '/adicionar @x', { mentions: [id(136)] });
  assert.match(tx(rs), /adicionado ao/);
  assert.ok(em(3).includes(id(136)), 'voltou com o camp rolando');
  const jogos = Object.values(h.store.data.partidas).filter((p) => p.estado !== 'finalizada');
  const lado = jogos.flatMap((p) => [p.timeA, p.timeB]).find((l) => l.clube === nomes[3]);
  if (lado) assert.ok(lado.jogadores.includes(id(136)), 'o jogo em andamento também ganhou o jogador de volta');
  // sem camp aberto de times: erro claro
  assert.match(tx(dz(ADMa, '/adicionar')), /Use assim/);
}
console.log('✅ /adicionar e /voltar: ok');
