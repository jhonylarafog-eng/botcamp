// Jogos: Quiz de futebol, Cidade Dorme e Adivinha o Lugar. Rode com: npm test
const assert = require('assert');
const { Store } = require('../src/store');
const { Bot } = require('../src/game');
const { PERGUNTAS, FACEIS, DIFICEIS } = require('../src/quiz_dados');
const { LUGARES } = require('../src/lugares_dados');
const { bate } = require('../src/jogos');

const CHAT = 'grupo@g.us';
const id = (n) => `55119000000${String(n).padStart(2, '0')}@s.whatsapp.net`;
const ADMIN = 'admin@s.whatsapp.net';

function novo() {
  let seed = 7;
  const rng = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
  const store = new Store(null);
  const bot = new Bot(store, { rng });
  const timers = [];
  bot.jogos.agendar = (ms, fn) => timers.push({ ms, fn });
  bot.jogos.definir('cidade', true); bot.jogos.definir('lugares', true); // nos testes todos ligados (o padrão é desligado)
  const diz = (quem, texto, extra = {}) => {
    const rs = bot.handle({ chatId: CHAT, senderId: quem, senderName: quem.split('@')[0], text: texto, isAdmin: quem === ADMIN, ...extra });
    return rs;
  };
  const txt = (rs) => rs.map((r) => r.text).join('\n---\n');
  const dms = (rs) => rs.filter((r) => r.privadoPara);
  const g = () => bot.jogos.get(CHAT);
  // jogador manda comando no privado
  const priv = (quem, texto) => bot.privado({ tentativas: [{ chatId: CHAT, formas: [quem] }], text: texto });
  const vencerUltimo = () => { const t = timers[timers.length - 1]; return bot.jogos.vencer(CHAT, g() && g().token); };
  return { bot, store, diz, txt, dms, g, priv, timers, vencerUltimo };
}

// ---------- comparação de respostas ----------
assert.ok(bate('Acho que é o Pelé', ['Pelé', 'Pele']));
assert.ok(bate('neymar', ['Neymar']));
assert.ok(bate('mesi', ['Messi']), 'erro de 1 letra em palavra longa vale');
assert.ok(!bate('maradona', ['Messi']));
assert.ok(!bate('eu acho que talvez seja aquele jogador argentino que ganhou a copa de 2022 com a seleção', ['Messi']), 'texto longo não conta');
assert.ok(bate('praia', ['Praia']) && !bate('praiano', ['Praia'], { fuzzy: false }));

// ---------- dados ----------
assert.ok(FACEIS.length >= 50 && DIFICEIS.length >= 90 && LUGARES.length >= 50);
assert.strictEqual(new Set(DIFICEIS.map((q) => q.p)).size, DIFICEIS.length, 'sem pergunta repetida');
for (const q of PERGUNTAS) assert.ok(q.p && q.r.length >= 1, q.p);

// ---------- 1) QUIZ ----------
{
  const h = novo();
  let rs = h.diz(id(1), '/quiz 3');
  assert.match(h.txt(rs), /Só admin/);
  rs = h.diz(ADMIN, '/quiz 3');
  assert.ok(rs[0].todos, 'o início marca todo mundo');
  assert.match(rs[0].text, /Pessoal, vai começar o \*Quiz de Futebol\*/);
  assert.match(rs[1].text, /Pergunta 1\/3/);
  assert.match(h.txt(h.diz(ADMIN, '/quiz')), /Já tem/);
  for (let i = 0; i < 3; i++) {
    const q = PERGUNTAS[h.g().ordem[h.g().i]];
    assert.strictEqual(h.diz(id(2), 'sei lá').length, 0); // errado: silêncio
    const quem = i === 1 ? id(3) : id(2);
    rs = h.diz(quem, q.r[0]);
    assert.match(rs[0].text, /acertou/);
  }
  assert.strictEqual(h.g(), null, 'acabou');
  assert.match(h.txt(rs), /FIM DO QUIZ/);
  assert.match(h.txt(rs), /venceu/);
}
// quiz: níveis (padrão difícil, facil e misto)
{
  const h = novo();
  h.diz(ADMIN, '/quiz 5');
  assert.strictEqual(h.g().nivel, 'dificil');
  assert.ok(h.g().ordem.every((i) => i >= FACEIS.length), 'padrão só tem difíceis');
  h.diz(ADMIN, '/cancelarjogo');
  const rs = h.diz(ADMIN, '/quiz 5 facil');
  assert.ok(h.g().ordem.every((i) => i < FACEIS.length), 'facil só tem fáceis');
  assert.match(rs[0].text, /fáceis/);
  h.diz(ADMIN, '/cancelarjogo');
  h.diz(ADMIN, '/quiz misto 8');
  assert.strictEqual(h.g().nivel, 'misto');
  assert.strictEqual(h.g().ordem.length, 8);
  h.diz(ADMIN, '/cancelarjogo');
  // todas as respostas dos difíceis são aceitas pelo próprio texto
  for (const q of DIFICEIS) assert.ok(bate(q.r[0], q.r), q.p);
}
// quiz: não repete pergunta entre um quiz e outro; só recomeça quando acabam todas
{
  const h = novo();
  const feitas = [];
  const rodar = (n) => {
    h.diz(ADMIN, `/quiz ${n}`);
    const lote = h.g().ordem.map((i) => PERGUNTAS[i].p);
    const antes = h.g().ordem.length;
    for (let k = 0; k < antes; k++) h.bot.jogos.vencer(CHAT, h.g() && h.g().token); // tempo esgota, vai passando
    return lote;
  };
  const a1 = rodar(10); const a2 = rodar(10); const a3 = rodar(10);
  const todas = [...a1, ...a2, ...a3];
  assert.strictEqual(new Set(todas).size, 30, 'três quizzes seguidos sem nenhuma repetida');
  assert.strictEqual(h.g(), null);
  // esgota o banco difícil: continua funcionando e volta a repetir só depois de acabar
  const total = DIFICEIS.length;
  let vistasTot = new Set(todas);
  let guard = 0;
  while (vistasTot.size < total && guard++ < 40) rodar(10).forEach((p) => vistasTot.add(p));
  assert.strictEqual(vistasTot.size, total, 'passou por todas as perguntas antes de repetir');
  const depois = rodar(10);
  assert.strictEqual(depois.length, 10, 'depois de esgotar, recomeça normalmente');
  assert.strictEqual(new Set(depois).size, 10, 'e continua sem repetir dentro do mesmo quiz');
  // outro grupo tem a sua própria memória
  const outro = h.bot.jogos.sortearPerguntas('outro@g.us', require('../src/quiz_dados').INDICES.dificil, 10);
  assert.strictEqual(outro.length, 10);
}
// quiz: tempo esgotado e pular
{
  const h = novo();
  h.diz(ADMIN, '/quiz 3');
  const rs = h.vencerUltimo();
  assert.match(h.txt(rs), /Acabou o tempo/);
  assert.match(h.txt(rs), /Pergunta 2\/3/);
  const rs2 = h.diz(ADMIN, '/pular');
  assert.match(h.txt(rs2), /Pergunta 3\/3/);
  h.diz(ADMIN, '/cancelarjogo');
  assert.strictEqual(h.g(), null);
}

