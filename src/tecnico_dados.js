'use strict';
// Jogo do Técnico (1x1, 2x2 e 3x3): dados e regras.
// Cada time tem 3 jogadores em campo (ataque, meio, defesa). O técnico de cada setor escolhe uma TÁTICA e um JOGADOR.
// A nota do time vem de 3 coisas: coesão (as táticas combinam entre si?), encaixe (o jogador combina com a tática?)
// e confronto (o estilo do time ganha do estilo do rival?). Depois uma partida é simulada em lances.
// Tudo aqui é puro (sem WhatsApp): quem usa é o jogos.js. As notas dos jogadores são fictícias (ajuste à vontade).

const SETORES = ['ataque', 'meio', 'defesa'];
const SETOR = {
  ataque: { nome: 'ATAQUE', emoji: '⚔️' },
  meio: { nome: 'MEIO-CAMPO', emoji: '🎯' },
  defesa: { nome: 'DEFESA', emoji: '🛡️' },
};

// estilo: PRESS (pressão), POSSE (bola no chão), DIRETO (jogo vertical), RECUADO (fecha e espera), NEUTRO
const TATICAS = {
  ataque: [
    { id: 'pressao', nome: 'Pressiona alto', desc: 'sufoca a saída de bola do rival', estilo: 'PRESS' },
    { id: 'espera', nome: 'Espera a bola', desc: 'fica recuado e espera pra contra-atacar', estilo: 'RECUADO' },
    { id: 'constroi', nome: 'Constrói e faz tabela', desc: 'segura a bola e triangula', estilo: 'POSSE' },
  ],
  meio: [
    { id: 'longa', nome: 'Bola longa', desc: 'lançamentos e jogo direto', estilo: 'DIRETO' },
    { id: 'toque', nome: 'Toque curto', desc: 'trabalha a bola, posse', estilo: 'POSSE' },
    { id: 'rapida', nome: 'Transição rápida', desc: 'rouba e ataca em velocidade', estilo: 'DIRETO' },
  ],
  defesa: [
    { id: 'alta', nome: 'Linha alta', desc: 'sobe pra pressionar', estilo: 'PRESS' },
    { id: 'media', nome: 'Linha média', desc: 'equilibrada, nem sobe nem recua', estilo: 'NEUTRO' },
    { id: 'baixa', nome: 'Linha baixa', desc: 'recuada, fecha os espaços', estilo: 'RECUADO' },
  ],
};
const tatica = (setor, id) => TATICAS[setor].find((t) => t.id === id);

// quem vence quem (confronto de estilos): pressão ganha da posse, posse ganha de quem se fecha,
// quem se fecha ganha do jogo direto, o jogo direto ganha da pressão
const VENCE = { PRESS: 'POSSE', POSSE: 'RECUADO', RECUADO: 'DIRETO', DIRETO: 'PRESS' };

// coesão: quanto as táticas de dois setores combinam (+2 casa muito ... -2 briga muito)
const PARES = {
  'ataque+meio': {
    pressao: { longa: 2, toque: -2, rapida: 1 },
    espera: { longa: 0, toque: -1, rapida: 2 },
    constroi: { longa: -2, toque: 2, rapida: 0 },
  },
  'meio+defesa': {
    longa: { alta: -1, media: 0, baixa: 1 },
    toque: { alta: 1, media: 2, baixa: -2 },
    rapida: { alta: 0, media: 1, baixa: 2 },
  },
  'ataque+defesa': {
    pressao: { alta: 2, media: 1, baixa: 1 },
    espera: { alta: -1, media: 0, baixa: -2 },
    constroi: { alta: 1, media: 1, baixa: -1 },
  },
};
const MOTIVOS = {
  'ataque+meio': {
    'pressao|longa': 'o ataque rouba no alto e o meio lança em profundidade',
    'pressao|toque': 'o ataque pressiona, mas o meio demora com a bola e o time se desencontra',
    'espera|rapida': 'rouba e sai em velocidade no contra-ataque',
    'espera|toque': 'o ataque espera a bola e o meio quer tocar: ninguém acelera',
    'constroi|toque': 'posse de bola de verdade, todo mundo tocando junto',
    'constroi|longa': 'o ataque pede a bola no pé e recebe lançamento',
  },
  'meio+defesa': {
    'toque|media': 'o meio que toca tem a defesa por perto pra sair jogando',
    'rapida|baixa': 'a defesa segura e o meio sai na velocidade',
    'toque|baixa': 'defesa longe do meio que quer tocar: sobra espaço no meio',
    'longa|alta': 'a defesa sobe e o meio só lança: a bola passa direto',
  },
  'ataque+defesa': {
    'pressao|alta': 'time compacto, sufocando lá na frente',
    'pressao|baixa': 'a pressão lá na frente protege a defesa recuada',
    'espera|baixa': 'ataque parado e defesa recuada: o rival domina e chega fácil',
    'espera|alta': 'a defesa sobe e o ataque fica esperando lá longe',
    'constroi|baixa': 'o ataque quer a bola e a defesa está muito atrás',
  },
};

