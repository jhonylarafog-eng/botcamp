'use strict';
// Quem está em QUALQUER grupo em que o bot está não conversa com o atendente de vendas.
// O dono (ehDono) fica de fora da lista, pra poder testar pelo número pessoal.
const limpo = (x) => String(x || '').split('@')[0].split(':')[0];

function criarMembros({ listarGrupos, ehDono, agora = () => Date.now(), cacheMs = 5 * 60_000, reconferirMs = 60_000 }) {
  let set = new Set();
  let em = 0;

  async function atualizar() {
    try {
      const novo = new Set();
      for (const g of (await listarGrupos()) || []) {
        for (const p of g.participants || []) {
          const formas = [p.id, p.lid, p.jid, p.phoneNumber].filter(Boolean);
          if (ehDono && ehDono(formas)) continue;
          for (const f of formas) novo.add(limpo(f));
        }
      }
      set = novo;
    } catch (e) { /* mantém a lista anterior */ }
    em = agora();
  }

  // formas: ids conhecidos da pessoa (número, LID...)
  async function estaEmGrupo(formas) {
    const ks = (formas || []).filter(Boolean).map(limpo);
    if (!ks.length) return false;
    if (agora() - em > cacheMs) await atualizar();
    if (ks.some((k) => set.has(k))) return true;
    // pode ter entrado agora: confere de novo, no máximo uma vez por minuto
    if (agora() - em > reconferirMs) { await atualizar(); return ks.some((k) => set.has(k)); }
    return false;
  }

  return { estaEmGrupo };
}

module.exports = { criarMembros };
