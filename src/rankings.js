// Cálculo dos rankings a partir das partidas finalizadas (tudo recalculado do histórico).

const { variantes, usuario } = require('./castigo');

const FUSO = 'America/Sao_Paulo';
const diaDe = (ts) => new Date(ts).toLocaleDateString('sv-SE', { timeZone: FUSO }); // AAAA-MM-DD
const dataBR = (ts) => new Date(ts).toLocaleDateString('pt-BR', { timeZone: FUSO });

const K = 32;               // sensibilidade do ELO
const MIN_JOGOS_COMBO = 2;  // mínimo de jogos juntos pra entrar em melhor/pior dupla/trio

const medalha = (i) => ['🥇', '🥈', '🥉'][i] || `${i + 1}.`;
const media = (xs) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1);

function nomeDe(store, id) {
  const j = store.data.jogadores[id];
  return j ? j.nome : id.split('@')[0];
}

// marca a pessoa no texto (@número) e guarda o id em `mencoes` pra o bot marcar de verdade
const marca = (id, mencoes) => { if (mencoes && !mencoes.includes(id)) mencoes.push(id); return `@${String(id).split('@')[0].split(':')[0]}`; };

function calcular(store, chatId) {
  const jog = {};
  const combos = {};
  const get = (id) =>
    (jog[id] ||= { id, jogos: 0, v: 0, d: 0, gols: 0, assist: 0, elo: 1000, titulos: 0, vices: 0, seq: 0, melhorV: 0, piorD: 0, dias: {} });
  // sequência atual (+ vitórias seguidas, - derrotas seguidas), melhores sequências e resultados por dia
  const resultado = (g, ganhou, dia) => {
    if (ganhou) { g.seq = g.seq > 0 ? g.seq + 1 : 1; g.melhorV = Math.max(g.melhorV, g.seq); }
    else { g.seq = g.seq < 0 ? g.seq - 1 : -1; g.piorD = Math.max(g.piorD, -g.seq); }
    if (dia) { const d = (g.dias[dia] ||= { v: 0, d: 0 }); ganhou ? d.v++ : d.d++; }
  };

  const partidas = Object.values(store.data.partidas)
    .filter((p) => p.chatId === chatId && p.estado === 'finalizada')
    .sort((a, b) => a.id - b.id);

  for (const p of partidas) {
    const A = p.timeA.jogadores;
    const B = p.timeB.jogadores;
    const aGanhou = p.vencedor === p.timeA.clube;
    const eloA = media(A.map((id) => get(id).elo));
    const eloB = media(B.map((id) => get(id).elo));
    const esperadoA = 1 / (1 + Math.pow(10, (eloB - eloA) / 400));
    const delta = K * ((aGanhou ? 1 : 0) - esperadoA);

    const dia = p.finalizadaEm ? diaDe(p.finalizadaEm) : null;
    for (const id of A) {
      const g = get(id);
      g.jogos++;
      aGanhou ? g.v++ : g.d++;
      g.elo += delta;
      resultado(g, aGanhou, dia);
    }
    for (const id of B) {
      const g = get(id);
      g.jogos++;
      aGanhou ? g.d++ : g.v++;
      g.elo -= delta;
      resultado(g, !aGanhou, dia);
    }
    for (const [id, s] of Object.entries(p.stats || {})) {
      const g = get(id);
      g.gols += s.gols || 0;
      g.assist += s.assist || 0;
    }
    for (const [time, ganhou] of [[A, aGanhou], [B, !aGanhou]]) {
      if (time.length < 2) continue;
      const key = [...time].sort().join('|');
      const c = (combos[key] ||= { ids: [...time].sort(), jogos: 0, v: 0 });
      c.jogos++;
      if (ganhou) c.v++;
    }
  }

  for (const c of Object.values(store.data.campeonatos)) {
    if (c.chatId !== chatId || c.status !== 'fim') continue;
    for (const id of c.campeaoJogadores || []) get(id).titulos++;
    for (const id of c.viceJogadores || []) get(id).vices++;
  }
  return { jog, combos };
}

function lista(titulo, linhas, vazio) {
  if (!linhas.length) return `${titulo}\n\n${vazio}`;
  return `${titulo}\n\n${linhas.join('\n')}`;
}

function top(store, chatId, { titulo, valor, filtro, ordenar, vazio, limite = 10 }, mencoes) {
  const { jog } = calcular(store, chatId);
  const itens = Object.values(jog).filter(filtro).sort(ordenar).slice(0, limite);
  const linhas = itens.map((g, i) => `${medalha(i)} ${marca(g.id, mencoes)} — ${valor(g)}`);
  return lista(titulo, linhas, vazio);
}

function rankingElo(store, chatId, mencoes) {
  return top(store, chatId, {
    titulo: '📊 *Ranking geral (ELO)*',
    valor: (g) => `${Math.round(g.elo)} pts (${g.v}V ${g.d}D)`,
    filtro: (g) => g.jogos > 0,
    ordenar: (a, b) => b.elo - a.elo || b.jogos - a.jogos,
    vazio: 'Ainda não teve nenhuma partida finalizada.',
  }, mencoes);
}