// ---------- 2) CIDADE DORME ----------
{
  const h = novo();
  let rs = h.diz(ADMIN, '/cidadedorme');
  assert.ok(rs[0].todos && /Pessoal, vai começar a \*Cidade Dorme\*/.test(rs[0].text));
  for (let i = 1; i <= 4; i++) h.diz(id(i), 'eu');
  assert.match(h.txt(h.diz(ADMIN, '/iniciarjogo')), /pelo menos 5/);
  h.diz(id(5), '/entrar');
  assert.match(h.txt(h.diz(id(5), 'eu')), /já está dentro/);
  rs = h.diz(ADMIN, '/iniciarjogo');
  assert.strictEqual(h.dms(rs).filter((r) => /Você é/.test(r.text)).length, 5, 'cada um recebe o papel no privado');
  const papeis = h.g().jogadores.map((p) => p.papel);
  assert.strictEqual(papeis.filter((p) => p === 'assassino').length, 1);
  assert.ok(papeis.includes('detetive') && papeis.includes('medico'));
  assert.ok(!rs.filter((r) => !r.privadoPara).some((r) => /Você é/.test(r.text)), 'o papel de cada um não aparece no grupo');
  assert.strictEqual(h.g().fase, 'noite');

  const J = h.g().jogadores;
  const ass = J.find((p) => p.papel === 'assassino');
  const med = J.find((p) => p.papel === 'medico');
  const det = J.find((p) => p.papel === 'detetive');
  const cid = J.filter((p) => p.papel === 'cidadao');
  const num = (p) => J.indexOf(p) + 1;

  // aceita "n7" além de "7"
  assert.match(h.dms(h.priv(ass.id, `/matar n${num(ass) === 1 ? 2 : 1}`))[0].text, /Registrado|parceiro/);
  // quem não pode, não faz
  assert.match(h.dms(h.priv(cid[0].id, `/matar ${num(cid[1])}`))[0].text, /Você não pode/);
  assert.match(h.dms(h.priv(ass.id, `/matar ${num(ass)}`))[0].text, /parceiro/);
  // noite 1: assassino mata cidadão 0, médico salva o mesmo → ninguém morre
  h.priv(ass.id, `/matar ${num(cid[0])}`);
  let r = h.priv(det.id, `/investigar ${num(ass)}`);
  assert.match(r[0].text, /ASSASSINO/);
  r = h.priv(med.id, `/salvar ${num(cid[0])}`);
  assert.match(h.txt(r), /AMANHECEU/);
  assert.match(h.txt(r), /médico salvou/);
  assert.strictEqual(h.g().fase, 'dia');

  // dia: todos votam no assassino → eliminado, cidade vence
  const vivos = J.filter((p) => p.vivo);
  let ultimo;
  for (const p of vivos) {
    if (p === ass) { ultimo = h.diz(p.id, `/votar ${num(med)}`); continue; }
    ultimo = h.diz(p.id, `/votar ${num(ass)}`);
  }
  assert.match(h.txt(ultimo), /A CIDADE VENCEU/);
  assert.strictEqual(h.g(), null);
}
// cidade dorme: assassinos vencem; fora do jogo não dá pra votar; /apurar do admin
{
  const h = novo();
  h.diz(ADMIN, '/cidadedorme');
  for (let i = 1; i <= 5; i++) h.diz(id(i), 'eu');
  h.diz(ADMIN, '/iniciarjogo');
  const g = h.g();
  const ass = g.jogadores.find((p) => p.papel === 'assassino');
  const outros = () => g.jogadores.filter((p) => p.vivo && p !== ass);
  const num = (p) => g.jogadores.indexOf(p) + 1;
  assert.ok(!/Agora não tem votação|Você não está nesse jogo/.test(h.txt(h.diz(id(9), '/votar 1'))), '/votar fora da votação fica com o Puskas');
  // noite 1 sem salvar: mata quem não é médico/detetive (se houver) senão qualquer um
  for (let rodada = 0; rodada < 4 && h.g(); rodada++) {
    if (g.fase === 'noite') {
      const alvo = outros().find((p) => p.papel === 'cidadao') || outros()[0];
      h.priv(ass.id, `/matar ${num(alvo)}`);
      // força o fim da noite pelo prazo (médico/detetive vivos não agiram)
      if (h.g() && g.fase === 'noite') h.bot.jogos.vencer(CHAT, g.token);
    }
    if (h.g() && g.fase === 'dia') {
      assert.match(h.txt(h.diz(ADMIN, '/apurar')), /Ninguém votou/);
    }
  }
  assert.strictEqual(h.g(), null, 'terminou com vitória dos assassinos');
}
// cidade dorme: prazo da noite avança sozinho e o estado sobrevive ao reinício (rearmar)
{
  const h = novo();
  h.diz(ADMIN, '/cidadedorme');
  for (let i = 1; i <= 5; i++) h.diz(id(i), 'eu');
  h.diz(ADMIN, '/iniciarjogo');
  const antes = h.timers.length;
  h.bot.jogos.rearmar();
  assert.ok(h.timers.length > antes, 'rearmar agenda de novo');
  const rs = h.timers[h.timers.length - 1].fn();
  assert.match(h.txt(rs), /AMANHECEU/);
}