// jogadores: arquétipos de cada setor, com a afinidade (-2 a +2) de cada um com as táticas do SEU setor
const ARQ = {
  ataque: {
    velocista: { nome: 'Velocista', desc: 'rápido, dribla e arranca', afin: { pressao: 0, espera: 2, constroi: -1 } },
    pivo: { nome: 'Pivô', desc: 'forte, segura a bola e faz tabela', afin: { pressao: -1, espera: 0, constroi: 2 } },
    pressionador: { nome: 'Pressionador', desc: 'corre muito e sufoca a saída de bola', afin: { pressao: 2, espera: -1, constroi: 0 } },
    matador: { nome: 'Matador', desc: 'faro de gol, mas corre pouco', afin: { pressao: -2, espera: 1, constroi: 1 } },
  },
  meio: {
    maestro: { nome: 'Maestro', desc: 'mais lento, passe longo e visão de jogo', afin: { longa: 2, toque: 1, rapida: -2 } },
    driblador: { nome: 'Driblador', desc: 'rápido, dribla e quebra linhas', afin: { longa: -1, toque: 0, rapida: 2 } },
    pulmao: { nome: 'Pulmão', desc: 'corre o campo todo e desarma, toca pouco', afin: { longa: 1, toque: -2, rapida: 1 } },
    armador: { nome: 'Armador', desc: 'técnico, toque curto e tabelas', afin: { longa: -2, toque: 2, rapida: 0 } },
  },
  defesa: {
    xerife: { nome: 'Xerife', desc: 'forte no desarme e no alto, mas lento', afin: { alta: -2, media: 1, baixa: 2 } },
    rapido: { nome: 'Zagueiro rápido', desc: 'cobre muito espaço nas costas', afin: { alta: 2, media: 0, baixa: -2 } },
    construtor: { nome: 'Construtor', desc: 'sai jogando com qualidade', afin: { alta: 1, media: 2, baixa: -1 } },
    muralha: { nome: 'Muralha', desc: 'posicionamento e antecipação', afin: { alta: 0, media: 1, baixa: 1 } },
  },
};

// n = nome, s = setor, a = arquétipo, o = nota (fictícia). Pra cada arquétipo, pelo menos 3 jogadores com notas parecidas.
const J = (n, s, a, o) => ({ n, s, a, o });
const JOGADORES = [
  J('Mbappé', 'ataque', 'velocista', 93), J('Vinícius Jr.', 'ataque', 'velocista', 92), J('Rafael Leão', 'ataque', 'velocista', 90),
  J('Osimhen', 'ataque', 'pivo', 90), J('Gyökeres', 'ataque', 'pivo', 90), J('Darwin Núñez', 'ataque', 'pivo', 89),
  J('Julián Álvarez', 'ataque', 'pressionador', 91), J('Lautaro Martínez', 'ataque', 'pressionador', 91), J('Raphinha', 'ataque', 'pressionador', 90),
  J('Haaland', 'ataque', 'matador', 93), J('Harry Kane', 'ataque', 'matador', 92), J('Lewandowski', 'ataque', 'matador', 91),

  J('Rodri', 'meio', 'maestro', 93), J('Kroos', 'meio', 'maestro', 92), J('Modrić', 'meio', 'maestro', 91),
  J('Musiala', 'meio', 'driblador', 92), J('Wirtz', 'meio', 'driblador', 92), J('Bernardo Silva', 'meio', 'driblador', 91),
  J('Valverde', 'meio', 'pulmao', 91), J('Barella', 'meio', 'pulmao', 91), J('Kanté', 'meio', 'pulmao', 90),
  J('De Bruyne', 'meio', 'armador', 92), J('Pedri', 'meio', 'armador', 92), J('Ødegaard', 'meio', 'armador', 91),

  J('Van Dijk', 'defesa', 'xerife', 91), J('Rúben Dias', 'defesa', 'xerife', 91), J('Marquinhos', 'defesa', 'xerife', 90),
  J('Militão', 'defesa', 'rapido', 90), J('Kim Min-jae', 'defesa', 'rapido', 90), J('Van de Ven', 'defesa', 'rapido', 89),
  J('Bastoni', 'defesa', 'construtor', 91), J('Saliba', 'defesa', 'construtor', 91), J('Laporte', 'defesa', 'construtor', 90),
  J('Gabriel Magalhães', 'defesa', 'muralha', 91), J('Rüdiger', 'defesa', 'muralha', 90), J('Guéhi', 'defesa', 'muralha', 90),
];

