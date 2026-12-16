'use strict';
// Funções do bot que o dono liga e desliga pelo grupo (vale pra todos os grupos).
// O campeonato (puxar camp, /cria, /sala, /vitoria, /status...) e os jogos (Cidade Dorme, Técnico...) nunca desligam por aqui:
// os jogos têm o /desativar <jogo> próprio.
// /desativar tudo · /ativar tudo · /desativar bem-vindo · /desativar gols (assistência e gol) · /desativar rankings ... · /funcoes

const { norm } = require('./text');

const FUNCOES = {
  bemvindo: { nome: 'Boas-vindas', desc: 'mensagem de bem-vindo pra quem entra no grupo' },
  gols: { nome: 'Gols e assistências', desc: 'contagem com print, /gols, /assist, /artilheiros, /reg, /add...' },
  rankings: { nome: 'Rankings', desc: '/ranking, /trofeus, /derrotas, /duplas, /meuperfil, /confronto, /historico' },
  puskas: { nome: 'Prêmio Puskas', desc: '/puskas, votação do gol mais bonito' },
  moderacao: { nome: 'Moderação', desc: '/ban, /advertencia, /marcar, /votacao (o /fechar e o /abrir continuam)' },
  mute: { nome: 'Mutar', desc: '/mutar, /desmutar, /mutados — apaga tudo que a pessoa mandar, mesmo sendo admin' },
  castigo: { nome: 'Castigo', desc: '/castigo e /castigos (quem já está de castigo continua de castigo)' },
  zoeira: { nome: 'Zoeira', desc: '/lentinho, /filho, /maisgay, /roubargrupo, /historiadeamor, /castigoeterno' },
};

const APELIDOS = {
  bemvindo: 'bemvindo', bemvinda: 'bemvindo', bemvindos: 'bemvindo', boasvindas: 'bemvindo', boavinda: 'bemvindo', boasvinda: 'bemvindo', mensagemdebemvindo: 'bemvindo', mensagemdeboasvindas: 'bemvindo',
  gols: 'gols', gol: 'gols', go: 'gols', assistencia: 'gols', assistencias: 'gols', assist: 'gols', contagem: 'gols', artilharia: 'gols', artilheiros: 'gols',
  ranking: 'rankings', rankings: 'rankings', rank: 'rankings',
  puskas: 'puskas',
  moderacao: 'moderacao', moderar: 'moderacao', mute: 'mute', mutar: 'mute', mutado: 'mute', mutados: 'mute', ban: 'moderacao', advertencia: 'moderacao', advertencias: 'moderacao',
  castigo: 'castigo', castigos: 'castigo',
  zoeira: 'zoeira', brincadeira: 'zoeira', brincadeiras: 'zoeira', zueira: 'zoeira',
};

// o "tudo" não mexe no castigo, no mutar nem na zoeira (pedido do dono: esses ficam ligados)
const FICAM = ['castigo', 'mute', 'zoeira'];
const TUDO = Object.keys(FUNCOES).filter((f) => !FICAM.includes(f));

// texto depois do /desativar → lista de funções (ou null se não for uma função; aí pode ser um jogo)
function quais(texto) {
  const t = norm(String(texto || '')).replace(/[^a-z0-9]/g, '');
  if (!t) return null;
  if (/^(tudo|todas?|todos|geral|resto|orestante)/.test(t)) return TUDO;
  if (APELIDOS[t]) return [APELIDOS[t]];
  const achou = new Set();
  if (/gol|assist/.test(t)) achou.add('gols');
  if (/bemvind|boasvind/.test(t)) achou.add('bemvindo');
  if (/rank/.test(t)) achou.add('rankings');
  if (/puskas/.test(t)) achou.add('puskas');
  if (/zoeira|zueira|brincadeira/.test(t)) achou.add('zoeira');
  if (/moderac/.test(t)) achou.add('moderacao');
  if (/castigo/.test(t)) achou.add('castigo');
  if (/mut/.test(t)) achou.add('mute');
  return achou.size ? [...achou] : null;
}

// a que função pertence um comando do grupo (null = campeonato, jogos ou comando de outro bot: sempre passa)
function doComando(cmd, args) {
  const a = norm(String(args || '')).replace(/ /g, '');
  if (/^puskas/.test(cmd) || /^(limpar|votar|iniciar|cancelar|encerrar)puskas/.test(cmd)) return 'puskas';
  if (['iniciar', 'encerrar'].includes(cmd) && a.split(/\s/)[0].startsWith('puskas')) return 'puskas';
  if (/^remover\d+(gols?|assistencias?)$/.test(cmd)) return 'gols';
  if (cmd === 'remover' && /^\d/.test(a)) return 'gols';
  if (cmd === 'adicionar' && /\d(gols?|assist|jogos?)/.test(a)) return 'gols';
  const MAPA = {
    gols: ['gols', 'gol', 'assist', 'assistencia', 'assistencias', 'artilharia', 'artilheiros', 'reg', 'registrar', 'ok', 'add',
      'resetartilharia', 'resetarartilharia', 'zerarartilharia', 'pendentes'],
    rankings: ['ranking', 'elo', 'trofeus', 'derrotas', 'duplas', 'trios', 'meuperfil', 'meudesempenho', 'confronto', 'historico'],
    mute: ['mutar', 'desmutar', 'mutados'],
    moderacao: ['ban', 'banir', 'adv', 'advertir', 'advertencia', 'advertencias', 'advs',
      'removeradvertencia', 'tiraradvertencia', 'marcar', 'votacao', 'enquete'],
    castigo: ['castigo', 'rebaixar', 'tiraradm', 'tiraradmin', 'castigos'],
    zoeira: ['maisgay', 'filho', 'lentinho', 'roubargrupo', 'historiadeamor', 'historia', 'amor', 'castigoeterno', 'ignorarbot', 'designorarbot'],
  };
  for (const [f, cmds] of Object.entries(MAPA)) if (cmds.includes(cmd)) return f;
  return null;
}

class Funcoes {
  constructor(store) { this.store = store; }
  desligadas() { return (this.store.data.funcoesDesligadas = this.store.data.funcoesDesligadas || {}); }
  ativa(f) { return !this.desligadas()[f]; }
  definir(lista, ligar) {
    const d = this.desligadas();
    for (const f of lista) { if (ligar) delete d[f]; else d[f] = true; }
    this.store.salvar();
  }
  status() {
    return Object.entries(FUNCOES).map(([k, f]) => `${this.ativa(k) ? '🟢' : '🔴'} *${f.nome}* — ${f.desc}`).join('\n') +
      '\n🟢 *Campeonato* e 🟢 *jogos* — sempre ligados (jogos: /desativar <jogo>)';
  }
}

module.exports = { Funcoes, FUNCOES, TUDO, FICAM, quais, doComando };
