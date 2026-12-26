// Conserta, antes de carregar o Baileys, uma falha dele que trava o recebimento de mensagens.
//
// O que acontece: quando uma mensagem não abre (criptografia), o Baileys pede pro celular principal
// reenviar ("placeholder resend"). Se o WhatsApp do celular não está instalado/ativo, esse pedido dá
// erro (bad-request) e o erro sobe até a fila de mensagens recebidas, que fica travada pra sempre
// ("unexpected error in 'processing offline nodes'"): o bot continua conectado, mas não lê mais nada.
//
// A correção: (1) o pedido ao celular vira "tenta, e se der erro segue em frente";
// (2) um erro numa mensagem da fila não trava mais as próximas.
const fs = require('fs');
const path = require('path');

function aplicar() {
  let arquivo;
  try {
    arquivo = path.join(path.dirname(require.resolve('@whiskeysockets/baileys/package.json')), 'lib/Socket/messages-recv.js');
  } catch (e) {
    console.error('[patch] não achei o Baileys:', e.message);
    return;
  }
  let s;
  try { s = fs.readFileSync(arquivo, 'utf8'); } catch (e) { console.error('[patch] não consegui ler:', e.message); return; }
  if (s.includes('/* patch-botcamp */')) return;
  let feitos = 0;

  const a1 = 'const msgId = await requestPlaceholderResend(msgKey);';
  if (s.includes(a1)) {
    s = s.replace(a1, 'let msgId; try { msgId = await requestPlaceholderResend(msgKey); } catch (e) { logger.debug({ e: e?.message }, "placeholder resend falhou"); } /* patch-botcamp */');
    feitos += 1;
  }
  const a2 = 'await nodeProcessor(node);';
  if (s.includes(a2)) {
    s = s.replace(a2, 'try { await nodeProcessor(node); } catch (e) { onUnexpectedError(e, "processing offline node (seguindo)"); } /* patch-botcamp */');
    feitos += 1;
  }
  if (!feitos) { console.error('[patch] o Baileys mudou; nada aplicado'); return; }
  try {
    fs.writeFileSync(arquivo, s);
    console.log(`[patch] Baileys corrigido (${feitos}/2): a fila de mensagens não trava mais`);
  } catch (e) {
    console.error('[patch] não consegui gravar:', e.message);
  }
}

aplicar();
module.exports = { aplicar };
