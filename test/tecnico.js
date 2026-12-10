// Jogo do Técnico 11x11 (lista aberta, formação, setores, extras). Rode com: npm test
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
  // abre, entra N jogadores e começa
  const abrir = (n) => {
    diz(ADMIN, '/tecnico');
    for (let i = 1; i <= n; i++) diz(id(i), 'eu');
    return diz(ADMIN, '/iniciarjogo');
  };
  // todo mundo vota a formação (voto = k, ou uma lista)
  const votar = (v) => {
    let r = [];
    g().jogadores.forEach((p, i) => { r = h_priv(p.id, `/escolher ${Array.isArray(v) ? v[i % v.length] : v}`); });
    return r;
  };
  const h_priv = priv;
  // joga o resto no automático: cada técnico responde com uma lista de números até acabar
  const jogarTudo = () => {
    let ultimo = [];
    for (let rodada = 0; rodada < 60 && g() && g().fase === 'escolhendo'; rodada++) {
      for (const p of g().jogadores) {
        if (p.i >= p.fila.length) continue;
        ultimo = priv(p.id, '/escolher 1 2 3 4 5 6 7 8 9 10 11 12');
        if (g().fase !== 'escolhendo') return ultimo;
      }
    }
    return ultimo;
  };
  return { bot, diz, txt, dms, g, priv, tick, abrir, votar, jogarTudo };
}

// ---------- dados e regras ----------
{
  assert.ok(T.JOGADORES.length >= 120);
  for (const s of T.SETORES) for (const a of Object.keys(T.ARQ[s])) {
    assert.ok(T.JOGADORES.filter((j) => j.s === s && j.a === a).length >= 6, `${s}/${a} precisa de jogadores`);
    for (const t of T.TATICAS[s]) assert.ok(typeof T.ARQ[s][a].afin[t.id] === 'number', `${a} sem afinidade com ${t.id}`);
  }
  for (const par of Object.keys(T.PARES)) {
    const [a, b] = par.split('+');
    for (const ta of T.TATICAS[a]) for (const tb of T.TATICAS[b]) assert.ok(Math.abs(T.valorPar(par, ta.id, tb.id)) <= 2);
  }
  for (const f of T.FORMACOES) {
    assert.strictEqual(f.d + f.m + f.a, 10, `${f.nome} tem 10 jogadores de linha`);
    for (const s of ['ataque', 'meio', 'defesa']) for (const t of T.TATICAS[s]) assert.ok(typeof f.afin[t.id] === 'number', `${f.nome} sem afinidade com ${t.id}`);
  }
  // listas espelhadas e equilibradas, sem jogador repetido entre os times
  let seed = 5; const rng = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
  for (let k = 0; k < 40; k++) {
    const fa = T.FORMACOES[k % T.FORMACOES.length]; const fb = T.FORMACOES[(k * 3 + 1) % T.FORMACOES.length];
    const va = T.vagasDe(fa.id); const vb = T.vagasDe(fb.id);
    const [A, B] = T.listas(va, vb, rng);
    for (const s of T.SETORES) {
      assert.strictEqual(A[s].length, B[s].length);
      assert.ok(A[s].length >= (s === 'goleiro' ? 1 : Math.max(va[s], vb[s])), 'lista com jogadores suficientes pras vagas');
      assert.ok(new Set([...A[s], ...B[s]]).size === A[s].length * 2, 'os times não repetem jogador');
      assert.deepStrictEqual(A[s].map((i) => T.JOGADORES[i].a).sort(), B[s].map((i) => T.JOGADORES[i].a).sort(), 'mesmos arquétipos');
      const so = (O) => O[s].reduce((x, i) => x + T.JOGADORES[i].o, 0);
      assert.ok(Math.abs(so(A) - so(B)) <= A[s].length * 2, 'times equilibrados');
    }
  }
  const esc = (ta, tm, td, tg = 'distribuidor') => ({
    ataque: { tatica: ta, jogadores: [0] }, meio: { tatica: tm, jogadores: [40] }, defesa: { tatica: td, jogadores: [80] }, goleiro: { tatica: tg, jogadores: [120] },
  });
  const par = (e, p) => T.coesao(e).itens.find((x) => x.par === p).v;
  assert.ok(par(esc('pressao', 'toque', 'alta'), 'ataque+meio') < 0, 'ataque que pressiona + meio que trabalha a bola: não casa');
  assert.ok(par(esc('pressao', 'longa', 'alta'), 'ataque+meio') > 0);
  assert.ok(par(esc('espera', 'rapida', 'baixa'), 'ataque+defesa') < 0, 'defesa recuada + ataque que não pressiona: toma gol');
  assert.ok(par(esc('pressao', 'longa', 'baixa'), 'ataque+defesa') > 0);
  assert.ok(par(esc('pressao', 'longa', 'alta', 'libero'), 'goleiro+defesa') > 0, 'goleiro líbero + linha alta casam');
  assert.ok(par(esc('pressao', 'longa', 'alta', 'linha'), 'goleiro+defesa') < 0, 'goleiro na linha + defesa alta: bola nas costas');
  assert.ok(par(esc('constroi', 'toque', 'media', 'distribuidor'), 'goleiro+meio') > 0);
  assert.ok(par(esc('constroi', 'toque', 'media', 'linha'), 'goleiro+meio') < 0);
  // formação combina (ou não) com as táticas
  assert.ok(T.pontosFormacao(esc('pressao', 'rapida', 'alta'), '433').total > 0, '4-3-3 com pressão e linha alta casa');
  assert.ok(T.pontosFormacao(esc('pressao', 'rapida', 'alta'), '541').total < 0, '5-4-1 com pressão e linha alta não casa');
  // confronto de estilos
  const pressao = esc('pressao', 'longa', 'alta', 'libero');
  const posse = esc('constroi', 'toque', 'media', 'distribuidor');
  const fechado = esc('espera', 'rapida', 'baixa', 'linha');
  assert.ok(T.confronto(pressao, posse).total > 0, 'pressão ganha de posse');
  assert.strictEqual(T.confronto(pressao, posse).total, -T.confronto(posse, pressao).total);
  assert.ok(T.confronto(posse, fechado).total > 0, 'posse ganha de quem se fecha');
}

