// Grupos autorizados: só o dono decide onde o bot funciona. Rode com: npm test
const assert = require('assert');
const { Store } = require('../src/store');
const { Grupos } = require('../src/grupos');

const A = '1@g.us'; const B = '2@g.us'; const C = '3@g.us';

// sem número de dono: a regra fica desligada e tudo passa
{
  const g = new Grupos(new Store(null), { donos: [] });
  assert.strictEqual(g.restrito, false);
  assert.strictEqual(g.autorizado(A), true);
  assert.strictEqual(g.decidirEntrada({ autorDono: false, autorEhBot: false, autorConhecido: true }), 'nada');
}

// com dono, antes da 1ª conferência dos grupos: nada é bloqueado (um erro de rede não pode trancar o bot)
{
  const g = new Grupos(new Store(null), { donos: ['5511988887777'] });
  assert.strictEqual(g.temDono, true);
  assert.strictEqual(g.restrito, false);
  assert.strictEqual(g.autorizado(A), true);
}

// 1ª conferência: os grupos que já existem ficam autorizados; os novos não
{
  const store = new Store(null);
  const g = new Grupos(store, { donos: ['5511988887777'] });
  assert.strictEqual(g.iniciar([{ id: A, nome: 'A' }, { id: B, nome: 'B' }]), true);
  assert.strictEqual(g.iniciar([{ id: C, nome: 'C' }]), false, 'só a primeira conferência autoriza em massa');
  assert.strictEqual(g.restrito, true);
  assert.strictEqual(g.autorizado(A), true);
  assert.strictEqual(g.autorizado(B), true);
  assert.strictEqual(g.autorizado(C), false, 'grupo novo, sem autorização, é ignorado');
  assert.deepStrictEqual(g.resumo([{ id: A }, { id: B }, { id: C }]), { total: 3, autorizados: 2, sem: 1 });

  // o dono autoriza e depois tira
  assert.strictEqual(g.autorizar(C, { nome: 'C', por: 'dono' }), true);
  assert.strictEqual(g.autorizado(C), true);
  assert.strictEqual(g.autorizar(C), false, 'já estava autorizado');
  assert.strictEqual(g.remover(C), true);
  assert.strictEqual(g.autorizado(C), false);

  // fica salvo junto com os outros dados
  const g2 = new Grupos(store, { donos: ['5511988887777'] });
  assert.strictEqual(g2.autorizado(A), true);
  assert.strictEqual(g2.autorizado(C), false);
}

// quem é o dono (número, com ou sem o 9 extra do celular, ou o mesmo número em outra forma de id)
{
  const g = new Grupos(new Store(null), { donos: ['5511988887777'] });
  assert.strictEqual(g.ehDono(['5511988887777@s.whatsapp.net']), true);
  assert.strictEqual(g.ehDono(['551188887777@s.whatsapp.net']), true, 'sem o 9 extra é a mesma pessoa');
  assert.strictEqual(g.ehDono(['99999@lid', '5511988887777:12@s.whatsapp.net']), true, 'qualquer uma das formas');
  assert.strictEqual(g.ehDono(['5511911112222@s.whatsapp.net']), false);
  assert.strictEqual(g.ehDono([]), false);
}

// quando o bot é adicionado a um grupo
{
  const g = new Grupos(new Store(null), { donos: ['5511988887777'] });
  g.iniciar([]);
  assert.strictEqual(g.decidirEntrada({ autorDono: true, autorEhBot: false, autorConhecido: true }), 'autorizar');
  assert.strictEqual(g.decidirEntrada({ autorDono: false, autorEhBot: true, autorConhecido: true }), 'autorizar', 'entrou pelo próprio aparelho do bot');
  assert.strictEqual(g.decidirEntrada({ autorDono: false, autorEhBot: false, autorConhecido: true }), 'sair', 'outra pessoa adicionou');
  assert.strictEqual(g.decidirEntrada({ autorDono: false, autorEhBot: false, autorConhecido: false }), 'ignorar', 'não dá pra saber: fica quieto, sem sair');
}
console.log('✅ grupos: ok');