// ---------- 3) ADIVINHA O LUGAR ----------
{
  const h = novo();
  let rs = h.diz(ADMIN, '/lugares');
  assert.ok(rs[0].todos && /Pessoal, vai começar o \*Adivinha o Lugar\*/.test(rs[0].text));
  h.diz(id(1), 'eu'); h.diz(id(2), 'eu');
  assert.match(h.txt(h.diz(ADMIN, '/iniciarjogo')), /pelo menos 3/);
  h.diz(id(3), 'eu');
  rs = h.diz(ADMIN, '/iniciarjogo');
  const privs = h.dms(rs);
  assert.ok(privs.filter((r) => /lugar secreto/.test(r.text)).length === 3);
  // o grupo nunca vê o nome dos lugares
  const g = h.g();
  const grupoTxt = rs.filter((r) => !r.privadoPara).map((r) => r.text).join('\n');
  for (const p of g.jogadores) assert.ok(!grupoTxt.includes(LUGARES[g.lugares[p.id]].nome));
  // rodada 1: o narrador descreve, outro acerta
  const rodada = () => {
    const narr = g.ordem[g.vez];
    const lugar = LUGARES[g.lugares[narr]];
    const outro = g.ordem.find((x) => x !== narr);
    return { narr, lugar, outro };
  };
  let { narr, lugar, outro } = rodada();
  assert.strictEqual(h.diz(narr, 'é um lugar bem movimentado, tem muita gente').length, 0);
  assert.strictEqual(h.diz(outro, 'hmm talvez a lua').length, 0);
  rs = h.diz(outro, lugar.nome);
  assert.match(rs[0].text, /acertou/);
  assert.strictEqual(g.pontos[outro], 1);
  // rodada 2: narrador escorrega e fala o nome → anulado
  ({ narr, lugar, outro } = rodada());
  rs = h.diz(narr, `é tipo ${lugar.nome} sabe`);
  assert.match(h.txt(rs), /falou o nome/);
  // rodada 3: tempo esgota → fim e ranking
  ({ narr, lugar } = rodada());
  rs = h.vencerUltimo();
  assert.match(h.txt(rs), /FIM DO ADIVINHA O LUGAR/);
  assert.match(h.txt(rs), /venceu/);
  assert.strictEqual(h.g(), null);
  // /meulugar no privado depois de acabar não responde
}
// lugares: /meulugar no privado e quem está fora não palpita
{
  const h = novo();
  h.diz(ADMIN, '/lugares');
  for (let i = 1; i <= 3; i++) h.diz(id(i), 'eu');
  h.diz(ADMIN, '/iniciarjogo');
  const g = h.g();
  const r = h.priv(id(1), '/meulugar');
  assert.match(r[0].text, new RegExp(LUGARES[g.lugares[id(1)]].nome.replace(/[()]/g, '.')));
  assert.strictEqual(h.priv(id(99), '/meulugar'), null, 'quem não joga não recebe');
  const narr = g.ordem[g.vez];
  assert.strictEqual(h.diz(id(50), LUGARES[g.lugares[narr]].nome).length, 0, 'fora do jogo não pontua');
  h.diz(ADMIN, '/cancelarjogo');
}