function embaralhar(arr, rng) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Sorteia os jogadores oferecidos a cada time: pra cada setor, 3 arquétipos; cada time recebe um jogador de cada
// arquétipo (os dois de nota igual ou quase). Os times ficam equilibrados, mas com jogadores diferentes.
// Devolve [ofertaTimeA, ofertaTimeB], cada uma { ataque: [idx, idx, idx], meio: [...], defesa: [...] }.
function ofertas(rng = Math.random) {
  const A = {};
  const B = {};
  for (const s of SETORES) {
    A[s] = []; B[s] = [];
    for (const a of embaralhar(Object.keys(ARQ[s]), rng).slice(0, 3)) {
      const idx = JOGADORES.map((_, i) => i).filter((i) => JOGADORES[i].s === s && JOGADORES[i].a === a);
      let melhor = null;
      for (let x = 0; x < idx.length; x++) {
        for (let y = x + 1; y < idx.length; y++) {
          const d = Math.abs(JOGADORES[idx[x]].o - JOGADORES[idx[y]].o);
          if (!melhor || d < melhor.d || (d === melhor.d && rng() < 0.5)) melhor = { d, par: [idx[x], idx[y]] };
        }
      }
      const par = rng() < 0.5 ? melhor.par : [melhor.par[1], melhor.par[0]];
      A[s].push(par[0]); B[s].push(par[1]);
    }
    A[s] = embaralhar(A[s], rng); B[s] = embaralhar(B[s], rng);
  }
  return [A, B];
}

// ---------- pontuação ----------
function valorPar(par, ta, tb) { return PARES[par][ta][tb]; }
function motivoPar(par, ta, tb) {
  const v = valorPar(par, ta, tb);
  return (MOTIVOS[par] || {})[`${ta}|${tb}`] || (v > 0 ? 'combinam bem' : v < 0 ? 'não combinam' : 'neutro');
}

// esc = { ataque: { tatica, jogador }, meio: {...}, defesa: {...} }
function coesao(esc) {
  const itens = [['ataque', 'meio'], ['meio', 'defesa'], ['ataque', 'defesa']].map(([a, b]) => {
    const par = `${a}+${b}`;
    const v = valorPar(par, esc[a].tatica, esc[b].tatica);
    return { par, a, b, v, motivo: motivoPar(par, esc[a].tatica, esc[b].tatica) };
  });
  return { total: itens.reduce((s, x) => s + x.v, 0), itens };
}

function encaixe(esc) {
  const itens = SETORES.map((s) => {
    const jog = JOGADORES[esc[s].jogador];
    const v = ARQ[s][jog.a].afin[esc[s].tatica];
    return { setor: s, jogador: jog.n, v };
  });
  return { total: itens.reduce((s, x) => s + x.v, 0), itens };
}

function estiloDe(esc, s) { return tatica(s, esc[s].tatica).estilo; }
function duelo(meu, deles) { // +1 se o meu estilo vence o deles, -1 se perde
  if (VENCE[meu] === deles) return 1;
  if (VENCE[deles] === meu) return -1;
  return 0;
}
// confronto: o estilo do time inteiro contra o do rival (os 3 setores de um contra os 3 do outro), de -3 a +3
function confronto(esc, rival) {
  const itens = [];
  for (const s1 of SETORES) {
    for (const s2 of SETORES) {
      itens.push({ meu: s1, deles: s2, v: duelo(estiloDe(esc, s1), estiloDe(rival, s2)) });
    }
  }
  return { total: Math.round(itens.reduce((x, i) => x + i.v, 0) / 3), itens };
}

function notaMedia(esc) { return SETORES.reduce((s, x) => s + JOGADORES[esc[x].jogador].o, 0) / 3; }

function analisar(esc, rival) {
  const c = coesao(esc); const e = encaixe(esc); const f = confronto(esc, rival);
  const pontos = c.total + e.total + f.total;
  return { coesao: c, encaixe: e, confronto: f, pontos, forca: notaMedia(esc) + 1.2 * pontos };
}