// ---------- partida cheia: 10 jogadores (5 x 5 → um extra em cada time) ----------
{
  const h = novo();
  assert.match(h.txt(h.diz(id(1), '/tecnico')), /Só admin/);
  let rs = h.diz(ADMIN, '/tecnico');
  assert.match(rs[0].text, /JOGO DO TÉCNICO/);
  assert.ok(rs[0].todos);
  assert.match(h.txt(h.diz(ADMIN, '/tecnico')), /Já tem/);
  assert.match(h.txt(h.diz(ADMIN, '/iniciarjogo')), /pelo menos 2/);
  for (let i = 1; i <= 10; i++) assert.match(h.txt(h.diz(id(i), 'eu')), new RegExp(`${i}/12`));
  assert.match(h.txt(h.diz(id(5), 'eu')), /já está dentro/);
  rs = h.diz(ADMIN, '/iniciarjogo');
  const grupo = rs.filter((r) => !r.privadoPara).map((r) => r.text).join('\n');
  assert.match(grupo, /TIMES SORTEADOS/);
  assert.match(grupo, /Azul/); assert.match(grupo, /Vermelho/);
  assert.doesNotMatch(grupo, /ATAQUE/, 'o grupo não mostra quem cuida de cada setor');
  assert.strictEqual(h.dms(rs).length, 10, 'cada técnico recebe o privado');
  assert.ok(h.dms(rs).slice(1).every((d) => d.espera > 0), 'privados espaçados');
  assert.match(h.txt(h.dms(rs)), /FORMAÇÃO/);
  assert.strictEqual(h.g().fase, 'formacao');
  assert.deepStrictEqual([0, 1].map((t) => h.g().times[t].coaches.length), [5, 5]);

  // votação: resposta inválida, voto, mudança de voto
  const p0 = h.g().jogadores[0];
  assert.match(h.txt(h.priv(p0.id, '/escolher 99')), /número da formação/);
  assert.strictEqual(h.priv(id(99), '/escolher 1'), null, 'quem não joga não vota');
  assert.match(h.txt(h.priv(p0.id, '/escolher 2')), /4-3-3/);
  // time azul: 2 votos 4-3-3, o resto cada um diferente → vale a formação com mais votos
  const azul = h.g().jogadores.filter((p) => p.time === 0);
  azul.forEach((p, i) => h.priv(p.id, `/escolher ${[2, 2, 5, 6, 7][i]}`));
  const verm = h.g().jogadores.filter((p) => p.time === 1);
  verm.slice(0, 4).forEach((p, i) => h.priv(p.id, `/escolher ${i + 1}`));
  assert.strictEqual(h.g().fase, 'formacao', 'falta um voto');
  const r = h.priv(verm[4].id, '/escolher 8');
  assert.strictEqual(h.g().fase, 'escolhendo', 'todos votaram: segue');
  assert.strictEqual(h.g().times[0].formacao, '433');
  assert.ok(T.formacao(h.g().times[1].formacao), 'todos diferentes: sorteou uma');
  assert.match(h.txt(r), /Formações definidas/);

  // funções: k=5 → ataque / meio / defesa / extra 1 (goleiro + 1 jogador) / extra 2 (1 jogador de cada de 2 setores)
  for (const t of h.g().times) {
    const v = t.vagas;
    assert.deepStrictEqual(Object.keys(t.donos).sort(), ['ataque', 'defesa', 'goleiro', 'meio']);
    assert.strictEqual(t.donos.goleiro, t.coaches[3]);
    let total = 0;
    for (const s of ['ataque', 'meio', 'defesa']) {
      const soma = t.cotas[s].reduce((x, c) => x + c.n, 0);
      assert.strictEqual(soma, v[s], `cotas de ${s} fecham com a formação`);
      assert.ok(t.cotas[s][0].n >= 1 && t.cotas[s][0].id === t.donos[s], 'o dono do setor fica com pelo menos 1');
      total += soma;
    }
    assert.strictEqual(total, 10);
    const extra2 = ['ataque', 'meio', 'defesa'].filter((s) => t.cotas[s].some((c) => c.id === t.coaches[4]));
    assert.strictEqual(extra2.length, 2, 'o extra 2 pega jogador de 2 setores diferentes');
    assert.strictEqual(['ataque', 'meio', 'defesa'].filter((s) => t.cotas[s].some((c) => c.id === t.coaches[3] && c.id !== t.donos[s])).length, 1, 'o extra 1 pega 1 jogador de 1 setor');
  }
  // o privado mostra quem é responsável (e "VOCÊ")
  const intro = h.txt(h.dms(r).filter((d) => d.privadoPara === azul[0].id));
  assert.match(intro, /SEU TIME/); assert.match(intro, /4-3-3/); assert.match(intro, /VOCÊ/);
  assert.match(intro, /GOLEIRO/);

  // escolha: um colega não vê a escolha do outro; jogador escolhido some da lista do time
  const dono = h.g().jogadores.find((p) => p.id === h.g().times[0].donos.ataque);
  let m = h.txt(h.priv(dono.id, '/escolher 9')); // tática inválida
  assert.match(m, /1, 2 ou 3/);
  m = h.priv(dono.id, '/escolher 1');
  assert.ok(h.dms(m).every((d) => d.privadoPara === dono.id), 'nenhum colega recebe aviso');
  assert.doesNotMatch(h.txt(m), /combina|⚠️|\+\d/, 'sem dica de encaixe');
  // jogadores: um por vez e aos poucos
  const passo = dono.fila[dono.i];
  assert.strictEqual(passo.k, 'jog');
  const falta = passo.n;
  m = h.txt(h.priv(dono.id, '/escolher 1'));
  const j1 = h.g().oferta[0].ataque[0];
  assert.ok(h.g().times[0].usados.includes(j1));
  if (falta > 1) assert.match(m, /Faltam/);
  // repetir o mesmo número não vale
  if (falta > 1) assert.match(h.txt(h.priv(dono.id, '/escolher 1')), /já escolheu/);

  // termina tudo no automático
  const fim = h.jogarTudo();
  assert.strictEqual(h.g().fase, 'partida');
  for (const t of h.g().times) {
    for (const s of T.SETORES) {
      const vagas = s === 'goleiro' ? 1 : t.vagas[s];
      assert.strictEqual(t.esc[s].jogadores.length, vagas, `${s} fechou com ${vagas}`);
      assert.strictEqual(new Set(t.esc[s].jogadores).size, vagas, 'sem jogador repetido');
      assert.ok(t.esc[s].tatica);
    }
    const todos = T.SETORES.flatMap((s) => t.esc[s].jogadores);
    assert.strictEqual(todos.length, 11, 'time com 11');
    assert.strictEqual(new Set(todos).size, 11);
  }
  const abre = fim.filter((x) => !x.privadoPara).map((x) => x.text).join('\n');
  assert.match(abre, /BOLA ROLANDO/); assert.match(abre, /@/);

  let lances = 0; let acabou = '';
  for (let i = 0; i < 30 && h.g(); i++) {
    for (const x of h.tick()) {
      if (/^⏱️/.test(x.text)) { lances++; if (/GOL/.test(x.text)) assert.match(x.text, /📊/); }
      if (/FIM DE JOGO|POR QUE DEU ISSO/.test(x.text)) acabou += x.text;
    }
  }
  assert.strictEqual(lances, 10);
  assert.ok(!h.g());
  assert.match(acabou, /venceu/); assert.match(acabou, /POR QUE DEU ISSO/); assert.match(acabou, /formação/);
}

