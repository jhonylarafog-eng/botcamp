// Atendente de vendas do Estúdio Digital, SÓ em conversa privada.
// Os grupos do campeonato nunca passam por aqui (ver o gancho em whatsapp.js).
//
// Fluxo: cliente escreve/manda áudio/foto → espera alguns segundos (juntando mensagens seguidas)
// → áudio vira texto (Groq/Whisper) → Claude responde seguindo prompt.js → resposta sai em
// mensagens curtas com "digitando…" → se o cliente pagou ou precisa do dono, avisa no Telegram
// e para de responder naquela conversa. Se o dono responder pelo celular, o atendente também para.
//
// Variáveis de ambiente (tudo opcional, exceto as duas primeiras pra ligar):
//   VENDAS_ATIVO=sim        liga o atendente (qualquer outro valor = desligado)
//   ANTHROPIC_API_KEY       chave da API do Claude (pago, precisa de cartão)
//   GEMINI_API_KEY          chave do Gemini (plano grátis, sem cartão; também ouve áudio e lê imagem)
//   VENDAS_PROVEDOR         claude ou gemini. Se vazio: claude quando houver ANTHROPIC_API_KEY, senão gemini
//   VENDAS_MODELO_GEMINI    modelo do Gemini (padrão: gemini-flash-latest)
//   GROQ_API_KEY            chave do Groq (transcrever áudio). Sem ela, usa o Gemini; sem nenhum, o cliente é convidado a escrever
//   TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID   avisos pro dono
//   PIX_CHAVE               chave Pix que o atendente manda ao cliente
//   PIX_TIPO                tipo da chave Pix que o atendente avisa ao cliente (padrão: CPF)
//   PIX_DONA                nome da dona da conta Pix que o atendente avisa ao cliente (padrão: Jhenifer)
//   VENDAS_MODELO           modelo do Claude (padrão: claude-haiku-5-5)
//   VENDAS_IGNORAR          números (só dígitos, com DDI) que o atendente nunca atende, separados por vírgula
//   VENDAS_CONTATOS         (modo prospecção) JSON com os contatos que o dono vai chamar: {"5545999990000":{"nome":"...","tipo":"...","oferta":"..."}}
//   VENDAS_ESPERA_MS        quanto esperar por mais mensagens antes de responder (padrão 7000)
//   VENDAS_LIMITE_DIA       máximo de respostas por dia no total (padrão 400)
//   VENDAS_LIMITE_CHAT_DIA  máximo de respostas por dia por cliente (padrão 80)
//   VENDAS_LEMBRETES=nao    desliga os lembretes pra quem sumiu (padrão: ligados)
//   VENDAS_LEMBRETE1_HORAS  quanto esperar antes do 1º lembrete (padrão 3)
//   VENDAS_LEMBRETE2_HORAS  quanto esperar depois do 1º pro 2º lembrete (padrão 24)
//   VENDAS_LEMBRETE_MAX     máximo de lembretes por cliente (padrão 2)
//   VENDAS_LEMBRETES_DIA    máximo de lembretes por dia no total (padrão 30)
//   VENDAS_PERSONA=sophia   usa a Sophia (modelo virtual, vende o pack pelo site) no lugar do Estúdio Digital
//   SOPHIA_LINK             link do site do pack (padrão: https://site-sophia-production.up.railway.app)
//   SOPHIA_PRECO            preço que a Sophia fala (padrão: R$ 15,99)

const fs = require('fs');
const path = require('path');
const { montarPrompt } = require('./prompt');
const { montarPromptSophia } = require('./sophia');
const P = require('./prospeccao');
const { carregarExemplos } = require('./exemplos');

const API_CLAUDE = 'https://api.anthropic.com/v1/messages';
const API_GROQ = 'https://api.groq.com/openai/v1/audio/transcriptions';
const API_GEMINI = 'https://generativelanguage.googleapis.com/v1beta/models';
const MAX_HISTORICO = 40;
const MAX_IMAGEM_BYTES = 5 * 1024 * 1024;
const MAX_AUDIO_SEG = 300;
const TAGS = /\[\[(PAGAMENTO|HUMANO|TESTE|ENCERRAR|ROBO|EXEMPLO|IDADE|MENOR|PIX|AUDIO)(?:\|([\s\S]*?))?\]\]/g;

const PARAR = /\b(n[aã]o quero|n[aã]o tenho interesse|sem interesse|n[aã]o preciso|pare\b|para de (me )?(mandar|enviar|chamar)|me (tira|tire|remove|remova)|n[aã]o me (chame|mande|envie)|desisti|cancela)/i;

// Textos dos lembretes (só pra quem já conversou e sumiu). {n} = primeiro nome, quando dá pra usar.
const LEMBRETES = [
  [
    'Opa{, n}! Sua foto de estúdio tá te aguardando por aqui 😊 Vamos dar continuidade?',
    '{N}, tudo certo? Ainda dá pra fazer a sua foto de estúdio. Se quiser seguir, é só me falar que eu já organizo tudo por aqui!',
  ],
  [
    '{N}, passando só pra avisar que a sua foto de estúdio continua de pé por aqui. Se ainda tiver interesse, é só me chamar, tá? Se não for o momento, sem problema!',
    'Oi{ n}! Ainda consigo fazer a sua foto de estúdio. Se quiser seguir, me chama aqui. Se não for agora, tudo bem, qualquer coisa é só falar!',
  ],
];
const LINK_SOPHIA = 'https://site-sophia-production.up.railway.app';
const DESPEDIDA_MENOR = 'aaa vc é novinho demais pra conversar comigo 😅 se cuida, tá? tchau';
// o link do pack vai pra TODO maior de idade (pedido do dono): se a conversa não chegou nele, a Sophia manda assim
// a oferta agora é uma pergunta (sem link); quem diz que quer recebe o pix aqui mesmo
const OFERTAS_SOPHIA = [
  'ó bebê, separei uma surpresinha pra vc aqui 🙈 quer ver?',
  'ei, tenho umas coisinhas que acho que vc vai curtir 🙈 quer que eu te mostre?',
  'bebê, separei umas fotos e vídeos meus 💗 quer ver?',
];
const AVISO_PIX_VENCEU = 'ei, o código do pix que eu te mandei venceu 🥺 vou te mandar outro rapidinho, tá?';
// pix mandado, nada pago e a pessoa sumiu: uma cutucada só
const CUTUCADA_PIX = 'ei, vi que vc ainda não pagou 🥺 aí dentro tem muito conteúdo que eu garanto que vc vai amar 🙈 compra aí e depois me conta qual foi sua favorita... vou querer saber tudo 😏';
const CHAMADA_PIX = 'se quiser é só me falar "quero" que eu te mando o pix aqui mesmo 🙈';
// foto de prévia que vai junto com a oferta e com o lembrete diário (só pra quem já disse que tem 18 ou mais)
const PASTA_FOTOS = path.join(__dirname, 'fotos'); // todas as fotos de prévia (rodam: cada pessoa vê uma nova por vez)
const LEGENDA_PREVIA = 'vem me descobrir mais, bebê ❤️';
// depois da foto, a primeira resposta da pessoa (qualquer uma, menos pedir pra parar) recebe direto o pix
const OFERTA_POS_FOTO = (valor) => `só ${valor} e eu tô te mostrando tudo 🙈`;
const FIM_POS_FOTO = 'é só pagar e me avisar ❤️';
// lembrete diário com o link (pedido do dono): manhã, tarde e noite, em horários quebrados
const RELEMBRETES_SOPHIA = [
  'oii sumido(a) 🙈 já viu o que eu separei pra vc?',
  'bom dia bebê ☀️ passando pra lembrar da sua surpresinha',
  'ei, vc chegou a ver aquilo que eu te mandei? 🙈',
  'pensei em vc agora kkk olha o que eu separei 💗',
  'aii vc nem viu minha surpresinha ainda né 🥺',
  'tô aqui de bobeira e lembrei de vc 🙈 dá uma olhadinha',
  'oi bebê, separei umas coisinhas novas pra vc 💗',
  'e aí, curtiu o que eu te mostrei? se não viu ainda, tá aqui 🙈',
];
// pra quem nunca disse a idade: só puxa conversa de volta, sem link, sem flerte (se responder, ela pergunta a idade)
const RETOMADAS_SEM_IDADE = [
  'oii sumido(a), tudo bem? 🙂',
  'ei, sumiu hein kkk como vc tá?',
  'oi! lembrei de vc agora, tudo certo por aí? 😊',
  'oii, e aí, como foi seu dia?',
  'eii, faz tempo que a gente não conversa kkk tudo bem?',
];
// quantos por período e janela de horário (minutos desde meia-noite em Brasília)
// (min/max valem quando tem pouca gente; com mais gente, o dia é dividido pra chegar em todo mundo: 25% manhã, 35% tarde, 40% noite)
const PERIODOS_RELEMBRETE = [
  { de: 8 * 60, ate: 11 * 60 + 30, min: 2, max: 3, peso: 0.25 },
  { de: 13 * 60, ate: 17 * 60 + 30, min: 3, max: 4, peso: 0.35 },
  { de: 19 * 60, ate: 23 * 60, min: 4, max: 5, peso: 0.40 },
];
const primeiroNome = (nome) => {
  const p = String(nome || '').trim().split(/\s+/)[0];
  return /^[\p{L}]{2,15}$/u.test(p) ? p : '';
};

const dormirPadrao = (ms) => new Promise((ok) => setTimeout(ok, ms));
const soDigitos = (x) => String(x || '').replace(/\D/g, '');

// Abre os "embrulhos" do WhatsApp (mensagens temporárias, visualização única)
function desembrulhar(msg) {
  let atual = msg;
  for (let i = 0; i < 4 && atual; i++) {
    const dentro =
      atual.ephemeralMessage?.message ||
      atual.viewOnceMessage?.message ||
      atual.viewOnceMessageV2?.message ||
      atual.documentWithCaptionMessage?.message;
    if (!dentro) break;
    atual = dentro;
  }
  return atual || {};
}

// Diz o que é a mensagem: { tipo: 'texto'|'audio'|'imagem'|'video'|'outro', texto } ou null (reação, aviso interno...)
function classificar(mensagem) {
  const msg = desembrulhar(mensagem);
  const texto = msg.conversation || msg.extendedTextMessage?.text || '';
  if (texto) return { tipo: 'texto', texto };
  if (msg.audioMessage) return { tipo: 'audio', texto: '', seg: Number(msg.audioMessage.seconds) || 0 };
  if (msg.imageMessage) return { tipo: 'imagem', texto: msg.imageMessage.caption || '', mime: msg.imageMessage.mimetype };
  if ((msg.documentMessage?.mimetype || '').startsWith('image/')) {
    return { tipo: 'imagem', texto: msg.documentMessage.caption || '', mime: msg.documentMessage.mimetype };
  }
  if (msg.videoMessage) return { tipo: 'video', texto: msg.videoMessage.caption || '' };
  if (msg.documentMessage || msg.stickerMessage || msg.locationMessage || msg.contactMessage) {
    return { tipo: 'outro', texto: msg.documentMessage?.caption || '', doc: !!msg.documentMessage };
  }
  return null; // reação, mensagem de protocolo etc.
}

