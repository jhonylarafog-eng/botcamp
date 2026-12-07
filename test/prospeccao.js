// Testes do modo prospecção (sem internet).
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { criarVendas } = require('../src/vendas/vendas');

const esperar = () => new Promise((r) => setTimeout(r, 40));
const jogo = { on: false };
function montar(respostas, envExtra = {}) {
  const sistemas = []; const pedidos = [];
  const rel = { t: new Date('2026-12-03T13:00:00Z').getTime() };
  const enviadas = []; const avisos = [];
  const fetch = async (url, o) => {
    if (url.includes('telegram')) { avisos.push(JSON.parse(o.body).text); return { ok: true }; }
    sistemas.push(JSON.parse(o.body).system); pedidos.push(JSON.parse(o.body).messages);
    return { ok: true, json: async () => ({ content: [{ type: 'text', text: respostas.shift() || 'ok' }] }) };
  };
  const sock = { sendMessage: async (jid, c) => { enviadas.push(c.text ?? (c.video ? '[video]' : '[imagem]')); return {}; }, sendPresenceUpdate: async () => {}, readMessages: async () => {} };
  const v = criarVendas({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'p-')), fetch, dormir: async () => {}, log: { error() {}, log() {} },
    agora: () => new Date(rel.t), obterSock: () => sock, bloqueado: async () => jogo.on, baixar: async () => Buffer.from('x'),
    env: { VENDAS_ATIVO: 'sim', VENDAS_MODO: 'prospeccao', ANTHROPIC_API_KEY: 'k', TELEGRAM_BOT_TOKEN: 't', TELEGRAM_CHAT_ID: '1', PIX_CHAVE: 'chave-pix', VENDAS_ESPERA_MS: '0', ...envExtra } });
  let n = 0;
  const msg = (fromMe, message, jid = '5545999990000@s.whatsapp.net', extra = {}) => v.receber(sock, { key: { remoteJid: jid, fromMe, id: 'm' + ++n, ...extra }, message });
  const dono = async (t, j) => { await msg(true, { conversation: t }, j); await esperar(); };
  const cliente = async (t, j, e) => { await msg(false, { conversation: t }, j, e); await esperar(); };
  const midia = async () => { await msg(true, { imageMessage: {} }); await esperar(); };
  const unica = async () => { await v.receber(sock, { key: { remoteJid: '5545999990000@s.whatsapp.net', fromMe: true, id: 'm' + ++n, isViewOnce: true } }); await esperar(); };
  return { v, rel, enviadas, avisos, sistemas, pedidos, msg, dono, cliente, midia, unica };
}
const OI = 'Oi! Posso fazer um teste sem custo?';