// ---------- vários tamanhos (2 a 12 jogadores): sempre fecha o time com 11 ----------
for (let n = 2; n <= 12; n++) {
  const h = novo(100 + n);
  h.abrir(n);
  const ts = h.g().times;
  assert.ok(Math.abs(ts[0].coaches.length - ts[1].coaches.length) <= 1, `${n}: times com no máximo 1 de diferença`);
  assert.strictEqual(ts[0].coaches.length + ts[1].coaches.length, n);
  h.votar([1, 2, 3, 4, 5, 6, 7, 8]);
  assert.strictEqual(h.g().fase, 'escolhendo', `${n}: passou da votação`);
  for (const t of h.g().times) {
    for (const s of ['ataque', 'meio', 'defesa']) {
      assert.strictEqual(t.cotas[s].reduce((x, c) => x + c.n, 0), t.vagas[s]);
      assert.ok(t.cotas[s][0].n >= 1);
    }
    // todo técnico tem algo pra fazer
    for (const id2 of t.coaches) assert.ok(h.g().jogadores.find((p) => p.id === id2).fila.length > 0, `${n}: técnico sem função`);
  }
  // quantidade de técnicos por função (k=1 faz tudo; k=2 ataque+meio / defesa+goleiro; k=3 defesa+goleiro juntos)
  for (const t of h.g().times) {
    const k = t.coaches.length;
    if (k === 1) assert.ok(new Set(Object.values(t.donos)).size === 1);
    if (k === 2) { assert.strictEqual(t.donos.ataque, t.donos.meio); assert.strictEqual(t.donos.defesa, t.donos.goleiro); assert.notStrictEqual(t.donos.ataque, t.donos.defesa); }
    if (k === 3) { assert.strictEqual(t.donos.defesa, t.donos.goleiro); assert.strictEqual(new Set(Object.values(t.donos)).size, 3); }
    if (k >= 4) assert.strictEqual(new Set(Object.values(t.donos)).size, 4);
  }
  h.jogarTudo();
  assert.strictEqual(h.g().fase, 'partida', `${n}: chegou na partida`);
  for (const t of h.g().times) assert.strictEqual(T.SETORES.flatMap((s) => t.esc[s].jogadores).length, 11);
  for (let i = 0; i < 30 && h.g(); i++) h.tick();
  assert.ok(!h.g(), `${n}: terminou`);
}

