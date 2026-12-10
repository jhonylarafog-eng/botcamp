// Jogo do Técnico (1x1, 2x2, 3x3). Rode com: npm test
const assert = require('assert');
const { Store } = require('../src/store');
const { Bot } = require('../src/game');
const T = require('../src/tecnico_dados');

const CHAT = 'grupo@g.us';
const id = (n) => `55119000000${String(n).padStart(2, '0')}@s.whatsapp.net`;
const ADMIN = 'admin@s.whatsapp.net';

function novo(seed = 11) {
  let s = seed;
  const rng = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
  const store = new Store(null);
  const bot = new Bot(store, { rng });
  bot.jogos.agendar = () => {};
  const diz = (quem, texto) => bot.handle({ chatId: CHAT, senderId: quem, senderName: 'N' + quem.slice(-4, -17), text: texto, isAdmin: quem === ADMIN });
  const txt = (rs) => rs.map((r) => r.text).join('\n---\n');
  const dms = (rs) => rs.filter((r) => r.privadoPara);
  const g = () => bot.jogos.get(CHAT);
  const priv = (quem, texto) => bot.privado({ tentativas: [{ chatId: CHAT, formas: [quem] }], text: texto });
  const tick = () => bot.jogos.vencer(CHAT, g() && g().token);
  return { bot, diz, txt, dms, g, priv, tick };
}

// ---------- dados e regras ----------
{
  assert.ok(T.JOGADORES.length >= 36);
  for (const s of T.SETORES) for (const a of Object.keys(T.ARQ[s])) {
    assert.ok(T.JOGADORES.filter((j) => j.s === s && j.a === a).length >= 3, `${s}/${a} precisa de 3 jogadores`);
    for (const t of T.TATICAS[s]) assert.ok(typeof T.ARQ[s][a].afin[t.id] === 'number', `${a} sem afinidade com ${t.id}`);
  }
  for (const par of Object.keys(T.PARES)) {
    const [a, b] = par.split('+');
    for (const ta of T.TATICAS[a]) for (const tb of T.TATICAS[b]) assert.ok(Math.abs(T.valorPar(par, ta.id, tb.id)) <= 2);
  }
  // ofertas equilibradas: mesmos arquétipos e notas quase iguais nos dois times
  let seed = 5; const rng = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
  for (let k = 0; k < 40; k++) {
    const [A, B] = T.ofertas(rng);
    for (const s of T.SETORES) {
      assert.strictEqual(A[s].length, 3); assert.strictEqual(B[s].length, 3);
      assert.deepStrictEqual(A[s].map((i) => T.JOGADORES[i].a).sort(), B[s].map((i) => T.JOGADORES[i].a).sort());
      assert.ok(new Set([...A[s], ...B[s]]).size === 6, 'os times não repetem jogador');
      const so = (O) => O[s].reduce((x, i) => x + T.JOGADORES[i].o, 0);
      assert.ok(Math.abs(so(A) - so(B)) <= 3, 'times equilibrados');
    }
  }
  // as regras que o dono pediu
  const esc = (ta, tm, td) => ({ ataque: { tatica: ta, jogador: 0 }, meio: { tatica: tm, jogador: 12 }, defesa: { tatica: td, jogador: 24 } });
  assert.ok(T.coesao(esc('pressao', 'toque', 'alta')).itens.find((x) => x.par === 'ataque+meio').v < 0, 'ataque que pressiona + meio que trabalha a bola: não casa');
  assert.ok(T.coesao(esc('pressao', 'longa', 'alta')).itens.find((x) => x.par === 'ataque+meio').v > 0, 'ataque que pressiona + bola longa: casa');
  assert.ok(T.coesao(esc('espera', 'rapida', 'baixa')).itens.find((x) => x.par === 'ataque+defesa').v < 0, 'defesa recuada + ataque que não pressiona: toma gol');
  assert.ok(T.coesao(esc('pressao', 'longa', 'baixa')).itens.find((x) => x.par === 'ataque+defesa').v > 0, 'defesa recuada + ataque que pressiona: casa');
  assert.ok(T.coesao(esc('pressao', 'longa', 'alta')).total > T.coesao(esc('espera', 'toque', 'alta')).total);
  // confronto de estilos: pressão ganha de posse, bola longa ganha de pressão, posse ganha de quem se fecha
  const pressao = esc('pressao', 'longa', 'alta');
  const posse = esc('constroi', 'toque', 'media');
  const fechado = esc('espera', 'rapida', 'baixa');
  assert.ok(T.confronto(pressao, posse).total > 0, 'time de pressão ganha do time de posse');
  assert.strictEqual(T.confronto(pressao, posse).total, -T.confronto(posse, pressao).total, 'o confronto é simétrico');
  assert.ok(T.confronto(posse, fechado).total > 0, 'posse ganha de quem se fecha');
}

