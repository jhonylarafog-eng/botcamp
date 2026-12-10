'use strict';
// Jogo do Técnico no WhatsApp (métodos que o jogos.js junta na classe Jogos).
// Fluxo: /tecnico → lista aberta ("eu") → /iniciarjogo → times sorteados (🔵 x 🔴, 11 contra 11) →
// cada time vota a FORMAÇÃO no privado → sorteio das funções (quem cuida de qual setor; os "extras" pegam jogadores avulsos) →
// cada técnico escolhe tática e jogadores no PRIVADO → partida narrada lance a lance no grupo → análise do que casou e do que descasou.

const T = require('./tecnico_dados');

const chave = (id) => String(id).split('@')[0].split(':')[0];
const tag = (id) => `@${chave(id)}`;
const SEP = '▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬';
const TEMPO_FORMACAO = 150_000; // 2,5 min pra votar a formação
const TEMPO_ESCOLHA = 360_000; // 6 min pra montar a sua parte
const TEMPO_LANCE = 7_000; // pausa entre um lance e outro
const PAUSA_DM = 1_200; // pausa entre um privado e outro (pra não encher o WhatsApp de mensagens de uma vez)
const TIMES = [{ nome: 'Azul', emoji: '🔵' }, { nome: 'Vermelho', emoji: '🔴' }];
const NUM = ['1️⃣', '2️⃣', '3️⃣'];
const MIN = 2;
const OUTROS = ['ataque', 'meio', 'defesa'];

const comEspera = (r, k) => { if (k > 0) r.espera = PAUSA_DM; return r; };