// ---------- lugares extras (marcas e cômodos): caem menos, mas caem ----------
{
  const { PESO_RARO } = require('../src/lugares_dados');
  const nomes = LUGARES.map((l) => l.nome);
  assert.strictEqual(new Set(nomes).size, nomes.length, 'nomes de lugar não se repetem');
  for (const n of ['McDonald\'s', 'Burger King', 'Cozinha', 'Banheiro', 'Privada', 'Sala de estar']) assert.ok(nomes.includes(n), n);
  const h = novo();
  const raros = new Set(LUGARES.map((l, i) => (l.peso < 1 ? i : -1)).filter((i) => i >= 0));
  let sorteados = 0; let rarosSaidos = 0; const vistos = new Set();
  for (let t = 0; t < 400; t++) {
    const s = h.bot.jogos.sortearLugares(5);
    assert.strictEqual(new Set(s).size, 5, 'lugares diferentes no mesmo jogo');
    for (const i of s) { sorteados++; if (raros.has(i)) rarosSaidos++; vistos.add(i); }
  }
  const taxa = rarosSaidos / sorteados;
  const esperada = (raros.size * PESO_RARO) / (raros.size * PESO_RARO + (LUGARES.length - raros.size));
  assert.ok(taxa > 0.04 && taxa < esperada + 0.08, `taxa de extras ${taxa.toFixed(2)} (esperada ~${esperada.toFixed(2)})`);
  assert.ok(taxa < raros.size / LUGARES.length, 'caem menos que se fossem iguais aos comuns');
  assert.ok([...raros].every((i) => vistos.has(i)), 'todos os extras chegam a cair');
  // acertos com grafias comuns
  const q = (nome) => LUGARES.find((l) => l.nome === nome).aliases;
  assert.ok(bate('é o mcdonalds', q("McDonald's")) && bate('mequi', q("McDonald's")) && bate('burguer king', q('Burger King')));
  assert.ok(bate('privada', q('Privada')) && bate('banheiro', q('Banheiro')) && !bate('privada', q('Banheiro')));
  assert.ok(bate('sala', q('Sala de estar')) && bate('cozinha', q('Cozinha')));
}

// ---------- /reenviar ----------
{
  const h = novo();
  let agora = 5_000_000;
  h.bot.jogos.agora = () => agora;
  assert.match(h.txt(h.diz(id(1), '/reenviar')), /Não tem jogo/);
  h.diz(ADMIN, '/cidadedorme');
  for (let i = 1; i <= 5; i++) h.diz(id(i), 'eu');
  assert.match(h.txt(h.diz(id(1), '/reenviar')), /Não tem jogo/, 'no lobby ainda não há papel');
  h.diz(ADMIN, '/iniciarjogo');
  assert.match(h.txt(h.diz(id(50), '/reenviar')), /não está nesse jogo/);
  const g = h.g();
  const p = g.jogadores.find((x) => x.papel === 'assassino');
  agora += 60_000;
  let rs = h.diz(p.id, '/reenviar');
  const dms = h.dms(rs);
  assert.ok(dms.some((r) => /Você é \*ASSASSINO\*/.test(r.text) && r.privadoPara === p.id), 'reenvia o papel no privado');
  assert.ok(dms.some((r) => /Noite 1/.test(r.text) && /\/matar N/.test(r.text)), 'e a ação da noite');
  assert.ok(rs.some((r) => !r.privadoPara && /reenviei no seu privado/.test(r.text)), 'avisa no grupo sem revelar o papel');
  assert.ok(!rs.filter((r) => !r.privadoPara).some((r) => /ASSASSINO/.test(r.text)));
  assert.match(h.txt(h.diz(p.id, '/reenviar')), /acabei de reenviar/, 'segura flood');
  agora += 20_000;
  assert.ok(h.dms(h.diz(p.id, '/reenviar')).length >= 1, 'depois da espera reenvia de novo');
  // no privado também
  assert.ok(h.dms(h.priv(p.id, '/reenviar'))[0].text.includes('ASSASSINO'));
  h.diz(ADMIN, '/cancelarjogo');
  // lugares
  h.diz(ADMIN, '/lugares');
  for (let i = 1; i <= 3; i++) h.diz(id(i), 'eu');
  h.diz(ADMIN, '/iniciarjogo');
  const gl = h.g();
  agora += 60_000;
  const q = gl.ordem[gl.vez];
  rs = h.diz(q, '/reenviar');
  assert.ok(h.dms(rs).some((r) => r.text.includes(LUGARES[gl.lugares[q]].nome) && /sua vez/.test(r.text)), 'reenvia o lugar e avisa que é a vez');
  assert.ok(!rs.filter((r) => !r.privadoPara).some((r) => r.text.includes(LUGARES[gl.lugares[q]].nome)), 'o grupo não vê o lugar');
  h.diz(ADMIN, '/cancelarjogo');
  // quiz não tem papel
  h.diz(ADMIN, '/quiz 3');
  assert.match(h.txt(h.diz(id(1), '/reenviar')), /Não tem jogo/);
  h.diz(ADMIN, '/cancelarjogo');
}