function trofeus(store, chatId, mencoes) {
  return top(store, chatId, {
    titulo: '🏆 *Troféus*',
    valor: (g) => `${g.titulos} 🏆${g.vices ? ` | ${g.vices} vice` : ''}`,
    filtro: (g) => g.titulos > 0 || g.vices > 0,
    ordenar: (a, b) => b.titulos - a.titulos || b.vices - a.vices,
    vazio: 'Nenhum campeonato terminou ainda.',
  }, mencoes);
}

function artilharia(store, chatId, mencoes) {
  return top(store, chatId, {
    titulo: '⚽ *Artilharia*',
    valor: (g) => `${g.gols} gols em ${g.jogos} jogos`,
    filtro: (g) => g.gols > 0,
    ordenar: (a, b) => b.gols - a.gols || a.jogos - b.jogos,
    vazio: 'Ninguém registrou gols ainda. Use /gols N depois da partida.',
  }, mencoes);
}

function assistencias(store, chatId, mencoes) {
  return top(store, chatId, {
    titulo: '🎯 *Assistências*',
    valor: (g) => `${g.assist} assist. em ${g.jogos} jogos`,
    filtro: (g) => g.assist > 0,
    ordenar: (a, b) => b.assist - a.assist || a.jogos - b.jogos,
    vazio: 'Ninguém registrou assistências ainda. Use /assist N depois da partida.',
  }, mencoes);
}

function derrotas(store, chatId, mencoes) {
  return top(store, chatId, {
    titulo: '💔 *Mais derrotas (os "fregueses")*',
    valor: (g) => `${g.d} derrotas em ${g.jogos} jogos`,
    filtro: (g) => g.d > 0,
    ordenar: (a, b) => b.d - a.d || b.jogos - a.jogos,
    vazio: 'Ninguém perdeu ainda.',
  }, mencoes);
}

function combos(store, chatId, tamanho, mencoes) {
  const nomeTipo = tamanho === 3 ? 'trio' : 'dupla';
  const { combos: cs } = calcular(store, chatId);
  const elegiveis = Object.values(cs)
    .filter((c) => c.ids.length === tamanho && c.jogos >= MIN_JOGOS_COMBO)
    .map((c) => ({ ...c, taxa: c.v / c.jogos }));

  if (!elegiveis.length) {
    return `🤝 *Melhor e pior ${nomeTipo}*\n\nAinda não tem ${nomeTipo} com ${MIN_JOGOS_COMBO}+ jogos juntos.`;
  }
  const fmt = (c) => {
    const nomes = c.ids.map((id) => marca(id, mencoes)).join(' + ');
    return `${nomes} — ${Math.round(c.taxa * 100)}% (${c.v}V ${c.jogos - c.v}D)`;
  };
  const melhores = [...elegiveis].sort((a, b) => b.taxa - a.taxa || b.jogos - a.jogos);
  const piores = [...elegiveis].sort((a, b) => a.taxa - b.taxa || b.jogos - a.jogos);

  let txt = `🤝 *Melhor e pior ${nomeTipo}* (mín. ${MIN_JOGOS_COMBO} jogos juntos)\n\n🔥 *Melhores*\n`;
  txt += melhores.slice(0, 3).map((c, i) => `${medalha(i)} ${fmt(c)}`).join('\n');
  if (elegiveis.length > 1) {
    txt += `\n\n🥶 *Pior ${nomeTipo}*\n${fmt(piores[0])}`;
  }
  return txt;
}

// acha a pessoa nos dados mesmo que o id venha em outra forma (número com/sem 9, @lid...)
function acharJog(jog, id) {
  if (jog[id]) return jog[id];
  const alvo = new Set(variantes(usuario(id)));
  return Object.values(jog).find((g) => variantes(usuario(g.id)).some((v) => alvo.has(v))) || null;
}

const pct = (v, d) => (v + d ? Math.round((v / (v + d)) * 100) + '%' : '-');

function perfil(store, chatId, id, mencoes) {
  const { jog } = calcular(store, chatId);
  const g = acharJog(jog, id);
  const nome = marca(g ? g.id : id, mencoes);
  if (!g) return `📇 ${nome}\n\nAinda sem partidas finalizadas.`;
  const seq = g.seq > 0 ? `${g.seq} vitória(s) seguida(s)` : g.seq < 0 ? `${-g.seq} derrota(s) seguida(s)` : 'nenhuma';
  return (
    `📇 ${nome}\n\n` +
    `📊 ELO: ${Math.round(g.elo)}\n` +
    `🎮 Jogos: ${g.jogos} (${g.v}V ${g.d}D — ${pct(g.v, g.d)})\n` +
    `🏆 Títulos: ${g.titulos} | 🥈 Vices: ${g.vices}\n` +
    `⚽ Gols: ${g.gols} | 🎯 Assistências: ${g.assist}\n` +
    `🔥 Sequência atual: ${seq}\n` +
    `📈 Melhor sequência de vitórias: ${g.melhorV}\n` +
    `📉 Maior sequência de derrotas: ${g.piorD}`
  );
}

