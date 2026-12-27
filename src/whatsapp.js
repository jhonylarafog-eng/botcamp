// Conector do WhatsApp (biblioteca Baileys) + página web de status/pareamento.
//
// Variáveis de ambiente:
//   BOT_NUMBER  número do WhatsApp do bot, só dígitos com DDI. Ex.: 5511999998888
//   ADMIN_KEY   senha da página de pareamento (abra  https://SEU-SITE/?key=SENHA )
//   DATA_DIR    pasta onde ficam login e dados (use um volume!). Padrão: ./dados
//   PORT        porta da página web. Padrão: 3000
//   PREFIX      prefixo dos comandos. Padrão: /
//   PROTEGIDOS  números blindados do /castigo, separados por vírgula. Ex.: 5511999998888,5511988887777
//   FECHAR_MANTER números que nunca perdem o admin no /fechar grupo eu (ex.: donos do outro bot e o próprio outro bot)
//   CMD_ADDADMIN comando do outro bot pra devolver o ADM dele depois que o grupo abre (padrão /addadmin; "nao" desliga)
//   DONOS       (opcional) números do dono, que autorizam os grupos do bot. Se não existir, usa PROTEGIDOS

const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const pino = require('pino');
require('./patch_baileys'); // antes do Baileys: conserta a fila de mensagens que travava
const baileys = require('@whiskeysockets/baileys');

const makeWASocket = baileys.default || baileys.makeWASocket;
const { useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion, fetchLatestWaWebVersion, Browsers, jidNormalizedUser, downloadMediaMessage, makeCacheableSignalKeyStore } = baileys;

const { Store } = require('./store');
const { Bot } = require('./game');
const { criarVigia } = require('./castigo_wa');
const { criarBoasVindas } = require('./boasvindas');
const { criarVendas } = require('./vendas/vendas');
// este número é o da Sophia: no privado quem atende é ela (grupos ficam com o bot de campeonato)
if (!process.env.VENDAS_PERSONA) process.env.VENDAS_PERSONA = 'sophia';
if (!process.env.VENDAS_ATIVO) process.env.VENDAS_ATIVO = 'sim';
const { criarMembros } = require('./vendas/membros');
const { Grupos } = require('./grupos');

const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), 'dados');
const PORT = parseInt(process.env.PORT || '3000', 10);
const PREFIX = process.env.PREFIX || '/';
const BOT_NUMBER = (process.env.BOT_NUMBER || '').replace(/\D/g, '');
let ADMIN_KEY = process.env.ADMIN_KEY;
if (!ADMIN_KEY) {
  ADMIN_KEY = crypto.randomBytes(6).toString('hex');
  console.log(`ADMIN_KEY não definida. Usando uma temporária: ${ADMIN_KEY}`);
}

fs.mkdirSync(DATA_DIR, { recursive: true });
const store = new Store(path.join(DATA_DIR, 'campeonatos.json'));
const PROTEGIDOS = (process.env.PROTEGIDOS || '').split(/[,\s]+/).map((n) => n.replace(/\D/g, '')).filter(Boolean);
const DONOS = (process.env.DONOS || process.env.PROTEGIDOS || '').split(/[,\s]+/).map((n) => n.replace(/\D/g, '')).filter(Boolean);
const bot = new Bot(store, { prefix: PREFIX, dataDir: DATA_DIR, protegidos: PROTEGIDOS, donos: DONOS });
// todas as funções começam ligadas; o dono liga/desliga pelo grupo (/desativar ..., /desligarbot)
// grupos autorizados: só o dono decide onde o bot funciona (regra desligada se não houver número de dono)
const grupos = new Grupos(store, { donos: DONOS });
const { deveProcessar, jaVista, recente } = require('./entrada');
const mensagensVistas = new Set();
const logger = pino({ level: process.env.LOG_LEVEL || 'warn' });

// A biblioteca de criptografia (libsignal) despeja objetos de sessão — com chaves — nos logs a cada renovação.
// Aqui escondemos esse despejo e deixamos só uma linha curta nos erros que importam (ex.: Bad MAC).
{
  const info = console.info.bind(console);
  const erro = console.error.bind(console);
  console.info = (...a) => {
    if (typeof a[0] === 'string' && /^(Closing session|Opening session|Removing old closed session|Migrating session)/.test(a[0])) return;
    info(...a);
  };
  console.error = (...a) => {
    if (typeof a[0] === 'string' && /^(Session error|Decrypted message with closed session|Failed to decrypt)/.test(a[0])) return erro(String(a[0]).slice(0, 160));
    erro(...a);
  };
}

// contagem de pedidos de reenvio (o WhatsApp pede a mensagem de novo quando o aparelho não consegue abrir)
const reenvios = new Map();
const msgRetryCounterCache = {
  get: (k) => reenvios.get(k),
  set: (k, v) => { reenvios.set(k, v); if (reenvios.size > 2000) reenvios.delete(reenvios.keys().next().value); },
  del: (k) => { reenvios.delete(k); },
  flushAll: () => reenvios.clear(),
};

const estado = { conectado: false, codigo: null, codigoEm: 0, qr: null, aviso: 'Iniciando...' };
let sockAtual = null;
let reconectando = false;

// ---------- admin de grupo (com cache) ----------
const cacheAdmins = new Map(); // chatId -> { em, admins:Set }
async function ehAdmin(sock, chatId, senderId) {
  try {
    let c = cacheAdmins.get(chatId);
    if (!c || Date.now() - c.em > 60_000) {
      const meta = await sock.groupMetadata(chatId);
      const admins = new Set();
      for (const p of meta.participants) {
        if (p.admin) [p.id, p.lid, p.jid, p.phoneNumber].filter(Boolean).forEach((x) => admins.add(x));
      }
      c = { em: Date.now(), admins };
      cacheAdmins.set(chatId, c);
    }
    return c.admins.has(senderId);
  } catch (e) {
    return false;
  }
}

// ids (para marcar) de todos os admins do grupo, sem o próprio bot
async function listarAdmins(sock, chatId) {
  try {
    const meta = await sock.groupMetadata(chatId);
    const eu = new Set([sock.user?.id, sock.user?.lid].filter(Boolean).map((x) => x.split(':')[0].split('@')[0]));
    return meta.participants
      .filter((p) => p.admin && !eu.has(String(p.id).split(':')[0].split('@')[0]))
      .map((p) => p.id);
  } catch (e) {
    return [];
  }
}

// ---------- processamento em fila (garante a ordem das mensagens) ----------
let fila = Promise.resolve();

// Se o bot roda no WhatsApp pessoal do dono, as mensagens que ELE digita também chegam
// como "fromMe". Ignoramos só as que o próprio bot enviou (guardamos os ids).
const enviados = new Set();
// conteúdo das mensagens enviadas: o WhatsApp pede reenvio quando o aparelho do destinatário não consegue abrir
// uma mensagem ("Aguardando mensagem..."); sem isso (getMessage) o reenvio nunca acontece
const conteudos = new Map();
function guardarConteudo(res) {
  const id = res?.key?.id;
  if (!id || !res.message) return;
  conteudos.set(id, res.message);
  if (conteudos.size > 2000) conteudos.delete(conteudos.keys().next().value);
}

function lembrarEnviado(res) {
  const id = res?.key?.id;
  if (!id) return;
  enviados.add(id);
  if (enviados.size > 500) enviados.delete(enviados.values().next().value);
}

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

const ehImagem = (msg) =>
  !!msg.imageMessage || (msg.documentMessage?.mimetype || '').startsWith('image/');

// Extrai do WhatsApp: texto, se tem imagem (print), menções (@fulano) e a mensagem citada.
function extrair(mensagem) {
  const msg = desembrulhar(mensagem);
  const text =
    msg.conversation ||
    msg.extendedTextMessage?.text ||
    msg.imageMessage?.caption ||
    msg.videoMessage?.caption ||
    msg.documentMessage?.caption ||
    '';
  const ctxInfo =
    msg.extendedTextMessage?.contextInfo ||
    msg.imageMessage?.contextInfo ||
    msg.documentMessage?.contextInfo ||
    null;
  const mentions = ctxInfo?.mentionedJid || [];
  let quoted = null;
  if (ctxInfo?.stanzaId) {
    quoted = {
      id: ctxInfo.stanzaId,
      senderId: ctxInfo.participant || null,
      temImagem: ctxInfo.quotedMessage ? ehImagem(desembrulhar(ctxInfo.quotedMessage)) : false,
    };
  }
  return { text, temImagem: ehImagem(msg), mentions, quoted };
}


// ---------- vídeo do gol (Puskas) ----------
const MAX_VIDEO_BYTES = 40 * 1024 * 1024;
const numero = (x) => (x && typeof x.toNumber === 'function' ? x.toNumber() : Number(x) || 0);

// Acha o vídeo na própria mensagem (legenda "/puskas") ou na mensagem citada (respondeu ao vídeo)
function acharVideo(m, chatId) {
  const msg = desembrulhar(m.message);
  if (msg.videoMessage) {
    return { waMsg: m, id: m.key.id, autor: null, tamanho: numero(msg.videoMessage.fileLength) };
  }
  const ci = msg.extendedTextMessage?.contextInfo || null;
  const q = ci?.quotedMessage ? desembrulhar(ci.quotedMessage) : null;
  if (q?.videoMessage && ci.stanzaId) {
    return {
      waMsg: { key: { remoteJid: chatId, id: ci.stanzaId, participant: ci.participant, fromMe: false }, message: ci.quotedMessage },
      id: ci.stanzaId, autor: ci.participant || null, tamanho: numero(q.videoMessage.fileLength),
    };
  }
  return null;
}