// ---------- /reenviar só vale para quem está dentro de um jogo em andamento ----------
{
  const h = novo();
  // sem jogo: nada é reenviado, no grupo ou no privado
  assert.strictEqual(h.dms(h.diz(id(1), '/reenviar')).length, 0);
  assert.strictEqual(h.priv(id(1), '/reenviar'), null);
  // Cidade Dorme: inscrições abertas ainda não há papel
  h.diz(ADMIN, '/cidadedorme');
  for (let i = 1; i <= 5; i++) h.diz(id(i), 'eu');
  assert.strictEqual(h.dms(h.diz(id(1), '/reenviar')).length, 0, 'inscrições: sem envio');
  h.diz(ADMIN, '/iniciarjogo');
  // jogando: quem joga recebe só o PRÓPRIO papel; quem está fora não recebe nada
  const alvo = h.g().jogadores[2];
  const rs = h.diz(alvo.id, '/reenviar');
  assert.ok(h.dms(rs).length >= 1 && h.dms(rs).every((r) => r.privadoPara === alvo.id), 'só pro próprio jogador');
  assert.strictEqual(h.dms(h.diz(id(50), '/reenviar')).length, 0, 'fora do jogo (grupo): nada');
  assert.strictEqual(h.priv(id(50), '/reenviar'), null, 'fora do jogo (privado): nada');
  // jogo acabou/cancelado: nada de novo
  h.diz(ADMIN, '/cancelarjogo');
  assert.strictEqual(h.dms(h.diz(alvo.id, '/reenviar')).length, 0, 'jogo acabou: sem envio');
  assert.strictEqual(h.priv(alvo.id, '/reenviar'), null);
  // jogo de lugares: cada um recebe só o seu lugar
  h.diz(ADMIN, '/lugares');
  for (let i = 1; i <= 3; i++) h.diz(id(i), 'eu');
  h.diz(ADMIN, '/iniciarjogo');
  const gl = h.g();
  for (const j of gl.jogadores) {
    const r = h.dms(h.priv(j.id, '/reenviar'));
    assert.ok(r.every((x) => x.privadoPara === j.id && x.text.includes(LUGARES[gl.lugares[j.id]].nome)), 'o lugar certo, pro dono certo');
    for (const outro of gl.jogadores.filter((x) => x !== j)) assert.ok(!r.some((x) => x.text.includes(LUGARES[gl.lugares[outro.id]].nome)), 'nunca o lugar de outro');
  }
  assert.strictEqual(h.priv(id(50), '/reenviar'), null);
  h.diz(ADMIN, '/cancelarjogo');
}

// ---------- quem joga fica fora do atendente (estaJogando) ----------
{
  const h = novo();
  let agora = 1_000_000;
  h.bot.jogos.agora = () => agora;
  h.diz(ADMIN, '/cidadedorme');
  for (let i = 1; i <= 5; i++) h.diz(id(i), 'eu');
  assert.ok(!h.bot.jogos.estaJogando(CHAT, [id(1)]), 'no lobby ainda não cala o atendente');
  h.diz(ADMIN, '/iniciarjogo');
  assert.ok(h.bot.jogos.estaJogando(CHAT, [id(1)]), 'jogando: calado');
  assert.ok(h.bot.jogos.estaJogando(CHAT, ['999@lid', id(3)]), 'qualquer forma do id vale');
  assert.ok(!h.bot.jogos.estaJogando(CHAT, [id(50)]), 'quem não joga fala com o atendente');
  h.g().jogadores[0].vivo = false;
  assert.ok(h.bot.jogos.estaJogando(CHAT, [h.g().jogadores[0].id]), 'morto continua no jogo');
  agora += 5 * 3600_000;
  assert.ok(!h.bot.jogos.estaJogando(CHAT, [id(1)]), 'jogo parado há horas deixa de calar o atendente');
  agora -= 5 * 3600_000;
  h.diz(ADMIN, '/cancelarjogo');
  assert.ok(!h.bot.jogos.estaJogando(CHAT, [id(1)]), 'acabou o jogo: atendente volta');
}
// quiz não cala o atendente (não usa privado)
{
  const h = novo();
  h.diz(ADMIN, '/quiz 3');
  assert.deepStrictEqual(h.bot.jogos.chatsComPrivado(), []);
}

