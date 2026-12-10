'use strict';
// Jogo do Técnico no WhatsApp (métodos que o jogos.js junta na classe Jogos).
// Fluxo: /tecnico [1x1|2x2|3x3] → lista ("eu") → sorteio dos times e dos setores → cada técnico escolhe tática e jogador
// no PRIVADO → partida narrada lance a lance no grupo → análise do que casou e do que descasou.

const T = require('./tecnico_dados');

const chave = (id) => String(id).split('@')[0].split(':')[0];
const tag = (id) => `@${chave(id)}`;
const SEP = '▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬';
const TEMPO_ESCOLHA = 300_000; // 5 min pra todo mundo montar a sua parte
const TEMPO_LANCE = 7_000; // pausa entre um lance e outro
const TIMES = [{ nome: 'Azul', emoji: '🔵' }, { nome: 'Vermelho', emoji: '🔴' }];
const NUM = ['1️⃣', '2️⃣', '3️⃣'];
const sinal = (v) => (v > 0 ? `+${v} ✅` : v < 0 ? `${v} ⚠️` : '0 ➖');

module.exports = {
  textoLobbyTecnico(n) {
    return `⚽ *JOGO DO TÉCNICO ${n}x${n}* ⚽\n${SEP}\n` +
      `Pessoal, vai começar o *Técnico ${n}x${n}*!\n` +
      `• ${n === 3 ? 'Cada time tem 3 técnicos: um do *ataque*, um do *meio-campo* e um da *defesa*.' : n === 2 ? 'Cada time tem 2 técnicos: um cuida do *ataque* e o outro do *meio-campo e da defesa*.' : 'Aqui você é o técnico do time inteiro: *ataque, meio-campo e defesa*.'}\n` +
      `• Cada técnico escolhe, *no privado*, a *tática* e o *jogador* do seu setor. As escolhas têm que *combinar* umas com as outras (e com o jogador!).\n` +
      `• Depois o jogo rola aqui no grupo, lance a lance. Quem montar o melhor time leva a partida.\n` +
      `Precisa de ${n * 2} jogadores (${n} contra ${n}).`;
  },

  // ---------- começo ----------
  comecarTecnico(chatId, g) {
    const n = g.modo;
    if (g.jogadores.length < n * 2) return [this.say(chatId, `Precisa de ${n * 2} jogadores pro ${n}x${n} (tem ${g.jogadores.length}).`)];
    const ordem = this.embaralhar(g.jogadores.slice(0, n * 2).map((p) => p.id));
    g.times = TIMES.map((t) => ({ ...t, setores: {}, esc: {} }));
    g.oferta = T.ofertas(this.rng);
    g.jogadores = ordem.map((id, i) => ({ id, time: Math.floor(i / n), setores: [], fila: [], i: 0 }));
    for (const ti of [0, 1]) {
      const ps = g.jogadores.filter((p) => p.time === ti);
      const por = n === 3 ? [['ataque'], ['meio'], ['defesa']] : n === 2 ? [['ataque'], ['meio', 'defesa']] : [['ataque', 'meio', 'defesa']];
      ps.forEach((p, k) => {
        p.setores = por[k];
        for (const s of por[k]) {
          g.times[ti].setores[s] = p.id;
          p.fila.push({ s, p: 'tatica' }, { s, p: 'jogador' });
        }
      });
    }
    g.fase = 'escolhendo';
    g.inicio = this.agora();
    g.prontos = 0;
    this.marcarPartida(chatId, g);
    this.prazo(chatId, g, TEMPO_ESCOLHA);
    const ids = g.jogadores.map((p) => p.id);
    const rs = [this.say(chatId,
      `⚽ *TÉCNICO ${n}x${n} — TIMES SORTEADOS!* ⚽\n${SEP}\n` +
      `📩 Cada técnico: *olhe o seu privado com o bot*. Lá está quem é responsável por cada setor e onde você monta a sua parte. ` +
      `Quando todo mundo terminar, o jogo rola aqui! (${TEMPO_ESCOLHA / 60000} min) Não chegou? Mande */reenviar*.`, ids)];
    for (const p of g.jogadores) rs.push(this.dm(chatId, p.id, this.tecnicoIntro(g, p) + '\n\n' + this.tecnicoMenu(g, p), `⚠️ ${tag(p.id)} não consegui te mandar o privado. Mande */reenviar* aqui no grupo que eu tento de novo.`));
    return rs;
  },

  nomeTecnico(g, id) { return (g.nomes && g.nomes[chave(id)]) || this.nome(id); },

  // no privado: quem é o seu time, quem é responsável por cada setor (você inclusive) e o que fazer
  tecnicoIntro(g, p) {
    const bloco = (ti) => {
      const t = g.times[ti];
      return `${t.emoji} *TIME ${t.nome.toUpperCase()}*\n` + T.SETORES.map((s) => {
        const quem = t.setores[s];
        return `${T.SETOR[s].emoji} ${T.SETOR[s].nome}: ${chave(quem) === chave(p.id) ? '*VOCÊ* 👈' : this.nomeTecnico(g, quem)}`;
      }).join('\n');
    };
    const t = g.times[p.time];
    const partes = p.setores.map((s) => `${T.SETOR[s].emoji} *${T.SETOR[s].nome}*`).join(' e ');
    return `⚽ *TÉCNICO ${g.modo}x${g.modo}*\n${SEP}\n${bloco(p.time)}\n\n${bloco(1 - p.time)}\n${SEP}\n` +
      `Você é o responsável pelo ${partes} do ${t.emoji} *time ${t.nome}*. Faça a sua parte: escolha a *tática* e o *jogador*, sempre respondendo com o *número* da opção. ` +
      `As escolhas têm que *combinar* entre si e com o jogador!`;
  },

  // texto do passo atual do técnico (tática ou jogador)
  tecnicoMenu(g, p) {
    if (p.i >= p.fila.length) return '✅ Você já montou a sua parte! Agora é esperar o resto do time e do rival.';
    const passo = p.fila[p.i];
    const s = passo.s;
    const time = g.times[p.time];
    const esc = time.esc;
    const cab = `${T.SETOR[s].emoji} *${T.SETOR[s].nome}*`;
    if (passo.p === 'tatica') {
      const linhas = T.TATICAS[s].map((t, k) => {
        const dicas = T.SETORES.filter((o) => o !== s && esc[o] && esc[o].tatica).map((o) => {
          const [a, b] = T.SETORES.indexOf(o) < T.SETORES.indexOf(s) ? [o, s] : [s, o];
          const ta = a === s ? t.id : esc[a].tatica;
          const tb = b === s ? t.id : esc[b].tatica;
          return `${T.SETOR[o].nome.toLowerCase()} do time: ${sinal(T.valorPar(`${a}+${b}`, ta, tb))}`;
        });
        return `${NUM[k]} *${t.nome}* — ${t.desc}${dicas.length ? `\n     🧩 ${dicas.join(' · ')}` : ''}`;
      });
      return `${cab} — escolha a *TÁTICA*:\n\n${linhas.join('\n')}\n\n${this.tecnicoColegas(g, p)}Responda com o número (1, 2 ou 3).`;
    }
    const tat = esc[s].tatica;
    const nomeTat = T.tatica(s, tat).nome;
    const linhas = g.oferta[p.time][s].map((idx, k) => {
      const j = T.JOGADORES[idx];
      const a = T.ARQ[s][j.a];
      return `${NUM[k]} *${j.n}* (${j.o}) — ${a.nome}: ${a.desc}\n     encaixe com "${nomeTat}": ${sinal(a.afin[tat])}`;
    });
    return `${cab} — tática: *${nomeTat}*. Agora escolha o *JOGADOR*:\n\n${linhas.join('\n')}\n\nResponda com o número (1, 2 ou 3).`;
  },

  // o que os colegas de time já escolheram (só quem fechou o setor)
  tecnicoColegas(g, p) {
    const t = g.times[p.time];
    const feitos = T.SETORES.filter((s) => !p.setores.includes(s) && t.esc[s] && t.esc[s].jogador !== undefined);
    if (!feitos.length) return '';
    const linhas = feitos.map((s) => `• ${T.SETOR[s].nome}: *${T.tatica(s, t.esc[s].tatica).nome}* com ${T.JOGADORES[t.esc[s].jogador].n}`);
    return `👥 *Seu time já escolheu:*\n${linhas.join('\n')}\n\n`;
  },

  // ---------- escolhas ----------
  tecnicoPrivado(chatId, g, p, cmd, arg) {
    const dm = (t) => [this.dm(chatId, p.id, t)];
    if (cmd === 'reenviar' || cmd === 'minhapalavra') return this.reenviar(chatId, g, p, true) || dm('Acabei de reenviar. Confira e tente de novo em instantes.');
    if (g.fase !== 'escolhendo') return dm('Agora não tem nada pra escolher. Acompanhe o jogo no grupo! ⚽');
    if (p.i >= p.fila.length) return dm(this.tecnicoMenu(g, p));
    const n = parseInt((String(arg).match(/\d+/) || [])[0], 10);
    if (![1, 2, 3].includes(n)) return dm(`Responda só com o número da opção (1, 2 ou 3).\n\n${this.tecnicoMenu(g, p)}`);
    const passo = this.tecnicoAplicar(g, p, n);
    const rs = [];
    const time = g.times[p.time];
    const esc = time.esc[passo.s];
    if (passo.p === 'tatica') {
      rs.push(...dm(`✅ Tática do ${T.SETOR[passo.s].nome.toLowerCase()}: *${T.tatica(passo.s, esc.tatica).nome}*.\n\n${this.tecnicoMenu(g, p)}`));
      return rs;
    }
    const j = T.JOGADORES[esc.jogador];
    const colegas = g.jogadores.filter((x) => x.time === p.time && x.id !== p.id);
    for (const c of colegas) {
      rs.push(this.dm(chatId, c.id, `📢 Seu time: o *${T.SETOR[passo.s].nome.toLowerCase()}* ficou com *${T.tatica(passo.s, esc.tatica).nome}* e ${j.n}.\n\n${c.i < c.fila.length ? this.tecnicoMenu(g, c) : ''}`.trim()));
    }
    if (p.i < p.fila.length) {
      rs.push(...dm(`✅ ${T.SETOR[passo.s].nome.toLowerCase()} fechado: *${esc.tatica ? T.tatica(passo.s, esc.tatica).nome : ''}* com *${j.n}*.\n\nAgora o próximo setor:\n\n${this.tecnicoMenu(g, p)}`));
    } else {
      rs.push(...dm(`✅ Sua parte está pronta: *${T.tatica(passo.s, esc.tatica).nome}* com *${j.n}*. Agora é esperar o resto! ⏳`));
      g.prontos += 1;
      if (g.jogadores.every((x) => x.i >= x.fila.length)) rs.push(...this.comecarPartidaTecnico(chatId, g));
    }
    return rs;
  },

  tecnicoAplicar(g, p, n) {
    const passo = p.fila[p.i];
    const time = g.times[p.time];
    const esc = (time.esc[passo.s] = time.esc[passo.s] || {});
    if (passo.p === 'tatica') esc.tatica = T.TATICAS[passo.s][n - 1].id;
    else esc.jogador = g.oferta[p.time][passo.s][n - 1];
    p.i += 1;
    return passo;
  },

  // tempo acabou: quem não escolheu tudo recebe escolhas no automático
  tecnicoTempo(chatId, g) {
    const faltou = [];
    for (const p of g.jogadores) {
      if (p.i >= p.fila.length) continue;
      faltou.push(p.id);
      while (p.i < p.fila.length) this.tecnicoAplicar(g, p, 1 + Math.floor(this.rng() * 3));
    }
    const rs = faltou.length
      ? [this.say(chatId, `⏰ Acabou o tempo! Escolhi no sorteio a parte de: ${faltou.map(tag).join(' ')}. 🎲`, faltou)]
      : [];
    return [...rs, ...this.comecarPartidaTecnico(chatId, g)];
  },

  // ---------- a partida ----------
  linhaTime(g, ti) {
    const t = g.times[ti];
    return `${t.emoji} *${t.nome}*\n` + T.SETORES.map((s) => {
      const e = t.esc[s];
      return `${T.SETOR[s].emoji} ${T.JOGADORES[e.jogador].n} — ${T.tatica(s, e.tatica).nome} (técnico: ${tag(t.setores[s])})`;
    }).join('\n');
  },

  comecarPartidaTecnico(chatId, g) {
    g.fase = 'partida';
    g.sim = T.simular([g.times[0].esc, g.times[1].esc], g.times, this.rng);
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
      const linhas = [];
      for (const it of an.coesao.itens) {
        if (it.v === 0) continue;
        linhas.push(`${it.v > 0 ? '✅' : '⚠️'} ${T.SETOR[it.a].nome.toLowerCase()} + ${T.SETOR[it.b].nome.toLowerCase()} (${it.v > 0 ? '+' : ''}${it.v}): ${it.motivo}`);
      }
      for (const it of an.encaixe.itens) {
        if (it.v === 0) continue;
        linhas.push(`${it.v > 0 ? '✅' : '⚠️'} ${it.jogador} ${it.v > 0 ? 'combinou' : 'não combinou'} com a tática (${it.v > 0 ? '+' : ''}${it.v})`);
      }
      return `${t.emoji} *${t.nome}* — *${an.pontos > 0 ? '+' : ''}${an.pontos} pts* (coesão ${an.coesao.total} · encaixe ${an.encaixe.total} · confronto ${an.confronto.total})\n${linhas.join('\n') || 'Tudo neutro.'}`;
    });
    return `📊 *POR QUE DEU ISSO?*\n${SEP}\n${partes[0]}\n\n${partes[1]}`;
  },
};
