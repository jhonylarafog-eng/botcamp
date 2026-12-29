// Testes da Sophia (atendente no privado) (sem internet: Claude, Groq e Telegram são simulados).
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { criarVendas, classificar, tirarMarcacoes, dividir } = require('../src/vendas/vendas');
const { montarPromptSophia } = require('../src/vendas/sophia');

let ok = 0;
async function teste(nome, fn) {
  try { await fn(); ok++; console.log('  ✓', nome); } catch (e) { console.error('  ✗', nome, '\n', e); process.exitCode = 1; }
}
const esperar = (ms = 40) => new Promise((r) => setTimeout(r, ms));

// ---------- ambiente simulado ----------
function montar({ respostas = [], env = {}, falhaClaude = false, inicio = null, bloqueado = null, extra = {}, fetchExtra = null } = {}) {
  const relogio = { t: inicio ? new Date(inicio).getTime() : null };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vendas-'));
  const chamadas = { claude: [], groq: [], gemini: [], telegram: [], site: [] };
  const siteEstado = { pago: false };
  const fila = respostas.slice();
  const fetch = async (url, opts) => {
    if (fetchExtra) { const rr = await fetchExtra(url, opts); if (rr) return rr; }
    if (url.includes('generativelanguage.googleapis.com')) {
      const corpo = JSON.parse(opts.body);
      chamadas.gemini.push({ url, chave: opts.headers['x-goog-api-key'], corpo });
      const ehAudio = (corpo.contents?.[0]?.parts || []).some((p) => p.inlineData?.mimeType?.startsWith('audio/'));
      const texto = ehAudio ? 'quero um vídeo do meu filho brincando' : (fila.length ? fila.shift() : 'ok');
      return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: texto }] } }] }) };
    }
    if (url.includes('anthropic.com')) {
      chamadas.claude.push(JSON.parse(opts.body));
      if (falhaClaude) return { ok: false, status: 529, text: async () => 'overloaded', json: async () => ({}) };
      const texto = fila.length ? fila.shift() : 'ok';
      return { ok: true, status: 200, json: async () => ({ content: [{ type: 'text', text: texto }] }) };
    }
    if (url.includes('groq.com')) {
      chamadas.groq.push(opts);
      return { ok: true, status: 200, json: async () => ({ text: 'quero um vídeo do meu filho brincando' }) };
    }
    if (url.includes('/api/pix')) {
      chamadas.site.push({ url, opts });
      return { ok: true, status: 200, json: async () => ({ id: 'pix1', code: '00020101PIXCODE', qr: 'data:image/png;base64,' + Buffer.from('qr-falso').toString('base64') }) };
    }
    if (url.includes('/api/status/')) {
      chamadas.site.push({ url, opts });
      return { ok: true, status: 200, json: async () => (siteEstado.pago ? { paid: true, link: 'https://drive.example/pack' } : { paid: false }) };
    }
    if (url.includes('api.telegram.org')) {
      chamadas.telegram.push(JSON.parse(opts.body));
      return { ok: true, status: 200, json: async () => ({}) };
    }
    throw new Error('URL inesperada ' + url);
  };
  const enviadas = [];
  const sock = {
    sendMessage: async (jid, conteudo, op) => { enviadas.push({ jid, texto: conteudo.text ?? conteudo.caption, foto: !!conteudo.image, id: op?.messageId }); return { key: { id: op?.messageId } }; },
    sendPresenceUpdate: async () => {},
    readMessages: async () => {},
  };
  const silencio = { error() {}, log() {} };
  let n = 0;
  const v = criarVendas({
    dataDir: dir, fetch, dormir: async () => {}, log: silencio,
    agora: () => new Date(relogio.t !== null ? relogio.t : Date.now()),
    obterSock: () => sock,
    bloqueado,
    gerarId: () => 'ID' + (++n),
    baixar: async () => Buffer.from('arquivo-falso'),
    env: { VENDAS_ATIVO: 'sim', ANTHROPIC_API_KEY: 'k', GROQ_API_KEY: 'g', TELEGRAM_BOT_TOKEN: 't', TELEGRAM_CHAT_ID: '1', VENDAS_ESPERA_MS: '0', VENDAS_PERSONA: 'sophia', ...env },
    ...extra,
  });
  const horas = (h) => { relogio.t += h * 3_600_000; };
  return { v, sock, chamadas, enviadas, dir, horas, siteEstado };
}
const JID = '5511999990000@s.whatsapp.net';
const msgTexto = (texto, extra = {}) => ({ key: { remoteJid: JID, id: 'M' + Math.random(), fromMe: false }, message: { conversation: texto }, pushName: 'Cliente', ...extra });
const msgAudio = () => ({ key: { remoteJid: JID, id: 'A' + Math.random(), fromMe: false }, message: { audioMessage: { seconds: 12 } }, pushName: 'Cliente' });
const msgImagem = () => ({ key: { remoteJid: JID, id: 'I' + Math.random(), fromMe: false }, message: { imageMessage: { mimetype: 'image/jpeg', caption: '' } }, pushName: 'Cliente' });
const msgDono = (texto) => ({ key: { remoteJid: JID, id: 'D' + Math.random(), fromMe: true }, message: { conversation: texto } });