// Baixa o vídeo do gol pra pasta de dados. Retorna { video } ou { erro }.
async function baixarVideoDoGol(sock, m, chatId) {
  const v = acharVideo(m, chatId);
  if (!v) return {};
  if (v.tamanho > MAX_VIDEO_BYTES) return { erro: 'Esse vídeo é grande demais (máx. 40 MB). Mande um menor.' };
  try {
    const buffer = await downloadMediaMessage(v.waMsg, 'buffer', {}, { logger, reuploadRequest: sock.updateMediaMessage });
    const rel = path.join('puskas', `${v.id.replace(/[^\w-]/g, '')}.mp4`);
    fs.mkdirSync(path.join(DATA_DIR, 'puskas'), { recursive: true });
    fs.writeFileSync(path.join(DATA_DIR, rel), buffer);
    return { video: { arquivo: rel, id: v.id, autor: v.autor } };
  } catch (e) {
    console.error('Falha ao baixar o vídeo do gol:', e.message);
    return { erro: 'Não consegui baixar esse vídeo. Tente mandar de novo.' };
  }
}

// Fecha (só admins falam) ou abre o grupo. O bot precisa ser admin do grupo.
async function mudarGrupo(sock, chatId, acao, estadoGrupo) {
  if (acao === 'fechar') {
    try {
      const meta = await sock.groupMetadata(chatId);
      if (meta.announce) return; // já estava fechado: não mexe (e não reabre depois)
      await sock.groupSettingUpdate(chatId, 'announcement');
      estadoGrupo.fechadoPorMim = true;
    } catch (e) {
      console.error('Não consegui fechar o grupo:', e.message);
      const res = await sock.sendMessage(chatId, { text: '⚠️ Não consegui fechar o grupo (o bot precisa ser admin do grupo). Sigo mesmo assim.' });
      lembrarEnviado(res);
    }
  } else if (estadoGrupo.fechadoPorMim) {
    try {
      await sock.groupSettingUpdate(chatId, 'not_announcement');
      estadoGrupo.fechadoPorMim = false;
    } catch (e) {
      console.error('Não consegui reabrir o grupo:', e.message);
    }
  }
}

// ---------- jogos no privado (Cidade Dorme, Adivinha o Lugar) ----------
// formas (ids equivalentes: @lid, @s.whatsapp.net...) de um participante do grupo que bate com `id`
async function participanteDe(sock, chatId, id) {
  try {
    const meta = await sock.groupMetadata(chatId);
    const alvo = String(id).split('@')[0].split(':')[0];
    for (const p of meta.participants) {
      const formas = [p.id, p.lid, p.jid, p.phoneNumber].filter(Boolean);
      if (formas.some((f) => String(f).split('@')[0].split(':')[0] === alvo)) return formas;
    }
  } catch (e) { /* segue com o id que tem */ }
  return [id];
}

// jid onde mandar a mensagem privada: prefere o número de telefone
// "Aguardando mensagem...": o aparelho da pessoa guarda uma sessão de criptografia antiga com o bot e não abre o que ele manda.
// Antes de mandar um privado de jogo, o bot busca uma sessão NOVA com a pessoa (o aparelho sempre consegue abrir a 1ª mensagem
// de uma sessão nova). Não repete pra mesma pessoa em menos de 20s, pra não trocar de sessão no meio de uma sequência de mensagens.
const sessaoRenovada = new Map(); // jid -> { em, ok }
// devolve true se a sessão foi renovada (ou já foi há pouco), false se o WhatsApp recusou (ex.: bad-request)
async function sessaoNova(sock, jid) {
  const agora = Date.now();
  const antes = sessaoRenovada.get(jid);
  if (antes && agora - antes.em < 20_000) return antes.ok;
  const reg = { em: agora, ok: false };
  sessaoRenovada.set(jid, reg);
  if (sessaoRenovada.size > 500) sessaoRenovada.delete(sessaoRenovada.keys().next().value);
  try {
    await Promise.race([
      sock.assertSessions([jid], true),
      new Promise((_, no) => setTimeout(() => no(new Error('tempo esgotado')), 8000)),
    ]);
    reg.ok = true;
  } catch (e) {
    console.error(`Não consegui renovar a sessão do privado (${String(jid).split('@')[1]}):`, e.message);
  }
  return reg.ok;
}

// onde mandar o privado, em ordem: primeiro o id interno (@lid), que é como o WhatsApp atual conversa com a pessoa
// (o número de telefone costuma dar "bad-request" na troca de chaves e a pessoa vê "Aguardando mensagem"); depois o número.
async function jidsPrivado(sock, chatId, id) {
  const formas = (await participanteDe(sock, chatId, id)).map((f) => String(f).replace(/:\d+@/, '@'));
  const lid = formas.filter((f) => f.endsWith('@lid'));
  const tel = formas.filter((f) => f.endsWith('@s.whatsapp.net'));
  const lista = [...new Set([...lid, ...tel])];
  return lista.length ? lista : [String(id).replace(/:\d+@/, '@')];
}

// ---------- grupos autorizados ----------
async function ehDonoDe(sock, chatId, id) {
  return grupos.ehDono(await participanteDe(sock, chatId, id));
}

// ao ligar: lista os grupos do bot (no log) e, na primeira vez, autoriza todos os que já existem
async function conferirGrupos(sock) {
  if (!grupos.temDono) {
    console.log('[grupos] regra desligada: nenhum número de dono configurado (DONOS ou PROTEGIDOS)');
    return;
  }
  try {
    const lista = Object.values(await sock.groupFetchAllParticipating())
      .map((g) => ({ id: g.id, nome: g.subject || '', membros: (g.participants || []).length }));
    const primeira = grupos.iniciar(lista);
    const r = grupos.resumo(lista);
    console.log(`[grupos] o bot está em ${r.total} grupo(s): ${r.autorizados} autorizado(s), ${r.sem} sem autorização${primeira ? ' (1ª conferência: todos os grupos que já existiam foram autorizados)' : ''}`);
    for (const g of lista) console.log(`[grupos] ${grupos.dados.autorizados[g.id] ? 'autorizado' : 'SEM AUTORIZAÇÃO'} · ${g.nome || g.id} · ${g.membros} membros`);
  } catch (e) {
    console.error('[grupos] não consegui listar os grupos:', e.message);
  }
}

// o dono manda /autorizar (libera o grupo) ou /desautorizar (o bot sai do grupo)
async function comandoGrupo(sock, chatId, cmd) {
  if (cmd === 'autorizar') {
    let nome = '';
    try { nome = (await sock.groupMetadata(chatId)).subject || ''; } catch (e) { /* sem o nome, tudo bem */ }
    const novo = grupos.autorizar(chatId, { nome, por: 'dono' });
    console.log(`[grupos] autorizado pelo dono: ${nome || chatId}`);
    lembrarEnviado(await sock.sendMessage(chatId, { text: novo ? '✅ Grupo autorizado! Agora o bot funciona aqui.' : '✅ Este grupo já estava autorizado.' }));
    return;
  }
  grupos.remover(chatId);
  console.log(`[grupos] autorização removida pelo dono: ${chatId}`);
  lembrarEnviado(await sock.sendMessage(chatId, { text: '👋 O dono tirou a autorização deste grupo. Estou saindo.' }));
  await dormir(1500);
  try { await sock.groupLeave(chatId); } catch (e) { console.error('[grupos] não consegui sair do grupo:', e.message); }
}

// o bot apareceu num grupo novo: quem adicionou? dono → autoriza · outra pessoa → o bot avisa e sai · não dá pra saber → fica quieto
const entradasDecididas = new Set();
const entradasAvisadas = new Set();
async function entradaNoGrupo(sock, chatId, autor) {
  if (!grupos.restrito || grupos.autorizado(chatId) || entradasDecididas.has(chatId)) return;
  try {
    const eu = new Set([sock.user?.id, sock.user?.lid].filter(Boolean).map((x) => String(x).split('@')[0].split(':')[0]));
    const limpo = autor ? String(autor).split('@')[0].split(':')[0] : '';
    const formas = autor ? await participanteDe(sock, chatId, autor) : [];
    const acao = grupos.decidirEntrada({
      autorDono: !!autor && grupos.ehDono([autor, ...formas]),
      autorEhBot: !!limpo && eu.has(limpo),
      autorConhecido: !!autor,
    });
    if (acao === 'autorizar') {
      entradasDecididas.add(chatId);
      let nome = '';
      try { nome = (await sock.groupMetadata(chatId)).subject || ''; } catch (e) { /* ok */ }
      grupos.autorizar(chatId, { nome, por: 'dono (adicionou o bot)' });
      console.log(`[grupos] adicionado pelo dono, autorizado: ${nome || chatId}`);
    } else if (acao === 'sair') {
      entradasDecididas.add(chatId);
      console.log(`[grupos] adicionado por quem não é o dono, saindo: ${chatId}`);
      lembrarEnviado(await sock.sendMessage(chatId, { text: '🚫 Este bot só funciona em grupos autorizados pelo dono. Estou saindo do grupo.' }));
      await dormir(1500);
      await sock.groupLeave(chatId);
    } else if (acao === 'ignorar' && !entradasAvisadas.has(chatId)) {
      entradasAvisadas.add(chatId);
      console.log(`[grupos] entrei num grupo sem saber quem adicionou; fico quieto até o dono mandar /autorizar: ${chatId}`);
    }
  } catch (e) {
    console.error('[grupos] erro ao tratar a entrada num grupo:', e.message);
  }
}

