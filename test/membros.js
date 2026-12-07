'use strict';
const assert = require('assert');
const { criarMembros } = require('../src/vendas/membros');

(async () => {
  let t = 1_000_000; let chamadas = 0;
  let grupos = [{ participants: [
    { id: '111@lid', phoneNumber: '5545991110001@s.whatsapp.net' },
    { id: '222@s.whatsapp.net', lid: '999@lid' },
    { id: '333@lid', phoneNumber: '5545900000000@s.whatsapp.net' }, // dono
  ] }];
  const m = criarMembros({ listarGrupos: async () => { chamadas++; return grupos; }, ehDono: (f) => f.some((x) => String(x).includes('5545900000000')), agora: () => t });
  assert.strictEqual(await m.estaEmGrupo(['111@lid']), true);                         // por LID
  assert.strictEqual(await m.estaEmGrupo(['5545991110001@s.whatsapp.net']), true);   // pelo número
  assert.strictEqual(await m.estaEmGrupo(['999@lid']), true);                         // outra forma do mesmo participante
  assert.strictEqual(await m.estaEmGrupo(['333@lid']), false);                        // o dono não é bloqueado
  assert.strictEqual(await m.estaEmGrupo(['5545900000000@s.whatsapp.net']), false);
  assert.strictEqual(await m.estaEmGrupo(['777@lid']), false);                        // desconhecido
  assert.strictEqual(chamadas, 1);                                                    // usa o cache
  grupos = [{ participants: [{ id: '777@lid' }] }]; t += 30_000;
  assert.strictEqual(await m.estaEmGrupo(['777@lid']), false); assert.strictEqual(chamadas, 1); // antes de 1 min não reconfere
  t += 40_000;
  assert.strictEqual(await m.estaEmGrupo(['777@lid']), true); assert.strictEqual(chamadas, 2);  // entrou agora: reconfere
  const quebrado = criarMembros({ listarGrupos: async () => { throw new Error('rede'); }, agora: () => t });
  assert.strictEqual(await quebrado.estaEmGrupo(['1@lid']), false);                   // erro não trava nem bloqueia
  console.log('✅ membros de grupo: ok');
})().catch((e) => { console.error(e); process.exit(1); });
