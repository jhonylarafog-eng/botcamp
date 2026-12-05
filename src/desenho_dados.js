// Palavras do jogo de desenho. Cada linha: "palavra|outro jeito de escrever|..." (sem acento e sem diferença de maiúscula).
// Nível difícil: lugares famosos, profissões, ações, objetos menos óbvios, bichos raros e conceitos.
const LINHAS = [
  // lugares e construções famosas
  'torre eiffel', 'cristo redentor', 'pirâmide do egito|piramide|piramides', 'estátua da liberdade|estatua da liberdade', 'muralha da china', 'torre de pisa', 'coliseu', 'pão de açúcar|pao de acucar', 'cataratas do iguaçu|cataratas', 'farol', 'moinho de vento|moinho', 'igloo|iglu', 'casa na árvore|casa na arvore', 'parque de diversões|parque de diversoes', 'roda gigante', 'montanha russa', 'shopping', 'posto de gasolina', 'rodoviária|rodoviaria', 'estádio de futebol|estadio',
  // profissões e personagens
  'DJ', 'mecânico|mecanico', 'dentista', 'bailarina', 'jogador de futebol', 'goleiro', 'juiz de futebol|arbitro', 'cantor', 'youtuber', 'motoboy', 'pescador', 'agricultor|fazendeiro', 'astronauta flutuando', 'detetive', 'vampiro', 'zumbi', 'sereia', 'papai noel', 'múmia|mumia', 'super-herói|super heroi|superheroi', 'ninja', 'cowboy|vaqueiro', 'gladiador', 'faraó|farao', 'viking', 'alienígena|alienigena',
  // ações e situações
  'tomar banho', 'escovar os dentes', 'fazer bolo', 'pescando', 'andar de skate', 'surfar', 'pular de paraquedas|paraquedas', 'jogar videogame|videogame', 'tirar selfie|selfie', 'dar um beijo|beijo', 'chorar de rir', 'tropeçar|tropecar', 'escorregar na casca de banana|casca de banana', 'dormir em pé', 'cortar o cabelo|cortar cabelo', 'pedir pizza', 'acampar|acampamento', 'soprar velinhas|aniversario|aniversário', 'casamento', 'pegar um ônibus lotado|onibus lotado',
  // objetos menos óbvios
  'ventilador', 'liquidificador', 'aspirador de pó|aspirador', 'ferro de passar', 'máquina de lavar|maquina de lavar', 'micro-ondas|microondas', 'tomada', 'controle remoto', 'fone de ouvido|fone', 'carregador', 'drone', 'óculos de natação|oculos de natacao', 'binóculo|binoculo', 'bússola|bussola', 'ampulheta', 'cofrinho', 'algema', 'extintor', 'semáforo|semaforo|sinal de transito', 'hidrante', 'catraca', 'elevador', 'escada rolante', 'cabide', 'espantalho', 'pipa|papagaio de papel', 'gangorra', 'balanço|balanco', 'bumerangue', 'tobogã|tobogua|toboga', 'caça-níquel|caca niquel', 'baralho', 'dado', 'xadrez', 'pebolim',
  // comidas e bichos mais difíceis
  'coxinha', 'brigadeiro', 'pastel', 'feijoada', 'churrasco', 'sushi', 'espetinho', 'sanduíche|sanduiche', 'água de coco|agua de coco|coco', 'açaí|acai', 'camarão|camarao', 'lagosta', 'ouriço|ourico', 'camaleão|camaleao', 'tamanduá|tamandua', 'preguiça|preguica', 'ornitorrinco', 'água-viva|agua viva', 'cavalo-marinho|cavalo marinho', 'tucano', 'arara', 'jaguar|onça|onca', 'minhoca', 'escorpião|escorpiao', 'gafanhoto', 'libélula|libelula', 'joaninha', 'centopeia',
  // conceitos
  'sono', 'fome', 'frio', 'calor', 'medo', 'ciúmes|ciumes', 'saudade', 'sorte', 'azar', 'silêncio|silencio', 'tempo', 'amizade', 'traição|traicao', 'vergonha', 'gripe', 'ressaca', 'terremoto', 'tsunami', 'eclipse', 'furacão|furacao|tornado', 'viagem no tempo', 'internet', 'wifi|wi-fi', 'bateria fraca|bateria acabando', 'engarrafamento', 'greve', 'eleição|eleicao', 'carnaval', 'natal', 'ano novo|réveillon|reveillon', 'festa junina', 'halloween|dia das bruxas'
];

const PALAVRAS = LINHAS.map((l) => {
  const [nome, ...resto] = l.split('|');
  return { nome: nome.trim(), aliases: [nome.trim(), ...resto.map((x) => x.trim())].filter(Boolean) };
});

module.exports = { PALAVRAS };
