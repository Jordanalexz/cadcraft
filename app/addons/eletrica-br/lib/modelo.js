/* SPDX-License-Identifier: Apache-2.0 */
/**
 * modelo.js — o projeto elétrico guardado no desenho (add-on Elétrica BR). Sem DOM.
 *
 * Tudo fica nos dados do add-on (xdata CC_ELETRICA_BR, api.data), que passam por DWG e DXF:
 *   quadro    o insert do bloco de quadro     { k:'qd', nome, tensao, sistema, reserva, local, instalacao, dist, isolAlim, djGeral?, caboAlim?, … }
 *   circuito  um POINT na camada _BR-DADOS    { k:'circ', quadro, id, desc, tipo, alim, fases, va?, vaMan?, fp, isol, curva, dr, djMan?, caboMan?, distMan?, demanda, ncabos }
 *   ponto     o insert de cada tomada/luz      { k:'pt', papel, va, circ }
 *   gerado    o que o add-on desenhou          { k:'ger', parte, circ? }   (regenerar apaga só estes)
 * `dados(e)` lê os dados de uma entidade (api.data.get), para este módulo não depender da API.
 */
export const CAMADA_DADOS = '_BR-DADOS';

/** O projeto no espaço dado (o modelo, por padrão). → { quadros[], circuitos[], pontos[], gerados[] }, cada um { id, e, d }. */
export function ler(entidades, dados) {
  const out = { quadros: [], circuitos: [], pontos: [], gerados: [] };
  for (const e of entidades) {
    if (!e || !e.xd) continue;
    let d = null;
    try { d = dados(e); } catch { d = null; }
    if (!d || typeof d !== 'object') continue;
    const item = { id: e.id, e, d };
    if (d.k === 'qd') out.quadros.push(item);
    else if (d.k === 'circ') out.circuitos.push(item);
    else if (d.k === 'pt') out.pontos.push(item);
    else if (d.k === 'ger') out.gerados.push(item);
  }
  out.circuitos.sort((a, b) => ordem(a.d.id) - ordem(b.d.id) || String(a.d.id).localeCompare(String(b.d.id)));
  return out;
}

/** "C.12" → 12; sem número → um valor alto, para ir ao fim. */
export const ordem = (id) => { const m = /(\d+)\s*$/.exec(String(id || '')); return m ? Number(m[1]) : 1e9; };

/** O quadro de nome dado (o primeiro que não é cópia), ou o único que houver. */
export function quadroDe(m, nome) {
  const prim = m.quadros.filter((q) => !q.d.copia);
  if (nome) return prim.find((q) => q.d.nome === nome) || m.quadros.find((q) => q.d.nome === nome) || null;
  return prim[0] || m.quadros[0] || null;
}

/**
 * Os circuitos de um quadro, prontos para o dimensionamento: a potência é a soma dos pontos do circuito (VA), ou a potência
 * digitada no circuito quando ele não tem pontos (um quadro de terceiros, por exemplo); vaMan vence as duas.
 * `dist` (m) vem de `distancias` (Map id → metros medidos nas rotas) quando houver.
 */
export function circuitosDoQuadro(m, nome, distancias = new Map()) {
  const soma = new Map(), conta = new Map();
  for (const p of m.pontos) {
    const c = p.d.circ;
    if (!c) continue;
    soma.set(c, (soma.get(c) || 0) + (Number(p.d.va) || 0));
    conta.set(c, (conta.get(c) || 0) + 1);
  }
  return m.circuitos.filter((c) => (c.d.quadro || '') === (nome || c.d.quadro || '')).map((c) => {
    const d = c.d;
    const pontos = conta.get(d.id) || 0;
    const va = pontos ? soma.get(d.id) : Number(d.va) || 0;
    const dist = distancias.get(d.id);
    return { ...d, va, pontos, ...(dist != null && d.distMan == null ? { dist } : {}), _ent: c.id };
  });
}

/** Os pontos sem circuito, ou de um circuito que não existe. */
export function pontosSoltos(m) {
  const ids = new Set(m.circuitos.map((c) => c.d.id));
  return m.pontos.filter((p) => !p.d.circ || !ids.has(p.d.circ));
}

/** O próximo nome livre de circuito: C.1, C.2… */
export function proximoCircuito(m) {
  const n = m.circuitos.reduce((a, c) => Math.max(a, ordem(c.d.id) < 1e9 ? ordem(c.d.id) : 0), 0);
  return 'C.' + (n + 1);
}

/**
 * Papéis da biblioteca e os nomes de bloco que os sugerem (os blocos da Extratech primeiro). Um nome é comparado sem acento
 * e sem caixa; o primeiro bloco do desenho que casa com um padrão é a sugestão.
 */
export const PAPEIS = {
  luminaria: [/^ilumina[cç][aã]o$/, /lumin/, /ilum/, /lamp/],
  tomada: [/^e-pf-mono$/, /tomada/, /^e-pf/, /pf-mono/],
  rotulo: [/^e-rota de cabos$/, /rota de cabos/],
  quadro: [/^quadro novo$/, /^e-quadro/, /quadro/, /\bqd/],
  circuito: [/^circuito$/],
  dps: [/^e-dps$/, /dps/],
  neutro: [/^e-neutro$/, /neutro/],
  terra: [/^e-terra$/, /^terra$/],
  txtqd: [/^e-txt qd$/],
  subida: [/^subida descida passante/, /subida/],
  haste: [/^spdahaste$/, /haste/, /caixa de inspe/],
  interlig: [/^spdainterlig$/, /interlig/],
};
const semAcento = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** Sugestão de bloco para cada papel, a partir dos nomes de bloco do desenho (os anônimos *U… e *D… ficam de fora). */
export function sugerirBiblioteca(nomes) {
  const lista = [...nomes].filter((n) => n && !/^\*/.test(n));
  const out = {};
  for (const [papel, pads] of Object.entries(PAPEIS)) {
    for (const p of pads) {
      const re = new RegExp(p.source.normalize('NFD').replace(/[̀-ͯ]/g, ''), p.flags);
      const hit = lista.find((n) => re.test(semAcento(n)));
      if (hit) { out[papel] = hit; break; }
    }
  }
  return out;
}

/** A escala usual de um bloco no desenho: a do primeiro insert dele que houver (1 quando não há). */
export function escalaDe(entidades, bloco) {
  for (const e of entidades) if (e.type === 'insert' && e.block === bloco) return { sx: e.sx || 1, sy: e.sy || 1 };
  return { sx: 1, sy: 1 };
}