// ---------- liga/desliga ----------
{
  const store = new Store(null);
  const bot = new Bot(store, { rng: () => 0.5 });
  const diz = (quem, texto) => bot.handle({ chatId: CHAT, senderId: quem, senderName: 'x', text: texto, isAdmin: quem === ADMIN });
  const txt = (rs) => rs.map((r) => r.text).join('\n');
  // padrão: os três jogos ligados; nada fica bloqueado
  assert.strictEqual(bot.jogos.ativo('quiz') && bot.jogos.ativo('cidade') && bot.jogos.ativo('lugares'), true);
  assert.ok(diz(ADMIN, '/cidadedorme').some((r) => r.todos), 'cidade dorme abre sem precisar ligar');
  diz(ADMIN, '/cancelarjogo');
  assert.ok(diz(ADMIN, '/lugares').some((r) => r.todos), 'lugares abre sem precisar ligar');
  diz(ADMIN, '/cancelarjogo');
  assert.ok(diz(ADMIN, '/quiz 3').some((r) => r.todos), 'quiz continua ligado');
  diz(ADMIN, '/cancelarjogo');
  // desligado antes (de um jeito que ficou salvo) é religado na ativação, uma vez só
  const velho = new Store(null);
  velho.data.jogosLigados = { cidade: false, lugares: false };
  assert.strictEqual(new Bot(velho, {}).jogos.ativo('cidade'), true);
  assert.strictEqual(new Bot(velho, {}).jogos.ativo('lugares'), true);
  new Bot(velho, {}).jogos.definir('cidade', false);
  assert.strictEqual(new Bot(velho, {}).jogos.ativo('cidade'), false, 'depois da ativação, desligar vale e fica salvo');
  // o admin desliga e o jogo é bloqueado
  diz(ADMIN, '/desligarjogo lugares');
  assert.match(txt(diz(ADMIN, '/lugares')), /desativado por enquanto/);
  assert.match(txt(diz(id(1), '/lugares')), /desativado por enquanto/, 'qualquer um vê o aviso');
  assert.strictEqual(bot.jogos.get(CHAT), null, 'nada foi aberto');
  // só admin liga
  assert.match(txt(diz(id(1), '/ligarjogo lugares')), /Só admin/);
  assert.match(txt(diz(ADMIN, '/ligarjogo')), /Jogos agora/);
  assert.match(txt(diz(ADMIN, '/ligarjogo lugares')), /Ligado: Adivinha o Lugar/);
  assert.ok(diz(ADMIN, '/lugares').some((r) => r.todos), 'ligado: abre');
  // desligar encerra o que estava rolando e volta a bloquear
  assert.match(txt(diz(ADMIN, '/desligarjogo lugares')), /Desligado: Adivinha o Lugar/);
  assert.strictEqual(bot.jogos.get(CHAT), null, 'jogo em andamento foi encerrado');
  assert.match(txt(diz(ADMIN, '/lugares')), /desativado por enquanto/);
  // a escolha fica salva (sobrevive a reinício) e jogos de tipo desligado que sobraram somem ao reconectar
  bot.jogos.definir('cidade', true);
  diz(ADMIN, '/cidadedorme');
  bot.jogos.definir('cidade', false);
  bot.jogos.rearmar();
  assert.strictEqual(bot.jogos.get(CHAT), null);
  assert.strictEqual(bot.jogos.ativo('cidade'), false);
  const bot2 = new Bot(store, { rng: () => 0.5 });
  assert.strictEqual(bot2.jogos.ativo('cidade'), false, 'mesmo store, mesma escolha');
  assert.strictEqual(bot2.jogos.ativo('quiz'), true);
}