// /ban (comando de admin): tira a pessoa do grupo. O bot precisa ser admin e não consegue tirar o dono (criador) do grupo.
async function banirDoGrupo(sock, chatId, d) {
  const limpo = (x) => String(x || '').split('@')[0].split(':')[0];
  const eu = new Set([sock.user?.id, sock.user?.lid].filter(Boolean).map(limpo));
  let meta = null;
  try { meta = await sock.groupMetadata(chatId); } catch (e) { /* sem a lista, cai nas falhas */ }
  const banidos = []; const falhas = []; const ausentes = [];
  for (const a of d.alvos) {
    const nums = new Set([a.id, ...(a.formas || [])].map(limpo));
    const p = meta && meta.participants.find((x) => [x.id, x.lid, x.jid, x.phoneNumber].filter(Boolean).some((f) => nums.has(limpo(f))));
    if (!p) { ausentes.push(a.id); continue; }
    if (eu.has(limpo(p.id))) { falhas.push(a.id); continue; }
    try {
      const r = await sock.groupParticipantsUpdate(chatId, [p.id], 'remove');
      const st = String(r && r[0] && r[0].status || '');
      (!st || st === '200' ? banidos : falhas).push(a.id);
    } catch (e) {
      console.error('Não consegui banir:', e.message);
      falhas.push(a.id);
    }
  }
  const tag = (id) => '@' + limpo(id);
  const partes = [];
  if (banidos.length) {
    partes.push(`🚫 ${banidos.map(tag).join(' ')} ${banidos.length > 1 ? 'foram banidos' : 'foi banido'} do grupo por ${tag(d.por)}.` + (d.motivo ? `\n📝 Motivo: ${d.motivo}` : ''));
  }
  if (falhas.length) partes.push(`⚠️ Não consegui banir ${falhas.map(tag).join(' ')}. O bot precisa ser admin do grupo, e ninguém tira o criador do grupo.`);
  if (ausentes.length) partes.push(`${ausentes.map(tag).join(' ')} não ${ausentes.length > 1 ? 'estão' : 'está'} no grupo.`);
  lembrarEnviado(await sock.sendMessage(chatId, { text: partes.join('\n\n'), mentions: [...banidos, ...falhas, ...ausentes, d.por] }));
}

// /fechar @fulano (dono): fecha o grupo e tira o admin de todos menos dos marcados; a lista fica salva pra /abrir devolver
// rebaixa/promove todos de uma vez (uma chamada só = rápido). Se o WhatsApp recusar, tenta de novo em lotes de 10. Devolve quem falhou.
async function mudarAdmins(sock, chatId, ids, acao) {
  const falhou = (res) => (res || []).filter((r) => String(r.status) !== '200').map((r) => r.jid);
  try {
    return falhou(await sock.groupParticipantsUpdate(chatId, ids, acao));
  } catch (e) {
    console.error(`[trancar] ${acao} de uma vez falhou (${e.message}); tentando em lotes`);
  }
  const erros = [];
  for (let i = 0; i < ids.length; i += 10) {
    if (i) await dormir(800);
    const lote = ids.slice(i, i + 10);
    try { erros.push(...falhou(await sock.groupParticipantsUpdate(chatId, lote, acao))); }
    catch (e) { console.error(`[trancar] lote de ${acao} falhou:`, e.message); erros.push(...lote); }
  }
  return erros;
}
const numId = (x) => String(x).split('@')[0].split(':')[0];
// número de telefone -> LID (guardado em store.data.lidDe pra não perguntar toda vez)
async function lidsDoNumero(sock, n) {
  const mapa = (store.data.lidDe = store.data.lidDe || {});
  if (/^\d{14,}$/.test(n) && !/^55/.test(n)) return [n]; // já é um LID
  if (mapa[n]) return [mapa[n]];
  try {
    const r = await sock.onWhatsApp(`${n}@s.whatsapp.net`);
    const lid = r && r[0] && r[0].lid ? numId(r[0].lid) : null;
    if (lid) { mapa[n] = lid; store.salvarAgora(); return [lid]; }
  } catch (e) { console.error('[trancar] não achei o LID de um número protegido:', e.message); }
  try { // outro caminho: o mapa de LIDs do próprio Baileys
    const lm = sock.signalRepository && sock.signalRepository.lidMapping;
    const lid = lm && lm.getLIDForPN ? await lm.getLIDForPN(`${n}@s.whatsapp.net`) : null;
    if (lid) { mapa[n] = numId(lid); store.salvarAgora(); return [numId(lid)]; }
  } catch (e) { /* segue */ }
  return [];
}
// no log: cada número protegido do /fechar grupo eu foi reconhecido (LID) e é admin em quais grupos?
async function conferirProtegidos(sock) {
  const fixos = [...(process.env.FECHAR_MANTER || '').split(/[,\s]+/), ...(store.data.manterAdm || [])].map((n) => String(n).replace(/\D/g, '')).filter(Boolean);
  if (!fixos.length) return;
  const grupos = Object.values(await sock.groupFetchAllParticipating());
  for (const n of fixos) {
    const lids = await lidsDoNumero(sock, n);
    const formas = new Set([n, ...lids]);
    const em = grupos.filter((g) => g.participants.some((p) => [p.id, p.lid, p.jid, p.phoneNumber].filter(Boolean).some((f) => formas.has(numId(f)))));
    const adm = em.filter((g) => g.participants.some((p) => p.admin && [p.id, p.lid, p.jid, p.phoneNumber].filter(Boolean).some((f) => formas.has(numId(f)))));
    console.log(`[protegidos] final ${n.slice(-4)}: LID ${lids.length ? 'ok' : 'NÃO ACHADO'} · está em ${em.length} grupo(s), admin em ${adm.length}: ${adm.map((g) => g.subject).join(' | ')}`);
  }
}
// bloqueados do /fechar e /abrir: números do servidor (FECHAR_BLOQUEADOS) + os marcados pelo dono (/bloquearfechar)
async function bloqueadoFechar(sock, formas) {
  const nums = [...(process.env.FECHAR_BLOQUEADOS || '').split(/[,\s]+/), ...(store.data.bloqueadosFechar || [])].map((n) => String(n).replace(/\D/g, '')).filter(Boolean);
  if (!nums.length) return false;
  const meus = new Set((formas || []).map(numId));
  for (const n of nums) {
    if (meus.has(n)) return true;
    for (const l of await lidsDoNumero(sock, n)) if (meus.has(numId(l))) return true;
  }
  return false;
}
async function trancarGrupo(sock, chatId, manterIds) {
  try {
    const meta = await sock.groupMetadata(chatId);
    const eu = new Set([sock.user?.id, sock.user?.lid].filter(Boolean).map(numId));
    const manter = new Set();
    // sempre ficam admin: FECHAR_MANTER (servidor) e quem o dono marcou com /manteradm (ex.: os donos do outro bot, que tira o admin do nosso bot se mexerem neles)
    const fixos = [...(process.env.FECHAR_MANTER || '').split(/[,\s]+/), ...(store.data.manterAdm || [])].map((n) => String(n).replace(/\D/g, '')).filter(Boolean);
    for (const id of [...manterIds, ...fixos]) for (const f of await participanteDe(sock, chatId, id)) manter.add(numId(f));
    // nos grupos com LID o WhatsApp não mostra o número de telefone dos participantes: descobre o LID de cada número fixo
    for (const n of fixos) for (const l of await lidsDoNumero(sock, n)) manter.add(numId(l));
    const achados = fixos.filter((n) => meta.participants.some((p) => [p.id, p.lid, p.jid, p.phoneNumber].filter(Boolean)
      .some((f) => numId(f) === n || (store.data.lidDe || {})[n] === numId(f))));
    console.log(`[trancar] ${chatId}: protegidos achados no grupo: ${achados.length}/${fixos.length}`);
    const ehManter = (p) => [p.id, p.lid, p.jid, p.phoneNumber].filter(Boolean).some((f) => manter.has(numId(f)));
    if (!meta.participants.some((p) => p.admin && ehManter(p))) { // sem nenhum admin marcado, ninguém conseguiria abrir depois
      lembrarEnviado(await sock.sendMessage(chatId, { text: '⚠️ Marque um *admin* do grupo (o que vai continuar falando). Não fechei nada.' }));
      return;
    }
    const outrosBots = new Set((store.data.ignorados || []).map(String)); // bots marcados com /ignorarbot: continuam admin (precisam abrir o grupo depois)
    const alvos = meta.participants.filter((p) => p.admin === 'admin' && !eu.has(numId(p.id))
      && ![p.id, p.lid, p.jid, p.phoneNumber].filter(Boolean).some((f) => manter.has(numId(f)) || outrosBots.has(numId(f)))).map((p) => p.id);
    if (!meta.announce) await sock.groupSettingUpdate(chatId, 'announcement');
    if (!alvos.length) return;
    store.data.trancados = store.data.trancados || {};
    store.data.trancados[chatId] = [...new Set([...(store.data.trancados[chatId] || []), ...alvos])]; // salva antes, pra não perder se cair
    store.salvarAgora();
    const falhou = await mudarAdmins(sock, chatId, alvos, 'demote');
    if (falhou.length) {
      store.data.trancados[chatId] = store.data.trancados[chatId].filter((id) => !falhou.some((f) => numId(f) === numId(id)));
      store.salvarAgora();
    }
    console.log(`[trancar] ${chatId}: ${alvos.length - falhou.length} admin(s) rebaixado(s), ${falhou.length} falha(s)`);
  } catch (e) {
    console.error('Não consegui trancar o grupo:', e.message);
    lembrarEnviado(await sock.sendMessage(chatId, { text: '⚠️ Não consegui fechar tirando os admins. O bot precisa ser admin do grupo.' }));
  }
}

