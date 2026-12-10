'use strict';
// Jogo do Técnico: dados e regras (11 contra 11, com formação).
// Cada time joga com 11 (goleiro + defesa + meio + ataque, conforme a formação). Os técnicos do time (humanos) dividem os setores:
// cada setor tem uma TÁTICA e vários JOGADORES escolhidos de uma lista grande.
// A nota do time vem de: coesão (as táticas combinam entre si?), encaixe (os jogadores combinam com a tática?),
// formação (a formação combina com as táticas?) e confronto (o estilo do time x o estilo do rival). Depois a partida é simulada em lances.
// Tudo aqui é puro (sem WhatsApp): quem usa é o tecnico_jogo.js. As notas dos jogadores são fictícias (ajuste à vontade).

const SETORES = ['ataque', 'meio', 'defesa', 'goleiro'];
const SETOR = {
  ataque: { nome: 'ATAQUE', emoji: '⚔️' },
  meio: { nome: 'MEIO-CAMPO', emoji: '🎯' },
  defesa: { nome: 'DEFESA', emoji: '🛡️' },
  goleiro: { nome: 'GOLEIRO', emoji: '🧤' },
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
  goleiro: [
    { id: 'libero', nome: 'Líbero', desc: 'sai da área e disputa a bola, como o Neuer', estilo: 'PRESS' },
    { id: 'distribuidor', nome: 'Distribuidor', desc: 'fica adiantado, recebe passe e lança', estilo: 'POSSE' },
    { id: 'linha', nome: 'Na linha', desc: 'fica embaixo das traves e quase não joga com a bola', estilo: 'RECUADO' },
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
  'goleiro+defesa': {
    libero: { alta: 2, media: 1, baixa: -2 },
    distribuidor: { alta: 1, media: 1, baixa: 0 },
    linha: { alta: -2, media: 0, baixa: 2 },
  },
  'goleiro+meio': {
    libero: { longa: 0, toque: 1, rapida: 1 },
    distribuidor: { longa: 1, toque: 2, rapida: 0 },
    linha: { longa: 1, toque: -2, rapida: 1 },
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
  'goleiro+defesa': {
    'libero|alta': 'o goleiro cobre as costas da defesa alta',
    'libero|baixa': 'o goleiro sai da área, mas a defesa recuada fica longe dele',
    'linha|baixa': 'defesa e goleiro fechados, o time segura',
    'linha|alta': 'a bola vai nas costas da defesa alta e o goleiro não sai pra cortar',
  },
  'goleiro+meio': {
    'distribuidor|toque': 'o goleiro participa da construção, o meio tem pra quem tocar',
    'linha|toque': 'o meio quer tocar, mas o goleiro fica na linha e não sai jogando',
  },
};

// formações: nº de jogadores por setor (fora o goleiro) e afinidade (-2 a +2) com cada tática de linha
const FORMACOES = [
  { id: '442', nome: '4-4-2', d: 4, m: 4, a: 2, desc: 'equilibrada, clássica', afin: { pressao: 0, espera: 0, constroi: 0, longa: 1, toque: 0, rapida: 0, alta: 0, media: 1, baixa: 0 } },
  { id: '433', nome: '4-3-3', d: 4, m: 3, a: 3, desc: 'ofensiva, pressão no alto', afin: { pressao: 2, espera: -1, constroi: 1, longa: 0, toque: 1, rapida: 1, alta: 1, media: 0, baixa: -2 } },
  { id: '4231', nome: '4-2-3-1', d: 4, m: 5, a: 1, desc: 'meio forte, ótima pra tocar a bola', afin: { pressao: 0, espera: 0, constroi: 1, longa: -1, toque: 2, rapida: 0, alta: 0, media: 1, baixa: 0 } },
  { id: '4321', nome: '4-3-2-1', d: 4, m: 5, a: 1, desc: 'árvore de natal, meio cheio e toque curto', afin: { pressao: 0, espera: 0, constroi: 2, longa: -1, toque: 2, rapida: 0, alta: 0, media: 1, baixa: -1 } },
  { id: '352', nome: '3-5-2', d: 3, m: 5, a: 2, desc: 'domina o meio, arrisca atrás', afin: { pressao: 1, espera: -1, constroi: 1, longa: 0, toque: 2, rapida: 0, alta: -1, media: 0, baixa: -1 } },
  { id: '343', nome: '3-4-3', d: 3, m: 4, a: 3, desc: 'tudo no ataque, defesa exposta', afin: { pressao: 2, espera: -2, constroi: 0, longa: 1, toque: 0, rapida: 1, alta: 1, media: -1, baixa: -2 } },
  { id: '532', nome: '5-3-2', d: 5, m: 3, a: 2, desc: 'defensiva, contra-ataque', afin: { pressao: -1, espera: 1, constroi: -1, longa: 1, toque: -1, rapida: 2, alta: -2, media: 0, baixa: 2 } },
  { id: '541', nome: '5-4-1', d: 5, m: 4, a: 1, desc: 'muito fechada, segura o resultado', afin: { pressao: -2, espera: 2, constroi: -1, longa: 1, toque: -1, rapida: 2, alta: -2, media: 0, baixa: 2 } },
];
const formacao = (id) => FORMACOES.find((f) => f.id === id);
function vagasDe(id) {
  const f = formacao(id);
  return { ataque: f.a, meio: f.m, defesa: f.d, goleiro: 1 };
}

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
    rapido: { nome: 'Rápido', desc: 'cobre muito espaço nas costas', afin: { alta: 2, media: 0, baixa: -2 } },
    construtor: { nome: 'Construtor', desc: 'sai jogando com qualidade', afin: { alta: 1, media: 2, baixa: -1 } },
    muralha: { nome: 'Muralha', desc: 'posicionamento e antecipação', afin: { alta: 0, media: 1, baixa: 1 } },
  },
  goleiro: {
    libero: { nome: 'Goleiro-líbero', desc: 'sai da área, joga com os pés', afin: { libero: 2, distribuidor: -1, linha: -2 } },
    distribuidor: { nome: 'Goleiro-armador', desc: 'bom passe, lança e participa', afin: { libero: 0, distribuidor: 2, linha: -1 } },
    linha: { nome: 'Goleiro de linha', desc: 'reflexo e segurança debaixo das traves', afin: { libero: -2, distribuidor: -1, linha: 2 } },
  },
};

