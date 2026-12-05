// Palavras do jogo de desenho. Cada linha: "palavra|outro jeito de escrever|..." (sem acento e sem diferença de maiúscula).
// Só coisa que dá pra desenhar em poucos traços.
const LINHAS = [
  // animais
  'cachorro|cao|cachorrinho', 'gato|gatinho', 'cavalo', 'vaca', 'porco', 'galinha', 'pato', 'coelho', 'macaco',
  'elefante', 'girafa', 'leao', 'tigre', 'urso', 'cobra', 'jacare', 'tartaruga', 'sapo', 'peixe', 'tubarao',
  'baleia', 'golfinho', 'polvo', 'caranguejo', 'borboleta', 'abelha', 'aranha', 'formiga', 'passaro|ave', 'coruja',
  'pinguim', 'morcego', 'rato', 'ovelha', 'camelo', 'zebra', 'canguru', 'dinossauro', 'dragao', 'unicornio',
  // comida e bebida
  'pizza', 'hamburguer|hamburger', 'sorvete', 'bolo', 'pao', 'queijo', 'ovo', 'banana', 'maca', 'melancia',
  'abacaxi', 'uva', 'laranja', 'morango', 'cenoura', 'tomate', 'milho', 'pipoca', 'cafe', 'leite', 'cerveja',
  'refrigerante|refri', 'batata frita|batata', 'cachorro quente|hot dog', 'chocolate', 'biscoito|bolacha',
  // objetos
  'casa', 'carro', 'bicicleta|bike', 'moto', 'aviao', 'barco|navio', 'trem', 'onibus', 'helicoptero', 'foguete',
  'cadeira', 'mesa', 'cama', 'sofa', 'porta', 'janela', 'chave', 'relogio', 'telefone|celular', 'televisao|tv',
  'computador', 'violao', 'guitarra', 'piano', 'bateria', 'microfone', 'oculos', 'chapeu', 'boneca', 'sapato|tenis',
  'camisa|camiseta', 'calca', 'guarda chuva|guardachuva', 'mochila', 'livro', 'caneta', 'tesoura', 'martelo',
  'lanterna', 'vela', 'espelho', 'balao', 'bandeira', 'coroa', 'anel', 'dinheiro', 'presente', 'bomba',
  'escada', 'ponte', 'castelo', 'barraca', 'bola', 'taca', 'camera|camera fotografica', 'garrafa', 'panela',
  'colher', 'garfo', 'faca', 'prato', 'copo', 'geladeira', 'fogao', 'vassoura', 'lixeira', 'cadeado',
  // natureza
  'sol', 'lua', 'estrela', 'nuvem', 'chuva', 'raio|relampago', 'arco iris|arcoiris', 'montanha', 'vulcao', 'praia',
  'arvore', 'flor', 'cacto', 'fogo', 'neve|boneco de neve', 'onda', 'ilha', 'rio', 'deserto', 'floresta',
  // pessoas e profissões
  'palhaco', 'pirata', 'robo', 'fantasma', 'bruxa', 'princesa', 'rei', 'policial|policia', 'medico', 'bombeiro',
  'cozinheiro|chef', 'astronauta', 'mágico|mago', 'ladrao', 'soldado', 'bebe',
  // lugares e coisas do dia a dia
  'escola', 'hospital', 'igreja', 'banheiro', 'piscina', 'cinema', 'circo', 'zoologico', 'fazenda', 'aeroporto',
  'cama de casal', 'banho|chuveiro', 'escovar os dentes|escova de dente', 'dormir', 'correr', 'pular corda',
  'jogar bola|jogando bola', 'pescar|pescaria', 'voar',
];

const PALAVRAS = LINHAS.map((l) => {
  const [nome, ...resto] = l.split('|');
  return { nome: nome.trim(), aliases: [nome.trim(), ...resto.map((x) => x.trim())].filter(Boolean) };
});

module.exports = { PALAVRAS };