// depois que o admin volta, manda /addadmin @fulano de cada um no grupo, pra virarem ADM do outro bot de novo (o outro bot não faz sozinho)
const CMD_ADDADMIN = process.env.CMD_ADDADMIN || '/addadmin';
// Sem flood: vai em lotes de LOTE_ADDADMIN, com uma pausa entre os lotes, espalhando tudo em ~30 min.
// A fila fica salva (store.data.filaAddAdmin), então continua de onde parou se o bot reiniciar.
const LOTE_ADDADMIN = 4;
const JANELA_ADDADMIN = 30 * 60_000; // meia hora pra devolver todo mundo
const processandoAddAdmin = new Set();
async function addAdminOutroBot(sock, chatId, ids) {
  if (!ids.length || CMD_ADDADMIN === 'nao') return;
  const filas = (store.data.filaAddAdmin = store.data.filaAddAdmin || {});
  const f = filas[chatId] || { ids: [], pausa: 0 };
  for (const id of ids) if (!f.ids.some((x) => numId(x) === numId(id))) f.ids.push(id);
  const lotes = Math.ceil(f.ids.length / LOTE_ADDADMIN);
  // pausa entre lotes: divide a meia hora pelos lotes (entre 1 e 8 min)
  f.pausa = lotes > 1 ? Math.min(8 * 60_000, Math.max(60_000, Math.floor(JANELA_ADDADMIN / (lotes - 1)))) : 0;
  filas[chatId] = f;
  store.salvarAgora();
  await dormir(3000); // dá tempo do outro bot ver que eles voltaram a ser admin do grupo
  rodarFilaAddAdmin(chatId);
}
async function rodarFilaAddAdmin(chatId) {
  if (processandoAddAdmin.has(chatId)) return;
  processandoAddAdmin.add(chatId);
  try {
    for (;;) {
      const f = (store.data.filaAddAdmin || {})[chatId];
      if (!f || !f.ids.length) { if (store.data.filaAddAdmin) delete store.data.filaAddAdmin[chatId]; store.salvarAgora(); break; }
      const sock = estado.conectado ? sockAtual : null;
      if (!sock) break; // sem conexão: retoma quando reconectar
      const lote = f.ids.slice(0, LOTE_ADDADMIN);
      for (const id of lote) {
        const formas = await participanteDe(sock, chatId, id);
        const jid = formas.find((x) => String(x).endsWith('@s.whatsapp.net')) || formas[0] || id;
        lembrarEnviado(await sock.sendMessage(chatId, { text: `${CMD_ADDADMIN} @${numId(jid)}`, mentions: [jid] }));
        f.ids = f.ids.filter((x) => x !== id);
        store.salvarAgora();
        await dormir(4000);
      }
      console.log(`[trancar] ${chatId}: ${lote.length} ${CMD_ADDADMIN} enviado(s), faltam ${f.ids.length}`);
      if (f.ids.length) await dormir(f.pausa || 60_000);
    }
  } catch (e) {
    console.error('[trancar] fila do /addadmin:', e.message);
  } finally {
    processandoAddAdmin.delete(chatId);
  }
}

// devolve o admin de quem foi rebaixado pelo /fechar @fulano (chamado pelo /abrir)
const devolvendo = new Set();
async function devolverAdmins(sock, chatId) {
  const lista = (store.data.trancados || {})[chatId];
  if (!lista || !lista.length || devolvendo.has(chatId)) return;
  devolvendo.add(chatId);
  try {
    const faltou = await mudarAdmins(sock, chatId, lista, 'promote');
    const voltaram = lista.filter((id) => !faltou.some((f) => numId(f) === numId(id)));
    addAdminOutroBot(sock, chatId, voltaram).catch((e) => console.error('[trancar] /addadmin falhou:', e.message));
    if (faltou.length) { // o que não voltou continua na lista, pra um novo /abrir tentar de novo
      store.data.trancados[chatId] = lista.filter((id) => faltou.some((f) => numId(f) === numId(id)));
      store.salvarAgora();
      throw new Error(`${faltou.length} não voltaram`);
    }
    delete store.data.trancados[chatId];
    store.salvarAgora();
    console.log(`[trancar] ${chatId}: ${lista.length} admin(s) devolvido(s)`);
  } catch (e) {
    console.error('Não consegui devolver os admins:', e.message);
    lembrarEnviado(await sock.sendMessage(chatId, { text: '⚠️ Não consegui devolver o admin de todo mundo agora. Tente /abrir de novo.' }));
  } finally {
    devolvendo.delete(chatId);
  }
}

// /fechar e /abrir (comandos de admin): muda a configuração do grupo e avisa o resultado
async function mudarGrupoManual(sock, chatId, acao, silencioso = false) {
  const fechar = acao === 'fechar';
  if (!fechar) await devolverAdmins(sock, chatId);
  try {
    const meta = await sock.groupMetadata(chatId);
    if (!!meta.announce === fechar) {
      if (silencioso) return; // já estava como queria: não precisa avisar
      lembrarEnviado(await sock.sendMessage(chatId, { text: fechar ? '🔒 O grupo já está fechado.' : '🔓 O grupo já está aberto.' }));
      return;
    }
    await sock.groupSettingUpdate(chatId, fechar ? 'announcement' : 'not_announcement');
    if (silencioso) return; // o próprio aviso que vem junto já conta
    lembrarEnviado(await sock.sendMessage(chatId, { text: fechar
      ? '🔒 *Grupo fechado!* Só os admins podem mandar mensagem. Pra liberar: /abrir'
      : '🔓 *Grupo aberto!* Todo mundo pode mandar mensagem de novo.' }));
  } catch (e) {
    console.error(`Não consegui ${fechar ? 'fechar' : 'abrir'} o grupo:`, e.message);
    lembrarEnviado(await sock.sendMessage(chatId, { text: `⚠️ Não consegui ${fechar ? 'fechar' : 'abrir'} o grupo. O bot precisa ser admin do grupo.` }));
  }
}

let filaEnvio = Promise.resolve();
function enviarRespostas(sock, respostas) {
  const vez = filaEnvio.then(() => enviarLote(sock, respostas));
  filaEnvio = vez.catch(() => {});
  return vez;
}