// ---------- /desativar e /ativar: só o dono do bot ----------
{
  const store = new Store(null);
  const DONO = '5511988887777@s.whatsapp.net';
  const bot = new Bot(store, { rng: () => 0.5, donos: ['5511988887777'] });
  const diz = (quem, texto, extra = {}) => bot.handle({ chatId: CHAT, senderId: quem, senderName: 'x', text: texto, isAdmin: quem === ADMIN || quem === DONO, ...extra });
  const txt = (rs) => rs.map((r) => r.text).join('\n');
  // admin comum não desativa; só o dono
  assert.match(txt(diz(ADMIN, '/desativar cidade dorme')), /Só o dono/);
  assert.strictEqual(bot.jogos.ativo('cidade'), true);
  assert.match(txt(diz(DONO, '/desativar cidade dorme')), /Desativado pelo dono: Cidade Dorme/);
  assert.strictEqual(bot.jogos.ativo('cidade'), false);
  assert.match(txt(diz(ADMIN, '/cidadedorme')), /desativad/);
  // o admin não consegue ligar de volta
  assert.match(txt(diz(ADMIN, '/ligarjogo cidadedorme')), /só ele pode ativar/i);
  assert.strictEqual(bot.jogos.ativo('cidade'), false);
  // continua desligado depois de reiniciar o bot
  assert.strictEqual(new Bot(store, { donos: ['5511988887777'] }).jogos.ativo('cidade'), false);
  // lugares e quiz também
  diz(DONO, '/desativar lugares'); diz(DONO, '/desativar quiz');
  assert.strictEqual(bot.jogos.ativo('lugares'), false);
  assert.strictEqual(bot.jogos.ativo('quiz'), false);
  assert.match(txt(diz(ADMIN, '/ligarjogo quiz')), /só ele pode ativar/i);
  // só o dono ativa de novo
  assert.match(txt(diz(ADMIN, '/ativar cidade dorme')), /Só o dono/);
  assert.match(txt(diz(DONO, '/ativar cidade dorme')), /Ativado: Cidade Dorme/);
  assert.strictEqual(bot.jogos.ativo('cidade'), true);
  assert.ok(diz(ADMIN, '/cidadedorme').some((r) => r.todos), 'ativado pelo dono: o admin abre o jogo');
  // desativar encerra o jogo que estiver rolando
  diz(DONO, '/desativar cidade dorme');
  assert.strictEqual(bot.jogos.get(CHAT), null, 'jogo em andamento foi encerrado');
  // depois do /ativar, o admin volta a poder usar o /ligarjogo normal
  diz(DONO, '/ativar cidade dorme');
  diz(ADMIN, '/desligarjogo cidadedorme');
  assert.match(txt(diz(ADMIN, '/ligarjogo cidadedorme')), /Ligado: Cidade Dorme/);
  // dono que aparece no grupo com id interno (LID): vale se o número dele vier entre as formas do remetente
  const LID = '123456789012345@lid';
  assert.match(txt(diz(LID, '/desativar quiz', { isAdmin: true })), /Só o dono/, 'LID sozinho não basta');
  assert.match(txt(diz(LID, '/desativar quiz', { isAdmin: true, formasAutor: [LID, DONO] })), /Desativado pelo dono: Quiz/, 'LID com o número do dono nas formas vale');
  diz(DONO, '/ativar quiz');
  // /fechar @fulano: qualquer admin tranca (tira admin de todos menos do marcado); /abrir o dono faz mesmo sem ser admin
  assert.ok(diz(ADMIN, '/fechar @x', { mentions: [ADMIN] }).some((r) => r.trancar && r.trancar.manter[0] === ADMIN), 'qualquer admin tranca (pode se marcar)');
  for (const c of ['/fechar grupo eu', '/fechar eu', '/fechargrupo eu', '/fechar grupo EU']) {
    assert.ok(diz(ADMIN, c).some((r) => r.trancar && r.trancar.manter[0] === ADMIN), `${c}: só quem mandou fica`);
  }
  assert.ok(diz(ADMIN, '/fechar grupo').some((r) => r.grupoManual === 'fechar' && !r.trancar), '/fechar grupo sozinho só fecha');
  assert.match(txt(diz(id(9), '/fechar grupo eu', { isAdmin: false })), /Só admin/);
  assert.match(txt(diz(id(9), '/fechar @x', { mentions: [id(9)], isAdmin: false })), /Só admin/, 'quem não é admin não tranca');
  assert.ok(diz(ADMIN, '/fechar').some((r) => r.grupoManual === 'fechar' && !r.trancar), 'fechar sem marcar continua igual');
  const tr = diz(DONO, '/fechar @x', { mentions: [id(5)] });
  assert.ok(tr.some((r) => r.trancar && r.trancar.manter[0] === id(5)), 'dono tranca marcando quem fica');
  assert.ok(diz(DONO, '/abrir', { isAdmin: false }).some((r) => r.grupoManual === 'abrir'), 'dono abre mesmo rebaixado');
  assert.match(txt(diz(id(9), '/abrir', { isAdmin: false })), /Só admin/);
  // sem donos configurados, ninguém usa
  const sem = new Bot(new Store(null), { rng: () => 0.5 });
  assert.match(sem.handle({ chatId: CHAT, senderId: DONO, senderName: 'x', text: '/desativar quiz', isAdmin: true }).map((r) => r.text).join(''), /Só o dono/);
}
console.log('✅ /desativar e /ativar (dono): ok');

