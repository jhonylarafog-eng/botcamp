// Punições de admin: /ban (tira a pessoa do grupo) e advertências por escrito.
//   /ban @fulano [motivo]                    admin: remove a pessoa do grupo (quem remove é o conector, whatsapp.js)
//   /advertencia @fulano motivo              admin: registra e publica uma advertência por escrito
//   /advertencias [@fulano]                  qualquer um: lista quem tem advertência (ou o histórico de uma pessoa)
//   /removeradvertencia @fulano              admin: tira a última advertência da pessoa
// Os números protegidos (PROTEGIDOS) não podem ser banidos nem advertidos.
const { variantes, usuario } = require('./castigo');

const FUSO = 'America/Sao_Paulo';
const tag = (id) => `@${usuario(id)}`;
const plural = (n, s, p) => `${n} ${n === 1 ? s : p}`;

const COMANDOS = {
  ban: 'ban', banir: 'ban',
  advertencia: 'advertir', advertir: 'advertir', adv: 'advertir',
  advertencias: 'listar', advs: 'listar',
  removeradvertencia: 'remover', tiraradvertencia: 'remover', desadvertir: 'remover',
};

class Punicoes {
  constructor(store, { ehProtegido = () => false, agora = () => Date.now() } = {}) {
    this.store = store;
    this.ehProtegido = ehProtegido;
    this.agora = agora;
    store.data.advertencias ||= {};
  }

  doChat(chatId) { return (this.store.data.advertencias[chatId] ||= {}); }

  daPessoa(chatId, ids) {
    const alvo = new Set((ids || []).flatMap((i) => variantes(usuario(i))));
    return Object.values(this.store.data.advertencias[chatId] || {})
      .find((r) => r.ids.some((x) => variantes(usuario(x)).some((v) => alvo.has(v)))) || null;
  }