async function enviarLote(sock, respostas) {
  const estadoGrupo = { fechadoPorMim: false };
  const chatId = respostas[0]?.chatId;
  try {
    for (const r of respostas) {
      if (r.espera) await dormir(r.espera); // pausa entre mensagens seguidas
      if (r.grupo) { await mudarGrupo(sock, r.chatId, r.grupo, estadoGrupo); continue; }
      if (r.castigo) { await aplicarCastigo(sock, r.chatId, r.castigo); continue; }
      if (r.trancar) { await trancarGrupo(sock, r.chatId, r.trancar.manter); continue; }
      if (r.grupoManual) { await mudarGrupoManual(sock, r.chatId, r.grupoManual, !!r.silencioso); continue; }
      if (r.banir) { await banirDoGrupo(sock, r.chatId, r.banir); continue; }
      if (r.apagar) { // apaga a mensagem do admin (precisa ser admin do grupo)
        try { await sock.sendMessage(r.chatId, { delete: r.apagar }); }
        catch (e) { console.error('Não consegui apagar a mensagem:', e.message); }
        continue;
      }
      if (r.enquete) { // enquete nativa do WhatsApp (uma opção por pessoa)
        lembrarEnviado(await sock.sendMessage(r.chatId, { poll: { name: r.enquete.nome, values: r.enquete.opcoes, selectableCount: 1 } }));
        continue;
      }
      if (r.privadoPara) {
        // mensagem no privado de um jogador; se não conseguir, avisa no grupo
        try {
          const candidatos = r.destino ? [r.destino] : await jidsPrivado(sock, r.chatId, r.privadoPara);
          let enviado = false;
          let ultimoErro = null;
          for (let k = 0; k < candidatos.length && !enviado; k++) {
            const alvo = candidatos[k];
            const sessaoOk = await sessaoNova(sock, alvo);
            if (!sessaoOk && k < candidatos.length - 1) continue; // esse endereço foi recusado: tenta o próximo
            try {
              lembrarEnviado(await sock.sendMessage(alvo, { text: r.text }));
              enviado = true;
              console.log(`[jogos] privado enviado (${r.destino ? 'no chat do jogador' : String(alvo).split('@')[1]}${sessaoOk ? '' : ', sessão não renovada'})`);
            } catch (e) { ultimoErro = e; }
          }
          for (const alvo of candidatos) { // nenhum endereço aceitou renovar a sessão: tenta mandar mesmo assim, na ordem
            if (enviado) break;
            try {
              lembrarEnviado(await sock.sendMessage(alvo, { text: r.text }));
              enviado = true;
              console.log(`[jogos] privado enviado (${String(alvo).split('@')[1]}, sem renovar sessão)`);
            } catch (e) { ultimoErro = e; }
          }
          if (!enviado) throw ultimoErro || new Error('sem endereço pra mandar');
          await new Promise((ok) => setTimeout(ok, 700)); // sem rajada de privados
        } catch (e) {
          console.error('Não consegui mandar no privado:', e.message);
          if (r.falhaDM) lembrarEnviado(await sock.sendMessage(r.chatId, { text: r.falhaDM, mentions: [r.privadoPara] }));
        }
        continue;
      }
      if (r.admins) {
        const adm = await listarAdmins(sock, r.chatId);
        if (adm.length) {
          r.text += `\n\n👮 ${adm.map((x) => '@' + x.split('@')[0].split(':')[0]).join(' ')}`;
          r.mentions = [...(r.mentions || []), ...adm];
        }
      }
      if (r.todos) {
        // marca todo mundo do grupo sem poluir o texto (todos recebem a notificação)
        try {
          const meta = await sock.groupMetadata(r.chatId);
          const meu = sock.user?.id ? jidNormalizedUser(sock.user.id).split('@')[0] : '';
          const ids = meta.participants.map((p) => p.id).filter((id) => id.split('@')[0].split(':')[0] !== meu);
          r.mentions = [...new Set([...(r.mentions || []), ...ids])];
        } catch (e) { /* sem a lista, segue só com as marcações que já tem */ }
      }
      let res;
      if (r.imagem) {
        res = await sock.sendMessage(r.chatId, { image: r.imagem.buffer, caption: r.text, mentions: r.mentions, mimetype: r.imagem.mimetype });
        await new Promise((ok) => setTimeout(ok, 1000));
      } else if (r.video) {
        const buffer = fs.readFileSync(r.video.arquivo);
        res = await sock.sendMessage(r.chatId, { video: buffer, caption: r.text, mentions: r.mentions, mimetype: 'video/mp4' });
        await new Promise((ok) => setTimeout(ok, 1500)); // um de cada vez, sem atropelar
      } else {
        res = await sock.sendMessage(r.chatId, { text: r.text, mentions: r.mentions });
      }
      lembrarEnviado(res);
      if (r.onSent) { r.onSent(res?.key?.id); store.salvar(); }
    }
  } finally {
    // se deu erro no meio do caminho, não deixa o grupo fechado
    if (estadoGrupo.fechadoPorMim && chatId) await mudarGrupo(sock, chatId, 'abrir', estadoGrupo);
  }
}

// quem está em qualquer grupo do bot (menos o dono) não conversa com o atendente de vendas
const membrosDeGrupos = criarMembros({
  listarGrupos: async () => (sockAtual ? Object.values(await sockAtual.groupFetchAllParticipating()) : []),
  ehDono: (formas) => grupos.ehDono(formas),
});

// atendente de vendas do Estúdio Digital (só conversas privadas; desligado se VENDAS_ATIVO != sim)
const vendas = criarVendas({
  dataDir: DATA_DIR,
  lembrarEnviado,
  gerarId: () => (baileys.generateMessageIDV2 || baileys.generateMessageID)(sockAtual?.user?.id),
  baixar: (m, sock) => downloadMediaMessage(m, 'buffer', {}, { logger, reuploadRequest: sock.updateMediaMessage }),
  obterSock: () => (estado.conectado ? sockAtual : null),
  // quem está jogando, ou já jogou Cidade Dorme / Adivinha o Lugar alguma vez, nunca recebe nada do atendente
  // (com a Sophia é diferente: ela conversa com todo mundo, inclusive quem é do grupo; só fica fora enquanto a pessoa joga)
  bloqueado: async (jid) => {
    if (vendas && vendas.sophia) {
      if (!sockAtual) return false;
      for (const c of bot.jogos.chatsComPrivado()) if (bot.jogos.estaJogando(c, await participanteDe(sockAtual, c, jid))) return true;
      return false;
    }
    if (bot.jogos.jaJogou([jid])) return true;
    if (!sockAtual) return false;
    if (await membrosDeGrupos.estaEmGrupo([jid])) return true;
    for (const c of bot.jogos.gruposQueJogaram()) {
      const formas = await participanteDe(sockAtual, c, jid);
      if (bot.jogos.jaJogou(formas)) { bot.jogos.registrarJaJogou(c, formas); return true; }
    }
    const chats = bot.jogos.chatsComPrivado();
    for (const c of chats) if (bot.jogos.estaJogando(c, await participanteDe(sockAtual, c, jid))) return true;
    return false;
  },
});
vendas.iniciarLembretes();

const boasVindas = criarBoasVindas({ lembrarEnviado, ligado: () => process.env.BOAS_VINDAS !== 'nao' && bot.funcaoAtiva('bemvindo') });
// prazos dos jogos (quiz, cidade dorme, lugares): passado o tempo, o jogo avança sozinho
bot.jogos.agendar = (ms, fn) => {
  setTimeout(async () => {
    try {
      const rs = fn();
      if (rs && rs.length && estado.conectado && sockAtual) await enviarRespostas(sockAtual, rs);
    } catch (e) {
      console.error('[jogos] erro no prazo:', e.message);
    }
  }, ms);
};
// ao começar uma partida: salva todas as formas (número e LID) de cada jogador, mesmo que depois ele saia do grupo
bot.jogos.aoJogar = (chatId, ids) => {
  if (!sockAtual) return;
  (async () => {
    for (const id of ids) bot.jogos.registrarJaJogou(chatId, await participanteDe(sockAtual, chatId, id));
  })().catch((e) => console.error('[jogos] registro de jogadores:', e.message));
};
let jogosRearmados = false;
const vigia = criarVigia({ bot, store, lembrarEnviado });
const { aplicarCastigo, varrerCastigos, varrerTodos, vigiarDarAdmin } = vigia;
const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));

// ---------- mute ----------
// "não mutado" fica guardado por 5 min (e é descartado se alguém for mutado/liberado nesse meio tempo)
const cacheMute = new Map();
async function estaMutado(sock, chatId, senderId) {
  if (!bot.mute.temMutados(chatId)) return false;
  if (bot.mute.daPessoa(chatId, [senderId])) return true;
  const k = `${chatId}|${senderId}`;
  const c = cacheMute.get(k);
  if (c && c.versao === bot.mute.versao && Date.now() - c.em < 5 * 60_000) return false;
  // pode ser a mesma pessoa com outro id (número x LID): confere todas as formas dela no grupo
  const formas = await participanteDe(sock, chatId, senderId);
  const reg = bot.mute.daPessoa(chatId, formas);
  if (reg) { bot.mute.aprender(chatId, reg, formas); return true; }
  if (cacheMute.size > 2000) cacheMute.clear();
  cacheMute.set(k, { em: Date.now(), versao: bot.mute.versao });
  return false;
}

const avisoMuteEm = new Map();
async function apagarDeMutado(sock, chatId, m) {
  try {
    await sock.sendMessage(chatId, { delete: m.key });
  } catch (e) {
    console.error('[mute] não consegui apagar:', e.message);
    // avisa no grupo (no máximo a cada 10 min) — normalmente é porque o bot não é admin
    if (Date.now() - (avisoMuteEm.get(chatId) || 0) > 10 * 60_000) {
      avisoMuteEm.set(chatId, Date.now());
      lembrarEnviado(await sock.sendMessage(chatId, { text: '⚠️ Não consegui apagar a mensagem de quem está mutado. Pra isso eu preciso ser *admin* do grupo.' }));
    }
  }
}