// ---------- ajuda ----------
{
  const h = novo();
  assert.match(h.txt(h.diz(id(1), '/ajuda')), /\/cidadedorme/);
}
// ---------- 4) DESENHO (tipo Gartic) ----------
{
  const { PALAVRAS } = require('../src/desenho_dados');
  const h = novo();
  let rs = h.diz(ADMIN, '/desenho');
  assert.ok(rs[0].todos && /jogo do desenho/.test(rs[0].text), 'abre o lobby do desenho');
  h.diz(id(1), 'eu'); h.diz(id(2), 'eu');
  assert.match(h.txt(h.diz(ADMIN, '/iniciarjogo')), /pelo menos 3/);
  h.diz(id(3), 'eu');
  rs = h.diz(ADMIN, '/iniciarjogo');
  const g = h.g();
  assert.strictEqual(g.tipo, 'desenho');
  const desenhista = g.ordem[0];
  const palavra = PALAVRAS[g.palavra];
  const privs = h.dms(rs);
  assert.strictEqual(privs.length, 1, 'só quem desenha recebe a palavra');
  assert.strictEqual(privs[0].privadoPara, desenhista);
  assert.ok(privs[0].text.includes(palavra.nome));
  assert.ok(!rs.filter((r) => !r.privadoPara).some((r) => r.text.includes(palavra.nome)), 'o grupo não vê a palavra');
  // palpite antes do desenho não vale
  assert.strictEqual(h.diz(id(1) === desenhista ? id(2) : id(1), palavra.nome).length, 0, 'antes da imagem não pontua');
  // quem não é o desenhista não consegue mandar imagem
  assert.strictEqual(h.bot.jogos.aguardandoDesenho([{ chatId: CHAT, formas: [id(99)] }]), null);
  assert.strictEqual(h.bot.jogos.aguardandoDesenho([{ chatId: CHAT, formas: [desenhista] }]), CHAT);
  // imagem chega: posta no grupo, anônima
  const img = { buffer: Buffer.from('x'), mimetype: 'image/jpeg' };
  rs = h.bot.jogos.desenhoRecebido(CHAT, img);
  const post = rs.find((r) => r.imagem);
  assert.ok(post && post.chatId === CHAT && !post.text.includes(desenhista.split('@')[0]), 'postou sem dizer quem desenhou');
  assert.strictEqual(h.g().etapa, 'adivinhando');
  assert.strictEqual(h.bot.jogos.aguardandoDesenho([{ chatId: CHAT, formas: [desenhista] }]), null, 'segunda imagem não vale');
  // palpite errado e certo
  const chute = [id(1), id(2), id(3)].find((x) => x !== desenhista);
  assert.strictEqual(h.diz(chute, 'bicicleta voadora gigante azul').length, 0);
  rs = h.diz(chute, palavra.aliases[palavra.aliases.length - 1]);
  assert.ok(/acertou/.test(h.txt(rs)), 'acertou');
  assert.strictEqual(h.g().pontos[chute], 1);
  assert.strictEqual(h.g().pontos[desenhista], 1, 'quem desenhou também ganha');
  assert.strictEqual(h.g().vez, 1, 'passou pra próxima rodada');
  assert.strictEqual(h.dms(rs).length, 1, 'novo desenhista recebeu a palavra');
}
{
  // desenhista que fala a palavra no grupo perde a vez
  const h = novo();
  h.diz(ADMIN, '/desenho'); [1, 2, 3].forEach((n) => h.diz(id(n), 'eu')); h.diz(ADMIN, '/iniciarjogo');
  const g = h.g(); const d = g.ordem[0]; const pal = require('../src/desenho_dados').PALAVRAS[g.palavra];
  h.bot.jogos.desenhoRecebido(CHAT, { buffer: Buffer.from('x'), mimetype: 'image/png' });
  const rs = h.diz(d, 'é ' + pal.nome);
  assert.match(h.txt(rs), /falou a palavra/);
  assert.strictEqual(h.g().pontos[d], undefined);
}
{
  // tempo esgotado sem imagem, e fim de jogo com ranking
  const h = novo();
  h.diz(ADMIN, '/desenho'); [1, 2, 3].forEach((n) => h.diz(id(n), 'eu')); h.diz(ADMIN, '/iniciarjogo');
  let rs = h.vencerUltimo();
  assert.match(h.txt(rs), /não mandou o desenho a tempo/);
  rs = h.vencerUltimo(); assert.match(h.txt(rs), /não mandou/);
  rs = h.vencerUltimo();
  assert.match(h.txt(rs), /FIM DO DESENHE E ADIVINHE/);
  assert.ok(!h.g(), 'jogo encerrado');
}
{
  // /pular só pelo desenhista ou admin; /reenviar e /minhapalavra mandam a palavra de novo; desativar
  const h = novo();
  h.diz(ADMIN, '/desenho'); [1, 2, 3].forEach((n) => h.diz(id(n), 'eu')); h.diz(ADMIN, '/iniciarjogo');
  const g = h.g(); const d = g.ordem[0]; const outro = [id(1), id(2), id(3)].find((x) => x !== d);
  assert.match(h.txt(h.diz(outro, '/pular')), /Só quem está desenhando/);
  const r1 = h.priv(d, '/minhapalavra');
  assert.ok(r1 && r1[0].privadoPara === d && r1[0].text.includes(require('../src/desenho_dados').PALAVRAS[g.palavra].nome));
  const r2 = h.priv(outro, '/reenviar');
  assert.ok(r2 && /não é a sua vez/.test(r2[0].text), 'quem não desenha não recebe a palavra');
  assert.match(h.txt(h.diz(ADMIN, '/pular')), /Vez pulada/);
  h.diz(ADMIN, '/cancelarjogo');
  h.bot.jogos.definir('desenho', false);
  assert.match(h.txt(h.diz(ADMIN, '/desenho')), /desativado por enquanto/);
}
console.log('\n✅ jogos: ok');

// ---------- zerar jogos travados (uma vez só) ----------
{
  const store = new Store(null);
  store.data.jogos = { 'velho@g.us': { tipo: 'cidade', estado: 'noite' } };
  const bot = new Bot(store, { rng: () => 0.5 });
  assert.deepStrictEqual(bot.jogos.todos(), {}, 'jogo travado de antes foi zerado');
  bot.handle({ chatId: CHAT, senderId: ADMIN, senderName: 'x', text: '/quiz 3', isAdmin: true });
  assert.ok(bot.jogos.get(CHAT), 'um jogo novo abre normalmente');
  const bot2 = new Bot(store, { rng: () => 0.5 });
  assert.ok(bot2.jogos.get(CHAT), 'reiniciar de novo não apaga o jogo novo');
}
console.log('✅ zerar jogos: ok');