// n = nome, s = setor, a = arquétipo, o = nota (fictícia), e = 'L' lenda (jogador de outra época) ou 'A' atual
const J = (n, s, a, o, e = 'A') => ({ n, s, a, o, e });
const JOGADORES = [
  // ---- ATAQUE ----
  J('Mbappé', 'ataque', 'velocista', 93), J('Vinícius Jr.', 'ataque', 'velocista', 92), J('Neymar', 'ataque', 'velocista', 92), J('Lamine Yamal', 'ataque', 'velocista', 91),
  J('Rafael Leão', 'ataque', 'velocista', 90), J('Nico Williams', 'ataque', 'velocista', 88), J('Ronaldo Fenômeno', 'ataque', 'velocista', 97, 'L'),
  J('Garrincha', 'ataque', 'velocista', 95, 'L'), J('Thierry Henry', 'ataque', 'velocista', 95, 'L'), J('Arjen Robben', 'ataque', 'velocista', 92, 'L'),
  J('Osimhen', 'ataque', 'pivo', 90), J('Gyökeres', 'ataque', 'pivo', 90), J('Lukaku', 'ataque', 'pivo', 89), J('Darwin Núñez', 'ataque', 'pivo', 88),
  J('Ivan Toney', 'ataque', 'pivo', 87), J('Ibrahimović', 'ataque', 'pivo', 94, 'L'), J('Drogba', 'ataque', 'pivo', 93, 'L'), J('Van Basten', 'ataque', 'pivo', 95, 'L'),
  J('Eto\'o', 'ataque', 'pivo', 92, 'L'), J('Mandžukić', 'ataque', 'pivo', 90, 'L'),
  J('Julián Álvarez', 'ataque', 'pressionador', 91), J('Lautaro Martínez', 'ataque', 'pressionador', 91), J('Griezmann', 'ataque', 'pressionador', 91), J('Raphinha', 'ataque', 'pressionador', 90),
  J('Son Heung-min', 'ataque', 'pressionador', 90), J('Rodrygo', 'ataque', 'pressionador', 89), J('Gabriel Jesus', 'ataque', 'pressionador', 87), J('Luis Suárez', 'ataque', 'pressionador', 93, 'L'),
  J('Cavani', 'ataque', 'pressionador', 90, 'L'), J('Thomas Müller', 'ataque', 'pressionador', 90, 'L'),
  J('Haaland', 'ataque', 'matador', 93), J('Harry Kane', 'ataque', 'matador', 92), J('Lewandowski', 'ataque', 'matador', 91), J('Alexander Isak', 'ataque', 'matador', 89),
  J('Cristiano Ronaldo', 'ataque', 'matador', 95, 'L'), J('Pelé', 'ataque', 'matador', 98, 'L'), J('Gerd Müller', 'ataque', 'matador', 96, 'L'), J('Romário', 'ataque', 'matador', 95, 'L'),
  J('Batistuta', 'ataque', 'matador', 94, 'L'), J('Eusébio', 'ataque', 'matador', 94, 'L'),
  // ---- MEIO ----
  J('Rodri', 'meio', 'maestro', 93), J('Kroos', 'meio', 'maestro', 92), J('Modrić', 'meio', 'maestro', 91), J('Verratti', 'meio', 'maestro', 88), J('Zubimendi', 'meio', 'maestro', 87),
  J('Zidane', 'meio', 'maestro', 97, 'L'), J('Xavi', 'meio', 'maestro', 95, 'L'), J('Pirlo', 'meio', 'maestro', 94, 'L'), J('Iniesta', 'meio', 'maestro', 96, 'L'), J('Xabi Alonso', 'meio', 'maestro', 92, 'L'),
  J('Messi', 'meio', 'driblador', 96), J('Musiala', 'meio', 'driblador', 92), J('Florian Wirtz', 'meio', 'driblador', 92), J('Bernardo Silva', 'meio', 'driblador', 91), J('Kvaratskhelia', 'meio', 'driblador', 90),
  J('Maradona', 'meio', 'driblador', 98, 'L'), J('Ronaldinho', 'meio', 'driblador', 96, 'L'), J('Cruyff', 'meio', 'driblador', 97, 'L'), J('Hazard', 'meio', 'driblador', 92, 'L'), J('Zico', 'meio', 'driblador', 94, 'L'),
  J('Bellingham', 'meio', 'pulmao', 93), J('Valverde', 'meio', 'pulmao', 91), J('Barella', 'meio', 'pulmao', 91), J('Kanté', 'meio', 'pulmao', 90), J('Declan Rice', 'meio', 'pulmao', 90),
  J('Casemiro', 'meio', 'pulmao', 89), J('Gerrard', 'meio', 'pulmao', 94, 'L'), J('Roy Keane', 'meio', 'pulmao', 93, 'L'), J('Vieira', 'meio', 'pulmao', 92, 'L'), J('Makélélé', 'meio', 'pulmao', 91, 'L'),
  J('De Bruyne', 'meio', 'armador', 92), J('Pedri', 'meio', 'armador', 92), J('Ødegaard', 'meio', 'armador', 91), J('Bruno Fernandes', 'meio', 'armador', 90), J('Bruno Guimarães', 'meio', 'armador', 89),
  J('Kaká', 'meio', 'armador', 95, 'L'), J('Rivaldo', 'meio', 'armador', 94, 'L'), J('Platini', 'meio', 'armador', 95, 'L'), J('Özil', 'meio', 'armador', 92, 'L'), J('Fàbregas', 'meio', 'armador', 92, 'L'),
  // ---- DEFESA ----
  J('Van Dijk', 'defesa', 'xerife', 91), J('Rúben Dias', 'defesa', 'xerife', 91), J('Marquinhos', 'defesa', 'xerife', 90), J('Maldini', 'defesa', 'xerife', 96, 'L'), J('Baresi', 'defesa', 'xerife', 95, 'L'),
  J('Cannavaro', 'defesa', 'xerife', 94, 'L'), J('Puyol', 'defesa', 'xerife', 93, 'L'), J('Terry', 'defesa', 'xerife', 92, 'L'), J('Vidić', 'defesa', 'xerife', 91, 'L'), J('Hummels', 'defesa', 'xerife', 90, 'L'),
  J('Hakimi', 'defesa', 'rapido', 90), J('Militão', 'defesa', 'rapido', 90), J('Kim Min-jae', 'defesa', 'rapido', 90), J('Alphonso Davies', 'defesa', 'rapido', 89), J('Van de Ven', 'defesa', 'rapido', 89),
  J('Pau Cubarsí', 'defesa', 'rapido', 88), J('Cafu', 'defesa', 'rapido', 94, 'L'), J('Roberto Carlos', 'defesa', 'rapido', 95, 'L'), J('Dani Alves', 'defesa', 'rapido', 93, 'L'), J('Philipp Lahm', 'defesa', 'rapido', 94, 'L'),
  J('Bastoni', 'defesa', 'construtor', 91), J('Saliba', 'defesa', 'construtor', 91), J('Trent Alexander-Arnold', 'defesa', 'construtor', 91), J('Laporte', 'defesa', 'construtor', 90), J('John Stones', 'defesa', 'construtor', 90),
  J('Beckenbauer', 'defesa', 'construtor', 97, 'L'), J('Sergio Ramos', 'defesa', 'construtor', 94, 'L'), J('Thiago Silva', 'defesa', 'construtor', 92, 'L'), J('Piqué', 'defesa', 'construtor', 91, 'L'), J('Lúcio', 'defesa', 'construtor', 91, 'L'),
  J('Gabriel Magalhães', 'defesa', 'muralha', 91), J('Rüdiger', 'defesa', 'muralha', 90), J('Guéhi', 'defesa', 'muralha', 90), J('Skriniar', 'defesa', 'muralha', 88), J('Koulibaly', 'defesa', 'muralha', 88),
  J('Nesta', 'defesa', 'muralha', 94, 'L'), J('Rio Ferdinand', 'defesa', 'muralha', 93, 'L'), J('Chiellini', 'defesa', 'muralha', 92, 'L'), J('Kompany', 'defesa', 'muralha', 92, 'L'), J('Pepe', 'defesa', 'muralha', 90, 'L'),
  // ---- GOLEIRO ----
  J('Neuer', 'goleiro', 'libero', 94), J('Higuita', 'goleiro', 'libero', 90, 'L'), J('Barthez', 'goleiro', 'libero', 90, 'L'), J('Jorge Campos', 'goleiro', 'libero', 88, 'L'), J('Lloris', 'goleiro', 'libero', 89), J('Rogério Ceni', 'goleiro', 'libero', 92, 'L'),
  J('Ederson', 'goleiro', 'distribuidor', 91), J('Alisson', 'goleiro', 'distribuidor', 92), J('Ter Stegen', 'goleiro', 'distribuidor', 91), J('Maignan', 'goleiro', 'distribuidor', 90), J('Valdés', 'goleiro', 'distribuidor', 90, 'L'),
  J('Chilavert', 'goleiro', 'distribuidor', 91, 'L'), J('Júlio César', 'goleiro', 'distribuidor', 91, 'L'),
  J('Courtois', 'goleiro', 'linha', 93), J('Oblak', 'goleiro', 'linha', 92), J('Donnarumma', 'goleiro', 'linha', 91), J('Buffon', 'goleiro', 'linha', 95, 'L'), J('Casillas', 'goleiro', 'linha', 95, 'L'),
  J('Yashin', 'goleiro', 'linha', 97, 'L'), J('Schmeichel', 'goleiro', 'linha', 94, 'L'), J('Petr Čech', 'goleiro', 'linha', 93, 'L'), J('Dida', 'goleiro', 'linha', 90, 'L'), J('Taffarel', 'goleiro', 'linha', 91, 'L'),
];