// ---------- o jogo no bot: 3x3 ----------
{
  const h = novo();
  assert.match(h.txt(h.diz(id(1), '/tecnico')), /Só admin/);
  let rs = h.diz(ADMIN, '/tecnico 3x3');
  assert.match(rs[0].text, /TÉCNICO 3x3/);
  assert.ok(rs[0].todos, 'o início marca todo mundo');
  assert.match(h.txt(h.diz(ADMIN, '/tecnico')), /Já tem/);
  for (let i = 1; i <= 5; i++) {
    rs = h.diz(id(i), 'eu');
    assert.match(h.txt(rs), new RegExp(`${i}/6`));
  }
  assert.match(h.txt(h.diz(id(5), 'eu')), /já está dentro/);
  rs = h.diz(id(6), 'eu'); // 6º jogador: a lista fecha e o jogo começa sozinho
  const grupo = rs.filter((r) => !r.privadoPara).map((r) => r.text).join('\n');
  assert.match(grupo, /TIMES SORTEADOS/);
  assert.doesNotMatch(grupo, /ATAQUE:/, 'o grupo não mostra quem cuida de cada setor (isso é no privado)');
  const dm = h.dms(rs);
  assert.strictEqual(dm.length, 6, 'cada técnico recebe o privado');
  for (const d of dm) {
    assert.match(d.text, /TIME AZUL/); assert.match(d.text, /TIME VERMELHO/); assert.match(d.text, /VOCÊ/);
    assert.match(d.text, /TÁTICA/);
  }
  assert.strictEqual(h.g().fase, 'escolhendo');
  const meuSetor = (pid) => h.g().jogadores.find((p) => p.id === pid).setores[0];
  assert.deepStrictEqual(h.g().jogadores.map((p) => p.setores.length), [1, 1, 1, 1, 1, 1]);

  // resposta inválida
  const um = h.g().jogadores[0].id;
  assert.match(h.txt(h.priv(um, '/escolher 9')), /só com o número/);
  assert.strictEqual(h.priv(id(99), '/escolher 1'), null, 'quem não joga não escolhe');

  // ninguém vê o que os colegas escolheram, e o menu não entrega o que combina com o quê
  {
    const [x, y] = h.g().jogadores.filter((p) => p.time === 0);
    const r1 = h.priv(x.id, '/escolher 1');
    assert.doesNotMatch(h.txt(r1), /encaixe|combina|\+\d|⚠️/, 'o menu de jogador não mostra dica de encaixe');
    const r2 = h.priv(x.id, '/escolher 1');
    assert.ok(h.dms(r2).every((d) => d.privadoPara === x.id), 'nenhum colega recebe aviso da escolha');
    assert.doesNotMatch(h.txt(h.priv(y.id, '/reenviar')), /já escolheu|Seu time:/);
    assert.doesNotMatch(h.txt(h.priv(y.id, '/reenviar')), /🧩/);
    x.i = 0; delete h.g().times[0].esc[x.setores[0]]; // volta o estado pra seguir o teste normal
  }

  // todo mundo escolhe (tática 1, jogador 1) no privado; os colegas recebem aviso, o grupo só recebe a partida
  let ultimo = [];
  for (const p of h.g().jogadores) {
    let r = h.priv(p.id, '/escolher 1');
    assert.match(h.txt(r), /Tática|tática/);
    assert.match(h.txt(r), /JOGADOR/);
    r = h.priv(p.id, '/escolher 2');
    ultimo = r;
  }
  assert.strictEqual(h.g().fase, 'partida');
  const abre = ultimo.filter((r) => !r.privadoPara).map((r) => r.text).join('\n');
  assert.match(abre, /BOLA ROLANDO/);
  assert.match(abre, /técnico: @/);

  // os lances saem um a um, com o placar nos gols
  let lances = 0; let golsTxt = 0; let fim = '';
  for (let i = 0; i < 30 && h.g(); i++) {
    const r = h.tick();
    for (const x of r) {
      if (/^⏱️/.test(x.text)) { lances++; if (/GOL/.test(x.text)) { golsTxt++; assert.match(x.text, /📊/); } }
      if (/FIM DE JOGO/.test(x.text)) fim += x.text;
      if (/POR QUE DEU ISSO/.test(x.text)) fim += x.text;
    }
  }
  assert.strictEqual(lances, 10);
  assert.ok(!h.g(), 'jogo termina e some');
  assert.match(fim, /FIM DE JOGO/); assert.match(fim, /venceu/); assert.match(fim, /POR QUE DEU ISSO/); assert.match(fim, /coesão/);
}

