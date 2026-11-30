// Grupos autorizados: só o dono do bot decide em quais grupos ele funciona.
//
// - Grupos onde o bot já estava quando a regra foi ligada ficam autorizados (nada quebra).
// - Se alguém que NÃO é o dono adicionar o bot num grupo, o bot avisa e sai.
// - Se o bot entrar sem dar pra saber quem adicionou, ele fica quieto (ignora tudo) até o dono mandar /autorizar.
// - Só o dono usa /autorizar e /desautorizar (o bot sai do grupo).
// - Sem nenhum número de dono configurado (DONOS ou PROTEGIDOS), a regra fica desligada.
const { variantes, usuario } = require('./castigo');

class Grupos {
  constructor(store, { donos = [] } = {}) {
    this.store = store;
    this.donos = new Set((donos || []).flatMap(variantes).filter(Boolean));
    store.data.grupos ||= { iniciado: false, autorizados: {} };
  }

  get dados() { return this.store.data.grupos; }

  // algum dos ids (número, LID...) é do dono?
  ehDono(ids) {
    return (ids || []).some((i) => variantes(usuario(i)).some((v) => this.donos.has(v)));
  }

  get temDono() { return this.donos.size > 0; }

  // a regra só vale depois da primeira conferência dos grupos (senão um erro de rede trancaria tudo)
  get restrito() { return this.temDono && this.dados.iniciado; }

  autorizado(chatId) { return !this.restrito || !!this.dados.autorizados[chatId]; }

  autorizar(chatId, { nome = '', por = '' } = {}) {
    const novo = !this.dados.autorizados[chatId];
    this.dados.autorizados[chatId] = { nome, por, em: Date.now() };
    this.store.salvar();
    return novo;
  }

  remover(chatId) {
    const tinha = !!this.dados.autorizados[chatId];
    delete this.dados.autorizados[chatId];
    this.store.salvar();
    return tinha;
  }

  // 1ª conferência: tudo o que o bot já tem de grupos fica autorizado
  iniciar(grupos) {
    if (this.dados.iniciado) return false;
    for (const g of grupos) this.dados.autorizados[g.id] = { nome: g.nome || '', por: 'inicial', em: Date.now() };
    this.dados.iniciado = true;
    this.store.salvar();
    return true;
  }

  // o bot foi adicionado a um grupo: o que fazer?
  //  'autorizar' (dono, ou o próprio aparelho do bot) | 'sair' (outra pessoa) | 'ignorar' (não dá pra saber quem foi)
  decidirEntrada({ autorDono, autorEhBot, autorConhecido }) {
    if (!this.restrito) return 'nada';
    if (autorDono || autorEhBot) return 'autorizar';
    if (autorConhecido) return 'sair';
    return 'ignorar';
  }

  resumo(grupos) {
    const aut = grupos.filter((g) => this.dados.autorizados[g.id]).length;
    return { total: grupos.length, autorizados: aut, sem: grupos.length - aut };
  }
}

module.exports = { Grupos };