// ---------- espelho: copia o que OUTRO bot responde a um comando (só números de jogo: ranking, perfil...) ----------
// O dono manda "/espelhar <comando do outro bot>" no grupo; o bot digita o comando e guarda tudo o que os outros mandarem em seguida.
// "/descobrir" tenta poucos comandos de menu/ajuda (espaçados) até algum bot responder, pra descobrir os comandos dele.
const espelhos = new Map(); // chatId -> { comando, inicio, ultima, itens }
const limpo = (x) => String(x || '').split('@')[0].split(':')[0];
async function espelhoColher(sock, chatId, senderId, m, text, temImagem) {
  const e = espelhos.get(chatId);
  if (!e || m.key.fromMe) return;
  const item = { de: String(senderId), nome: m.pushName || '', texto: String(text || '').slice(0, 4000), imagem: !!temImagem, menc: extrair(m.message).mentions || [] };
  try {
    const ign = new Set((store.data.ignorados || []).map(String));
    item.bot = [senderId, ...(await participanteDe(sock, chatId, senderId))].some((f) => ign.has(limpo(f)));
  } catch (err) { item.bot = false; }
  if (temImagem && e.itens.length < 40) {
    try {
      const buffer = await downloadMediaMessage(m, 'buffer', {}, { logger, reuploadRequest: sock.updateMediaMessage });
      const dir = path.join(DATA_DIR, 'espelho');
      fs.mkdirSync(dir, { recursive: true });
      item.arquivo = path.join(dir, `${Date.now()}-${e.itens.length}.jpg`);
      fs.writeFileSync(item.arquivo, buffer);
    } catch (err) { item.erro = err.message; }
  }
  if (e.itens.length < 40) e.itens.push(item);
  e.ultima = Date.now();
}
// digita o comando e espera a resposta (até maxMs; fecha 12s depois da última mensagem; com parar, fecha 7s depois da 1ª resposta de bot)
async function espelhoTentar(sock, chatId, comando, maxMs = 45_000, parar = false) {
  const e = { comando, inicio: Date.now(), ultima: 0, itens: [] };
  espelhos.set(chatId, e);
  try {
    lembrarEnviado(await sock.sendMessage(chatId, { text: comando }));
    while (Date.now() - e.inicio < maxMs) {
      if (e.itens.length && Date.now() - e.ultima > (parar ? 7_000 : 12_000)) break;
      await dormir(1000);
    }
  } finally {
    espelhos.delete(chatId);
  }
  const reg = { em: new Date().toISOString(), chatId, comando, itens: e.itens };
  store.data.espelho = [...(store.data.espelho || []), reg].slice(-40);
  store.salvarAgora();
  console.log(`[espelho] ${comando} → ${e.itens.length} mensagem(ns)`);
  e.itens.forEach((it, i) => console.log(`[espelho] #${i + 1} de=${it.de} nome=${it.nome} bot=${it.bot} imagem=${it.imagem}${it.arquivo ? ' arquivo=' + it.arquivo : ''} menc=${JSON.stringify(it.menc)}\n[espelho] txt#${i + 1}: ${it.texto.replace(/\n/g, ' ⏎ ')}`));
  return e.itens;
}
async function espelhoRodar(sock, chatId, comando, chaveMsg, descobrir = false) {
  if (espelhos.has(chatId)) return;
  let itens = [];
  if (descobrir) {
    // comandos do outro bot (vistos no grupo): /ranking, /perfil, /carreira
    for (const c of ['/ranking', '/carreira', '/perfil']) {
      itens = await espelhoTentar(sock, chatId, c, 25_000, true);
      if (!itens.some((it) => it.bot)) break;
      await dormir(8_000);
    }
  } else {
    itens = await espelhoTentar(sock, chatId, comando);
  }
  try { await sock.sendMessage(chatId, { react: { text: itens.length ? '✅' : '❌', key: chaveMsg } }); } catch (err) { /* sem reação, tudo bem */ }
}

async function processar(sock, m) {
  if (!m.message) {
    // foto/vídeo em visualização única mandado pelo celular do dono chega ao bot sem conteúdo, só com o aviso
    if (vendas.ativo && m.key?.fromMe && m.key.isViewOnce && vendas.ehPrivado(m.key.remoteJid)) {
      vendas.receber(sock, m).catch((e) => console.error('[vendas] erro:', e.message));
    }
    return;
  }
  if (m.key.fromMe && enviados.has(m.key.id)) return;
  const chatId = m.key.remoteJid;
  // conversa privada de quem está jogando (Cidade Dorme / Adivinha o Lugar): comandos do jogo vão pro jogo
  // e o resto NÃO vai pro atendente de vendas (pra quem joga, o atendente não existe até o jogo acabar)
  if (!m.key.fromMe && chatId && !chatId.endsWith('@g.us') && !chatId.endsWith('@broadcast')) {
    try {
      const chats = bot.jogos.chatsComPrivado();
      if (chats.length) {
        const texto = (extrair(m.message).text || '').trim();
        const tentativas = [];
        for (const c of chats) tentativas.push({ chatId: c, formas: await participanteDe(sock, c, chatId) });
        // no Jogo do Técnico dá pra responder só com o número da opção (1, 2 ou 3; ou vários, ex.: 3 7 9)
        const soNumero = /^\d{1,2}(?:[\s,.;]+\d{1,2})*$/.test(texto);
        if (texto.startsWith(PREFIX) || soNumero) {
          const rs = bot.privado({ tentativas, text: soNumero ? '/escolher ' + texto : '/' + texto.slice(PREFIX.length) }); // o jogo sempre lê com "/"
          console.log(`[jogos] comando no privado: ${texto.split(/\s/)[0]} → ${rs ? 'tratado (' + rs.length + ' resposta(s))' : 'ignorado (não está em jogo)'}`);
          if (rs) {
            // respostas ao próprio jogador vão para o mesmo chat em que ele escreveu
            const meus = new Set(tentativas.flatMap((t) => t.formas || []).map((f) => String(f).split('@')[0].split(':')[0]));
            for (const r of rs) if (r.privadoPara && meus.has(String(r.privadoPara).split('@')[0].split(':')[0])) r.destino = chatId;
            await enviarRespostas(sock, rs);
            return;
          }
        }
        // jogo do desenho: a imagem que o desenhista manda aqui vai pro grupo (sem dizer quem fez)
        const imgMsg = desembrulhar(m.message).imageMessage;
        if (imgMsg) {
          const jogoId = bot.jogos.aguardandoDesenho(tentativas);
          if (jogoId) {
            try {
              const buffer = await downloadMediaMessage(m, 'buffer', {}, { logger, reuploadRequest: sock.updateMediaMessage });
              const rs = bot.jogos.desenhoRecebido(jogoId, { buffer, mimetype: imgMsg.mimetype || 'image/jpeg' });
              for (const r of rs) if (r.privadoPara) r.destino = chatId;
              await enviarRespostas(sock, rs);
            } catch (e) {
              console.error('[desenho] erro ao receber a imagem:', e.message);
              lembrarEnviado(await sock.sendMessage(chatId, { text: '⚠️ Não consegui baixar a sua imagem. Tente mandar de novo (pode ser como foto, não como arquivo).' }));
            }
            return;
          }
        }
        if (tentativas.some((t) => bot.jogos.estaJogando(t.chatId, t.formas))) return; // jogando: atendente fica fora
      }
    } catch (e) {
      console.error('[jogos] erro no privado:', e.message);
    }
  }
  // conversa privada: só o atendente de vendas (se ligado com VENDAS_ATIVO=sim). Grupos não passam por aqui.
  if (vendas.ativo && vendas.ehPrivado(chatId)) {
    vendas.receber(sock, m).catch((e) => console.error('[vendas] erro:', e.message));
    return;
  }
  if (!chatId || !chatId.endsWith('@g.us')) return; // o bot do campeonato só funciona em grupos
  const meuId = sock.user?.id ? jidNormalizedUser(sock.user.id) : null;
  const senderId = m.key.participant || m.participant || (m.key.fromMe ? meuId : null);
  if (!senderId) return;

  // grupos autorizados: o dono manda /autorizar e /desautorizar; em grupo sem autorização o bot ignora tudo
  if (grupos.restrito) {
    const t = (extrair(m.message).text || '').trim().toLowerCase();
    const cmdGrupo = t.startsWith(PREFIX) ? t.slice(PREFIX.length).trim().split(/\s+/)[0] : '';
    if (cmdGrupo === 'autorizar' || cmdGrupo === 'desautorizar') {
      if (m.key.fromMe || await ehDonoDe(sock, chatId, senderId)) await comandoGrupo(sock, chatId, cmdGrupo);
      return;
    }
    if (!grupos.autorizado(chatId)) return;
  }

  // mutado: apaga a mensagem na hora e não deixa ela chegar em mais nada (comandos, contagem, votos...)
  if (!m.key.fromMe && bot.funcaoAtiva('mute')) { // mutar desligado pelo dono: ninguém é apagado
    try {
      if (await estaMutado(sock, chatId, senderId)) {
        const c = desembrulhar(m.message);
        if (!c.reactionMessage && !c.protocolMessage) {
          await apagarDeMutado(sock, chatId, m);
          return;
        }
      }
    } catch (e) {
      console.error('[mute] erro:', e.message);
    }
  }

  // reação (emoji) a uma mensagem: conta como voto na votação do Puskas
  const reacao = desembrulhar(m.message).reactionMessage;
  if (reacao) {
    const msgId = reacao.key?.id;
    console.log(`Reação recebida: "${reacao.text || '(removida)'}" na mensagem ${msgId}`);
    bot.reacao({ chatId, senderId, msgId, emoji: reacao.text || '' });
    return;
  }

  // conta as mensagens do dia (texto, imagem, áudio, figurinha...) pro /maisgay
  const corpo = desembrulhar(m.message);
  if (['conversation', 'extendedTextMessage', 'imageMessage', 'videoMessage', 'audioMessage', 'stickerMessage', 'documentMessage', 'contactMessage', 'locationMessage', 'pollCreationMessage'].some((k) => corpo[k])) {
    bot.contarMensagem(chatId, senderId);
  }

  const { text, temImagem, mentions, quoted } = extrair(m.message);
  if (!text && !temImagem) return;
  if (espelhos.has(chatId)) espelhoColher(sock, chatId, senderId, m, text, temImagem).catch(() => {});

  // castigo: se alguém mandar o comando do outro bot pra dar admin a quem está de castigo, a gente tira de volta
  vigiarDarAdmin(sock, { chatId, text, mentions, quoted });

  const comando = text.trim().startsWith(PREFIX);
  // o dono da conta (quando ele mesmo digita) sempre é admin do bot
  const isAdmin = m.key.fromMe ? true : comando ? await ehAdmin(sock, chatId, senderId) : false;
  // /puskas com vídeo (na legenda ou respondendo a um vídeo): baixa antes de passar pro bot
  let video = null;
  let videoErro = null;
  if (comando && text.trim().toLowerCase().startsWith(PREFIX + 'puskas')) {
    const r = await baixarVideoDoGol(sock, m, chatId);
    video = r.video || null;
    videoErro = r.erro || null;
  }
  // /mutar e /desmutar: descobre todas as formas de id (número, LID...) das pessoas marcadas
  let formas = null;
  const semAcento = text.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (comando && /^\S{1}((des)?mutar|ban|banir|adv|advertir|advertencias?|advs|removeradvertencia|tiraradvertencia)(\s|$)/i.test(semAcento)) {
    formas = {};
    for (const id of [...(mentions || []), quoted && quoted.senderId].filter(Boolean)) {
      formas[String(id).split('@')[0].split(':')[0]] = await participanteDe(sock, chatId, id);
    }
  }
  // /desativar, /ativar e /ligarjogo: só o dono — confere todas as formas de id de quem mandou (número, LID...)
  let formasAutor = null;
  if (comando && /^\S{1}((des)?ativar\S*|ligarjogo|desligarjogo|fechar|abrir|(tirar)?manteradms?|(des)?bloquearfechar|bloqueadosfechar|(des)?ligarbot|(des)?ativarbot|boton|botoff)(\s|$)/i.test(semAcento)) {
    formasAutor = await participanteDe(sock, chatId, senderId);
    // quem o dono bloqueou (FECHAR_BLOQUEADOS ou /bloquearfechar) não usa o /fechar nem o /abrir, mesmo sendo admin
    if (/^\S{1}(fechar|abrir)(\s|$)/i.test(semAcento) && !/^\S{1}fechar\s+times?\s*$/i.test(semAcento) && await bloqueadoFechar(sock, formasAutor)) {
      lembrarEnviado(await sock.sendMessage(chatId, { text: '🚫 Você não tem permissão pra usar esse comando.' }, { quoted: m }));
      return;
    }
  }
  // /completar: precisa da lista de membros do grupo (todas as formas de id de cada um)
  let membros = null;
  if (comando && /^\S{1}(completar|preencher|preencherboot)(\s|$)/i.test(semAcento)) {
    try {
      const meta = await sock.groupMetadata(chatId);
      const lim = (x) => String(x || '').split('@')[0].split(':')[0];
      const eu = new Set([sock.user?.id, sock.user?.lid].filter(Boolean).map(lim));
      membros = meta.participants
        .filter((p) => ![p.id, p.lid, p.jid, p.phoneNumber].filter(Boolean).some((f) => eu.has(lim(f))))
        .map((p) => ({ id: p.id, formas: [p.id, p.lid, p.jid, p.phoneNumber].filter(Boolean) }));
    } catch (e) { membros = []; }
  }
  // /espelhar <comando do outro bot>: só o dono do bot
  if (comando && /^\S{1}(espelhar|descobrir)(\s|$)/i.test(semAcento)) {
    const descobrir = /^\S{1}descobrir/i.test(semAcento);
    const alvoCmd = text.trim().replace(/^\S+\s*/, '').trim();
    const ids = [senderId, ...(await participanteDe(sock, chatId, senderId))];
    if (m.key.fromMe || bot.jogos.ehDono(ids)) {
      if (alvoCmd || descobrir) espelhoRodar(sock, chatId, alvoCmd, m.key, descobrir).catch((e) => console.error('[espelho] erro:', e.message));
    }
    return;
  }
  const respostas = bot.handle({
    chatId, senderId, senderName: m.pushName, text, isAdmin, membros,
    id: m.key.id, chave: m.key, temImagem, mentions, quoted, video, videoErro, formas, formasAutor,
  });
  await enviarRespostas(sock, respostas);
}