// ---------- tempo esgotado: sorteia a parte de quem não escolheu ----------
{
  const h = novo(3);
  h.diz(ADMIN, '/tecnico 3x3');
  for (let i = 1; i <= 6; i++) h.diz(id(i), 'eu');
  h.priv(h.g().jogadores[0].id, '/escolher 1');
  const rs = h.tick();
  assert.match(h.txt(rs), /Acabou o tempo/);
  assert.match(h.txt(rs), /BOLA ROLANDO/);
  assert.strictEqual(h.g().fase, 'partida');
  h.diz(ADMIN, '/cancelarjogo');
  assert.ok(!h.g());
}

// ---------- 1x1 (um técnico faz o time todo) e 2x2 ----------
{
  const h = novo(5);
  h.diz(ADMIN, '/tecnico 1x1');
  h.diz(id(1), 'eu');
  const rs = h.diz(id(2), 'eu');
  const dm = h.dms(rs);
  assert.strictEqual(dm.length, 2);
  const p = h.g().jogadores[0];
  assert.deepStrictEqual(p.setores, ['ataque', 'meio', 'defesa']);
  let r;
  for (let i = 0; i < 6; i++) r = h.priv(p.id, '/escolher 1');
  assert.match(h.txt(r), /pronta/);
  assert.strictEqual(h.g().fase, 'escolhendo'); // falta o outro técnico
  const q = h.g().jogadores[1];
  for (let i = 0; i < 6; i++) r = h.priv(q.id, '/escolher 3');
  assert.strictEqual(h.g().fase, 'partida');
  h.diz(ADMIN, '/cancelarjogo');
}
{
  const h = novo(9);
  h.diz(ADMIN, '/tecnico 2x2');
  for (let i = 1; i <= 4; i++) h.diz(id(i), 'eu');
  const ps = h.g().jogadores;
  assert.deepStrictEqual(ps.filter((p) => p.time === 0).map((p) => p.setores), [['ataque'], ['meio', 'defesa']]);
  for (const p of ps) for (let i = 0; i < 4; i++) h.priv(p.id, '/escolher 2');
  assert.strictEqual(h.g().fase, 'partida');
  h.diz(ADMIN, '/cancelarjogo');
}

// ---------- reenviar e desativar ----------
{
  const h = novo(2);
  h.diz(ADMIN, '/tecnico');
  for (let i = 1; i <= 6; i++) h.diz(id(i), 'eu');
  const p = h.g().jogadores[0];
  const rs = h.diz(p.id, '/reenviar');
  assert.match(h.txt(rs), /reenviei/);
  assert.match(h.txt(h.dms(rs)), /TÁTICA/);
  h.diz(ADMIN, '/cancelarjogo');
  const h2 = novo();
  h2.bot.jogos.definir('tecnico', false);
  assert.match(h2.txt(h2.diz(ADMIN, '/tecnico')), /desativado/);
}
console.log('✅ jogo do técnico: ok');