function desempenho(store, chatId, id, mencoes, agora = Date.now()) {
  const { jog } = calcular(store, chatId);
  const g = acharJog(jog, id);
  const nome = marca(g ? g.id : id, mencoes);
  const d = g && g.dias[diaDe(agora)];
  if (!d || (!d.v && !d.d)) return `📅 ${nome} ainda não jogou hoje.`;
  return (
    `📅 *Desempenho de hoje* — ${nome}\n\n` +
    `✅ Vitórias: ${d.v}\n` +
    `❌ Derrotas: ${d.d}\n` +
    `📊 Aproveitamento: ${pct(d.v, d.d)}`
  );
}

// campeonatos já encerrados (do mais recente pro mais antigo), com os campeões marcados
function historico(store, chatId, mencoes, nomeCamp = () => 'Campeonato', limite = 10) {
  const fim = Object.values(store.data.campeonatos)
    .filter((c) => c.chatId === chatId && c.status === 'fim')
    .sort((a, b) => (b.encerradoEm || 0) - (a.encerradoEm || 0));
  if (!fim.length) return '📜 *Histórico*\n\nNenhum campeonato terminou ainda.';
  const linhas = fim.slice(0, limite).map((c, i) => {
    let nome = 'Campeonato';
    try { nome = nomeCamp(c) || nome; } catch (e) { /* camp antigo sem competição */ }
    const modo = c.modo ? ` ${String(c.modo).toUpperCase()}` : '';
    const quando = c.encerradoEm ? `${dataBR(c.encerradoEm)} — ` : '';
    const campeoes = (c.campeaoJogadores || []).map((j) => marca(j, mencoes)).join(' ');
    return `${i + 1}. ${quando}${nome}${modo}\n   🏆 ${c.campeao || '?'}${campeoes ? ` (${campeoes})` : ''}`;
  });
  const resto = fim.length > limite ? `\n\n_Mostrando os ${limite} mais recentes de ${fim.length}._` : '';
  return `📜 *Histórico de campeonatos*\n\n${linhas.join('\n')}${resto}`;
}

// confronto direto entre duas pessoas: partidas em times opostos (e, à parte, as que jogaram do mesmo lado)
const mesma = (a, b) => { const x = new Set(variantes(usuario(a))); return variantes(usuario(b)).some((v) => x.has(v)); };

function confronto(store, chatId, euId, outroId, mencoes) {
  const eu = marca(euId, mencoes);
  const outro = marca(outroId, mencoes);
  const lado = (p, id) => (p.timeA.jogadores.some((j) => mesma(j, id)) ? 'A' : p.timeB.jogadores.some((j) => mesma(j, id)) ? 'B' : null);
  const partidas = Object.values(store.data.partidas)
    .filter((p) => p.chatId === chatId && p.estado === 'finalizada')
    .sort((a, b) => a.id - b.id);
  const contra = [];
  let juntos = 0;
  let juntosV = 0;
  for (const p of partidas) {
    const a = lado(p, euId);
    const b = lado(p, outroId);
    if (!a || !b) continue;
    const ganhador = p.vencedor === p.timeA.clube ? 'A' : 'B';
    if (a === b) { juntos++; if (ganhador === a) juntosV++; continue; }
    contra.push({ p, euVenceu: ganhador === a, meuClube: a === 'A' ? p.timeA.clube : p.timeB.clube, clubeDele: b === 'A' ? p.timeA.clube : p.timeB.clube });
  }
  const cab = `⚔️ *Confronto direto*\n${eu} 🆚 ${outro}\n\n`;
  const extra = juntos ? `\n\n🤝 Já jogaram juntos: ${juntos} partida(s), ${juntosV} vitória(s)` : '';
  if (!contra.length) return `${cab}Ainda não se enfrentaram em nenhuma partida.${extra}`;
  const vEu = contra.filter((c) => c.euVenceu).length;
  const vOutro = contra.length - vEu;
  const ultimas = contra.slice(-5).reverse().map((c) => {
    const quando = c.p.finalizadaEm ? `${dataBR(c.p.finalizadaEm).slice(0, 5)} — ` : '';
    return `• ${quando}${c.meuClube} 🆚 ${c.clubeDele} → venceu ${c.euVenceu ? eu : outro}`;
  });
  return (
    cab +
    `🎮 Partidas: ${contra.length}\n` +
    `✅ Vitórias de ${eu}: ${vEu}\n` +
    `✅ Vitórias de ${outro}: ${vOutro}\n` +
    `📊 Seu aproveitamento: ${pct(vEu, vOutro)}\n\n` +
    `*Últimas ${Math.min(5, contra.length)}:*\n${ultimas.join('\n')}` +
    extra
  );
}

module.exports = {
  calcular, rankingElo, trofeus, artilharia, assistencias, derrotas, combos, perfil, desempenho, historico, confronto, nomeDe,
};