(async () => {
  let a = montar([]);
  await a.cliente('oi, sou seu amigo'); assert.strictEqual(a.enviadas.length, 0); // desconhecido é ignorado

  a = montar(['Manda a foto', 'Vou preparar [[TESTE|sala vazia]]', 'São R$ 60\n\nchave-pix']);
  await a.dono(OI); assert.strictEqual(a.enviadas.length, 0);
  await a.cliente('quero'); await a.cliente('segue a foto');
  assert.strictEqual(a.avisos.length, 1); assert.strictEqual(a.enviadas.length, 2);
  await a.dono('já já te mando'); await a.unica(); await a.dono('opa, fiz o vídeo, dá uma olhadinha');
  a.rel.t += 30 * 3_600_000; await a.v.verificarProspeccao(); await a.v.verificarLembretes();
  assert.strictEqual(a.enviadas.length, 2); // depois do teste: nada automático
  await a.cliente('gostei, quanto é?'); assert.ok(a.enviadas.includes('chave-pix')); // responde quando a pessoa fala
  a.rel.t += 3 * 3_600_000; await a.v.verificarProspeccao();
  assert.ok(a.avisos[a.avisos.length - 1].includes('sem resposta'));
  await a.dono('deixa que eu falo'); const antes = a.enviadas.length; await a.cliente('ok');
  assert.strictEqual(a.enviadas.length, antes); // depois da resposta, texto do dono assume a conversa

  // sem o aviso da visualização única, a frase do dono também libera o atendente
  a = montar(['Vou preparar [[TESTE|x]]', 'Que bom!']);
  await a.dono(OI); await a.cliente('segue a foto'); await a.dono('opa, o vídeo tá pronto'); await a.cliente('amei');
  assert.strictEqual(a.enviadas[a.enviadas.length - 1], 'Que bom!');

  a = montar([]);
  await a.dono(OI); await a.cliente('sem interesse'); await a.cliente('oi');
  assert.strictEqual(a.enviadas.length, 1); // despede e nunca mais fala

  // robô da empresa: pede uma vez pro responsável, avisa o dono e depois fica quieto; se aparecer pessoa, volta
  a = montar(['Pode passar pro responsável? É um teste sem custo. [[ROBO]]', '[[ROBO]]', 'Oi, aqui é o João, me conta!']);
  await a.dono(OI); await a.cliente('Olá! Como posso ajudar? Digite 1 para vendas');
  assert.strictEqual(a.enviadas.length, 1); assert.ok(a.avisos[0].includes('robô'));
  await a.cliente('Analisaremos sua proposta, obrigado');
  assert.strictEqual(a.enviadas.length, 1); assert.strictEqual(a.avisos.length, 1); // calado, sem novo aviso
  await a.cliente('Oi, aqui é o João');
  assert.strictEqual(a.enviadas.length, 2); // pessoa de verdade: volta a conversar

  a = montar(['Oi!']);
  await a.dono(OI); await a.cliente('oi', '123@lid', { senderPn: '5545999990000@s.whatsapp.net' });
  assert.strictEqual(a.enviadas.length, 1); // reconhece resposta que chega como LID

  a = montar(['Manda a foto']);
  await a.dono(OI); await a.cliente('quero'); await a.midia();
  jogo.on = true; await a.cliente('meu palpite'); a.rel.t += 30 * 3_600_000; await a.v.verificarLembretes();
  assert.strictEqual(a.enviadas.length, 1); // jogador: nada
  jogo.on = false;

  // fechamento: o prompt manda passar valor + Pix direto; depois do Pix, imagem do cliente = comprovante (sem IA)
  a = montar(['Manda a foto', 'Vou preparar [[TESTE|x]]', 'Que bom! R$ 60\n\nchave-pix\n\nMe confirma quando pagar']);
  await a.dono(OI); await a.cliente('quero'); await a.cliente('segue a foto'); await a.unica(); await a.dono('opa, a foto tá pronta');
  await a.cliente('gostei, quanto fica?');
  assert.ok(a.sistemas[a.sistemas.length - 1].includes('FECHAMENTO') && a.enviadas.includes('chave-pix'));
  assert.ok(a.sistemas[a.sistemas.length - 1].includes('Orçamento:') && a.sistemas[a.sistemas.length - 1].includes('quantidade, duração desejada') && a.sistemas[a.sistemas.length - 1].includes('Duração padrão') && a.sistemas[a.sistemas.length - 1].includes('inclusive só um cumprimento') && a.sistemas[a.sistemas.length - 1].includes('por áudio'));
  const chamadas = a.sistemas.length;
  await a.msg(false, { imageMessage: {} }); await esperar();
  assert.strictEqual(a.sistemas.length, chamadas); // comprovante tratado sem consultar a IA
  assert.ok(a.enviadas[a.enviadas.length - 1].startsWith('Recebi!')); assert.ok(a.avisos[a.avisos.length - 1].includes('COMPROVANTE'));
  const n1 = a.enviadas.length; await a.cliente('obrigado'); assert.strictEqual(a.enviadas.length, n1); // conversa pausada

  // o bot conhece o contato pelo número (com ou sem o 9 e o 55) e muda o assunto e a tabela
  const CT = JSON.stringify({ '5545991440115': { nome: 'Padaria Pão Quente', tipo: 'padaria', oferta: 'fotos dos pães viram vídeo' }, '554599461646': { nome: 'Construtora Nuon', tipo: 'construtora', oferta: 'apartamento decorado' } });
  a = montar(['Oi!'], { VENDAS_CONTATOS: CT });
  await a.dono(OI, '5545991440115@s.whatsapp.net'); await a.cliente('oi', '5545991440115@s.whatsapp.net');
  assert.ok(a.sistemas[0].includes('Padaria Pão Quente') && a.sistemas[0].includes('NÃO é do ramo imobiliário'));
  a = montar(['Oi!'], { VENDAS_CONTATOS: CT });
  await a.dono(OI, '554599461646@s.whatsapp.net'); await a.cliente('oi', '554599461646@s.whatsapp.net');
  assert.ok(a.sistemas[0].includes('Construtora Nuon') && a.sistemas[0].includes('use a tabela do imobiliário'));
  a = montar(['Oi!']); await a.dono(OI); await a.cliente('oi'); // sem cadastro: continua deduzindo pela conversa
  assert.ok(!a.sistemas[0].includes('Cliente escolhido pelo dono'));

  // quem está no cadastro e responde (mesmo sem o bot ter visto a mensagem inicial, e vindo por LID) é atendido
  a = montar(['Oi! Explico o teste.'], { VENDAS_CONTATOS: CT });
  await a.cliente('bom dia', '98765@lid', { senderPn: '5545991440115@s.whatsapp.net' });
  assert.strictEqual(a.enviadas.length, 1); assert.ok(a.sistemas[0].includes('Padaria Pão Quente'));
  assert.ok(JSON.stringify(a.pedidos[0]).includes('fotos dos pães viram vídeo')); // sem o texto, ele sabe pelo menos o que foi oferecido
  const CT2 = JSON.stringify({ '5545991440115': { nome: 'Padaria Pão Quente', tipo: 'padaria', oferta: 'x', mensagem: 'Oi Maria, vi sua padaria e tenho uma ideia de vídeo pra vocês' } });
  a = montar(['Oi!'], { VENDAS_CONTATOS: CT2 });
  await a.cliente('bom dia', '98765@lid', { senderPn: '5545991440115@s.whatsapp.net' });
  assert.ok(JSON.stringify(a.pedidos[0]).includes('Oi Maria, vi sua padaria')); // com o texto, ele usa o texto exato
  const MS = JSON.stringify({ 'padaria': { m: 'Oi, vi sua padaria', r: 'Oi, aqui é o robô da padaria' }, 'nuon': { m: 'texto nuon', x: true } });
  a = montar(['Oi!'], { VENDAS_CONTATOS: CT, VENDAS_MENSAGENS: MS });
  await a.cliente('bom dia', '5545991440115@s.whatsapp.net');
  assert.ok(JSON.stringify(a.pedidos[0]).includes('Oi, vi sua padaria') && JSON.stringify(a.pedidos[0]).includes('robô da padaria'));
  a = montar(['Oi!'], { VENDAS_CONTATOS: CT, VENDAS_MENSAGENS: MS });
  await a.cliente('oi', '554599461646@s.whatsapp.net');
  assert.strictEqual(a.enviadas.length, 0); // já tinha recusado: não fala mais
  a = montar(['x'], { VENDAS_CONTATOS: CT }); await a.cliente('bom dia', '55459000000@s.whatsapp.net');
  assert.strictEqual(a.enviadas.length, 0); // desconhecido continua ignorado

  // nova abordagem: o dono manda só a saudação; o atendente se apresenta quando a pessoa responder e manda os exemplos
  const dirEx = fs.mkdtempSync(path.join(os.tmpdir(), 'ex-'));
  fs.writeFileSync(path.join(dirEx, 'motion.mp4'), 'x'); fs.writeFileSync(path.join(dirEx, 'sala.jpg'), 'x');
  fs.writeFileSync(path.join(dirEx, 'exemplos.json'), JSON.stringify([{ chave: 'motion', arquivo: 'motion.mp4', descricao: 'motion de empreendimento' }, { chave: 'sala', arquivo: 'sala.jpg', descricao: 'sala mobiliada' }, { chave: 'falta', arquivo: 'nao-existe.mp4', descricao: 'sem arquivo' }]));
  a = montar(['Oi, boa tarde! Aqui é do Estúdio Digital...\n\n[[EXEMPLO|motion]]\n\n[[EXEMPLO|sala]]\n\nIsso é só um exemplo. Algum te interessa? [[EXEMPLO|motion]] [[EXEMPLO|falta]]', 'Show!'], { EXEMPLOS_DIR: dirEx });
  await a.dono('Opa, boa tarde, tudo bem?');
  assert.strictEqual(a.enviadas.length, 0); assert.ok(a.avisos[0].includes('Abordagem iniciada'));
  await a.cliente('Boa tarde!');
  assert.ok(a.sistemas[0].includes('só mandou uma saudação') && a.sistemas[0].includes('Você tem algo em mente') && a.sistemas[0].includes('visualização única') && a.sistemas[0].includes('motion [ramo: imobiliario] = motion de empreendimento') && !a.sistemas[0].includes('sem arquivo'));
  assert.deepStrictEqual(a.enviadas, ['Oi, boa tarde! Aqui é do Estúdio Digital...', '[video]', '[imagem]', 'Isso é só um exemplo. Algum te interessa?']); // na ordem escrita; cada exemplo uma vez; sem arquivo não vai
  await a.cliente('gostei do primeiro');
  assert.ok(!a.sistemas[1].includes('motion [ramo') && !a.sistemas[1].includes('sala [ramo')); // já enviados não são oferecidos de novo
  // ramo: cadastro imobiliário vê só exemplos imobiliários; outro ramo vê só os gerais
  fs.writeFileSync(path.join(dirEx, 'promo.mp4'), 'x');
  fs.writeFileSync(path.join(dirEx, 'exemplos.json'), JSON.stringify([{ chave: 'motion', arquivo: 'motion.mp4', ramo: 'imobiliario', descricao: 'motion de empreendimento' }, { chave: 'promo', arquivo: 'promo.mp4', ramo: 'geral', descricao: 'video de divulgacao' }]));
  a = montar(['Oi!'], { EXEMPLOS_DIR: dirEx, VENDAS_CONTATOS: CT });
  await a.dono('Opa, boa tarde, tudo bem?', '554599461646@s.whatsapp.net'); await a.cliente('oi', '554599461646@s.whatsapp.net');
  assert.ok(a.sistemas[0].includes('motion [ramo: imobiliario]') && !a.sistemas[0].includes('promo [ramo') && a.sistemas[0].includes('IMOBILIÁRIO'));
  a = montar(['Oi!'], { EXEMPLOS_DIR: dirEx, VENDAS_CONTATOS: CT });
  await a.dono('Opa, boa tarde, tudo bem?', '5545991440115@s.whatsapp.net'); await a.cliente('oi', '5545991440115@s.whatsapp.net');
  assert.ok(a.sistemas[0].includes('promo [ramo: geral]') && !a.sistemas[0].includes('motion [ramo') && a.sistemas[0].includes('NÃO é do ramo imobiliário'));
  a = montar(['Oi!'], { EXEMPLOS_DIR: dirEx }); await a.dono('Opa, boa tarde, tudo bem?'); await a.cliente('oi');
  assert.ok(a.sistemas[0].includes('ainda não é conhecido') && a.sistemas[0].includes('motion [ramo') && a.sistemas[0].includes('promo [ramo')); // sem cadastro: o atendente decide
  a = montar(['Oi!'], { EXEMPLOS_DIR: dirEx }); await a.dono('Opa, boa tarde, tudo bem?'); await a.dono('/parar'); await a.cliente('oi');
  assert.strictEqual(a.enviadas.length, 0); // /parar cancela
  a = montar(['Oi!']); await a.dono('Opa, boa tarde, tudo bem?'); await a.cliente('oi');
  assert.ok(a.sistemas[0].includes('Ainda não há exemplos')); // sem exemplos, não promete
  a = montar(['x']); await a.dono('Oi, tudo bem?'); await a.cliente('oi');
  assert.strictEqual(a.enviadas.length, 0); // conversa comum do dono não vira prospecção

  // quem já jogou: nem a abertura registra, só avisa o dono
  jogo.on = true; a = montar([]);
  await a.dono(OI); jogo.on = false; await a.cliente('oi');
  assert.strictEqual(a.enviadas.length, 0); assert.ok(a.avisos[0].includes('já jogou'));

  // o histórico de quem jogou fica salvo depois que a partida acaba
  const { Jogos } = require('../src/jogos');
  const { Store } = require('../src/store');
  const j = new Jogos(new Store(null));
  j.marcarPartida('g@g.us', { jogadores: [{ id: '5545911112222@s.whatsapp.net' }] });
  j.apagar('g@g.us');
  assert.ok(j.jaJogou(['5545911112222@s.whatsapp.net'])); assert.ok(!j.jaJogou(['5545900000000@s.whatsapp.net']));

  console.log('✅ prospeccao: ok');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