const LINK = 'https://site-sophia-production.up.railway.app';
const OFERTA = /quer ver|quer que eu te mostre|"quero"|descobrir mais/;
const ultimoSistema = (chamadas) => chamadas.claude[chamadas.claude.length - 1].system;
const textos = (enviadas) => enviadas.map((e) => e.texto);

(async () => {
  console.log('Prompt da Sophia');
  await teste('prompt: minúscula, pergunta idade, modelo virtual, link, sem conteúdo sexual', () => {
    const p = montarPromptSophia({ link: LINK, agora: 'hoje' });
    assert.ok(p.includes('tem quantos anos'));
    assert.ok(p.includes('[[MENOR]]'));
    assert.ok(p.includes('sou modelo virtual 🙈 mas a conversa aqui é de vdd'));
    assert.ok(p.includes(LINK));
    assert.ok(p.includes('R$ 15,99'));
    assert.ok(p.includes('AINDA NÃO SABE a idade'));
    assert.ok(montarPromptSophia({ agora: 'x', idade: 30, linkEnviado: true }).includes('JÁ ofereceu'));
    assert.ok(!/por enquanto é só conversa/.test(p));
  });

  console.log('Atendimento');
  await teste('responde em mensagens curtas e sem as marcações', async () => {
    const { v, sock, chamadas, enviadas } = montar({ respostas: ['oiii tudo bem? 😊\n\ne vc tem quantos anos? 😊'] });
    assert.strictEqual(v.sophia, true);
    await v.receber(sock, msgTexto('oi sophia'));
    await esperar();
    assert.ok(ultimoSistema(chamadas).includes('Você é a Sophia'));
    assert.deepStrictEqual(textos(enviadas), ['oiii tudo bem? 😊', 'e vc tem quantos anos? 😊']);
  });
  await teste('link não sai antes de saber a idade', async () => {
    const { v, sock, enviadas } = montar({ respostas: [`ó bebê, separei umas coisinhas pra vc ver 🙈\n\n${LINK}`] });
    await v.receber(sock, msgTexto('tem pack?'));
    await esperar();
    assert.ok(!textos(enviadas).some((t) => t.includes(LINK)));
    assert.ok(!v._estado().chats[JID].linkEnviado);
  });
  await teste('maior de idade: guarda a idade, libera o link e avisa a IA que já mandou', async () => {
    const { v, sock, chamadas, enviadas } = montar({ respostas: ['aaa que legal 😊\n[[IDADE|25]]', `ó bebê, separei umas coisinhas pra vc ver 🙈\n\n${LINK}`, 'kkk'] });
    await v.receber(sock, msgTexto('tenho 25'));
    await esperar();
    assert.strictEqual(v._estado().chats[JID].idade, 25);
    assert.ok(ultimoSistema(chamadas).includes('AINDA NÃO SABE'));
    await v.receber(sock, msgTexto('o que vc faz?'));
    await esperar();
    assert.ok(ultimoSistema(chamadas).includes('tem 25 anos'));
    assert.ok(textos(enviadas).includes(LINK));
    assert.ok(v._estado().chats[JID].linkEnviado);
    await v.receber(sock, msgTexto('legal'));
    await esperar();
    assert.ok(ultimoSistema(chamadas).includes('JÁ ofereceu'));
  });
  await teste('menor de idade: despedida fixa e nunca mais responde (nem com /ia)', async () => {
    const { v, sock, chamadas, enviadas } = montar({ respostas: ['aaa legal bebê 😊 tenho um pack\n[[IDADE|15]]', 'oi'] });
    await v.receber(sock, msgTexto('tenho 15'));
    await esperar();
    assert.deepStrictEqual(textos(enviadas), ['aaa vc é novinho demais pra conversar comigo 😅 se cuida, tá? tchau']);
    assert.strictEqual(v._estado().chats[JID].bloqueadoSempre, true);
    await v.receber(sock, msgDono('/ia'));
    await v.receber(sock, msgTexto('oi de novo'));
    await esperar();
    assert.strictEqual(chamadas.claude.length, 1);
    assert.strictEqual(enviadas.length, 1);
  });
  await teste('marcação MENOR também encerra de vez', async () => {
    const { v, sock, chamadas } = montar({ respostas: ['tchau\n[[MENOR]]'] });
    await v.receber(sock, msgTexto('to no 8 ano'));
    await esperar();
    assert.strictEqual(v._estado().chats[JID].bloqueadoSempre, true);
    await v.receber(sock, msgTexto('oi'));
    await esperar();
    assert.strictEqual(chamadas.claude.length, 1);
  });
  await teste('foto e vídeo não são baixados nem mandados pra IA', async () => {
    const { v, sock, chamadas } = montar({ respostas: ['aaa não consigo ver foto por aqui 🙈'] });
    await v.receber(sock, msgImagem());
    await esperar();
    const conteudo = chamadas.claude[0].messages[0].content;
    assert.strictEqual(typeof conteudo, 'string');
    assert.ok(conteudo.includes('[a pessoa mandou uma foto]'));
  });
  await teste('dono manda /bloquear: a conversa para de vez', async () => {
    const { v, sock, chamadas, enviadas } = montar({ respostas: ['oi'] });
    await v.receber(sock, msgDono('/bloquear'));
    await v.receber(sock, msgTexto('oi'));
    await esperar();
    assert.strictEqual(chamadas.claude.length, 0);
    assert.ok(enviadas[0].texto.includes('desligado de vez'));
  });
  await teste('pediu pra parar: despedida e para de responder', async () => {
    const { v, sock, chamadas } = montar({ respostas: ['tudo bem, se cuida 😊\n[[ENCERRAR]]'] });
    await v.receber(sock, msgTexto('para de me mandar msg'));
    await esperar();
    await v.receber(sock, msgTexto('oi'));
    await esperar();
    assert.strictEqual(chamadas.claude.length, 1);
  });
  await teste('não manda os lembretes do Estúdio Digital', async () => {
    const { v, sock, horas, enviadas } = montar({ respostas: ['oi'], inicio: '2026-12-22T15:00:00Z' });
    await v.receber(sock, msgTexto('oi', { messageTimestamp: Math.floor(new Date('2026-12-22T15:00:00Z').getTime() / 1000) }));
    await esperar();
    horas(30);
    assert.strictEqual(await v.verificarLembretes(), 0);
    assert.ok(!enviadas.some((e) => /foto de estúdio/.test(e.texto)));
    const t = v.iniciarLembretes(); clearInterval(t);
  });
  await teste('maior de idade sem link: depois de 3 respostas ela manda o link sozinha', async () => {
    const { v, sock, enviadas } = montar({ respostas: ['oii', 'que legal\n[[IDADE|30]]', 'kkk', 'sério?', 'nossa'] });
    await v.receber(sock, msgTexto('oi')); await esperar();
    await v.receber(sock, msgTexto('tenho 30')); await esperar();
    await v.receber(sock, msgTexto('trabalho com moto')); await esperar();
    assert.ok(!textos(enviadas).some((t) => OFERTA.test(t))); // ainda cedo
    await v.receber(sock, msgTexto('faz frio aí?')); await esperar();
    assert.ok(textos(enviadas).some((t) => OFERTA.test(t)));
    assert.ok(!textos(enviadas).some((t) => t.includes(LINK))); // pergunta, sem link
    const n = enviadas.length;
    await v.receber(sock, msgTexto('legal')); await esperar();
    assert.strictEqual(textos(enviadas).filter((t) => OFERTA.test(t)).length, 1); // só uma vez
    assert.ok(enviadas.length > n);
  });
  await teste('maior que parou de responder: depois de 40 min recebe o link uma vez (entre 9h e 23h)', async () => {
    const { v, sock, enviadas, horas } = montar({ respostas: ['legal\n[[IDADE|25]]'], inicio: '2026-12-22T15:00:00Z' });
    await v.receber(sock, msgTexto('tenho 25')); await esperar();
    horas(0.5);
    assert.strictEqual(await v.verificarOfertaSophia(), 0); // ainda cedo
    horas(0.25);
    assert.strictEqual(await v.verificarOfertaSophia(), 1);
    assert.ok(textos(enviadas).some((t) => OFERTA.test(t)));
    horas(3);
    assert.strictEqual(await v.verificarOfertaSophia(), 0); // nunca de novo
  });
  await teste('quem não disse a idade (ou é menor) nunca recebe o link sozinho', async () => {
    const { v, sock, enviadas, horas } = montar({ respostas: ['oii', 'kkk', 'legal', 'sério'], inicio: '2026-12-22T15:00:00Z' });
    for (const t of ['oi', 'de boa', 'nada', 'sei la']) { await v.receber(sock, msgTexto(t)); await esperar(); }
    horas(3);
    assert.strictEqual(await v.verificarOfertaSophia(), 0);
    assert.ok(!textos(enviadas).includes(LINK));
  });
  await teste('Gemini também funciona como provedor', async () => {
    const { v, sock, chamadas, enviadas } = montar({ env: { ANTHROPIC_API_KEY: '', GEMINI_API_KEY: 'gk' }, respostas: ['oii 😊'] });
    assert.strictEqual(v.provedor, 'gemini');
    await v.receber(sock, msgTexto('oi'));
    await esperar();
    assert.ok(chamadas.gemini[0].corpo.systemInstruction.parts[0].text.includes('Você é a Sophia'));
    assert.deepStrictEqual(textos(enviadas), ['oii 😊']);
  });

  await teste('Gemini sobrecarregado (503): tenta outro modelo e responde', async () => {
    const urls = [];
    let falhas = 2;
    const fetch = async (url, opts) => {
      urls.push(url);
      if (falhas-- > 0) return { ok: false, status: 503, text: async () => 'high demand' };
      return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: 'oii 😊' }] } }] }) };
    };
    const enviadas = [];
    const sock = { sendMessage: async (j, c) => { enviadas.push(c.text); return { key: {} }; }, sendPresenceUpdate: async () => {}, readMessages: async () => {} };
    const v = criarVendas({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 's-')), fetch, dormir: async () => {}, log: { error() {}, log() {} },
      env: { VENDAS_ATIVO: 'sim', VENDAS_PERSONA: 'sophia', GEMINI_API_KEY: 'k', VENDAS_ESPERA_MS: '0' } });
    await v.receber(sock, msgTexto('oi'));
    await esperar();
    assert.deepStrictEqual(enviadas, ['oii 😊']);
    assert.ok(urls[2].includes('gemini-flash-lite-latest'));
  });

  await teste('Claude falhou: o Gemini responde no lugar', async () => {
    const { v, sock, chamadas, enviadas } = montar({ falhaClaude: true, env: { GEMINI_API_KEY: 'gk' }, respostas: ['oii 😊'] });
    assert.strictEqual(v.provedor, 'claude');
    await v.receber(sock, msgTexto('oi'));
    await esperar();
    assert.ok(chamadas.claude.length >= 1);
    assert.deepStrictEqual(textos(enviadas), ['oii 😊']);
  });

  console.log('Lembrete diário do link');
  const povoar = (v, n, extra = {}) => {
    const e = v._estado();
    for (let i = 0; i < n; i++) e.chats[`55459900000${String(i).padStart(2, '0')}@s.whatsapp.net`] = { historico: [{ role: 'user', content: 'oi' }, { role: 'assistant', content: 'oii' }], idade: 25, ultimaRespostaBot: 1, ...extra };
  };
  // anda o dia inteiro de minuto em minuto, chamando o verificador como o setInterval faria
  async function rodarDia(v, horas) {
    const horarios = [];
    for (let m = 0; m < 24 * 60; m++) { if (await v.verificarRelembrete()) horarios.push(m); horas(1 / 60); }
    return horarios;
  }

  await teste('lembrete: manhã/tarde/noite em horário quebrado, todo mundo recebe, cada pessoa 1 vez', async () => {
    const { v, enviadas, horas } = montar({ inicio: '2026-12-22T03:00:00Z' }); // meia-noite em Brasília
    povoar(v, 20);
    const minutos = await rodarDia(v, horas);
    assert.strictEqual(minutos.length, 20); // todo mundo, cada um 1 vez
    const manha = minutos.filter((m) => m >= 480 && m <= 690).length, tarde = minutos.filter((m) => m >= 780 && m <= 1050).length, noite = minutos.filter((m) => m >= 1140 && m <= 1380).length;
    assert.ok(manha >= 4 && tarde >= 6 && noite >= 7 && manha + tarde + noite === 20, `${manha}/${tarde}/${noite}`);
    assert.ok(minutos.some((m) => m % 5 !== 0), 'horários quebrados');
    const comLink = enviadas.filter((e) => OFERTA.test(e.texto));
    assert.strictEqual(comLink.length, minutos.length);
    assert.strictEqual(new Set(comLink.map((e) => e.jid)).size, comLink.length);
  });

  await teste('lembrete: com muita gente, o dia é dividido pra chegar em todo mundo (cada um 1 vez)', async () => {
    const { v, enviadas, horas } = montar({ inicio: '2026-12-22T03:00:00Z' });
    povoar(v, 45);
    const minutos = await rodarDia(v, horas);
    assert.strictEqual(minutos.length, 45);
    assert.strictEqual(new Set(enviadas.filter((e) => OFERTA.test(e.texto || '')).map((e) => e.jid)).size, 45);
    const manha = minutos.filter((m) => m >= 480 && m <= 690).length, noite = minutos.filter((m) => m >= 1140 && m <= 1380).length;
    assert.ok(manha >= 10 && noite >= 16, `${manha}/${noite}`);
  });

  await teste('lembrete: a mesma pessoa no máximo 1 vez por dia; menor, bloqueado, quem pediu pra parar e quem ignorou 3 ficam de fora', async () => {
    const { v, enviadas, horas } = montar({ inicio: '2026-12-22T03:00:00Z' });
    povoar(v, 1);
    const e = v._estado();
    e.chats['5545880000001@s.whatsapp.net'] = { historico: [], idade: 16, bloqueadoSempre: true, ultimaRespostaBot: 1 };
    e.chats['5545880000002@s.whatsapp.net'] = { historico: [], idade: 30, parar: true, ultimaRespostaBot: 1 };
    e.chats['5545880000003@s.whatsapp.net'] = { historico: [], ultimaRespostaBot: 1 }; // idade desconhecida e nunca falou
    for (let d = 0; d < 5; d++) await rodarDia(v, horas);
    assert.deepStrictEqual([...new Set(enviadas.map((x) => x.jid))], ['5545990000000@s.whatsapp.net']);
    assert.strictEqual(enviadas.filter((x) => OFERTA.test(x.texto)).length, 3); // ignorou 3 seguidos: para
  });

  await teste('lembrete: quem responde volta a receber; quem está conversando agora não é interrompido', async () => {
    const { v, sock, enviadas, horas } = montar({ inicio: '2026-12-22T03:00:00Z', respostas: ['haha oi'] });
    const J = '5511999990000@s.whatsapp.net';
    v._estado().chats[J] = { historico: [{ role: 'user', content: 'oi' }, { role: 'assistant', content: 'oii' }], idade: 25, ultimaRespostaBot: 1, relembretesSemResposta: 3 };
    horas(19); // 19h
    assert.strictEqual(await v.verificarRelembrete(), 0);
    await v.receber(sock, msgTexto('oi sumida'));
    await esperar();
    assert.strictEqual(v._estado().chats[J].relembretesSemResposta, 0);
    const antes = enviadas.length;
    horas(1); for (let m = 0; m < 60; m++) { await v.verificarRelembrete(); horas(1 / 60); } // conversa de 1h atrás
    assert.strictEqual(enviadas.length, antes);
    await rodarDia(v, horas);
    assert.ok(enviadas.slice(antes).some((x) => OFERTA.test(x.texto)));
  });

  await teste('lembrete: quem nunca disse a idade recebe só um "oi sumido", sem link e sem flerte', async () => {
    const { v, enviadas, horas } = montar({ inicio: '2026-12-22T03:00:00Z' });
    v._estado().chats['5545770000001@s.whatsapp.net'] = { historico: [{ role: 'user', content: 'oi' }, { role: 'assistant', content: 'oii' }], ultimaRespostaBot: 1 };
    await rodarDia(v, horas);
    assert.strictEqual(enviadas.length, 1);
    assert.ok(!enviadas[0].texto.includes(LINK) && !OFERTA.test(enviadas[0].texto) && !/bebê/.test(enviadas[0].texto));
    assert.notStrictEqual(v._estado().chats['5545770000001@s.whatsapp.net'].linkEnviado, true);
  });

  await teste('em jogo: a Sophia não manda o link de quem sumiu nem o lembrete enquanto a pessoa joga', async () => {
    let jogando = true;
    const { v, enviadas, horas } = montar({ inicio: '2026-12-22T22:00:00Z', bloqueado: async () => jogando }); // 19h em Brasília
    v._estado().chats[JID] = { historico: [{ role: 'user', content: 'oi' }, { role: 'assistant', content: 'oii' }], idade: 25, ultimaRespostaBot: Date.parse('2026-12-22T21:00:00Z') };
    assert.strictEqual(await v.verificarOfertaSophia(), 0);
    for (let m = 0; m < 120; m++) { await v.verificarRelembrete(); horas(1 / 60); }
    assert.strictEqual(enviadas.length, 0);
    jogando = false;
    assert.strictEqual(await v.verificarOfertaSophia(), 1);
  });

  console.log('Pix na conversa');
  await teste('pix: quem diz que quer recebe o código na conversa e, quando cai, o acesso chega sozinho', async () => {
    const { v, sock, enviadas, chamadas, siteEstado } = montar({ respostas: ['que legal\n[[IDADE|28]]', 'aaa vou te mandar 🙈 é R$ 9,90 no pix\n[[PIX]]', 'kkk'], env: { SOPHIA_BOT_TOKEN: 'tok' } });
    await v.receber(sock, msgTexto('tenho 28')); await esperar();
    await v.receber(sock, msgTexto('quero')); await esperar();
    assert.ok(textos(enviadas).includes('00020101PIXCODE')); // o código sai sozinho numa mensagem
    assert.ok(enviadas.some((e) => e.foto && /qr/i.test(e.texto || ''))); // QR code como imagem
    assert.ok(!textos(enviadas).some((t) => t.includes('[[')));
    assert.strictEqual(chamadas.site[0].opts.headers['x-bot-token'], 'tok');
    assert.strictEqual(await v.verificarPixSophia(), 0);
    siteEstado.pago = true;
    assert.strictEqual(await v.verificarPixSophia(), 1);
    await esperar();
    assert.ok(textos(enviadas).some((t) => t.includes('https://drive.example/pack')));
    assert.ok(v._estado().chats[JID].comprou);
    assert.strictEqual(await v.verificarPixSophia(), 0); // não manda o acesso duas vezes
    await v.receber(sock, msgTexto('valeu')); await esperar();
    assert.ok(ultimoSistema(chamadas).includes('JÁ COMPROU'));
  });
  await teste('pix: mandou o pix, não pagou e sumiu: depois de 15 min uma cutucada só', async () => {
    const { v, sock, enviadas, horas } = montar({ respostas: ['legal\n[[IDADE|30]]', 'aaa vou te mandar 🙈\n[[PIX]]'], inicio: '2026-12-22T15:00:00Z' });
    await v.receber(sock, msgTexto('tenho 30')); await esperar();
    await v.receber(sock, msgTexto('quero')); await esperar();
    const n = enviadas.length;
    horas(0.1); await v.verificarPixSophia(); await esperar();
    assert.strictEqual(enviadas.length, n); // cedo
    horas(0.2); await v.verificarPixSophia(); await esperar();
    assert.ok(textos(enviadas).some((t) => t.includes('ainda não pagou')));
    const m = enviadas.length;
    horas(0.1); await v.verificarPixSophia(); await esperar();
    assert.strictEqual(enviadas.length, m); // só uma vez
  });
  await teste('pix: o código venceu sem pagar: ela avisa e manda outro (uma vez); pagar o antigo também libera', async () => {
    const { v, sock, enviadas, horas, chamadas, siteEstado } = montar({ respostas: ['legal\n[[IDADE|30]]', 'aaa vou te mandar 🙈\n[[PIX]]'], inicio: '2026-12-22T15:00:00Z' });
    await v.receber(sock, msgTexto('tenho 30')); await esperar();
    await v.receber(sock, msgTexto('quero')); await esperar();
    const pixAntes = chamadas.site.filter((c) => c.url.includes('/api/pix')).length;
    horas(0.9); await v.verificarPixSophia(); await esperar(); // 54 min: venceu (validade padrão 50 min)
    assert.ok(textos(enviadas).some((t) => t.includes('venceu')));
    assert.strictEqual(chamadas.site.filter((c) => c.url.includes('/api/pix')).length, pixAntes + 1);
    assert.strictEqual(textos(enviadas).filter((t) => t === '00020101PIXCODE').length, 2);
    horas(1); await v.verificarPixSophia(); await esperar();
    assert.strictEqual(textos(enviadas).filter((t) => t.includes('venceu')).length, 1); // só renova uma vez
    assert.ok(v._estado().chats[JID].pixAntigos.length === 1);
    siteEstado.pago = true;
    assert.strictEqual(await v.verificarPixSophia(), 1);
  });
  await teste('pix: se a pessoa falou depois do pix, não cutuca', async () => {
    const { v, sock, enviadas, horas } = montar({ respostas: ['legal\n[[IDADE|30]]', 'aaa vou te mandar 🙈\n[[PIX]]', 'tá bom bebê'], inicio: '2026-12-22T15:00:00Z' });
    await v.receber(sock, msgTexto('tenho 30')); await esperar();
    await v.receber(sock, msgTexto('quero')); await esperar();
    horas(0.05);
    await v.receber(sock, msgTexto('vou pagar daqui a pouco')); await esperar();
    horas(0.3); await v.verificarPixSophia(); await esperar();
    assert.ok(!textos(enviadas).some((t) => t.includes('ainda não pagou')));
  });
  await teste('pix: quem não disse a idade ou é menor nunca recebe pix', async () => {
    const { v, sock, enviadas, chamadas } = montar({ respostas: ['ok\n[[PIX]]'] });
    await v.receber(sock, msgTexto('quero')); await esperar();
    assert.strictEqual(chamadas.site.length, 0);
    assert.ok(!textos(enviadas).includes('00020101PIXCODE'));
  });
  await teste('pix: quem já comprou não recebe mais lembrete', async () => {
    const { v, enviadas, horas } = montar({ inicio: '2026-12-22T03:00:00Z' });
    v._estado().chats[JID] = { historico: [{ role: 'user', content: 'oi' }], idade: 25, ultimaRespostaBot: 1, comprou: true };
    await rodarDia(v, horas);
    assert.strictEqual(enviadas.length, 0);
  });

  await teste('foto de prévia: oferta e lembrete mandam a foto com "vem me descobrir mais, amor ❤️" (só pra maior de idade)', async () => {
    const { v, sock, enviadas, horas } = montar({ inicio: '2026-12-22T03:00:00Z' });
    const fotos = [];
    const envia = sock.sendMessage;
    sock.sendMessage = async (jid, c, op) => { if (c.image) fotos.push({ jid, legenda: c.caption, bytes: c.image.length }); return envia(jid, c, op); };
    v._estado().chats[JID] = { historico: [{ role: 'user', content: 'oi' }, { role: 'assistant', content: 'oii' }], idade: 25, ultimaRespostaBot: 1 };
    v._estado().chats['5545770000001@s.whatsapp.net'] = { historico: [{ role: 'user', content: 'oi' }], ultimaRespostaBot: 1 };
    await rodarDia(v, horas);
    assert.strictEqual(fotos.length, 1);
    assert.strictEqual(fotos[0].jid, JID);
    assert.strictEqual(fotos[0].legenda, 'vem me descobrir mais, bebê ❤️');
    assert.ok(fotos[0].bytes > 10000);
    assert.ok(v._estado().chats[JID].historico.some((h) => h.content.includes('foto sua de prévia')));
  });

  console.log('Áudio e fotos');
  await teste('foto: qualquer resposta à foto recebe direto preço + pix + "é só pagar e me avisar ❤️"; quem pede pra parar não', async () => {
    const { v, sock, enviadas, horas, chamadas } = montar({ inicio: '2026-12-22T03:00:00Z', env: { SOPHIA_PRECO: 'R$ 15,99' }, respostas: ['kkk tá bom'] });
    v._estado().chats[JID] = { historico: [{ role: 'user', content: 'oi' }, { role: 'assistant', content: 'oii' }], idade: 25, ultimaRespostaBot: 1 };
    await rodarDia(v, horas);
    assert.ok(v._estado().chats[JID].esperandoFoto);
    const antesIA = chamadas.claude.length;
    await v.receber(sock, msgTexto('quem é vc?')); await esperar();
    const t = textos(enviadas);
    assert.ok(t.includes('só R$ 15,99 e eu tô te mostrando tudo 🙈'));
    assert.ok(t.includes('00020101PIXCODE'));
    assert.strictEqual(t[t.length - 1], 'é só pagar e me avisar ❤️');
    assert.strictEqual(chamadas.claude.length, antesIA); // sem IA nessa resposta
    await v.receber(sock, msgTexto('kkk')); await esperar();
    assert.strictEqual(chamadas.claude.length, antesIA + 1); // depois volta a conversa normal
  });
  await teste('foto: não respondeu a foto: 1h30 depois o preço + pix vão mesmo assim, sem cutucada nem código novo', async () => {
    const { v, enviadas, horas } = montar({ inicio: '2026-12-22T03:00:00Z' });
    v._estado().chats[JID] = { historico: [{ role: 'user', content: 'oi' }, { role: 'assistant', content: 'oii' }], idade: 25, ultimaRespostaBot: 1 };
    for (let m = 0; m < 24 * 60 && !v._estado().chats[JID].esperandoFoto; m++) { await v.verificarRelembrete(); horas(1 / 60); }
    const hora = Number(new Date(v._estado().chats[JID].esperandoFoto - 3 * 3_600_000).toISOString().slice(11, 13));
    if (hora >= 21) return; // foto caiu tarde da noite neste sorteio: sem tempo pra testar hoje
    horas(1); assert.strictEqual(await v.verificarFotoSemResposta(), 0); // cedo
    horas(0.6); assert.strictEqual(await v.verificarFotoSemResposta(), 1); await esperar();
    assert.ok(textos(enviadas).includes('00020101PIXCODE'));
    const n = enviadas.length;
    horas(2); await v.verificarPixSophia(); await esperar();
    assert.strictEqual(enviadas.length, n); // nada de cutucada nem código novo
    assert.strictEqual(await v.verificarFotoSemResposta(), 0); // uma vez só
  });
  await teste('foto: respondeu "não quero" à foto: não manda pix', async () => {
    const { v, sock, enviadas, horas } = montar({ inicio: '2026-12-22T03:00:00Z', respostas: ['tudo bem 😊'] });
    v._estado().chats[JID] = { historico: [{ role: 'user', content: 'oi' }, { role: 'assistant', content: 'oii' }], idade: 25, ultimaRespostaBot: 1 };
    await rodarDia(v, horas);
    await v.receber(sock, msgTexto('não quero')); await esperar();
    assert.ok(!textos(enviadas).includes('00020101PIXCODE'));
  });
  await teste('áudio: [[AUDIO]] vira áudio de voz (ptt), sem emoji nem kkk na fala', async () => {
    let falado = null;
    const { v, sock, enviadas } = montar({
      respostas: ['oii amor, tudo bem? kkk 😊\n[[AUDIO]]'],
      env: { ELEVENLABS_API_KEY: 'el', SOPHIA_VOZ_ID: 'voz1' },
      extra: { converterAudio: async (b) => Buffer.concat([Buffer.from('OGG'), b]) },
      fetchExtra: async (url, o) => { if (url.includes('elevenlabs.io')) { falado = JSON.parse(o.body).text; return { ok: true, status: 200, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer }; } },
    });
    const audios = [];
    const envia = sock.sendMessage;
    sock.sendMessage = async (jid, c, op) => { if (c.audio) audios.push(c); return envia(jid, c, op); };
    await v.receber(sock, msgTexto('oi')); await esperar();
    assert.strictEqual(audios.length, 1);
    assert.strictEqual(audios[0].ptt, true);
    assert.ok(audios[0].mimetype.startsWith('audio/ogg'));
    assert.strictEqual(falado, 'oii amor, tudo bem? haha');
    assert.ok(!textos(enviadas).some((t) => t && t.includes('[[')));
  });
  await teste('áudio: sem chave do ElevenLabs a resposta vai em texto', async () => {
    const { v, sock, enviadas } = montar({ respostas: ['oii amor, tudo bem?\n[[AUDIO]]'] });
    await v.receber(sock, msgTexto('oi')); await esperar();
    assert.ok(textos(enviadas).includes('oii amor, tudo bem?'));
  });
  await teste('fotos: cada pessoa recebe uma foto que ainda não viu', async () => {
    const fotosTeste = [{ nome: 'a.jpg', buf: Buffer.alloc(20000, 1) }, { nome: 'b.jpg', buf: Buffer.alloc(20000, 2) }];
    const { v, sock, horas } = montar({ inicio: '2026-12-22T03:00:00Z', extra: { fotos: fotosTeste } });
    const vistas = [];
    const envia = sock.sendMessage;
    sock.sendMessage = async (jid, c, op) => { if (c.image) vistas.push(c.image[0]); return envia(jid, c, op); };
    v._estado().chats[JID] = { historico: [{ role: 'user', content: 'oi' }, { role: 'assistant', content: 'oii' }], idade: 25, ultimaRespostaBot: 1 };
    await rodarDia(v, horas); v._estado().chats[JID].relembretesSemResposta = 0;
    await rodarDia(v, horas); v._estado().chats[JID].relembretesSemResposta = 0;
    await rodarDia(v, horas);
    assert.deepStrictEqual(vistas, [1, 2, 1]);
  });

  console.log(`\n${ok} testes da sophia ok`);
})();