// ---------- narração dos lances ----------
const LEAD = {
  pressao: ['{time} pressiona alto e rouba a bola lá na frente!', '{time} sufoca a saída de bola e recupera no campo de ataque!'],
  espera: ['{time} espera, rouba e sai no contra-ataque!', '{time} desarma e dispara em velocidade!'],
  constroi: ['{time} toca, toca e faz a tabela...', '{time} troca passes e vai envolvendo o rival...'],
  longa: ['{meio} acha um lançamento longo nas costas da defesa!', '{meio} levanta a cabeça e manda a bola longa!'],
  toque: ['{meio} trabalha a bola com paciência e serve {atac}...', '{meio} toca curto, procura espaço e acha {atac}!'],
  rapida: ['{meio} arranca em velocidade pelo meio!', '{meio} rouba e já sai acelerando!'],
};
const FIM = {
  gol: ['{atac} finaliza e... ⚽ *GOOOL!*', '{atac} bate colocado! ⚽ *GOL!*', '{atac} não perdoa e balança a rede! ⚽ *GOL!*'],
  goleiro: ['{atac} chuta forte, mas o goleiro espalma! 🧤', '{atac} bate cruzado e o goleiro faz grande defesa! 🧤'],
  trave: ['{atac} bate e a bola explode na trave! 😱', '{atac} finaliza e acerta o travessão! 😱'],
  fora: ['{atac} chuta por cima do gol... 😬', '{atac} bate de longe e a bola passa raspando!'],
  desarme: ['{def} chega firme e desarma {atac}! 🛡️', '{def} corta na hora H e afasta o perigo! 🛡️'],
};
const pick = (arr, rng) => arr[Math.floor(rng() * arr.length)];
const sub = (t, d) => t.replace(/\{(\w+)\}/g, (_, k) => d[k] || '');

// Simula a partida. escs = [esc do time 0, esc do time 1]; nomes = [{nome, emoji}, ...].
function simular(escs, nomes, rng = Math.random, nLances = 10) {
  const an = [analisar(escs[0], escs[1]), analisar(escs[1], escs[0])];
  const dQ = an[0].forca - an[1].forca; // vantagem do time 0
  const gols = [0, 0];
  const lances = [];
  const passo = 90 / nLances;
  for (let k = 0; k < nLances; k++) {
    const min = Math.min(90, Math.round(passo * (k + 1) - rng() * passo * 0.6));
    const pAtaca0 = Math.max(0.3, Math.min(0.7, 0.5 + dQ / 40));
    const ataca = rng() < pAtaca0 ? 0 : 1;
    const def = 1 - ataca;
    const vant = (ataca === 0 ? dQ : -dQ);
    // buraco entre ataque e defesa de quem defende deixa a bola chegar mais fácil
    const buraco = Math.max(0, -an[def].coesao.itens.find((x) => x.par === 'ataque+defesa').v) * 0.03;
    const pg = Math.max(0.08, Math.min(0.5, 0.22 + vant / 60 + buraco));
    const r = rng();
    const res = r < pg ? 'gol' : (() => { const q = rng(); return q < 0.3 ? 'goleiro' : q < 0.45 ? 'trave' : q < 0.7 ? 'fora' : 'desarme'; })();
    const e = escs[ataca];
    const d = { time: nomes[ataca].nome };
    d.atac = JOGADORES[e.ataque.jogador].n;
    d.meio = JOGADORES[e.meio.jogador].n;
    d.def = JOGADORES[escs[def].defesa.jogador].n;
    const leadId = rng() < 0.5 ? e.ataque.tatica : e.meio.tatica;
    const texto = `${sub(pick(LEAD[leadId], rng), d)}\n${sub(pick(FIM[res], rng), d)}`;
    if (res === 'gol') gols[ataca] += 1;
    lances.push({ min, time: ataca, res, texto });
  }
  let pen = null;
  if (gols[0] === gols[1]) {
    pen = { gols: [0, 0], seq: [] };
    const p0 = Math.max(0.55, Math.min(0.85, 0.7 + dQ / 120));
    const p1 = Math.max(0.55, Math.min(0.85, 0.7 - dQ / 120));
    for (let i = 0; i < 20; i++) {
      const a = rng() < p0; const b = rng() < p1;
      pen.gols[0] += a ? 1 : 0; pen.gols[1] += b ? 1 : 0;
      pen.seq.push([a, b]);
      if (i >= 2 && pen.gols[0] !== pen.gols[1]) break;
    }
    if (pen.gols[0] === pen.gols[1]) pen.gols[rng() < 0.5 ? 0 : 1] += 1;
  }
  const vencedor = pen ? (pen.gols[0] > pen.gols[1] ? 0 : 1) : (gols[0] > gols[1] ? 0 : 1);
  return { lances, gols, pen, vencedor, analise: an };
}

module.exports = {
  SETORES, SETOR, TATICAS, ARQ, JOGADORES, PARES, tatica, ofertas, coesao, encaixe, confronto, analisar,
  valorPar, motivoPar, simular,
};