// ---------- conexão ----------
// O WhatsApp recusa (erro 405) versões antigas do WhatsApp Web. A biblioteca fixa uma versão que envelhece,
// então o bot procura a versão atual e, se der 405, tenta as outras opções, uma por tentativa.
const VERSAO_RESERVA = [2, 3000, 1047506285];
let versaoIdx = 0;
let versaoAtual = null;
let versaoBoa = null; // a última versão com que a conexão abriu de verdade
async function listarVersoes() {
  const lista = [];
  const add = (v) => { if (Array.isArray(v) && v.length === 3 && v.every(Number.isFinite) && !lista.some((x) => x.join('.') === v.join('.'))) lista.push(v); };
  add(versaoBoa);
  add((process.env.WA_VERSION || '').split(/[.,\s]+/).filter(Boolean).map(Number)); // opcional: força uma versão, ex.: 2.3000.1047506285
  try {
    const r = await fetchLatestWaWebVersion({ timeout: 10000, headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36' } });
    if (r && r.isLatest) add(r.version);
  } catch (e) { /* segue com as outras */ }
  try {
    const r = await fetchLatestBaileysVersion();
    add(r.version);
  } catch (e) { /* segue com as outras */ }
  add(VERSAO_RESERVA);
  return lista;
}

// Limpeza única das sessões de criptografia com as pessoas ("Bad MAC" em enxurrada: o bot e o aparelho da pessoa ficam
// com sessões diferentes e as mensagens não abrem). Apaga só os arquivos session-* (conversas 1 a 1); o login do bot, as
// chaves de grupo e os dados do bot ficam. As sessões são refeitas sozinhas na próxima mensagem de cada pessoa.
function limparSessoesUmaVez(authDir) {
  const marca = path.join(DATA_DIR, '.sessoes_limpas_1');
  try {
    if (fs.existsSync(marca) || !fs.existsSync(authDir)) return;
    let n = 0;
    for (const f of fs.readdirSync(authDir)) {
      if (/^session-/.test(f)) { fs.unlinkSync(path.join(authDir, f)); n++; }
    }
    fs.writeFileSync(marca, new Date().toISOString());
    console.log(`[sessoes] limpeza única: ${n} sessão(ões) antiga(s) apagada(s)`);
  } catch (e) {
    console.error('Não consegui limpar as sessões:', e.message);
  }
}

async function conectar() {
  const authDir = path.join(DATA_DIR, 'auth');
  limparSessoesUmaVez(authDir);
  const { state, saveCreds } = await useMultiFileAuthState(authDir);
  const versoes = await listarVersoes();
  const version = versoes[versaoIdx % versoes.length];
  versaoAtual = version;
  console.log(`Versão do WhatsApp Web usada: ${version.join('.')} (opção ${(versaoIdx % versoes.length) + 1} de ${versoes.length})`);

  // cache dos dados dos grupos: sem isso, TODA mensagem enviada num grupo pede os dados do grupo ao WhatsApp,
  // e o WhatsApp responde "rate-overlimit" (429) quando o bot manda várias mensagens seguidas
  const cacheGrupos = new Map(); // chatId -> { meta, em }
  const VALE_GRUPO = 5 * 60 * 1000;
  const sock = makeWASocket({
    version,
    cachedGroupMetadata: async (jid) => {
      const c = cacheGrupos.get(jid);
      return c && Date.now() - c.em < VALE_GRUPO ? c.meta : undefined;
    },
    auth: { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, logger) },
    msgRetryCounterCache,
    logger,
    browser: Browsers.macOS('Chrome'),
    printQRInTerminal: false,
    markOnlineOnConnect: false,
    syncFullHistory: false,
    getMessage: async (key) => conteudos.get(key.id),
  });
  // as consultas do próprio bot (groupMetadata) também usam o cache; mudou o grupo = esquece
  const metaOriginal = sock.groupMetadata.bind(sock);
  sock.groupMetadata = async (jid) => {
    const c = cacheGrupos.get(jid);
    if (c && Date.now() - c.em < VALE_GRUPO) return c.meta;
    const meta = await metaOriginal(jid);
    cacheGrupos.set(jid, { meta, em: Date.now() });
    return meta;
  };
  sock.ev.on('group-participants.update', (ev) => cacheGrupos.delete(ev.id));
  sock.ev.on('groups.update', (lista) => {
    for (const g of lista || []) {
      if (!g.id) continue;
      cacheGrupos.delete(g.id);
      // o grupo foi aberto (por qualquer um: /abrir, manualmente, outro bot): devolve o admin de quem o /fechar rebaixou
      if (g.announce === false && ((store.data.trancados || {})[g.id] || []).length) {
        devolverAdmins(sock, g.id).catch((e) => console.error('[trancar] erro ao devolver:', e.message));
      }
    }
  });
  // toda mensagem enviada (por qualquer parte do bot) fica guardada para eventual reenvio
  const enviarOriginal = sock.sendMessage.bind(sock);
  sock.sendMessage = async (...args) => {
    const res = await enviarOriginal(...args);
    guardarConteudo(res);
    return res;
  };
  sockAtual = sock;
  let codigoPedido = false;

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', async (u) => {
    const { connection, lastDisconnect, qr } = u;

    if (qr && !sock.authState.creds.registered) {
      if (BOT_NUMBER && !codigoPedido) {
        codigoPedido = true;
        try {
          const codigo = await sock.requestPairingCode(BOT_NUMBER);
          estado.codigo = codigo;
          estado.codigoEm = Date.now();
          estado.aviso = 'Digite o código no WhatsApp do bot.';
          console.log(`\n>>> CÓDIGO DE PAREAMENTO: ${codigo}\n`);
        } catch (e) {
          estado.aviso = 'Falha ao gerar o código: ' + e.message;
          console.error(e);
        }
      } else if (!BOT_NUMBER) {
        estado.qr = qr;
        estado.aviso = 'Defina BOT_NUMBER pra parear por código (ou use o QR nos logs).';
        try { require('qrcode-terminal').generate(qr, { small: true }); } catch (e) { /* ok */ }
      }
    }

    if (connection === 'open') {
      estado.conectado = true;
      estado.codigo = null;
      estado.qr = null;
      estado.aviso = 'Conectado ✅';
      falhasSeguidas = 0;
      versaoBoa = versaoAtual;
      versaoIdx = 0;
      console.log('✅ Conectado ao WhatsApp.');
      // se algum grupo foi aberto enquanto o bot estava fora, devolve o admin de quem o /fechar rebaixou
      setTimeout(async () => {
        for (const gid of Object.keys(store.data.trancados || {})) {
          try { if (!(await sock.groupMetadata(gid)).announce) await devolverAdmins(sock, gid); } catch (e) { /* tenta na próxima conexão */ }
        }
      }, 8000);
      setTimeout(() => { for (const gid of Object.keys(store.data.filaAddAdmin || {})) rodarFilaAddAdmin(gid); }, 15000); // retoma os /addadmin que faltavam
      setTimeout(() => conferirProtegidos(sock).catch((e) => console.error('[protegidos]', e.message)), 20000); // confere se os protegidos do /fechar são reconhecidos
      varrerTodos(sock).catch(() => {}); // confere os castigos logo ao conectar
      dormir(4000).then(() => conferirGrupos(sock)); // lista os grupos do bot e autoriza os que já existem (1ª vez)
      if (!jogosRearmados) { jogosRearmados = true; bot.jogos.rearmar(); } // retoma os prazos de jogos que estavam rolando
    }

    if (connection === 'close') {
      estado.conectado = false;
      const code = lastDisconnect?.error?.output?.statusCode;
      console.log('Conexão fechada. Código:', code);
      if (code === 405) versaoIdx += 1; // recusou a conexão: a próxima tentativa usa outra versão do WhatsApp Web
      if (code === DisconnectReason.loggedOut) {
        estado.aviso = 'Sessão encerrada no WhatsApp. Gerando novo pareamento...';
        fs.rmSync(authDir, { recursive: true, force: true });
      }
      agendarReconexao();
    }
  });

  // alguém foi promovido a admin: se estiver de castigo, tira de novo (vale pra qualquer um que promover, inclusive outro bot)
  // o bot foi adicionado a um grupo (pelo evento de participantes ou pela mensagem de aviso do grupo)
  const euNoEvento = (lista) => {
    const eu = [sock.user?.id, sock.user?.lid].filter(Boolean).map((x) => String(x).split('@')[0].split(':')[0]);
    return (lista || []).map((p) => (typeof p === 'string' ? p : p?.id)).filter(Boolean)
      .some((p) => eu.includes(String(p).split('@')[0].split(':')[0]));
  };
  sock.ev.on('group-participants.update', (ev) => {
    if (ev.action === 'add' && euNoEvento(ev.participants)) entradaNoGrupo(sock, ev.id, ev.author);
  });
  sock.ev.on('group-participants.update', (ev) => {
    if (!grupos.autorizado(ev.id)) return; // grupo sem autorização: sem boas-vindas
    // gente nova no grupo: foto + boas-vindas
    boasVindas.receber(sock, ev).catch((e) => console.error('[boas-vindas] erro:', e.message));
  });
  sock.ev.on('group-participants.update', ({ id, action }) => {
    if (action !== 'promote') return;
    if (!bot.castigo.ativosDoChat(id).length) return;
    dormir(1500).then(() => varrerCastigos(sock, id, 'promoção')).catch(() => {});
  });

  sock.ev.on('messages.upsert', ({ messages, type }) => {
    // diagnóstico: mostra que chegou mensagem (e se veio sem conteúdo = não conseguiu abrir a criptografia)
    for (const m of messages) {
      console.log(`[rx] ${type} ${String(m.key?.remoteJid || '').slice(0, 14)} ${m.key?.fromMe ? 'eu' : 'outro'} ${m.message ? Object.keys(m.message)[0] : m.messageStubType ? 'aviso-' + m.messageStubType : 'SEM-CONTEUDO'}`);
    }
    for (const m of messages) {
      // aviso do próprio grupo: "fulano adicionou você" / "fulano criou o grupo" (descobre quem adicionou o bot)
      if ((type === 'notify' || recente(m)) && m.messageStubType && m.key?.remoteJid?.endsWith('@g.us') && [20, 27, 31].includes(Number(m.messageStubType))) {
        const params = (m.messageStubParameters || []).join(' ');
        const eu = [sock.user?.id, sock.user?.lid].filter(Boolean).map((x) => String(x).split('@')[0].split(':')[0]);
        if (Number(m.messageStubType) === 20 || eu.some((n) => params.includes(n))) {
          entradaNoGrupo(sock, m.key.remoteJid, m.participant || m.key.participant || '');
        }
      }
      // o tipo do lote não vale (ver entrada.js): cada mensagem é avaliada sozinha, e nunca é tratada duas vezes
      if (!deveProcessar(m, type) || jaVista(mensagensVistas, m)) continue;
      fila = fila.then(() => processar(sock, m)).catch((e) => console.error('Erro na fila:', e));
    }
  });
}