function embaralhar(arr, rng) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Quantas opções cada time vê em cada setor: 3 por vaga (mínimo 6, máximo 12). Goleiro: 6.
function tamanhoLista(setor, vagasA, vagasB) {
  if (setor === 'goleiro') return 6;
  const n = Math.max(vagasA[setor], vagasB[setor]);
  return Math.max(6, Math.min(12, n * 3));
}

// Sorteia as listas de jogadores de cada time, ESPELHADAS: pra cada jogador da lista do time A tem um "gêmeo"
// (mesmo arquétipo, nota igual ou quase) na lista do time B. Os times ficam equilibrados, mas com jogadores diferentes.
// Devolve [listaA, listaB], cada uma { ataque: [idx...], meio: [...], defesa: [...], goleiro: [...] } (índices em JOGADORES).
function listas(vagasA, vagasB, rng = Math.random) {
  const A = {};
  const B = {};
  for (const s of SETORES) {
    const tam = tamanhoLista(s, vagasA, vagasB);
    const arqs = Object.keys(ARQ[s]);
    // quantos de cada arquétipo (por time): reparte o tamanho entre os arquétipos
    const cont = Object.fromEntries(arqs.map((a) => [a, 0]));
    const ordem = embaralhar(arqs, rng);
    for (let i = 0; i < tam; i++) cont[ordem[i % ordem.length]] += 1;
    A[s] = []; B[s] = [];
    for (const a of arqs) {
      const n = cont[a];
      if (!n) continue;
      const idx = JOGADORES.map((_, i) => i).filter((i) => JOGADORES[i].s === s && JOGADORES[i].a === a);
      const sorteados = embaralhar(idx, rng).slice(0, n * 2).sort((x, y) => JOGADORES[y].o - JOGADORES[x].o);
      for (let k = 0; k + 1 < sorteados.length; k += 2) { // pares vizinhos na nota: um pra cada time (o melhor vai pra quem está com menos nota)
        const alto = sorteados[k]; const baixo = sorteados[k + 1];
        const difA = A[s].reduce((x, i) => x + JOGADORES[i].o, 0) - B[s].reduce((x, i) => x + JOGADORES[i].o, 0);
        const altoA = difA === 0 ? rng() < 0.5 : difA < 0;
        A[s].push(altoA ? alto : baixo); B[s].push(altoA ? baixo : alto);
      }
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

// esc = { ataque: { tatica, jogadores: [idx...] }, meio: {...}, defesa: {...}, goleiro: {...} }
function coesao(esc) {
  const itens = [['ataque', 'meio'], ['meio', 'defesa'], ['ataque', 'defesa'], ['goleiro', 'defesa'], ['goleiro', 'meio']].map(([a, b]) => {
    const par = `${a}+${b}`;
    const v = valorPar(par, esc[a].tatica, esc[b].tatica);
    return { par, a, b, v, motivo: motivoPar(par, esc[a].tatica, esc[b].tatica) };
  });
  return { total: itens.reduce((s, x) => s + x.v, 0), itens };
}

// encaixe: em cada setor, a média de afinidade dos jogadores com a tática (arredondada)
function encaixe(esc) {
  const itens = SETORES.map((s) => {
    const jogs = esc[s].jogadores.map((i) => JOGADORES[i]);
    const afs = jogs.map((j) => ARQ[s][j.a].afin[esc[s].tatica]);
    const media = afs.length ? afs.reduce((x, y) => x + y, 0) / afs.length : 0;
    return { setor: s, v: Math.round(media), media };
  });
  return { total: itens.reduce((s, x) => s + x.v, 0), itens };
}

// formação: soma da afinidade da formação com as 3 táticas de linha, pela metade (-3 a +3)
function pontosFormacao(esc, formId) {
  const f = formacao(formId);
  const itens = ['ataque', 'meio', 'defesa'].map((s) => ({ setor: s, tatica: esc[s].tatica, v: f.afin[esc[s].tatica] }));
  return { total: Math.round(itens.reduce((x, i) => x + i.v, 0) / 2), itens, formacao: f.nome };
}

function estiloDe(esc, s) { return tatica(s, esc[s].tatica).estilo; }
function duelo(meu, deles) { // +1 se o meu estilo vence o deles, -1 se perde
  if (VENCE[meu] === deles) return 1;
  if (VENCE[deles] === meu) return -1;
  return 0;
}
// confronto: o estilo do time inteiro contra o do rival, de -4 a +4
function confronto(esc, rival) {
  let soma = 0;
  for (const s1 of SETORES) for (const s2 of SETORES) soma += duelo(estiloDe(esc, s1), estiloDe(rival, s2));
  return { total: Math.round(soma / 4) };
}

function media(esc, s) {
  const js = esc[s].jogadores.map((i) => JOGADORES[i].o);
  return js.length ? js.reduce((x, y) => x + y, 0) / js.length : 80;
}
function notaMedia(esc) { return 0.25 * media(esc, 'ataque') + 0.3 * media(esc, 'meio') + 0.3 * media(esc, 'defesa') + 0.15 * media(esc, 'goleiro'); }

function analisar(esc, rival, formId) {
  const c = coesao(esc); const e = encaixe(esc); const f = pontosFormacao(esc, formId); const x = confronto(esc, rival);
  const pontos = c.total + e.total + f.total + x.total;
  return { coesao: c, encaixe: e, formacao: f, confronto: x, pontos, forca: notaMedia(esc) + 0.8 * pontos };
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
  goleiro: ['{atac} chuta forte, mas {gk} espalma! 🧤', '{atac} bate cruzado e {gk} faz grande defesa! 🧤'],
  trave: ['{atac} bate e a bola explode na trave! 😱', '{atac} finaliza e acerta o travessão! 😱'],
  fora: ['{atac} chuta por cima do gol... 😬', '{atac} bate de longe e a bola passa raspando!'],
  desarme: ['{def} chega firme e desarma {atac}! 🛡️', '{def} corta na hora H e afasta o perigo! 🛡️'],
};
const pick = (arr, rng) => arr[Math.floor(rng() * arr.length)];
const sub = (t, d) => t.replace(/\{(\w+)\}/g, (_, k) => d[k] || '');
const nomeDe = (esc, s, rng) => JOGADORES[pick(esc[s].jogadores, rng)].n;

// Simula a partida. escs = [esc do time 0, esc do time 1]; forms = [id da formação 0, id da formação 1]; nomes = [{nome, emoji}, ...].
function simular(escs, forms, nomes, rng = Math.random, nLances = 10) {
  const an = [analisar(escs[0], escs[1], forms[0]), analisar(escs[1], escs[0], forms[1])];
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
    const d = {
      time: nomes[ataca].nome,
      atac: nomeDe(e, 'ataque', rng),
      meio: nomeDe(e, 'meio', rng),
      def: nomeDe(escs[def], 'defesa', rng),
      gk: nomeDe(escs[def], 'goleiro', rng),
    };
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
  SETORES, SETOR, TATICAS, ARQ, JOGADORES, PARES, FORMACOES, tatica, formacao, vagasDe, listas, coesao, encaixe, pontosFormacao,
  confronto, analisar, valorPar, motivoPar, simular, embaralhar,
};
