// Quais mensagens recebidas o bot deve tratar.
//
// O Baileys junta eventos que chegam quase juntos num lote só, e o lote inteiro recebe o tipo da PRIMEIRA mensagem
// ("notify" = mensagem nova, "append" = eco/histórico). Quando uma mensagem que o próprio bot acabou de enviar
// (tipo "append") caía no mesmo lote que a mensagem de uma pessoa, a da pessoa vinha marcada como "append" e era
// jogada fora. Por isso o tipo do lote não vale: a decisão é mensagem por mensagem.

const IDADE_MAXIMA_APPEND = 120; // segundos: "append" só vale se for recente (histórico antigo é ignorado)

function segundos(ts) {
  if (ts === undefined || ts === null) return null;
  if (typeof ts === 'object') return typeof ts.toNumber === 'function' ? ts.toNumber() : Number(ts.low);
  const n = Number(ts);
  return Number.isFinite(n) ? n : null;
}

// a mensagem é recente? (sem hora: não dá pra saber, então não)
function recente(m, agoraMs = Date.now()) {
  const t = segundos(m && m.messageTimestamp);
  return t !== null && Math.abs(agoraMs / 1000 - t) <= IDADE_MAXIMA_APPEND;
}

// tipo = tipo do lote; agoraMs = Date.now()
function deveProcessar(m, tipo, agoraMs = Date.now()) {
  if (!m || !m.message) return false;
  if (tipo === 'notify') return true;
  if (m.key && m.key.fromMe) return false; // eco do que o próprio bot enviou: nunca vira comando
  return recente(m, agoraMs);
}

// já tratou essa mensagem? (evita tratar duas vezes se ela vier como notify e como append)
function jaVista(vistas, m, limite = 3000) {
  const k = `${m.key && m.key.remoteJid}|${m.key && m.key.id}`;
  if (vistas.has(k)) return true;
  vistas.add(k);
  if (vistas.size > limite) vistas.delete(vistas.values().next().value);
  return false;
}

module.exports = { deveProcessar, jaVista, recente, IDADE_MAXIMA_APPEND };