  quando(ts) {
    return new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(ts));
  }

  alvos(msg) {
    const marcados = [...(msg.mentions || [])];
    const citado = msg.quoted && msg.quoted.senderId;
    if (!marcados.length && citado) marcados.push(citado);
    const vistos = new Set();
    return marcados.filter((i) => { const k = usuario(i); if (vistos.has(k)) return false; vistos.add(k); return true; });
  }

  idsDe(msg, id) { return [id, ...((msg.formas && msg.formas[usuario(id)]) || [])]; }

  // o texto depois do comando, sem as marcações (@...)
  motivo(args) { return String(args || '').replace(/@\S+/g, '').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim(); }

  comando(ctx, cmd, args) {
    const acao = COMANDOS[cmd];
    if (!acao) return false;
    const { msg, say } = ctx;
    const chatId = msg.chatId;

    if (acao === 'listar') { this.listar(ctx); return true; }
    if (!msg.isAdmin) { say('Só admin usa isso.'); return true; }

    const alvos = this.alvos(msg);
    const exemplo = { ban: '/ban @fulano motivo', advertir: '/advertencia @fulano motivo', remover: '/removeradvertencia @fulano' }[acao];
    if (!alvos.length) { say(`Marque a pessoa (ou responda a mensagem dela): ${exemplo}`); return true; }
    for (const id of alvos) {
      if (this.idsDe(msg, id).some((x) => usuario(x) === usuario(msg.senderId))) {
        say(acao === 'ban' ? 'Você não pode banir a si mesmo. 😅' : acao === 'advertir' ? 'Você não pode advertir a si mesmo. 😅' : 'Você não pode mexer nas suas próprias advertências.');
        return true;
      }
    }

    if (acao === 'remover') { this.remover(ctx, alvos); return true; }

    const bloqueados = alvos.filter((id) => this.ehProtegido(this.idsDe(msg, id)));
    const livres = alvos.filter((id) => !bloqueados.includes(id));
    if (bloqueados.length) {
      say(`🛡️ ${bloqueados.map(tag).join(' ')} ${bloqueados.length > 1 ? 'são protegidos e não podem' : 'é protegido e não pode'} ser ${acao === 'ban' ? 'banido' : 'advertido'}.`, bloqueados);
    }
    if (!livres.length) return true;
    const motivo = this.motivo(args);

    if (acao === 'ban') {
      ctx.push([{
        chatId,
        banir: { alvos: livres.map((id) => ({ id, formas: this.idsDe(msg, id) })), por: msg.senderId, motivo },
      }]);
      return true;
    }

    // advertência: precisa de motivo escrito
    if (!motivo) { say(`Escreva o motivo da advertência: ${exemplo}`); return true; }
    for (const id of livres) {
      const formas = [...new Set(this.idsDe(msg, id))];
      let rec = this.daPessoa(chatId, formas);
      if (!rec) rec = this.doChat(chatId)[usuario(id)] = { ids: formas, itens: [] };
      rec.itens.push({ motivo, por: msg.senderId, em: this.agora() });
      this.store.salvar();
      say(
        `⚠️ *ADVERTÊNCIA* ⚠️\n\n` +
        `${tag(id)} recebeu uma advertência por escrito.\n\n` +
        `📝 *Motivo:* ${motivo}\n` +
        `👮 *Aplicada por:* ${tag(msg.senderId)}\n` +
        `🗓️ *Data:* ${this.quando(rec.itens[rec.itens.length - 1].em)}\n` +
        `📌 *Total:* ${plural(rec.itens.length, 'advertência', 'advertências')}`,
        [id, msg.senderId],
      );
    }
    return true;
  }

  remover(ctx, alvos) {
    const { msg, say } = ctx;
    const partes = []; const mencionar = [];
    for (const id of alvos) {
      const rec = this.daPessoa(msg.chatId, this.idsDe(msg, id));
      mencionar.push(id);
      if (!rec || !rec.itens.length) { partes.push(`${tag(id)} não tem advertência.`); continue; }
      rec.itens.pop();
      if (!rec.itens.length) delete this.doChat(msg.chatId)[Object.keys(this.doChat(msg.chatId)).find((k) => this.doChat(msg.chatId)[k] === rec)];
      this.store.salvar();
      partes.push(`✅ Última advertência de ${tag(id)} removida. Agora: ${plural(rec.itens.length, 'advertência', 'advertências')}.`);
    }
    say(partes.join('\n'), mencionar);
  }

  listar(ctx) {
    const { msg, say } = ctx;
    const alvos = this.alvos(msg);
    if (alvos.length) {
      const partes = []; const mencionar = [];
      for (const id of alvos) {
        mencionar.push(id);
        const rec = this.daPessoa(msg.chatId, this.idsDe(msg, id));
        if (!rec || !rec.itens.length) { partes.push(`${tag(id)} não tem advertência. ✅`); continue; }
        const linhas = rec.itens.map((it, i) => `${i + 1}) ${this.quando(it.em)} - ${it.motivo} (por ${tag(it.por)})`);
        mencionar.push(...rec.itens.map((it) => it.por));
        partes.push(`⚠️ *Advertências de ${tag(id)}* (${rec.itens.length})\n${linhas.join('\n')}`);
      }
      say(partes.join('\n\n'), mencionar);
      return;
    }
    const todos = Object.values(this.store.data.advertencias[msg.chatId] || {}).filter((r) => r.itens.length)
      .sort((a, b) => b.itens.length - a.itens.length || a.itens[0].em - b.itens[0].em);
    if (!todos.length) { say('✅ Ninguém tem advertência neste grupo.'); return; }
    const linhas = todos.map((r, i) => `${i + 1}. ${tag(r.ids[0])} - ${plural(r.itens.length, 'advertência', 'advertências')}`);
    say(`⚠️ *Advertências do grupo*\n\n${linhas.join('\n')}\n\nVer o histórico de alguém: /advertencias @fulano`, todos.map((r) => r.ids[0]));
  }
}

module.exports = { Punicoes };