// espera crescente entre as tentativas (3s, 6s, 12s... no máximo 5 min), pra não ficar insistindo no WhatsApp quando ele recusa a conexão
let falhasSeguidas = 0;
function esperaReconexao(falhas) {
  return Math.min(3000 * 2 ** Math.max(0, falhas - 1), 300_000);
}
function agendarReconexao() {
  if (reconectando) return;
  reconectando = true;
  falhasSeguidas += 1;
  // sem sessão (esperando parear): tenta de novo logo, pra sempre ter um código de pareamento valendo na página
  const pareando = !sockAtual?.authState?.creds?.registered;
  const espera = pareando ? 5000 : esperaReconexao(falhasSeguidas);
  if (falhasSeguidas > 3) console.log(`Nova tentativa de conexão em ${Math.round(espera / 1000)}s (falha seguida nº ${falhasSeguidas})`);
  setTimeout(async () => {
    reconectando = false;
    try { await conectar(); } catch (e) { console.error('Falha ao reconectar:', e); agendarReconexao(); }
  }, espera);
}

// ---------- página web ----------
function pagina() {
  const codigo = estado.codigo
    ? `<p class="cod">${estado.codigo}</p>
       <ol>
         <li>Abra o WhatsApp do <b>número do bot</b></li>
         <li>Toque em <b>Aparelhos conectados</b> → <b>Conectar um aparelho</b></li>
         <li>Escolha <b>Conectar com número de telefone</b></li>
         <li>Digite o código acima</li>
       </ol>
       <p><small>O código vale por pouco tempo. Se expirar, aguarde a página atualizar sozinha.</small></p>`
    : '';
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="refresh" content="5">
<title>Bot de Campeonato</title>
<style>
 body{font-family:system-ui,sans-serif;max-width:480px;margin:24px auto;padding:0 16px;line-height:1.5}
 .cod{font-size:42px;letter-spacing:6px;font-weight:700;text-align:center;background:#f2f2f2;border-radius:12px;padding:16px}
 .ok{color:#0a7a2f}.no{color:#b3261e}
</style></head><body>
<h2>⚽ Bot de Campeonato</h2>
<p class="${estado.conectado ? 'ok' : 'no'}"><b>${estado.conectado ? 'Conectado ✅' : 'Desconectado'}</b></p>
<p>${estado.aviso}</p>
${codigo}
</body></html>`;
}

http
  .createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end('ok');
    }
    if (url.searchParams.get('key') !== ADMIN_KEY) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      return res.end('not found');
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(pagina());
  })
  .listen(PORT, () => console.log(`Página de status na porta ${PORT}`));

conectar().catch((e) => {
  console.error('Erro ao iniciar:', e);
  agendarReconexao();
});

// a cada 2 minutos confere os castigos (rede de segurança, caso algum aviso do WhatsApp se perca)
setInterval(() => {
  if (sockAtual && estado.conectado) varrerTodos(sockAtual).catch(() => {});
}, 2 * 60_000).unref();

process.on('SIGTERM', () => { store.salvarAgora(); vendas.salvarAgora(); process.exit(0); });
process.on('unhandledRejection', (e) => console.error('unhandledRejection:', e));