// ---------- 3 extras num time: precisa de 6 técnicos ----------
{
  const h = novo(7);
  h.abrir(12);
  h.votar(1); // 4-4-2 pros dois
  for (const t of h.g().times) {
    assert.strictEqual(t.coaches.length, 6);
    const avulsos = ['ataque', 'meio', 'defesa'].flatMap((s) => t.cotas[s].filter((c) => c.id !== t.donos[s]));
    assert.strictEqual(avulsos.length, 4, '1 + 2 + 1 jogadores avulsos');
    assert.strictEqual(new Set(avulsos.map((c) => c.id)).size, 3, '3 extras');
  }
}

// ---------- tempo esgotado ----------
{
  const h = novo(3);
  h.abrir(6);
  h.priv(h.g().jogadores[0].id, '/escolher 2'); // um só votou
  let rs = h.tick();
  assert.match(h.txt(rs), /Formações definidas/);
  assert.strictEqual(h.g().fase, 'escolhendo');
  h.priv(h.g().jogadores[0].id, '/escolher 1');
  rs = h.tick();
  assert.match(h.txt(rs), /Acabou o tempo/); assert.match(h.txt(rs), /BOLA ROLANDO/);
  assert.strictEqual(h.g().fase, 'partida');
  for (const t of h.g().times) assert.strictEqual(T.SETORES.flatMap((s) => t.esc[s].jogadores).length, 11);
  h.diz(ADMIN, '/cancelarjogo');
  assert.ok(!h.g());
}

// ---------- reenviar, sair e desativar ----------
{
  const h = novo(2);
  h.diz(ADMIN, '/tecnico');
  for (let i = 1; i <= 4; i++) h.diz(id(i), 'eu');
  h.diz(id(4), '/sairjogo');
  assert.strictEqual(h.g().jogadores.length, 3);
  h.diz(ADMIN, '/iniciarjogo');
  const p = h.g().jogadores[0];
  let rs = h.diz(p.id, '/reenviar');
  assert.match(h.txt(rs), /reenviei/);
  assert.match(h.txt(h.dms(rs)), /FORMAÇÃO/);
  h.votar(3);
  rs = h.priv(p.id, '/reenviar');
  assert.match(h.txt(rs), /SEU TIME/);
  h.diz(ADMIN, '/cancelarjogo');
  const h2 = novo();
  h2.bot.jogos.definir('tecnico', false);
  assert.match(h2.txt(h2.diz(ADMIN, '/tecnico')), /desativado/);
}
console.log('✅ jogo do técnico: ok');