function tirarMarcacoes(texto) {
  const acoes = [];
  const limpo = texto.replace(TAGS, (_, tipo, motivo) => {
    acoes.push({ tipo, motivo: (motivo || '').trim() });
    return '';
  });
  return { texto: limpo.trim(), acoes };
}

// Quebra a resposta em até 3 mensagens (parágrafos), como uma pessoa mandaria.
// Se a chave Pix estiver no texto, ela SEMPRE sai sozinha numa mensagem própria (pra copiar fácil),
// e nesse caso pode haver até 5 mensagens.
function dividir(texto, pixChave) {
  let partes = texto.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const chave = String(pixChave || '').trim();
  let max = 3;
  if (chave && partes.some((p) => p.includes(chave))) {
    max = 5;
    partes = partes.flatMap((p) => {
      if (p === chave || !p.includes(chave)) return [p];
      const i = p.indexOf(chave);
      const antes = p.slice(0, i).replace(/[\s:–—-]+$/, '').trim();
      const depois = p.slice(i + chave.length).replace(/^[\s.,;:–—-]+/, '').trim();
      return [antes, chave, depois].filter(Boolean);
    });
  }
  if (partes.length <= max) return partes;
  return [...partes.slice(0, max - 1), partes.slice(max - 1).join('\n\n')];
}