module.exports = {
  textoLobbyTecnico() {
    return `⚽ *JOGO DO TÉCNICO* ⚽\n${SEP}\n` +
      `Pessoal, vai começar o *Técnico*: 11 contra 11, dois times (🔵 x 🔴), e *vocês são os técnicos*!\n` +
      `• Cada time vota na *formação* (4-3-3, 5-3-2...). Cada técnico cuida de um setor (*ataque*, *meio*, *defesa*, *goleiro*) ou de jogadores avulsos, e escolhe, *no privado*, a *tática* e os *jogadores*.\n` +
      `• As escolhas têm que *combinar* entre si, com os jogadores e com a formação. Quem montar o melhor time leva a partida.\n` +
      `• Depois o jogo rola aqui no grupo, lance a lance.\n` +
      `De ${MIN} a 12 jogadores (o ideal é de 6 a 10).`;
  },

  nomeTecnico(g, id) { return (g.nomes && g.nomes[chave(id)]) || this.nome(id); },
  tecnicoDoTime(g, p) { return g.times[p.time]; },

  // ---------- começo: sorteio dos times ----------
  comecarTecnico(chatId, g) {
    if (g.jogadores.length < MIN) return [this.say(chatId, `Precisa de pelo menos ${MIN} jogadores (tem ${g.jogadores.length}).`)];
    const ids = this.embaralhar(g.jogadores.map((p) => p.id));
    const n = ids.length;
    const extra = this.rng() < 0.5 ? 0 : 1; // qual time fica com o jogador a mais, se for ímpar
    const tam = [Math.ceil(n / 2), Math.floor(n / 2)];
    if (extra) tam.reverse();
    g.times = TIMES.map((t, ti) => ({ ...t, coaches: [], votos: {}, formacao: null, donos: {}, cotas: {}, vagas: null, esc: {}, usados: [] }));
    g.jogadores = ids.map((id, i) => {
      const ti = i < tam[0] ? 0 : 1;
      g.times[ti].coaches.push(id);
      return { id, time: ti, fila: [], i: 0, pend: [], voto: null };
    });
    g.fase = 'formacao';
    g.inicio = this.agora();
    this.marcarPartida(chatId, g);
    this.prazo(chatId, g, TEMPO_FORMACAO);
    const lista = (ti) => `${g.times[ti].emoji} *${g.times[ti].nome}:* ${g.times[ti].coaches.map(tag).join(' ')}`;
    const rs = [this.say(chatId,
      `⚽ *TÉCNICO — TIMES SORTEADOS!* ⚽\n${SEP}\n${lista(0)}\n\n${lista(1)}\n${SEP}\n` +
      `📩 *Olhem o privado com o bot!* Primeiro o time vota a *formação* (${TEMPO_FORMACAO / 60000} min), depois cada técnico monta a sua parte. ` +
      `Não chegou? Mande */reenviar*.`, g.jogadores.map((p) => p.id))];
    g.jogadores.forEach((p, k) => rs.push(comEspera(this.dm(chatId, p.id, this.tecnicoMenuFormacao(g, p), `⚠️ ${tag(p.id)} não consegui te mandar o privado. Mande */reenviar* aqui no grupo que eu tento de novo.`), k)));
    return rs;
  },

  // ---------- votação da formação ----------
  tecnicoMenuFormacao(g, p) {
    const t = g.times[p.time];
    const linhas = T.FORMACOES.map((f, k) => `*${k + 1}.* ${f.nome} — ${f.desc}`);
    const sozinho = t.coaches.length === 1;
    return `⚽ *TÉCNICO — FORMAÇÃO*\n${SEP}\nVocê está no ${t.emoji} *time ${t.nome}*${sozinho ? ' (você decide sozinho)' : ''}.\n` +
      `Vote na *formação* do time:\n\n${linhas.join('\n')}\n\n` +
      `Responda com o número (1 a ${T.FORMACOES.length}). ${sozinho ? '' : 'Se 2 votarem igual, vale a deles; se todos votarem diferente, eu sorteio. '}` +
      `🤫 Você não vê o voto dos outros. Dá pra conversar com o time!`;
  },

  tecnicoVotar(chatId, g, p, nums) {
    const n = nums[0];
    if (!(n >= 1 && n <= T.FORMACOES.length)) return [this.dm(chatId, p.id, `Responda com o número da formação (1 a ${T.FORMACOES.length}).\n\n${this.tecnicoMenuFormacao(g, p)}`)];
    p.voto = T.FORMACOES[n - 1].id;
    g.times[p.time].votos[chave(p.id)] = p.voto;
    const rs = [this.dm(chatId, p.id, `✅ Seu voto: *${T.formacao(p.voto).nome}*. Pode mudar até todo mundo votar. Aguardando o resto... ⏳`)];
    if (g.jogadores.every((x) => x.voto)) rs.push(...this.tecnicoIniciarEscolhas(chatId, g));
    return rs;
  },

  tecnicoDecidirFormacao(t) {
    const cont = {};
    for (const v of Object.values(t.votos)) cont[v] = (cont[v] || 0) + 1;
    const max = Math.max(0, ...Object.values(cont));
    const cands = Object.keys(cont).filter((f) => cont[f] === max);
    return cands.length ? this.embaralhar(cands)[0] : this.embaralhar(T.FORMACOES.map((f) => f.id))[0];
  },

  tecnicoTempoFormacao(chatId, g) {
    for (const p of g.jogadores) if (!p.voto) { p.voto = T.FORMACOES[Math.floor(this.rng() * T.FORMACOES.length)].id; g.times[p.time].votos[chave(p.id)] = p.voto; }
    return this.tecnicoIniciarEscolhas(chatId, g);
  },

  // ---------- sorteio das funções ----------
  // k técnicos no time. 1: faz tudo. 2: ataque+meio / defesa+goleiro. 3: ataque / meio / defesa+goleiro.
  // 4 ou mais: ataque / meio / defesa; extra 1 = goleiro (+1 jogador de um setor sorteado); extra 2 = 1 jogador de cada um de 2 setores; extra 3+ = 1 jogador de um setor.
  // Quem cuida de um setor sempre fica com pelo menos 1 jogador dele.
  tecnicoFuncoes(t) {
    const c = t.coaches;
    const k = c.length;
    const donos = {};
    if (k === 1) for (const s of T.SETORES) donos[s] = c[0];
    else if (k === 2) { donos.ataque = c[0]; donos.meio = c[0]; donos.defesa = c[1]; donos.goleiro = c[1]; }
    else if (k === 3) { donos.ataque = c[0]; donos.meio = c[1]; donos.defesa = c[2]; donos.goleiro = c[2]; }
    else { donos.ataque = c[0]; donos.meio = c[1]; donos.defesa = c[2]; donos.goleiro = c[3]; }
    const restante = { ataque: t.vagas.ataque, meio: t.vagas.meio, defesa: t.vagas.defesa };
    const avulsos = []; // { id, s }
    const sorteia = (excl) => {
      const cands = OUTROS.filter((s) => restante[s] >= 2 && !excl.includes(s));
      if (!cands.length) return null;
      const s = this.embaralhar(cands)[0];
      restante[s] -= 1;
      return s;
    };
    if (k >= 4) {
      const extras = c.slice(3);
      extras.forEach((id, e) => {
        const usados = [];
        const quantos = e === 1 ? 2 : 1; // o extra 2 pega 1 jogador de cada um de 2 setores diferentes
        for (let q = 0; q < quantos; q++) {
          const s = sorteia(usados);
          if (s) { usados.push(s); avulsos.push({ id, s }); }
        }
      });
    }
    t.donos = donos;
    t.cotas = { ataque: [], meio: [], defesa: [], goleiro: [{ id: donos.goleiro, n: 1 }] };
    for (const s of OUTROS) {
      t.cotas[s].push({ id: donos[s], n: restante[s] });
      for (const a of avulsos.filter((x) => x.s === s)) t.cotas[s].push({ id: a.id, n: 1 });
    }
  },

  tecnicoIniciarEscolhas(chatId, g) {
    for (const t of g.times) {
      t.formacao = this.tecnicoDecidirFormacao(t);
      t.vagas = T.vagasDe(t.formacao);
      this.tecnicoFuncoes(t);
      t.esc = Object.fromEntries(T.SETORES.map((s) => [s, { tatica: null, jogadores: [], por: [] }]));
      t.usados = [];
    }
    const [A, B] = T.listas(g.times[0].vagas, g.times[1].vagas, this.rng);
    g.oferta = [A, B];
    for (const p of g.jogadores) {
      const t = g.times[p.time];
      p.fila = []; p.i = 0; p.pend = [];
      for (const s of T.SETORES) if (chave(t.donos[s]) === chave(p.id)) p.fila.push({ k: 'tatica', s });
      for (const s of T.SETORES) for (const ct of t.cotas[s]) if (chave(ct.id) === chave(p.id)) p.fila.push({ k: 'jog', s, n: ct.n });
      // ordena pra cada setor ficar junto: tática do setor logo antes dos jogadores dele
      const ordem = (x) => T.SETORES.indexOf(x.s) * 2 + (x.k === 'tatica' ? 0 : 1);
      p.fila.sort((x, y) => ordem(x) - ordem(y));
    }
    g.fase = 'escolhendo';
    this.prazo(chatId, g, TEMPO_ESCOLHA);
    const rs = [this.say(chatId,
      `🧩 *Formações definidas!* Agora cada técnico monta a sua parte no privado (${TEMPO_ESCOLHA / 60000} min). Quando todo mundo terminar, a bola rola! ⚽`,
      g.jogadores.map((p) => p.id))];
    g.jogadores.forEach((p, k) => rs.push(comEspera(this.dm(chatId, p.id, `${this.tecnicoIntro(g, p)}\n\n${this.tecnicoMenu(g, p)}`, `⚠️ ${tag(p.id)} não consegui te mandar o privado. Mande */reenviar* aqui no grupo que eu tento de novo.`), k)));
    return rs;
  },

  // no privado: formação, quem é responsável por cada coisa no seu time (você inclusive)
  tecnicoIntro(g, p) {
    const t = g.times[p.time];
    const eu = (id) => (chave(id) === chave(p.id) ? '*VOCÊ* 👈' : this.nomeTecnico(g, id));
    const linhas = T.SETORES.map((s) => {
      const cotas = t.cotas[s].map((c) => `${eu(c.id)}${t.cotas[s].length > 1 || s === 'goleiro' ? ` (${c.n})` : ''}`).join(', ');
      const vagas = s === 'goleiro' ? 1 : t.vagas[s];
      return `${T.SETOR[s].emoji} *${T.SETOR[s].nome}* (${vagas}): tática → ${eu(t.donos[s])}\n   jogadores → ${cotas}`;
    });
    return `⚽ *TÉCNICO — SEU TIME*\n${SEP}\n${t.emoji} *Time ${t.nome}* — formação *${T.formacao(t.formacao).nome}*\n\n${linhas.join('\n')}\n${SEP}\n` +
      `Faça a sua parte, sempre respondendo com o *número* da opção. As escolhas têm que *combinar* entre si, com os jogadores e com a formação!`;
  },

  // texto do passo atual do técnico
  tecnicoMenu(g, p) {
    if (p.i >= p.fila.length) return '✅ Você já montou a sua parte! Agora é esperar o resto do time e do rival.';
    const passo = p.fila[p.i];
    const s = passo.s;
    const t = g.times[p.time];
    const cab = `${T.SETOR[s].emoji} *${T.SETOR[s].nome}*`;
    if (passo.k === 'tatica') {
      const linhas = T.TATICAS[s].map((x, k) => `${NUM[k]} *${x.nome}* — ${x.desc}`);
      return `${cab} — escolha a *TÁTICA*:\n\n${linhas.join('\n')}\n\n` +
        `🤫 Ninguém vê o que você escolhe: combinem *conversando* (ou vão na sorte!).\n\nResponda com o número (1, 2 ou 3).`;
    }
    const lista = g.oferta[p.time][s];
    const linhas = lista.map((idx, k) => {
      if (t.usados.includes(idx) && !p.pend.includes(idx)) return null; // já escolhido por alguém do time
      const j = T.JOGADORES[idx];
      const a = T.ARQ[s][j.a];
      return `*${k + 1}.* ${j.n} (${j.o})${j.e === 'L' ? ' 🏛️' : ''} — ${a.nome}: ${a.desc}${p.pend.includes(idx) ? ' ✅' : ''}`;
    }).filter(Boolean);
    const falta = passo.n - p.pend.length;
    const quanto = passo.n === 1 ? '*1 jogador*' : `*${passo.n} jogadores*`;
    return `${cab} — escolha ${quanto}:\n🏛️ = lenda\n\n${linhas.join('\n')}\n\n` +
      `${passo.n === 1 ? 'Responda com o número.' : `Responda com ${falta === 1 ? 'o número' : `os ${falta} números`} (ex.: ${Array.from({ length: Math.min(falta, 3) }, (_, i) => i + 2).join(' ')}), de uma vez ou aos poucos.`}`;
  },

  // ---------- escolhas ----------
  tecnicoPrivado(chatId, g, p, cmd, arg) {
    const dm = (t) => [this.dm(chatId, p.id, t)];
    if (cmd === 'reenviar' || cmd === 'minhapalavra') return this.reenviar(chatId, g, p, true) || dm('Acabei de reenviar. Confira e tente de novo em instantes.');
    const nums = (String(arg).match(/\d+/g) || []).map(Number);
    if (g.fase === 'formacao') return nums.length ? this.tecnicoVotar(chatId, g, p, nums) : dm(`Responda com o número da formação.\n\n${this.tecnicoMenuFormacao(g, p)}`);
    if (g.fase !== 'escolhendo') return dm('Agora não tem nada pra escolher. Acompanhe o jogo no grupo! ⚽');
    if (p.i >= p.fila.length) return dm(this.tecnicoMenu(g, p));
    if (!nums.length) return dm(`Responda só com o número da opção.\n\n${this.tecnicoMenu(g, p)}`);
    const passo = p.fila[p.i];
    const t = g.times[p.time];
    const nome = T.SETOR[passo.s].nome.toLowerCase();
    let aviso = '';
    if (passo.k === 'tatica') {
      if (!(nums[0] >= 1 && nums[0] <= 3)) return dm(`Responda com 1, 2 ou 3.\n\n${this.tecnicoMenu(g, p)}`);
      t.esc[passo.s].tatica = T.TATICAS[passo.s][nums[0] - 1].id;
      p.i += 1;
      aviso = `✅ Tática do ${nome}: *${T.tatica(passo.s, t.esc[passo.s].tatica).nome}*.`;
    } else {
      const lista = g.oferta[p.time][passo.s];
      const ruins = [];
      for (const n of nums) {
        if (p.pend.length >= passo.n) break;
        const idx = lista[n - 1];
        if (idx === undefined) { ruins.push(`${n} (não existe)`); continue; }
        if (p.pend.includes(idx)) { ruins.push(`${n} (você já escolheu)`); continue; }
        if (t.usados.includes(idx)) { ruins.push(`${n} (já foi escolhido no seu time)`); continue; }
        t.usados.push(idx); p.pend.push(idx);
      }
      if (ruins.length) aviso = `⚠️ Não valeu: ${ruins.join(', ')}.\n`;
      if (p.pend.length < passo.n) return dm(`${aviso}${p.pend.length ? `Anotei ${p.pend.length}. ` : ''}Faltam ${passo.n - p.pend.length}.\n\n${this.tecnicoMenu(g, p)}`);
      const fechado = this.tecnicoFecharJogadores(g, p, passo);
      aviso = `${aviso}✅ ${nome}: *${fechado}*.`;
    }
    if (p.i < p.fila.length) return dm(`${aviso}\n\n${this.tecnicoMenu(g, p)}`);
    const rs = dm(`${aviso}\n\n✅ Sua parte está pronta! Agora é esperar o resto. ⏳`);
    if (g.jogadores.every((x) => x.i >= x.fila.length)) rs.push(...this.comecarPartidaTecnico(chatId, g));
    return rs;
  },

  tecnicoFecharJogadores(g, p, passo) {
    const t = g.times[p.time];
    const e = t.esc[passo.s];
    e.jogadores.push(...p.pend);
    if (!e.por.includes(p.id)) e.por.push(p.id);
    const nomes = p.pend.map((i) => T.JOGADORES[i].n).join(', ');
    p.pend = [];
    p.i += 1;
    return nomes;
  },

  // completa no sorteio o que o técnico não escolheu
  tecnicoAuto(g, p) {
    const t = g.times[p.time];
    while (p.i < p.fila.length) {
      const passo = p.fila[p.i];
      if (passo.k === 'tatica') {
        t.esc[passo.s].tatica = T.TATICAS[passo.s][Math.floor(this.rng() * 3)].id;
        p.i += 1;
      } else {
        const livres = this.embaralhar(g.oferta[p.time][passo.s].filter((idx) => !t.usados.includes(idx)));
        while (p.pend.length < passo.n && livres.length) { const idx = livres.shift(); t.usados.push(idx); p.pend.push(idx); }
        this.tecnicoFecharJogadores(g, p, passo);
      }
    }
  },

  tecnicoTempo(chatId, g) {
    const faltou = [];
    for (const p of g.jogadores) {
      if (p.i >= p.fila.length) continue;
      faltou.push(p.id);
      this.tecnicoAuto(g, p);
    }
    const rs = faltou.length
      ? [this.say(chatId, `⏰ Acabou o tempo! Escolhi no sorteio o que faltava de: ${faltou.map(tag).join(' ')}. 🎲`, faltou)]
      : [];
    return [...rs, ...this.comecarPartidaTecnico(chatId, g)];
  },

  // ---------- a partida ----------
  linhaTime(g, ti) {
    const t = g.times[ti];
    const linhas = T.SETORES.map((s) => {
      const e = t.esc[s];
      const nomes = e.jogadores.map((i) => T.JOGADORES[i].n).join(', ');
      return `${T.SETOR[s].emoji} ${nomes} — ${T.tatica(s, e.tatica).nome} (${e.por.map(tag).join(' ')})`;
    });
    return `${t.emoji} *${t.nome}* — ${T.formacao(t.formacao).nome}\n${linhas.join('\n')}`;
  },

  comecarPartidaTecnico(chatId, g) {
    g.fase = 'partida';
    g.sim = T.simular(g.times.map((t) => t.esc), g.times.map((t) => t.formacao), g.times, this.rng);
    g.lance = 0;
    g.placar = [0, 0];
    this.prazo(chatId, g, TEMPO_LANCE);
    return [this.say(chatId,
      `🏟️ *BOLA ROLANDO!* 🏟️\n${SEP}\n${this.linhaTime(g, 0)}\n\n${this.linhaTime(g, 1)}\n${SEP}\n` +
      `${g.times[0].emoji} ${g.times[0].nome} x ${g.times[1].nome} ${g.times[1].emoji} — apita o árbitro! 📣`,
      g.jogadores.map((p) => p.id))];
  },

  tecnicoLance(chatId, g) {
    const sim = g.sim;
    const l = sim.lances[g.lance];
    g.lance += 1;
    const t = g.times[l.time];
    let txt = `⏱️ *${l.min}'* — ${t.emoji} ${t.nome}\n${l.texto}`;
    if (l.res === 'gol') {
      g.placar[l.time] += 1;
      txt += `\n\n📊 ${g.times[0].emoji} ${g.times[0].nome} *${g.placar[0]}* x *${g.placar[1]}* ${g.times[1].nome} ${g.times[1].emoji}`;
    }
    const rs = [this.say(chatId, txt)];
    if (g.lance < sim.lances.length) {
      this.prazo(chatId, g, TEMPO_LANCE);
      return rs;
    }
    rs.push(...this.tecnicoFim(chatId, g));
    return rs;
  },

  tecnicoFim(chatId, g) {
    const sim = g.sim;
    const [a, b] = g.times;
    let txt = `🏁 *FIM DE JOGO!*\n${SEP}\n${a.emoji} ${a.nome} *${sim.gols[0]}* x *${sim.gols[1]}* ${b.nome} ${b.emoji}`;
    if (sim.pen) {
      const seq = sim.pen.seq.map(([x, y]) => `${x ? '⚽' : '❌'}${y ? '⚽' : '❌'}`).join(' ');
      txt += `\n\n🥅 *Empatou! Pênaltis:*\n${seq}\n${a.emoji} ${sim.pen.gols[0]} x ${sim.pen.gols[1]} ${b.emoji}`;
    }
    const v = g.times[sim.vencedor];
    const tecnicos = g.jogadores.filter((p) => p.time === sim.vencedor).map((p) => p.id);
    txt += `\n\n🏆 *${v.emoji} ${v.nome} venceu!*\nTécnicos campeões: ${tecnicos.map(tag).join(' ')}`;
    const rs = [this.say(chatId, txt, tecnicos)];
    rs.push(this.say(chatId, this.tecnicoAnalise(g)));
    this.apagar(chatId);
    return rs;
  },

  // por que o time foi bem ou mal: o que casou e o que descasou
  tecnicoAnalise(g) {
    const partes = [0, 1].map((ti) => {
      const an = g.sim.analise[ti];
      const t = g.times[ti];
      const sg = (v) => `${v > 0 ? '+' : ''}${v}`;
      const linhas = [];
      for (const it of an.coesao.itens) {
        if (it.v === 0) continue;
        linhas.push(`${it.v > 0 ? '✅' : '⚠️'} ${T.SETOR[it.a].nome.toLowerCase()} + ${T.SETOR[it.b].nome.toLowerCase()} (${sg(it.v)}): ${it.motivo}`);
      }
      for (const it of an.encaixe.itens) {
        if (it.v === 0) continue;
        linhas.push(`${it.v > 0 ? '✅' : '⚠️'} ${T.SETOR[it.setor].nome.toLowerCase()}: jogadores ${it.v > 0 ? 'combinaram' : 'não combinaram'} com a tática (${sg(it.v)})`);
      }
      if (an.formacao.total !== 0) linhas.push(`${an.formacao.total > 0 ? '✅' : '⚠️'} formação ${an.formacao.formacao} ${an.formacao.total > 0 ? 'combinou' : 'não combinou'} com as táticas (${sg(an.formacao.total)})`);
      if (an.confronto.total !== 0) linhas.push(`${an.confronto.total > 0 ? '✅' : '⚠️'} estilo do time ${an.confronto.total > 0 ? 'levou vantagem sobre' : 'sofreu contra'} o do rival (${sg(an.confronto.total)})`);
      return `${t.emoji} *${t.nome}* (${T.formacao(t.formacao).nome}) — *${sg(an.pontos)} pts* (coesão ${an.coesao.total} · encaixe ${an.encaixe.total} · formação ${an.formacao.total} · confronto ${an.confronto.total})\n${linhas.join('\n') || 'Tudo neutro.'}`;
    });
    return `📊 *POR QUE DEU ISSO?*\n${SEP}\n${partes[0]}\n\n${partes[1]}`;
  },

  // o que o jogador precisa ver agora no privado (usado no /reenviar)
  tecnicoTextoAtual(g, p) {
    if (g.fase === 'formacao') return this.tecnicoMenuFormacao(g, p);
    if (g.fase === 'escolhendo') return `${this.tecnicoIntro(g, p)}\n\n${this.tecnicoMenu(g, p)}`;
    return '⚽ A partida já está rolando, acompanhe no grupo!';
  },
};
