'use strict';
// Exemplos prontos (imagens e vídeos reais feitos pelo dono) que o atendente pode mandar.
// A lista fica em src/vendas/exemplos/exemplos.json: [{ "chave": "motion", "arquivo": "motion.mp4", "descricao": "...", "legenda": "..." }]
// Só entra na lista quem tem o arquivo na pasta.
const fs = require('fs');
const path = require('path');

function carregarExemplos(dir) {
  try {
    const lista = JSON.parse(fs.readFileSync(path.join(dir, 'exemplos.json'), 'utf8'));
    return lista
      .filter((e) => e && e.chave && e.arquivo && fs.existsSync(path.join(dir, e.arquivo)))
      .map((e) => ({
        chave: String(e.chave),
        arquivo: path.join(dir, e.arquivo),
        tipo: /\.(mp4|mov|webm)$/i.test(e.arquivo) ? 'video' : 'imagem',
        ramo: e.ramo === 'geral' ? 'geral' : 'imobiliario',
        descricao: String(e.descricao || e.chave),
        legenda: String(e.legenda || ''),
      }));
  } catch (e) { return []; }
}

module.exports = { carregarExemplos };