function criarVendas(opcoes = {}) {
  const env = opcoes.env || process.env;
  const fetchImpl = opcoes.fetch || globalThis.fetch;
  const dormir = opcoes.dormir || dormirPadrao;
  const log = opcoes.log || console;
  const agora = opcoes.agora || (() => new Date());
  const dataDir = opcoes.dataDir || path.join(process.cwd(), 'dados');
  const baixar = opcoes.baixar; // async (m, sock) => Buffer
  const gerarId = opcoes.gerarId || (() => 'VND' + Math.random().toString(36).slice(2, 12).toUpperCase());

  const ativo = String(env.VENDAS_ATIVO || '').toLowerCase() === 'sim';
  const sophia = String(env.VENDAS_PERSONA || '').toLowerCase() === 'sophia';
  const linkSophia = String(env.SOPHIA_LINK || LINK_SOPHIA).trim();
  const siteSophia = String(env.SOPHIA_SITE || linkSophia).trim().replace(/\/+$/, '');
  const pixValidadeMs = Number(env.SOPHIA_PIX_VALIDADE_MIN || 50) * 60_000;
  const precoSophia = String(env.SOPHIA_PRECO || 'R$ 15,99').trim();
  const fotoSemRespostaMs = Number(env.SOPHIA_PIX_SEM_RESPOSTA_MIN || 90) * 60_000; // não respondeu a foto: depois disso o pix vai mesmo assim
  const legendaPrevia = String(env.SOPHIA_LEGENDA || LEGENDA_PREVIA);
  const cutucadaMs = Number(env.SOPHIA_CUTUCADA_MIN || 15) * 60_000;
  const renovacoesMax = Number(env.SOPHIA_PIX_RENOVACOES || 1); // quantas vezes ela manda um código novo sozinha quando o antigo vence
  let fotos; // [{ nome, buf }] carregadas na primeira vez
  function listaFotos() {
    if (fotos) return fotos;
    if (String(env.SOPHIA_FOTO || '').toLowerCase() === 'nao') return (fotos = []);
    if (opcoes.fotos) return (fotos = opcoes.fotos);
    try {
      const pasta = env.SOPHIA_FOTOS || PASTA_FOTOS;
      fotos = fs.readdirSync(pasta).filter((n) => /\.(jpe?g|png)$/i.test(n)).sort().map((nome) => ({ nome, buf: fs.readFileSync(path.join(pasta, nome)) }));
    } catch (e) { fotos = []; }
    return fotos;
  }
  const obterFotoPrevia = () => listaFotos().length > 0;
  // a próxima foto que essa pessoa ainda não viu (se já viu todas, a que viu há mais tempo)
  function escolherFoto(chat) {
    const lista = listaFotos();
    if (!lista.length) return null;
    const vistas = chat.fotosVistas || [];
    return lista.find((f) => !vistas.includes(f.nome)) || lista.find((f) => f.nome === vistas[0]) || lista[0];
  }
  // manda a foto de prévia com a legenda; sem foto, manda só a legenda
  async function enviarPrevia(sock, jid) {
    const chat = chatDe(jid);
    const foto = escolherFoto(chat);
    if (!foto) return enviar(sock, jid, legendaPrevia);
    try { await sock.sendPresenceUpdate('composing', jid); } catch (e) { /* ok */ }
    await dormir(1500);
    const id = gerarId();
    lembrarId(id);
    chat.ultimoEnvio = agora().getTime();
    const res = await sock.sendMessage(jid, { image: foto.buf, caption: legendaPrevia, mimetype: /png$/i.test(foto.nome) ? 'image/png' : 'image/jpeg' }, { messageId: id });
    if (opcoes.lembrarEnviado) opcoes.lembrarEnviado(res);
    chat.fotosVistas = [...(chat.fotosVistas || []).filter((n) => n !== foto.nome), foto.nome];
    chat.esperandoFoto = agora().getTime();
    chat.ultimoEnvio = agora().getTime();
  }

  // ---------- Sophia: áudio com a voz dela (ElevenLabs), como se ela tivesse gravado ----------
  const vozId = String(env.SOPHIA_VOZ_ID || '').trim();
  const vozOn = sophia && !!vozId && !!env.ELEVENLABS_API_KEY && String(env.SOPHIA_AUDIO || 'sim').toLowerCase() !== 'nao';
  // texto de chat vira fala: sem emoji, abreviações por extenso, "kkk" vira risadinha
  function paraFala(texto) {
    return String(texto)
      .replace(/https?:\/\/\S+/g, '')
      .replace(/\p{Extended_Pictographic}|\u200d|\ufe0f/gu, '')
      .replace(/\bk{3,}\b/gi, 'haha')
      .replace(/\bvc\b/gi, 'você').replace(/\bvcs\b/gi, 'vocês').replace(/\btbm\b/gi, 'também').replace(/\bpq\b/gi, 'porque')
      .replace(/\bq\b/gi, 'que').replace(/\bmt\b/gi, 'muito').replace(/\bmto\b/gi, 'muito').replace(/\bvdd\b/gi, 'verdade').replace(/\bblz\b/gi, 'beleza')
      .replace(/\n\s*\n/g, '. ').replace(/\s+/g, ' ').trim();
  }
  function converterParaOpus(mp3) {
    if (opcoes.converterAudio) return opcoes.converterAudio(mp3);
    return new Promise((resolve, reject) => {
      const { spawn } = require('child_process');
      const ff = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', '-ac', '1', '-ar', '48000', '-c:a', 'libopus', '-b:a', '32k', '-application', 'voip', '-f', 'ogg', 'pipe:1']);
      const saida = [];
      let erro = '';
      ff.stdout.on('data', (d) => saida.push(d));
      ff.stderr.on('data', (d) => { erro += d; });
      ff.on('error', reject);
      ff.on('close', (cod) => (cod === 0 && saida.length ? resolve(Buffer.concat(saida)) : reject(new Error(`ffmpeg ${cod}: ${erro.slice(0, 200)}`))));
      ff.stdin.on('error', () => {});
      ff.stdin.end(mp3);
    });
  }
  async function sintetizarVoz(texto) {
    const res = await fetchImpl(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(vozId)}?output_format=mp3_44100_128`, {
      method: 'POST',
      headers: { 'xi-api-key': env.ELEVENLABS_API_KEY, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
      body: JSON.stringify({ text: texto, model_id: env.SOPHIA_VOZ_MODELO || 'eleven_multilingual_v2',
        voice_settings: { stability: 0.4, similarity_boost: 0.8, style: 0.35, use_speaker_boost: true } }),
    });
    if (!res.ok) throw new Error(`ElevenLabs ${res.status}: ${String(await res.text().catch(() => '')).slice(0, 200)}`);
    return converterParaOpus(Buffer.from(await res.arrayBuffer()));
  }
  // manda como áudio gravado (ptt: aparece como áudio de voz, não encaminhado). Devolve false se não deu.
  async function enviarAudio(sock, jid, texto) {
    const fala = paraFala(texto);
    if (!vozOn || !fala || fala.length > 400) return false;
    let ogg;
    try { ogg = await sintetizarVoz(fala); } catch (e) { log.error('[sophia] não consegui gerar o áudio:', e.message); return false; }
    const chat = chatDe(jid);
    const seg = Math.max(2, Math.min(30, Math.round(fala.length / 14)));
    try { await sock.sendPresenceUpdate('recording', jid); } catch (e) { /* ok */ }
    await dormir(Math.min(12000, seg * 900));
    const id = gerarId();
    lembrarId(id);
    chat.ultimoEnvio = agora().getTime();
    const res = await sock.sendMessage(jid, { audio: ogg, mimetype: 'audio/ogg; codecs=opus', ptt: true, seconds: seg }, { messageId: id });
    if (opcoes.lembrarEnviado) opcoes.lembrarEnviado(res);
    chat.ultimoEnvio = agora().getTime();
    try { await sock.sendPresenceUpdate('paused', jid); } catch (e) { /* ok */ }
    log.log(`[sophia] áudio enviado: ${jid.split('@')[0]}`);
    return true;
  }
  const ofertaApos = Number(env.SOPHIA_OFERTA_APOS || 3); // respostas depois de saber que é maior, sem link, até ela mandar sozinha
  const ofertaSumiuMs = Number(env.SOPHIA_OFERTA_SUMIU_MIN || 40) * 60_000; // pessoa parou de responder sem ter recebido o link
  const relembreteOn = sophia && String(env.SOPHIA_RELEMBRETE || 'sim').toLowerCase() !== 'nao';
  const relembreteMinMs = Number(env.SOPHIA_RELEMBRETE_HORAS || 20) * 3_600_000; // a mesma pessoa no máximo 1 vez por dia
  const relembreteSemResp = Number(env.SOPHIA_RELEMBRETE_MAX_SEM_RESPOSTA || 3); // ignorou tantos seguidos: para de mandar
  const relembreteQuietoMs = Number(env.SOPHIA_RELEMBRETE_QUIETO_HORAS || 3) * 3_600_000; // não interrompe conversa recente
  const aleatorio = opcoes.aleatorio || Math.random;
  const relembreteMaxDia = Number(env.SOPHIA_RELEMBRETE_MAX_DIA || 150); // trava de segurança pro número não ser banido
  const modelo = env.VENDAS_MODELO || 'claude-haiku-5-5';
  const modeloGemini = env.VENDAS_MODELO_GEMINI || 'gemini-flash-latest';
  const provedor = String(env.VENDAS_PROVEDOR || (env.ANTHROPIC_API_KEY ? 'claude' : env.GEMINI_API_KEY ? 'gemini' : 'claude')).toLowerCase();
  const nomeChave = provedor === 'gemini' ? 'GEMINI_API_KEY' : 'ANTHROPIC_API_KEY';
  const esperaMs = env.VENDAS_ESPERA_MS !== undefined ? Number(env.VENDAS_ESPERA_MS) : 7000;
  // a Sophia não responde sempre na hora, como uma pessoa: na maioria das vezes 10 a 40 s, às vezes 1 a 4 min
  const humanoOn = String(env.SOPHIA_HUMANO || 'sim').toLowerCase() !== 'nao';
  const esperaDaVez = () => {
    if (!sophia || !humanoOn || esperaMs <= 0) return esperaMs;
    const r = Math.random();
    return r < 0.2 ? 60_000 + Math.floor(Math.random() * 180_000) : Math.max(esperaMs, 10_000 + Math.floor(Math.random() * 30_000));
  };
  const limiteDia = Number(env.VENDAS_LIMITE_DIA || 400);
  const limiteChatDia = Number(env.VENDAS_LIMITE_CHAT_DIA || 80);
  const idadeMaxMs = Number(env.VENDAS_IDADE_MAX_MIN || 240) * 60_000;
  const lembretesOn = !sophia && String(env.VENDAS_LEMBRETES || 'sim').toLowerCase() !== 'nao'; // a Sophia nunca puxa conversa sozinha
  const lem1Ms = Number(env.VENDAS_LEMBRETE1_HORAS || 3) * 3_600_000;
  const lem2Ms = Number(env.VENDAS_LEMBRETE2_HORAS || 24) * 3_600_000;
  const lemMax = Number(env.VENDAS_LEMBRETE_MAX || 2);
  const lemDia = Number(env.VENDAS_LEMBRETES_DIA || 30);
  const lemIdadeMaxMs = 4 * 24 * 3_600_000;
  const ignorar = new Set((env.VENDAS_IGNORAR || '').split(/[,\s]+/).map(soDigitos).filter(Boolean));

  const prospec = String(env.VENDAS_MODO || '').toLowerCase() === 'prospeccao';
  let contatos = {};
  try { contatos = P.indexarContatos(JSON.parse(env.VENDAS_CONTATOS || '{}'), JSON.parse(env.VENDAS_MENSAGENS || '{}')); } catch (e) { log.error('[vendas] VENDAS_CONTATOS inválido:', e.message); }
  const pixAvisoMs = Number(env.VENDAS_PIX_AVISO_HORAS || 2) * 3_600_000;
  const arquivo = path.join(dataDir, 'vendas.json');
  let estado = { chats: {}, dia: '', totalDia: 0 };
  try {
    if (fs.existsSync(arquivo)) estado = { ...estado, ...JSON.parse(fs.readFileSync(arquivo, 'utf8')) };
  } catch (e) {
    log.error('[vendas] arquivo de conversas ilegível, começando vazio:', e.message);
  }

  let timerSalvar = null;
  function salvar() {
    if (timerSalvar) return;
    timerSalvar = setTimeout(() => { timerSalvar = null; salvarAgora(); }, 500);
    if (timerSalvar.unref) timerSalvar.unref();
  }
  function salvarAgora() {
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      const tmp = arquivo + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(estado));
      fs.renameSync(tmp, arquivo);
    } catch (e) {
      log.error('[vendas] não consegui salvar:', e.message);
    }
  }

  const hoje = () => agora().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  function chatDe(jid) {
    const c = estado.chats[jid] || (estado.chats[jid] = { historico: [], pausado: false, motivo: '', nome: '', diaChat: '', respostasDia: 0, ultimoEnvio: 0 });
    return c;
  }
  function virouODia() {
    const d = hoje();
    if (estado.dia !== d) {
      estado.dia = d;
      estado.totalDia = 0;
      estado.alertaLimite = false;
      estado.lembretesDia = 0;
      for (const c of Object.values(estado.chats)) { c.respostasDia = 0; }
    }
  }

  const meusIds = new Set();
  function lembrarId(id) {
    meusIds.add(id);
    if (meusIds.size > 500) meusIds.delete(meusIds.values().next().value);
  }

  // ---------- avisos pro dono ----------
  const avisosEnviados = {};
  async function avisarDono(texto, chave) {
    if (chave) {
      const ult = avisosEnviados[chave] || 0;
      if (agora().getTime() - ult < 30 * 60_000) return;
      avisosEnviados[chave] = agora().getTime();
    }
    const token = env.TELEGRAM_BOT_TOKEN;
    const chat = env.TELEGRAM_CHAT_ID;
    if (!token || !chat) {
      log.error('[vendas] Telegram não configurado; aviso perdido (sem conteúdo no log).');
      return;
    }
    try {
      const r = await fetchImpl(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chat, text: texto, disable_web_page_preview: true }),
      });
      if (!r.ok) log.error('[vendas] Telegram respondeu', r.status);
    } catch (e) {
      log.error('[vendas] falha ao avisar no Telegram:', e.message);
    }
  }

  function contato(jid, nome) {
    const quem = nome ? `${nome}` : 'cliente';
    if (jid.endsWith('@s.whatsapp.net')) return `${quem}: https://wa.me/${soDigitos(jid.split('@')[0])}`;
    return `${quem} (abra a conversa dele no WhatsApp)`;
  }

  // ---------- Groq: áudio → texto ----------
  // ---------- Gemini: áudio → texto (usado quando não há chave do Groq) ----------
  async function transcreverGemini(buffer) {
    try {
      const texto = await chamarGemini({
        contents: [{ role: 'user', parts: [
          { inlineData: { mimeType: 'audio/ogg', data: buffer.toString('base64') } },
          { text: 'Transcreva fielmente, em português do Brasil, o que a pessoa fala neste áudio. Responda só com a transcrição, sem comentários.' },
        ] }],
        generationConfig: { maxOutputTokens: 2048, temperature: 0 },
      });
      return texto.trim() || null;
    } catch (e) {
      log.error('[vendas] falha ao transcrever áudio (Gemini):', e.message);
      return null;
    }
  }

  async function transcrever(buffer) {
    if (!env.GROQ_API_KEY) return env.GEMINI_API_KEY ? transcreverGemini(buffer) : null;
    try {
      const form = new FormData();
      form.append('file', new Blob([buffer], { type: 'audio/ogg' }), 'audio.ogg');
      form.append('model', 'whisper-large-v3-turbo');
      form.append('language', 'pt');
      form.append('temperature', '0');
      form.append('response_format', 'json');
      form.append('prompt', sophia ? 'Conversa informal no WhatsApp, gírias, kkk.' : 'Conversa sobre pedido de foto de estúdio feita com IA, Estúdio Digital, Pix, Instagram.');
      const r = await fetchImpl(API_GROQ, { method: 'POST', headers: { Authorization: `Bearer ${env.GROQ_API_KEY}` }, body: form });
      if (!r.ok) throw new Error('Groq ' + r.status);
      const j = await r.json();
      return (j.text || '').trim() || null;
    } catch (e) {
      log.error('[vendas] falha ao transcrever áudio:', e.message);
      return null;
    }
  }

  // ---------- IA: Claude ou Gemini ----------
  const faseAtual = 'conversa';
  const quando = () => agora().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'full', timeStyle: 'short' });
  const sistemaAtual = (fase = faseAtual, perfil = null, extra = {}) => sophia ? montarPromptSophia({
    link: linkSophia,
    preco: env.SOPHIA_PRECO,
    agora: quando(),
    idade: extra.idade,
    linkEnviado: !!extra.linkEnviado,
    pixPendente: !!extra.pixPendente,
    comprou: !!extra.comprou,
    acesso: extra.acesso,
    audio: !!extra.audio,
  }) : (prospec ? P.montarPromptProspeccao : montarPrompt)({
    fase,
    perfil,
    saudacao: extra.saudacao,
    exemplos: extra.exemplos,
    pixChave: env.PIX_CHAVE,
    pixDono: env.PIX_DONA,
    pixTipo: env.PIX_TIPO,
    agora: agora().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'full', timeStyle: 'short' }),
  });

  // Uma chamada ao Gemini. Devolve o texto da resposta ou lança erro.
  async function chamarGemini(corpo, modeloUsado = modeloGemini) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 45_000);
    try {
      const r = await fetchImpl(`${API_GEMINI}/${modeloUsado}:generateContent`, {
        method: 'POST',
        signal: ctrl.signal,
        headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
        body: JSON.stringify(corpo),
      });
      if (!r.ok) {
        const txt = await r.text().catch(() => '');
        throw new Error(`Gemini ${r.status} ${txt.slice(0, 160)}`);
      }
      const j = await r.json();
      const cand = (j.candidates || [])[0];
      const texto = ((cand && cand.content && cand.content.parts) || []).map((p) => p.text || '').join('\n').trim();
      if (!texto) throw new Error('Gemini sem texto (' + ((cand && cand.finishReason) || (j.promptFeedback && j.promptFeedback.blockReason) || 'vazio') + ')');
      return texto;
    } finally {
      clearTimeout(t);
    }
  }

  // Converte as mensagens (formato do Claude) pro formato do Gemini.
  function paraGemini(mensagens) {
    return mensagens.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: (Array.isArray(m.content) ? m.content : [{ type: 'text', text: m.content }]).map((b) =>
        b.type === 'image' ? { inlineData: { mimeType: b.source.media_type, data: b.source.data } } : { text: b.text }),
    }));
  }

  async function perguntarGemini(mensagens, sistema) {
    const corpo = {
      systemInstruction: { parts: [{ text: sistema }] },
      contents: paraGemini(mensagens),
      generationConfig: { maxOutputTokens: 4096, temperature: 0.7 },
    };
    // "high demand" (503) e limite (429) são comuns no plano grátis: tenta de novo e troca de modelo
    const modelos = [...new Set([modeloGemini, ...String(env.VENDAS_MODELOS_RESERVA || 'gemini-flash-lite-latest,gemini-2.5-flash').split(/[,\s]+/).filter(Boolean)])];
    const esperas = [2000, 4000, 8000];
    let ultimoErro;
    let n = 0;
    for (const m of modelos) {
      for (let tentativa = 0; tentativa < 2; tentativa++) {
        try {
          return await chamarGemini(corpo, m);
        } catch (e) {
          ultimoErro = e;
          log.error(`[vendas] gemini (${m}) falhou: ${String(e.message).slice(0, 80)}`);
          if (/ 40[0134] /.test(e.message + ' ') && !/ 429/.test(e.message)) break; // modelo não existe ou pedido inválido: pula pro próximo
          await dormir(esperas[Math.min(n++, esperas.length - 1)]);
        }
      }
    }
    throw ultimoErro;
  }

  const perguntarIA = (mensagens, fase, perfil, extra) => {
    const sistema = sistemaAtual(fase, perfil, extra); // montado já, pra não misturar a fase de conversas simultâneas
    if (provedor === 'gemini') return perguntarGemini(mensagens, sistema);
    // Claude primeiro; se ele falhar e houver chave do Gemini, o Gemini responde no lugar
    return perguntarClaude(mensagens, sistema).catch((e) => {
      if (!env.GEMINI_API_KEY) throw e;
      log.error('[vendas] Claude falhou, usando o Gemini de reserva:', String(e.message).slice(0, 120));
      return perguntarGemini(mensagens, sistema);
    });
  };

  async function perguntarClaude(mensagens, sistema) {
    let ultimoErro;
    for (let tentativa = 0; tentativa < 2; tentativa++) {
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 45_000);
        const r = await fetchImpl(API_CLAUDE, {
          method: 'POST',
          signal: ctrl.signal,
          headers: { 'content-type': 'application/json', 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
          body: JSON.stringify({ model: modelo, max_tokens: 700, system: sistema, messages: mensagens }),
        });
        clearTimeout(t);
        if (!r.ok) {
          const corpo = await r.text().catch(() => '');
          throw new Error(`Claude ${r.status} ${corpo.slice(0, 160)}`);
        }
        const j = await r.json();
        return (j.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
      } catch (e) {
        ultimoErro = e;
        if (tentativa === 0) await dormir(2000);
      }
    }
    throw ultimoErro;
  }

  // ---------- envio "humanizado" ----------
  // exemplos prontos (imagem/vídeo do dono) que ainda não foram mandados pra essa pessoa
  const exemplos = prospec ? carregarExemplos(env.EXEMPLOS_DIR || path.join(__dirname, 'exemplos')) : [];
  // ramo conhecido (cadastro): só os exemplos dele; ramo desconhecido: o atendente escolhe pela [ramo] de cada um
  const exemplosLivres = (chat) => exemplos.filter((e) => !(chat.exemplosEnviados || []).includes(e.chave)
    && (!chat.perfil || (chat.perfil.imobiliario ? e.ramo === 'imobiliario' : e.ramo === 'geral')));
  async function enviarExemplo(sock, jid, chat, chave) {
    const e = exemplosLivres(chat).find((x) => x.chave === chave);
    if (!e) return;
    const buf = await fs.promises.readFile(e.arquivo);
    const id = gerarId();
    lembrarId(id);
    chat.ultimoEnvio = agora().getTime();
    const res = await sock.sendMessage(jid, e.tipo === 'video' ? { video: buf, caption: e.legenda, mimetype: 'video/mp4' } : { image: buf, caption: e.legenda }, { messageId: id });
    if (opcoes.lembrarEnviado) opcoes.lembrarEnviado(res);
    chat.ultimoEnvio = agora().getTime();
    chat.exemplosEnviados = [...(chat.exemplosEnviados || []), e.chave];
    salvar();
    await dormir(1500);
  }

  async function enviar(sock, jid, texto) {
    const chat = chatDe(jid);
    for (const parte of dividir(texto, env.PIX_CHAVE)) {
      try { await sock.sendPresenceUpdate('composing', jid); } catch (e) { /* ok */ }
      await dormir(Math.min(5000, Math.max(1200, 600 + parte.length * 35)));
      const id = gerarId();
      lembrarId(id);
      chat.ultimoEnvio = agora().getTime();
      const res = await sock.sendMessage(jid, { text: parte }, { messageId: id });
      if (opcoes.lembrarEnviado) opcoes.lembrarEnviado(res);
      chat.ultimoEnvio = agora().getTime();
    }
    try { await sock.sendPresenceUpdate('paused', jid); } catch (e) { /* ok */ }
  }

  // ---------- prospecção ----------
  // a mesma pessoa pode aparecer como número ou como LID: guarda as duas formas
  function conversaDe(key) {
    estado.apelidos = estado.apelidos || {};
    const formas = [key.remoteJid, key.remoteJidAlt, key.senderPn, key.senderLid].filter(ehPrivado);
    const achada = formas.map((f) => estado.apelidos[f] || (estado.chats[f] && f)).find(Boolean);
    const jid = achada || key.remoteJid;
    if (estado.chats[jid]) for (const f of formas) estado.apelidos[f] = jid;
    return jid;
  }
  function anotar(chat, role, texto) {
    const ult = chat.historico[chat.historico.length - 1];
    if (ult && ult.role === role) ult.content += '\n' + texto;
    else chat.historico.push({ role, content: texto });
  }
  async function mensagemDoDono(jid, c, key) {
    let chat = estado.chats[jid];
    const saud = c.tipo === 'texto' && P.SAUDACAO.test(c.texto) && !P.ABERTURA.test(c.texto);
    if (c.tipo === 'texto' && (P.ABERTURA.test(c.texto) || saud) && !chat?.prospec) {
      if (await bloqueado(jid, key)) return avisarDono(`🎮 Essa pessoa joga ou já jogou no bot\n${contato(jid)}\n\nO atendente não vai falar com ela.`, 'jogador-' + jid);
      chat = chatDe(jid);
      Object.assign(chat, { prospec: true, saudacao: saud, fase: 'conversa', pausado: false, motivo: '', respondeu: false, perfil: P.buscarPerfil(contatos, [jid, key?.remoteJid, key?.remoteJidAlt, key?.senderPn]), historico: [{ role: 'user', content: '[conversa iniciada por você]' }] });
      anotar(chat, 'assistant', c.texto);
      if (chat.perfil && !chat.perfil.mensagem) chat.perfil.mensagem = c.texto.slice(0, 1500);
      salvar();
      if (saud) await avisarDono(`🆕 Abordagem iniciada com ${contato(jid, chat.nome)}\n\nQuando a pessoa responder, o atendente se apresenta. Se essa conversa não era prospecção, escreva /parar nela.`, 'novo-' + jid);
      log.log(`[vendas] contato registrado: ${jid.split('@')[0]}${chat.perfil ? ' (' + chat.perfil.nome + ')' : ''}`);
      return;
    }
    if (chat?.prospec && c.tipo === 'texto' && c.texto.trim().toLowerCase() === '/parar') { chat.fase = 'encerrado'; salvar(); return; }
    if (!chat?.prospec || chat.fase === 'encerrado') {
      if (c.tipo === 'texto' && !chat?.prospec) log.log(`[vendas] mensagem sua para ${jid.split('@')[0]} não registrou o contato (sem "teste sem custo"): "${c.texto.slice(0, 50).replace(/\n/g, ' ')}"`);
      return;
    }
    if (c.tipo === 'texto' && c.texto.trim().toLowerCase() === '/ia') { chat.pausado = false; chat.motivo = ''; salvar(); return; }
    const midia = c.tipo === 'imagem' || c.tipo === 'video';
    const livre = !chat.pausado || chat.motivo === 'dono assumiu';
    const entregou = midia || (chat.fase === 'aguardando_teste' && c.tipo === 'texto' && P.ENTREGA.test(c.texto));
    const t = agora().getTime();
    if (entregou && livre && chat.respondeu && chat.fase !== 'negociando') {
      // teste enviado: nada automático; o atendente volta a falar só quando a pessoa responder
      Object.assign(chat, { pausado: false, motivo: '', fase: 'negociando', testeEm: t, respondeuTeste: false });
      anotar(chat, 'assistant', '[teste com marca d\'água enviado em visualização única]');
      if (!midia) anotar(chat, 'assistant', c.texto);
    } else {
      anotar(chat, 'assistant', midia ? '[arquivo enviado]' : c.texto || '[mensagem enviada]');
      // texto do dono enquanto prepara ou entrega o teste não desliga o atendente
      const entregando = chat.testeEm && (!chat.respondeuTeste || t - chat.testeEm < 5 * 60_000);
      if (!midia && !entregando && chat.fase !== 'aguardando_teste' && !chat.pausado) { chat.pausado = true; chat.motivo = 'dono assumiu'; }
    }
    salvar();
  }

  // Avisa o dono sobre Pix sem resposta (não manda nada pro cliente). Chamado a cada 30 s (e nos testes).
  async function verificarProspeccao() {
    if (!ativo || !prospec) return;
    const t = agora().getTime();
    for (const [jid, chat] of Object.entries(estado.chats)) {
      if (!chat.prospec || chat.pausado) continue;
      if (chat.pixEm && t - chat.pixEm >= pixAvisoMs) {
        chat.pixEm = 0; salvar();
        await avisarDono(`🔎 Pix enviado e sem resposta\n${contato(jid, chat.nome)}\n\nConfira no banco se caiu. A conversa continua aberta.`);
      }
    }
  }

  // ---------- fila por conversa ----------
  const pendentes = new Map(); // jid -> [{ m, c }]
  const timers = new Map();
  const filas = new Map();

  function naFila(jid, tarefa) {
    const anterior = filas.get(jid) || Promise.resolve();
    const proxima = anterior.then(tarefa).catch((e) => log.error('[vendas] erro:', e.message));
    filas.set(jid, proxima);
    return proxima;
  }

  function ehPrivado(jid) {
    return typeof jid === 'string' && (jid.endsWith('@s.whatsapp.net') || jid.endsWith('@lid'));
  }

  // Chamado pelo whatsapp.js pra toda mensagem de conversa privada. Volta rápido (só enfileira).
  // quem joga ou já jogou no grupo não conversa com o atendente (opcoes.bloqueado decide); erro = não bloqueia
  // confere todas as formas conhecidas da pessoa (número e LID)
  async function bloqueado(jid, key = {}) {
    const apelidos = Object.entries(estado.apelidos || {}).filter(([, v]) => v === jid).map(([f]) => f);
    const formas = new Set([jid, key.remoteJid, key.remoteJidAlt, key.senderPn, key.senderLid, ...apelidos].filter(ehPrivado));
    for (const f of formas) {
      try { if (opcoes.bloqueado && await opcoes.bloqueado(f)) return true; } catch (e) { /* segue */ }
    }
    return false;
  }

  async function receber(sock, m) {
    const unica = prospec && m.key.fromMe && m.key.isViewOnce; // visualização única do dono chega sem conteúdo
    if (!ativo || (!m.message && !unica)) return;
    const jid = prospec ? conversaDe(m.key) : m.key.remoteJid;
    if (!m.key.fromMe && await bloqueado(jid, m.key)) return; // joga ou já jogou: o atendente "não existe".
    const c = (m.message && classificar(m.message)) || (unica ? { tipo: 'video', texto: '' } : null);
    if (!c) return;

    // mensagem do próprio dono (digitada no celular do chip)
    if (m.key.fromMe) {
      if (meusIds.has(m.key.id)) return;
      if (prospec) return mensagemDoDono(jid, c, m.key);
      const chat = chatDe(jid);
      if (agora().getTime() - (chat.ultimoEnvio || 0) < 8000) return; // eco de algo que o atendente acabou de mandar
      const cmd = c.tipo === 'texto' ? c.texto.trim().toLowerCase() : '';
      if (cmd === '/bloquear' || cmd === '/menor') {
        // lista do dono: essa pessoa nunca mais recebe resposta automática (nem com /ia)
        chat.bloqueadoSempre = true; chat.pausado = true; chat.motivo = 'bloqueado pelo dono';
        salvar();
        try { await sock.sendMessage(jid, { text: '🚫 Atendimento automático desligado de vez nesta conversa.' }, { messageId: (() => { const id = gerarId(); lembrarId(id); return id; })() }); } catch (e) { /* ok */ }
        return;
      }
      if (cmd === '/ia' && chat.bloqueadoSempre) return;
      if (cmd === '/ia') {
        chat.pausado = false; chat.motivo = '';
        salvar();
        try { await sock.sendMessage(jid, { text: '🤖 Atendente automático ligado de novo nesta conversa.' }, { messageId: (() => { const id = gerarId(); lembrarId(id); return id; })() }); } catch (e) { /* ok */ }
        return;
      }
      if (!chat.pausado) {
        chat.pausado = true; chat.motivo = 'dono assumiu';
        salvar();
      }
      return;
    }

    // mensagem do cliente
    const numero = soDigitos(jid.split('@')[0]);
    if (jid.endsWith('@s.whatsapp.net') && ignorar.has(numero)) return;
    if (c.tipo === 'texto' && c.texto.trim().startsWith('/')) return; // comando de campeonato mandado no privado
    const ts = Number(m.messageTimestamp?.toNumber ? m.messageTimestamp.toNumber() : m.messageTimestamp) || 0;
    if (ts && agora().getTime() - ts * 1000 > idadeMaxMs) return; // mensagem velha (bot ficou fora do ar)

    // quem está no cadastro de contatos e responde é tratado como chamado pelo dono, mesmo que o bot não tenha visto a mensagem inicial
    if (prospec && !estado.chats[jid]?.prospec) {
      const perfilCad = P.buscarPerfil(contatos, [jid, m.key.remoteJid, m.key.remoteJidAlt, m.key.senderPn]);
      if (perfilCad) {
        const novo = chatDe(jid);
        Object.assign(novo, { prospec: true, fase: perfilCad.encerrado ? 'encerrado' : 'conversa', pausado: false, motivo: '', respondeu: false, perfil: perfilCad,
          historico: [{ role: 'user', content: '[conversa iniciada por você]' }, { role: 'assistant', content: (perfilCad.mensagem || `[o dono já mandou a mensagem de apresentação personalizada${perfilCad.oferta ? ', oferecendo: ' + perfilCad.oferta : ''}${perfilCad.tipo ? ' (' + perfilCad.tipo + ')' : ''}]`) + (perfilCad.resposta ? `\n[Depois disso a empresa respondeu, e você ainda não tinha retornado: ${perfilCad.resposta}]` : '') }] });
        for (const f of [m.key.remoteJid, m.key.remoteJidAlt, m.key.senderPn, m.key.senderLid].filter(ehPrivado)) { estado.apelidos = estado.apelidos || {}; estado.apelidos[f] = jid; }
        salvar();
      }
    }
    if (prospec && (!estado.chats[jid]?.prospec || estado.chats[jid].fase === 'encerrado')) {
      log.log(`[vendas] mensagem ignorada: ${jid.split('@')[0]} não está no cadastro nem foi chamado por você`);
      return; // só quem o dono chamou
    }
    const chat = chatDe(jid);
    if (chat.bloqueadoSempre) return; // menor de idade ou bloqueado pelo dono: nunca mais responde
    if (m.pushName) chat.nome = m.pushName;
    if (prospec) {
      chat.respondeu = true; chat.pixEm = 0;
      if (c.tipo === 'texto' && P.RECUSA.test(c.texto)) {
        chat.fase = 'encerrado'; salvar();
        clearTimeout(timers.get(jid)); pendentes.delete(jid);
        return naFila(jid, () => enviar(sock, jid, P.DESPEDIDA));
      }
      if (chat.testeEm) chat.respondeuTeste = true;
      if (chat.fase === 'aguardando_teste' && !chat.pausado) {
        anotar(chat, 'user', c.texto || `[cliente enviou ${c.tipo}]`); salvar();
        return avisarDono(`📎 Mais uma mensagem enquanto você prepara o teste\n${contato(jid, chat.nome)}\n${c.texto || c.tipo}`, 'extra-' + jid);
      }
    }
    chat.lembretes = 0; chat.ultimoLembrete = 0; // o cliente voltou a falar: zera a contagem
    chat.relembretesSemResposta = 0; chat.ultimaMsgCliente = agora().getTime();
    chat.tentativasIA = 0;
    if (c.tipo === 'texto') chat.parar = PARAR.test(c.texto);
    if (chat.pausado) return;

    const lista = pendentes.get(jid) || [];
    lista.push({ m, c });
    pendentes.set(jid, lista);
    clearTimeout(timers.get(jid));
    const t = setTimeout(() => {
      timers.delete(jid);
      const itens = pendentes.get(jid) || [];
      pendentes.delete(jid);
      if (itens.length) naFila(jid, () => responder(sock, jid, itens));
    }, esperaDaVez());
    if (t.unref) t.unref();
    timers.set(jid, t);
  }

  async function responder(sock, jid, itens) {
    const chat = chatDe(jid);
    if (chat.pausado || chat.bloqueadoSempre) return;
    if (sophia && await bloqueado(jid)) return; // o jogo começou enquanto a resposta esperava: a Sophia fica quieta
    virouODia();

    // depois do Pix, imagem ou PDF do cliente é o comprovante: confirma, para e avisa o dono (sem depender da IA)
    if (prospec && chat.pixEnviado && itens.some(({ c }) => c.tipo === 'imagem' || (c.tipo === 'outro' && c.doc))) {
      try { await sock.readMessages(itens.map((i) => i.m.key)); } catch (e) { /* ok */ }
      const fixa = 'Recebi! Vou conferir aqui e já te retorno. 🙏';
      anotar(chat, 'user', '[cliente enviou o comprovante]');
      anotar(chat, 'assistant', fixa);
      await enviar(sock, jid, fixa);
      chat.pausado = true; chat.motivo = 'cliente disse que pagou'; chat.ultimaRespostaBot = agora().getTime();
      salvar();
      await avisarDono(`💰 Cliente mandou o COMPROVANTE\n${contato(jid, chat.nome)}\n\nConfira no banco e envie o vídeo ou a imagem. O atendente parou de responder ali.`);
      return;
    }

    if (!env[nomeChave]) {
      await avisarDono(`⚠️ Atendente de vendas ligado, mas falta a ${nomeChave} na Railway.`, 'sem-chave');
      return;
    }
    if (estado.totalDia >= limiteDia || chat.respostasDia >= limiteChatDia) {
      await avisarDono(`⚠️ Limite diário de respostas do atendente atingido (${estado.totalDia} no total). Parei de responder até amanhã.`, 'limite');
      return;
    }

    try { await sock.readMessages(itens.map((i) => i.m.key)); } catch (e) { /* ok */ }

    // monta o que o cliente mandou: texto/transcrição + imagens
    const blocos = [];
    const linhasHistorico = [];
    for (const { m, c } of itens) {
      let linha = '';
      if (c.tipo === 'texto') {
        linha = c.texto;
      } else if (c.tipo === 'audio') {
        let t = null;
        if (baixar && c.seg <= MAX_AUDIO_SEG) {
          try { t = await transcrever(await baixar(m, sock)); } catch (e) { log.error('[vendas] falha ao baixar áudio:', e.message); }
        }
        linha = sophia
          ? (t ? `[áudio] ${t}` : '[áudio que não deu pra ouvir]')
          : (t ? `[áudio do cliente] ${t}` : '[áudio do cliente que não foi possível ouvir]');
        if (t) chat.parar = PARAR.test(t);
      } else if (sophia && (c.tipo === 'imagem' || c.tipo === 'video')) {
        // a Sophia não abre fotos nem vídeos (nada é baixado nem mandado pra IA)
        linha = c.tipo === 'imagem' ? '[a pessoa mandou uma foto]' : '[a pessoa mandou um vídeo]';
      } else if (sophia) {
        linha = '[a pessoa mandou um arquivo ou figurinha]';
      } else if (c.tipo === 'imagem') {
        linha = `[imagem enviada pelo cliente]${c.texto ? ' ' + c.texto : ''}`;
        try {
          const buf = baixar ? await baixar(m, sock) : null;
          const mime = /^image\/(jpeg|png|gif|webp)$/.test(c.mime || '') ? c.mime : 'image/jpeg';
          if (buf && buf.length <= MAX_IMAGEM_BYTES) {
            blocos.push({ type: 'image', source: { type: 'base64', media_type: mime, data: buf.toString('base64') } });
          }
        } catch (e) { log.error('[vendas] falha ao baixar imagem:', e.message); }
      } else if (c.tipo === 'video') {
        linha = `[cliente enviou um vídeo]${c.texto ? ' ' + c.texto : ''}`;
      } else {
        linha = `[cliente enviou um arquivo ou figurinha]${c.texto ? ' ' + c.texto : ''}`;
      }
      linhasHistorico.push(linha);
    }
    const textoNovo = linhasHistorico.join('\n');

    // respondeu a foto de prévia (qualquer reação, menos pedir pra parar): vai direto o pix, sem passar pela IA
    if (sophia && chat.esperandoFoto && agora().getTime() - chat.esperandoFoto < 48 * 3_600_000) {
      chat.esperandoFoto = null;
      if (chat.idade >= 18 && !chat.comprou && !chat.parar && !PARAR.test(textoNovo)) {
        anotar(chat, 'user', textoNovo);
        anotar(chat, 'assistant', OFERTA_POS_FOTO(precoSophia));
        salvar();
        await enviarPixSophia(sock, jid, chat, { intro: OFERTA_POS_FOTO(precoSophia), fim: FIM_POS_FOTO });
        estado.totalDia += 1; chat.respostasDia += 1; salvar();
        log.log(`[sophia] respondeu a foto: pix enviado direto: ${jid.split('@')[0]}`);
        return;
      }
      salvar();
    }

    // histórico + mensagem nova (junta com a anterior se o cliente falou duas vezes seguidas sem resposta)
    const hist = chat.historico.slice();
    let textoCompleto = textoNovo;
    if (hist.length && hist[hist.length - 1].role === 'user') {
      textoCompleto = hist.pop().content + '\n' + textoNovo;
    }
    const mensagens = hist.map((h) => ({ role: h.role, content: h.content }));
    mensagens.push({ role: 'user', content: blocos.length ? [...blocos, { type: 'text', text: textoCompleto }] : textoCompleto });

    // guarda a fala do cliente já (imagens viram texto no histórico pra não pesar)
    chat.historico = [...hist, { role: 'user', content: textoCompleto }];
    salvar();

    let resposta;
    try {
      resposta = await perguntarIA(mensagens, chat.fase, prospec ? (chat.perfil || P.buscarPerfil(contatos, [jid])) : null,
        sophia ? { idade: chat.idade, linkEnviado: chat.linkEnviado, pixPendente: pixPendente(chat), comprou: chat.comprou, acesso: chat.acesso, audio: vozOn } : prospec ? { saudacao: !!chat.saudacao, exemplos: exemplosLivres(chat) } : undefined);
    } catch (e) {
      log.error(`[vendas] ${provedor} falhou:`, String(e.message).slice(0, 160));
      // a Sophia não deixa a pessoa no vácuo: tenta de novo daqui a pouco (até 3 vezes) com o que já está no histórico
      if (sophia) {
        chat.tentativasIA = (chat.tentativasIA || 0) + 1;
        salvar();
        if (chat.tentativasIA <= 3) {
          const t = setTimeout(() => {
            const h = chatDe(jid).historico;
            if (!pendentes.has(jid) && h.length && h[h.length - 1].role === 'user') naFila(jid, () => responder(sock, jid, []));
          }, 60_000 * chat.tentativasIA);
          if (t.unref) t.unref();
          return;
        }
      }
      await avisarDono(`⚠️ O atendente não conseguiu responder um cliente (${contato(jid, chat.nome)}). Pode ser limite de uso ou crédito da API acabando. Responda você por enquanto.`, 'falha-ia');
      return;
    }

    chat.tentativasIA = 0;
    let { texto, acoes } = tirarMarcacoes(resposta);
    let menor = false;
    let querPix = false;
    let querAudio = false;
    if (sophia) {
      for (const a of acoes) {
        if (a.tipo === 'IDADE') { const n = parseInt(a.motivo, 10); if (n > 0 && n < 120) chat.idade = n; }
      }
      menor = acoes.some((a) => a.tipo === 'MENOR') || (chat.idade !== undefined && chat.idade < 18);
      if (menor) texto = DESPEDIDA_MENOR; // despedida fixa, sem depender da IA
      // o link só sai pra quem já disse que tem 18 ou mais
      if (texto.includes(linkSophia) && !(chat.idade >= 18)) {
        texto = texto.split(/\n\s*\n/).filter((p) => !p.includes(linkSophia)).join('\n\n').trim();
      }
      if (texto.includes(linkSophia)) chat.linkEnviado = true;
      querPix = !menor && chat.idade >= 18 && acoes.some((a) => a.tipo === 'PIX');
      querAudio = !menor && acoes.some((a) => a.tipo === 'AUDIO');
      acoes = acoes.filter((a) => a.tipo !== 'IDADE' && a.tipo !== 'MENOR' && a.tipo !== 'PIX' && a.tipo !== 'AUDIO');
      if (menor) acoes = [];
    }
    // robô da empresa: fala uma vez só (pedindo pra chamar o responsável) e depois fica quieto até aparecer uma pessoa
    const ehRobo = acoes.some((a) => a.tipo === 'ROBO');
    if (ehRobo) {
      if (chat.robo) texto = '';
      else { chat.robo = true; await avisarDono(`🤖 Parece que essa empresa responde com robô\n${contato(jid, chat.nome)}\n\nPedi uma vez pra passar pro responsável e agora fico quieto. Se aparecer uma pessoa, eu volto a falar; ou assuma você.`, 'robo-' + jid); }
    } else if (chat.robo) chat.robo = false;
    acoes = acoes.filter((a) => a.tipo !== 'ROBO');
    chat.historico.push({ role: 'assistant', content: sophia ? (texto || '(sem resposta)') : resposta });
    if (chat.historico.length > MAX_HISTORICO) {
      chat.historico = chat.historico.slice(-MAX_HISTORICO);
      while (chat.historico.length && chat.historico[0].role !== 'user') chat.historico.shift();
    }
    estado.totalDia += 1;
    chat.respostasDia += 1;
    salvar();

    const temExemplo = acoes.some((a) => a.tipo === 'EXEMPLO');
    if (temExemplo) {
      // texto e exemplos na ordem em que o atendente escreveu (a tag fica no ponto onde o exemplo deve chegar)
      const partes = resposta.split(/\[\[EXEMPLO\|([^\]]*)\]\]/);
      let mandadosEx = 0;
      for (let i = 0; i < partes.length; i++) {
        try {
          if (i % 2 === 0) { const t = tirarMarcacoes(partes[i]).texto; if (t) { await enviar(sock, jid, t); chat.ultimaRespostaBot = agora().getTime(); salvar(); } }
          else if (mandadosEx++ < 4) await enviarExemplo(sock, jid, chat, partes[i].trim());
        } catch (e) { log.error('[vendas] falha ao enviar:', e.message); }
      }
      acoes = acoes.filter((a) => a.tipo !== 'EXEMPLO');
    } else if (texto) {
      try {
        const foiAudio = sophia && querAudio && !texto.includes(linkSophia) && await enviarAudio(sock, jid, texto);
        if (!foiAudio) await enviar(sock, jid, texto);
        chat.ultimaRespostaBot = agora().getTime();
        salvar();
      } catch (e) { log.error('[vendas] falha ao enviar:', e.message); }
    }

    if (prospec && env.PIX_CHAVE && texto.includes(env.PIX_CHAVE)) { chat.pixEm = agora().getTime(); chat.pixEnviado = true; salvar(); }

    if (querPix) { await dormir(1500); await enviarPixSophia(sock, jid, chat); }

    if (menor) {
      chat.bloqueadoSempre = true; chat.pausado = true; chat.motivo = 'menor de idade';
      salvar();
      log.log(`[sophia] menor de idade, conversa encerrada de vez: ${jid.split('@')[0]}`);
      return;
    }

    for (const a of acoes) {
      if (a.tipo === 'ENCERRAR') {
        chat.fase = 'encerrado';
        if (sophia) { chat.pausado = true; chat.motivo = 'pediu pra parar'; }
        salvar();
        continue;
      }
      if (a.tipo === 'TESTE') {
        chat.fase = 'aguardando_teste'; salvar();
        await avisarDono(`🎬 Pediram o TESTE\n${contato(jid, chat.nome)}\n\n${a.motivo || '(sem resumo)'}\n\nEnvie a foto ou o vídeo com marca d'água em visualização única na própria conversa, com a sua frase. Depois eu respondo quando a pessoa falar.`);
        continue;
      }
      chat.pausado = true;
      chat.motivo = a.tipo === 'PAGAMENTO' ? 'cliente disse que pagou' : 'precisa do dono';
      salvar();
      const quem = contato(jid, chat.nome);
      if (a.tipo === 'PAGAMENTO') {
        await avisarDono(`💰 Cliente diz que PAGOU\n${quem}\n\n${a.motivo || '(sem resumo)'}\n\nConfira no banco e assuma a conversa. O atendente já parou de responder ali.`);
      } else {
        await avisarDono(`🙋 Cliente precisa de você\n${quem}\n\nMotivo: ${a.motivo || '(não informado)'}\n\nO atendente já parou de responder ali. Para religar, escreva /ia nessa conversa.`);
      }
    }

    // maior de idade que ainda não recebeu o link: depois de algumas respostas, ela manda sozinha
    if (sophia && chat.idade >= 18 && !chat.linkEnviado && !chat.pausado && !chat.bloqueadoSempre) {
      chat.respostasAdulto = (chat.respostasAdulto || 0) + 1;
      salvar();
      // conversa um pouco antes: pelo menos 3 respostas depois da idade e 4 mensagens da pessoa no total
      const falas = chat.historico.filter((x) => x.role === 'user').length;
      if (chat.respostasAdulto >= ofertaApos && falas >= 4) {
        await dormir(2500);
        await enviarOfertaSophia(sock, jid, chat);
      }
    }
  }

  // ---------- lembretes pra quem sumiu ----------
  // Só pra quem JÁ conversou com o atendente, não fechou, não foi passado pro dono e não pediu pra parar.
  // No máximo 2 lembretes por pessoa, só entre 9h e 20h (Brasília), poucos por vez.
  const horaSP = () => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', hour: 'numeric', hourCycle: 'h23' }).format(agora()));

  function elegivelLembrete(jid, chat) {
    if (!ehPrivado(jid) || chat.pausado || chat.parar) return false;
    if (prospec ? !chat.prospec || !chat.respondeu || (chat.lembretes || 0) >= 1 || chat.fase !== 'conversa' || chat.testeEm || chat.pixEm || agora().getTime() - (chat.ultimaRespostaBot || 0) < 24 * 3_600_000 : chat.prospec) return false;
    if (jid.endsWith('@s.whatsapp.net') && ignorar.has(soDigitos(jid.split('@')[0]))) return false;
    if (pendentes.has(jid) || timers.has(jid)) return false;
    const h = chat.historico || [];
    if (!h.length || h[h.length - 1].role !== 'assistant' || !h.some((x) => x.role === 'user')) return false;
    const n = chat.lembretes || 0;
    if (n >= lemMax || !chat.ultimaRespostaBot) return false;
    const t = agora().getTime();
    if (t - chat.ultimaRespostaBot > lemIdadeMaxMs) return false;
    return n === 0 ? t - chat.ultimaRespostaBot >= lem1Ms : t - (chat.ultimoLembrete || 0) >= lem2Ms;
  }

  function textoLembrete(jid, chat, n) {
    if (prospec) return P.LEMBRETE;
    const variantes = LEMBRETES[Math.min(n, LEMBRETES.length) - 1];
    const base = variantes[soDigitos(jid).length % variantes.length];
    const nome = primeiroNome(chat.nome);
    return base
      .replace('{, n}', nome ? `, ${nome}` : '')
      .replace('{ n}', nome ? ` ${nome}` : '')
      .replace('{N}', nome || 'Oi');
  }

  // Chamado a cada 10 minutos (e nos testes). Devolve quantos lembretes saíram.
  async function verificarLembretes() {
    const sock = opcoes.obterSock && opcoes.obterSock();
    if (!ativo || !lembretesOn || !sock) return 0;
    const h = horaSP();
    if (h < 9 || h >= 20) return 0;
    virouODia();
    let enviados = 0;
    for (const [jid, chat] of Object.entries(estado.chats)) {
      if (enviados >= 5 || (estado.lembretesDia || 0) >= lemDia) break;
      if (!elegivelLembrete(jid, chat)) continue;
      if (await bloqueado(jid)) continue; // joga ou já jogou: nunca recebe lembrete
      let saiu = false;
      await naFila(jid, async () => {
        if (!elegivelLembrete(jid, chat)) return;
        const n = (chat.lembretes || 0) + 1;
        const texto = textoLembrete(jid, chat, n);
        await enviar(sock, jid, texto);
        saiu = true;
        chat.lembretes = n;
        chat.ultimoLembrete = agora().getTime();
        chat.ultimaRespostaBot = agora().getTime();
        const ult = chat.historico[chat.historico.length - 1];
        ult.content = `${ult.content}\n\n[lembrete automático enviado: ${texto}]`;
        estado.lembretesDia = (estado.lembretesDia || 0) + 1;
        salvar();
      });
      if (saiu) {
        enviados += 1;
        await dormir(15_000 + Math.floor(Math.random() * 25_000)); // não manda tudo de uma vez
      }
    }
    return enviados;
  }

  // ---------- Sophia: link do pack pra todo maior de idade ----------
  async function enviarOfertaSophia(sock, jid, chat) {
    if (chat.linkEnviado || chat.comprou || chat.pausado || chat.bloqueadoSempre || !(chat.idade >= 18)) return false;
    chat.linkEnviado = true; chat.ofertaAuto = true;
    anotar(chat, 'assistant', `[mandou uma foto sua de prévia com a legenda "${legendaPrevia}"]`);
    salvar();
    try {
      if (obterFotoPrevia()) await enviarPrevia(sock, jid);
      else await enviar(sock, jid, OFERTAS_SOPHIA[soDigitos(jid).length % OFERTAS_SOPHIA.length]);
      chat.ultimaRespostaBot = agora().getTime();
      salvar();
      log.log(`[sophia] oferta do pack enviada: ${jid.split('@')[0]}`);
      return true;
    } catch (e) {
      log.error('[sophia] falha ao mandar o link:', e.message);
      return false;
    }
  }

  // ---------- Sophia: pix direto na conversa ----------
  // Gera o pix pelo site (LynxPay), manda o código copia e cola e, quando o pagamento cai, manda o acesso sozinha.
  const qrs = new Map(); // QR code de cada pix (só em memória)
  const fimDoPix = (pix) => pix.expira || (pix.em + pixValidadeMs);
  function pixPendente(chat) {
    return !!(chat.pix && !chat.pix.pago && agora().getTime() < fimDoPix(chat.pix) - 60_000);
  }

  async function chamarSite(caminho, init = {}) {
    const res = await fetchImpl(siteSophia + caminho, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(env.SOPHIA_BOT_TOKEN ? { 'x-bot-token': env.SOPHIA_BOT_TOKEN } : {}), ...(init.headers || {}) },
    });
    const corpo = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, corpo };
  }

  async function enviarPixSophia(sock, jid, chat, { renovar = false, intro = null, fim = null, semResposta = false } = {}) {
    try {
      if (chat.comprou && chat.acesso) {
        await enviar(sock, jid, `vc já tem minhas fotos e vídeos bebê 💗 tá aqui o acesso de novo:\n\n${chat.acesso}`);
        return true;
      }
      if (renovar || !pixPendente(chat)) {
        const r = await chamarSite('/api/pix', { method: 'POST', body: JSON.stringify({ name: (chat.nome || 'whatsapp').slice(0, 60), adult: true }) });
        if (!r.ok || !r.corpo.id || !r.corpo.code) throw new Error(`site respondeu ${r.status}: ${JSON.stringify(r.corpo).slice(0, 200)}`);
        // o pix antigo continua sendo conferido por um tempo (vai que a pessoa paga o antigo)
        if (chat.pix && !chat.pix.pago) chat.pixAntigos = [...(chat.pixAntigos || []), { id: chat.pix.id, em: chat.pix.em }].slice(-3);
        const exp = Date.parse(r.corpo.expiresAt || '');
        const em = agora().getTime();
        chat.pix = { id: String(r.corpo.id), code: String(r.corpo.code), em, expira: Number.isFinite(exp) && exp > em ? exp : em + pixValidadeMs,
          renovacoes: renovar ? (chat.pix?.renovacoes || 0) + 1 : 0, semResposta: renovar ? !!chat.pix?.semResposta : semResposta };
        qrs.set(chat.pix.id, String(r.corpo.qr || ''));
      }
      anotar(chat, 'assistant', '[pix copia e cola enviado]');
      salvar();
      if (intro) await enviar(sock, jid, intro);
      const qr = qrs.get(chat.pix.id) || '';
      const m = /^data:image\/\w+;base64,(.+)$/.exec(qr);
      if (m) {
        const id = gerarId(); lembrarId(id);
        const res = await sock.sendMessage(jid, { image: Buffer.from(m[1], 'base64'), caption: 'qr code do pix 💗', mimetype: 'image/png' }, { messageId: id });
        if (opcoes.lembrarEnviado) opcoes.lembrarEnviado(res);
      }
      if (!intro) await enviar(sock, jid, 'ou copia o código aqui embaixo e cola no pix copia e cola do seu banco 🙈 assim que cair, o acesso chega aqui na hora');
      await enviar(sock, jid, chat.pix.code);
      if (fim) await enviar(sock, jid, fim);
      chat.ultimaRespostaBot = agora().getTime();
      salvar();
      log.log(`[sophia] pix enviado na conversa: ${jid.split('@')[0]}`);
      return true;
    } catch (e) {
      log.error('[sophia] não consegui gerar o pix:', e.message);
      try {
        await enviar(sock, jid, `ai, deu um probleminha aqui no pix 😅 mas vc consegue pelo meu site, é rapidinho:\n\n${linkSophia}`);
        chat.linkEnviado = true; salvar();
      } catch (e2) { /* sem conexão */ }
      return false;
    }
  }

  async function verificarPixSophia() {
    const sock = opcoes.obterSock && opcoes.obterSock();
    if (!ativo || !sophia || !sock) return 0;
    let pagos = 0;
    for (const [jid, chat] of Object.entries(estado.chats)) {
      if (!chat.pix || chat.pix.pago || chat.comprou) continue;
      if (agora().getTime() - chat.pix.em > 3 * 3_600_000) continue; // pix velho: não fica perguntando pra sempre
      let r;
      try { r = await chamarSite(`/api/status/${encodeURIComponent(chat.pix.id)}`); } catch (e) { continue; }
      if (!(r.ok && r.corpo.paid)) {
        // pagou um código anterior (antes de ela mandar o novo)?
        for (const ant of chat.pixAntigos || []) {
          if (agora().getTime() - ant.em > 3 * 3_600_000) continue;
          try { const ra = await chamarSite(`/api/status/${encodeURIComponent(ant.id)}`); if (ra.ok && ra.corpo.paid) { r = ra; break; } } catch (e) { /* segue */ }
        }
      }
      if (!r.ok || !r.corpo.paid) {
        // o código venceu (ou está pra vencer), ninguém pagou: ela avisa e manda outro, uma vez só
        const h = horaSP();
        if (!chat.pix.semResposta && agora().getTime() >= fimDoPix(chat.pix) - 2 * 60_000 && !chat.pix.renovado && (chat.pix.renovacoes || 0) < renovacoesMax
          && h >= 9 && h < 23 && !chat.pausado && !chat.bloqueadoSempre && !(await bloqueado(jid))) {
          chat.pix.renovado = true;
          anotar(chat, 'assistant', AVISO_PIX_VENCEU);
          salvar();
          await naFila(jid, async () => {
            try {
              await enviar(sock, jid, AVISO_PIX_VENCEU);
              await enviarPixSophia(sock, jid, chat, { renovar: true });
              log.log(`[sophia] pix venceu, mandei outro: ${jid.split('@')[0]}`);
            } catch (e) { log.error('[sophia] falha ao renovar o pix:', e.message); }
          });
          continue;
        }
        // 15 min sem pagar e sem falar nada depois do pix: uma cutucada (uma vez por pix, das 9h às 23h)
        const parado = agora().getTime() - chat.pix.em;
        if (!chat.pix.semResposta && !chat.pix.cutucou && parado >= cutucadaMs && agora().getTime() < fimDoPix(chat.pix) - 5 * 60_000 && (chat.ultimaMsgCliente || 0) <= chat.pix.em
          && h >= 9 && h < 23 && !chat.pausado && !chat.bloqueadoSempre && !(await bloqueado(jid))) {
          chat.pix.cutucou = true;
          anotar(chat, 'assistant', CUTUCADA_PIX);
          salvar();
          await naFila(jid, async () => {
            try { await enviar(sock, jid, CUTUCADA_PIX); chat.ultimaRespostaBot = agora().getTime(); salvar(); log.log(`[sophia] cutucada do pix enviada: ${jid.split('@')[0]}`); } catch (e) { log.error('[sophia] falha na cutucada:', e.message); }
          });
        }
        continue;
      }
      chat.pix.pago = true; chat.comprou = true; chat.acesso = r.corpo.link || null; chat.compradoEm = agora().getTime();
      anotar(chat, 'assistant', '[pagamento confirmado, acesso enviado]');
      salvar();
      log.log(`[sophia] VENDA confirmada pelo WhatsApp: ${jid.split('@')[0]}`);
      pagos += 1;
      await naFila(jid, async () => {
        try {
          await enviar(sock, jid, 'aaa caiu aqui 💗 obrigada bebê');
          if (chat.acesso) await enviar(sock, jid, `tá aqui sua surpresinha, salva esse link pra ver quando quiser 🙈\n\n${chat.acesso}`);
          chat.ultimaRespostaBot = agora().getTime();
          salvar();
        } catch (e) { log.error('[sophia] falha ao mandar o acesso:', e.message); }
      });
      await avisarDono(`💰 VENDA do pack da Sophia pelo WhatsApp (${contato(jid, chat.nome)})`);
    }
    return pagos;
  }

  // mandou a foto e a pessoa não respondeu: depois de um tempo o preço + pix vão do mesmo jeito (uma vez por foto, 9h–23h).
  // Esse pix não tem cutucada nem código novo depois, pra não encher quem nem respondeu.
  async function verificarFotoSemResposta() {
    const sock = opcoes.obterSock && opcoes.obterSock();
    if (!ativo || !sophia || !sock) return 0;
    const h = horaSP();
    if (h < 9 || h >= 23) return 0;
    let n = 0;
    for (const [jid, chat] of Object.entries(estado.chats)) {
      if (!chat.esperandoFoto) continue;
      const passou = agora().getTime() - chat.esperandoFoto;
      if (passou < fotoSemRespostaMs) continue;
      if (passou > 24 * 3_600_000) { chat.esperandoFoto = null; salvar(); continue; }
      if (!(chat.idade >= 18) || chat.comprou || chat.parar || chat.pausado || chat.bloqueadoSempre || pixPendente(chat)) { chat.esperandoFoto = null; salvar(); continue; }
      if ((chat.ultimaMsgCliente || 0) > chat.esperandoFoto) { chat.esperandoFoto = null; salvar(); continue; }
      if (pendentes.has(jid) || timers.has(jid) || await bloqueado(jid)) continue;
      chat.esperandoFoto = null;
      anotar(chat, 'assistant', OFERTA_POS_FOTO(precoSophia));
      salvar();
      await naFila(jid, async () => {
        try {
          await enviarPixSophia(sock, jid, chat, { intro: OFERTA_POS_FOTO(precoSophia), fim: FIM_POS_FOTO, semResposta: true });
          log.log(`[sophia] não respondeu a foto: pix enviado mesmo assim: ${jid.split('@')[0]}`);
        } catch (e) { log.error('[sophia] falha no pix sem resposta:', e.message); }
      });
      n += 1;
    }
    return n;
  }

  // quem parou de responder (maior de idade, sem link ainda) recebe o link uma vez, entre 9h e 23h
  async function verificarOfertaSophia() {
    const sock = opcoes.obterSock && opcoes.obterSock();
    if (!ativo || !sophia || !sock) return 0;
    const h = horaSP();
    if (h < 9 || h >= 23) return 0;
    const t = agora().getTime();
    let enviados = 0;
    for (const [jid, chat] of Object.entries(estado.chats)) {
      if (enviados >= 10) break;
      if (!(chat.idade >= 18) || chat.linkEnviado || chat.comprou || chat.pausado || chat.bloqueadoSempre) continue;
      if (pendentes.has(jid) || timers.has(jid) || !chat.ultimaRespostaBot) continue;
      const parado = t - chat.ultimaRespostaBot;
      if (parado < ofertaSumiuMs || parado > 3 * 24 * 3_600_000) continue;
      if (await bloqueado(jid)) continue; // jogando agora: o link espera o jogo acabar
      let saiu = false;
      await naFila(jid, async () => { saiu = await enviarOfertaSophia(sock, jid, chat); });
      if (saiu) { enviados += 1; await dormir(10_000 + Math.floor(Math.random() * 20_000)); }
    }
    return enviados;
  }

  // ---------- Sophia: lembrete diário com o link ----------
  // Todo dia sorteia horários quebrados: 2–3 de manhã, 3–4 à tarde, 4–5 à noite. Em cada horário vai pra UMA pessoa,
  // sempre quem está há mais tempo sem receber. Cada pessoa no máximo 1 vez por dia; quem ignorou 3 seguidos, pediu
  // pra parar, é menor, foi bloqueado pelo dono ou está conversando agora fica de fora.
  function planoDoDia() {
    const d = hoje();
    if (estado.relembrete?.dia === d && estado.relembrete.v === 2) return estado.relembrete;
    const zero = Date.parse(`${d}T00:00:00-03:00`);
    const horarios = [];
    const pessoas = Math.min(relembreteMaxDia, Object.entries(estado.chats).filter(([jid, chat]) => podeReceberRelembrete(jid, chat)).length);
    for (const p of PERIODOS_RELEMBRETE) {
      const n = Math.max(p.min + Math.floor(aleatorio() * (p.max - p.min + 1)), Math.ceil(pessoas * p.peso));
      const fatia = (p.ate - p.de) / n;
      for (let i = 0; i < n; i++) {
        const minuto = p.de + fatia * i + Math.floor(aleatorio() * Math.max(1, fatia - 6));
        horarios.push(zero + Math.floor(minuto) * 60_000);
      }
    }
    horarios.sort((a, b) => a - b);
    estado.relembrete = { v: 2, dia: d, horarios, feitos: horarios.filter((h) => h <= agora().getTime() - 30 * 60_000).length };
    salvar();
    return estado.relembrete;
  }

  // quem pode entrar na roda do dia (sem olhar horário)
  function podeReceberRelembrete(jid, chat) {
    const semIdade = chat.idade === undefined || chat.idade === null;
    if (!ehPrivado(jid) || !(chat.idade >= 18 || semIdade) || chat.bloqueadoSempre || chat.pausado || chat.parar || chat.comprou) return false;
    if ((chat.relembretesSemResposta || 0) >= relembreteSemResp) return false;
    return (chat.historico || []).some((x) => x.role === 'user' && !String(x.content).startsWith('['));
  }

  function elegivelRelembrete(jid, chat) {
    const t = agora().getTime();
    const semIdade = chat.idade === undefined || chat.idade === null;
    if (!podeReceberRelembrete(jid, chat)) return false;
    if (semIdade && !(chat.historico || []).some((x) => x.role === 'user' && !String(x.content).startsWith('['))) return false; // só quem já falou com ela
    if (jid.endsWith('@s.whatsapp.net') && ignorar.has(soDigitos(jid.split('@')[0]))) return false;
    if (pendentes.has(jid) || timers.has(jid)) return false;
    if ((chat.relembretesSemResposta || 0) >= relembreteSemResp) return false;
    if (t - (chat.ultimoRelembrete || 0) < relembreteMinMs) return false;
    if (t - Math.max(chat.ultimaMsgCliente || 0, chat.ultimaRespostaBot || 0) < relembreteQuietoMs) return false;
    return true;
  }

  async function verificarRelembrete() {
    const sock = opcoes.obterSock && opcoes.obterSock();
    if (!ativo || !relembreteOn || !sock) return 0;
    const plano = planoDoDia();
    const t = agora().getTime();
    if (plano.feitos >= plano.horarios.length || plano.horarios[plano.feitos] > t) return 0;
    plano.feitos += 1; // um horário = uma pessoa; horários atrasados não se acumulam
    while (plano.feitos < plano.horarios.length && plano.horarios[plano.feitos] <= t - 30 * 60_000) plano.feitos += 1;
    salvar();
    const candidatos = Object.entries(estado.chats).filter(([jid, chat]) => elegivelRelembrete(jid, chat))
      .sort((a, b) => (a[1].ultimoRelembrete || 0) - (b[1].ultimoRelembrete || 0));
    for (const [jid, chat] of candidatos) {
      if (await bloqueado(jid)) continue;
      let saiu = false;
      await naFila(jid, async () => {
        if (!elegivelRelembrete(jid, chat)) return;
        const adulto = chat.idade >= 18;
        const opcoesTexto = (adulto ? RELEMBRETES_SOPHIA : RETOMADAS_SEM_IDADE).filter((x) => x !== chat.ultimoTextoRelembrete);
        const frase = opcoesTexto[Math.floor(aleatorio() * opcoesTexto.length)];
        const texto = adulto ? '' : frase;
        chat.ultimoRelembrete = agora().getTime();
        chat.ultimoTextoRelembrete = frase;
        chat.relembretesSemResposta = (chat.relembretesSemResposta || 0) + 1;
        if (adulto) chat.linkEnviado = true;
        anotar(chat, 'assistant', adulto ? `[lembrete automático: mandou uma foto sua de prévia com a legenda "${legendaPrevia}"]` : `[lembrete automático] ${texto}`);
        salvar();
        try {
          if (adulto) await enviarPrevia(sock, jid);
          else await enviar(sock, jid, texto);
          chat.ultimaRespostaBot = agora().getTime();
          saiu = true;
          log.log(`[sophia] ${adulto ? 'lembrete do pack enviado' : 'lembrete sem oferta (idade desconhecida) enviado'}: ${jid.split('@')[0]}`);
        } catch (e) {
          log.error('[sophia] falha no lembrete:', e.message);
        }
        salvar();
      });
      if (saiu) return 1;
    }
    return 0;
  }

  function iniciarLembretes() {
    if (ativo && sophia) {
      const o = setInterval(() => verificarOfertaSophia().catch((e) => log.error('[sophia] oferta:', e.message)), 10 * 60_000);
      if (o.unref) o.unref();
      const p = setInterval(() => {
        verificarPixSophia().catch((e) => log.error('[sophia] pix:', e.message));
        verificarFotoSemResposta().catch((e) => log.error('[sophia] foto sem resposta:', e.message));
      }, 20_000);
      if (p.unref) p.unref();
      if (relembreteOn) {
        const r = setInterval(() => verificarRelembrete().catch((e) => log.error('[sophia] lembrete:', e.message)), 60_000);
        if (r.unref) r.unref();
      }
      return o;
    }
    if (ativo && prospec) {
      const p = setInterval(() => verificarProspeccao().catch((e) => log.error('[vendas] prospecção:', e.message)), 30_000);
      if (p.unref) p.unref();
    }
    if (!ativo || !lembretesOn) return null;
    const t = setInterval(() => verificarLembretes().catch((e) => log.error('[vendas] lembretes:', e.message)), 10 * 60_000);
    if (t.unref) t.unref();
    return t;
  }

  return { ativo, sophia, provedor, ehPrivado, receber, salvarAgora, verificarLembretes, verificarProspeccao, verificarOfertaSophia, verificarRelembrete, verificarPixSophia, enviarPixSophia, verificarFotoSemResposta, iniciarLembretes, _estado: () => estado };
}

module.exports = { criarVendas, classificar, tirarMarcacoes, dividir };
