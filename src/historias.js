// /historiadeamor @fulano — brincadeira: conta a "história de amor" de quem mandou com a pessoa marcada
// (ou da mensagem respondida) e por que ela acabou. A culpa é sempre de quem foi marcado.
// Cada final/abertura só se repete depois de passar por todos os outros (sorteio por "baralho", salvo por grupo).
const INTROS = [
  'Se conheceram numa fila de padaria e já saíram dali de mãos dadas.',
  'O amor nasceu num lobby de jogo, depois de uma partida perdida de 0 a 7.',
  'Começou numa troca de olhares durante um pênalti perdido.',
  'Foi paixão à primeira vista, no meio de uma discussão sobre quem é melhor, Messi ou Cristiano.',
  'Se apaixonaram quando os dois pediram o mesmo lanche e sobrou só um.',
  'Tudo começou com um "oi, sumiu" às 3 da manhã.',
  'Dividiam fone de ouvido, plano de internet e sonhos de ser campeões.',
  'O primeiro encontro foi num rodízio de pizza, e foi lindo.',
  'Namoraram por 3 semanas, 2 dias e 4 horas, e foram muito felizes.',
  'Era um amor tão grande que até o bot ficou emocionado.',
  'O casal que todo mundo do grupo torcia pra dar certo.',
  'Se juntaram depois de ganhar um X3 no sufoco, abraçados no fim.',
];

const FINAIS = [
  'se viciou em cheeseburger e largou tudo por um lanche de R$ 9,90',
  'passou a acreditar que era um pato e só andava rebolando e fazendo "quá"',
  'foi morar numa fazenda de alpacas e nunca mais deu notícia',
  'descobriu que na verdade era um pinguim disfarçado e voltou pro Polo Sul',
  'começou a conversar só com a geladeira e disse que ela entendia mais',
  'trocou {A} por um sofá novo, que "abraçava melhor"',
  'virou fã de samba de roda de trator e passou a morar dentro de um',
  'apostou o amor numa rifa de bicicleta e perdeu',
  'jurou que ia comprar cigarro, foi parar numa vaquejada em outro estado',
  'se viciou em colecionar tampinha de garrafa e não sobrou espaço pra {A}',
  'decidiu virar monge, mas desistiu depois de 4 minutos e continuou solteiro mesmo',
  'se casou escondido com um cachorro-quente',
  'só falava com sotaque de português e ninguém mais aguentava',
  'foi abduzido por um óvni e voltou dizendo que "o amor é uma ilusão terrestre"',
  'passou a viver de pedalinho, no meio da lagoa, sem sinal de internet',
  'resolveu virar influencer de lavar louça e a fama foi demais pra {A}',
  'perdeu a paixão porque descobriu que {A} tinha salvado o contato como "Fulano da pizza"',
  'virou fã de jogo de tabuleiro e queria jogar Banco Imobiliário até no jantar',
  'trocou o amor por um churrasco de domingo e uma laje inacabada',
  'viciou em mandar áudio de 14 minutos, e {A} não aguentou o 12º',
  'desapareceu atrás de uma promoção de pastel e nunca mais voltou',
  'tentou fazer o jantar romântico, queimou a água do macarrão e a cozinha inteira',
  'comprou um camelo na internet e disse que agora a prioridade era ele',
  'começou a falar com o espelho e descobriu que se amava mais',
  'fugiu com o circo, mas ficou só com a parte de limpar os leões',
  'declarou, em plena segunda-feira, que o grande amor da vida era o Wi-Fi do vizinho',
  'foi atrás de um tesouro enterrado no quintal de {A} e acabou cavando a casa inteira',
  'se perdeu no mercado e voltou só 3 dias depois, com 14 pacotes de bolacha',
  'confundiu o aniversário de namoro com o aniversário do cachorro do vizinho',
  'viciou em pedir "só mais uma partida" e foi dormir no sofá 47 noites seguidas',
  'trocou o amor por uma coxinha gigante e disse que foi o melhor negócio da vida',
  'se convenceu de que era imortal e saiu pra provar isso num carrinho de supermercado',
  'passou o relacionamento todo mandando figurinha e nenhuma palavra',
  'foi pedir um copo d\'água e voltou com um pedido de casamento do garçom',
  'esqueceu o nome de {A} na hora do pedido de casamento e chamou de "chefia"',
  'comprou uma moto pra "pensar na vida" e pensou tão longe que foi parar em outro estado',
  'se prendeu tanto a um joguinho de celular que nem viu {A} terminando',
];

const FECHOS = [
  'Que descanse em paz o romance. 🕊️',
  'Foi lindo enquanto durou. 😭',
  'O grupo todo está de luto. ⚰️',
  'Fica a lição: nunca confie em quem pede "só um minutinho". 🫡',
  'F no chat. 🫡',
  'Moral da história: o amor é lindo, mas o lanche também. 🍔',
  'Seguem vivos os sonhos de ser campeões... separados. 🏆',
  'Ninguém nunca soube o que aconteceu de verdade. 🤷',
  'E assim termina mais um capítulo do grupo. 📖',
];

class Historias {
  constructor(store, { rng = Math.random } = {}) {
    this.store = store;
    this.rng = rng;
    store.data.historias ||= {};
  }

  // tira o próximo item de um baralho embaralhado (só repete depois de passar por todos)
  proximo(chatId, nome, lista) {
    const dados = (this.store.data.historias[chatId] ||= {});
    let fila = dados[nome];
    if (!Array.isArray(fila) || !fila.length || fila.some((i) => i >= lista.length)) {
      fila = lista.map((_, i) => i);
      for (let i = fila.length - 1; i > 0; i--) {
        const j = Math.floor(this.rng() * (i + 1));
        [fila[i], fila[j]] = [fila[j], fila[i]];
      }
      // evita começar o baralho novo repetindo o último que saiu
      if (dados.ultimo && dados.ultimo[nome] === fila[0] && fila.length > 1) fila.push(fila.shift());
    }
    const idx = fila.shift();
    dados[nome] = fila;
    (dados.ultimo ||= {})[nome] = idx;
    return lista[idx];
  }

  // devolve o texto da história; `parceiro` e `culpado` são os @ já formatados
  contar(chatId, parceiro, culpado) {
    const sub = (t) => t.replace(/\{A\}/g, parceiro).replace(/\{B\}/g, culpado);
    const intro = this.proximo(chatId, 'intro', INTROS);
    const final = this.proximo(chatId, 'final', FINAIS);
    const fecho = this.proximo(chatId, 'fecho', FECHOS);
    return (
      `💘 *HISTÓRIA DE AMOR* 💘\n\n` +
      `${parceiro} e ${culpado} viveram uma linda história de amor. ${sub(intro)}\n\n` +
      `💔 Mas acabou porque ${culpado} ${sub(final)}.\n\n` +
      `${fecho}`
    );
  }
}

module.exports = { Historias, INTROS, FINAIS, FECHOS };
