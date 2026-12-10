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
import { entityBounds } from '../../../geom.js';

export const CAMADA_DADOS = '_BR-DADOS';

/** O projeto no espaço dado (o modelo, por padrão). → { quadros[], circuitos[], pontos[], gerados[] }, cada um { id, e, d, p },
 *  com p = onde o símbolo aparece (o ponto de inserção, salvo nos blocos invólucro; ver `deslocamento`). */
export function ler(entidades, dados, blocks = null) {
  const cache = new Map();
  const out = { quadros: [], circuitos: [], pontos: [], gerados: [] };
  for (const e of entidades) {
    if (!e || !e.xd) continue;
    let d = null;
    try { d = dados(e); } catch { d = null; }
    if (!d || typeof d !== 'object') continue;
    const item = { id: e.id, e, d, p: posicao(e, blocks, cache) };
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
 * e sem caixa. Só vale um bloco que já aparece no espaço do modelo (direto, ou como cópia *U… de um bloco dinâmico): no DWG
 * da Extratech o bloco "QUADRO NOVO" é um invólucro 20× maior e fora do ponto base; o quadro desenhado na planta é o
 * E-QUADRO dinâmico. A sugestão é um MODELO: um insert de exemplo, copiado (bloco, escala, camada, cor) em cada ponto novo.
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

/** O nome "de verdade" do bloco de um insert: o do bloco dinâmico, para uma cópia *U…; o próprio nome nos outros. */
export const nomeDe = (blocks, nome) => blocks?.get?.(nome)?.dyn?.of || nome;

/** Os inserts do espaço do modelo por nome de bloco (as cópias *U… contam no bloco dinâmico delas). */
export function usosNoModelo(entidades, blocks) {
  const out = new Map();
  for (const e of entidades) {
    if (!e || e.type !== 'insert') continue;
    const n = nomeDe(blocks, e.block);
    if (!out.has(n)) out.set(n, []);
    out.get(n).push(e);
  }
  return out;
}

/** O modelo a copiar de um insert: o bloco (a cópia *U… inclusive), escala, giro, camada e cor. */
export function modeloDe(e, blocks) {
  const m = { bloco: e.block, nome: nomeDe(blocks, e.block), sx: e.sx ?? 1, sy: e.sy ?? 1, sz: e.sz ?? undefined, rot: e.rot || 0, layer: e.layer, color: e.color ?? null, ...(e.attrs ? { attrs: { ...e.attrs } } : {}) };
  const d = deslocamento(e, blocks);
  if (d) m.desloc = d;
  return m;
}

/**
 * Blocos "invólucro" (o `iluminação` da Extratech guarda o símbolo 481 unidades longe da base) desenham o símbolo longe do
 * ponto de inserção. Devolve o centro do desenho em relação à base, sem o giro do exemplo, para o ponto novo cair onde se
 * clicou; null quando o ponto de inserção já está dentro (ou perto) do símbolo.
 */
export function deslocamento(e, blocks) {
  if (!blocks?.get?.(e.block)) return null;
  const b = entityBounds(e, blocks);
  if (!(b.minX <= b.maxX && b.minY <= b.maxY)) return null;
  const tam = Math.max(b.maxX - b.minX, b.maxY - b.minY, 1e-9);
  const fora = Math.max(b.minX - e.x, e.x - b.maxX, b.minY - e.y, e.y - b.maxY);
  if (fora <= tam) return null;
  const dx = (b.minX + b.maxX) / 2 - e.x, dy = (b.minY + b.maxY) / 2 - e.y, r = -(e.rot || 0);
  return { x: dx * Math.cos(r) - dy * Math.sin(r), y: dx * Math.sin(r) + dy * Math.cos(r) };
}

/** O exemplo mais comum (mesmo bloco e escala) entre os inserts de um bloco. */
function exemplo(lista) {
  const conta = new Map();
  for (const e of lista) { const k = e.block + '|' + (e.sx ?? 1).toFixed(6); conta.set(k, [...(conta.get(k) || []), e]); }
  return [...conta.values()].sort((a, b) => b.length - a.length)[0][0];
}

/** Sugestão de modelo para cada papel: o bloco usado na planta cujo nome casa com o papel. → { papel: modelo } */
export function sugerirBiblioteca(entidades, blocks) {
  const usos = usosNoModelo(entidades, blocks);
  const nomes = [...usos.keys()].filter((n) => n && !/^\*/.test(n));
  const out = {};
  for (const [papel, pads] of Object.entries(PAPEIS)) {
    for (const p of pads) {
      const re = new RegExp(p.source.normalize('NFD').replace(/[̀-ͯ]/g, ''), p.flags);
      const hit = nomes.find((n) => re.test(semAcento(n)));
      if (hit) { out[papel] = modeloDe(exemplo(usos.get(hit)), blocks); break; }
    }
  }
  return out;
}

/** Onde o símbolo de um insert aparece: o ponto de inserção mais o deslocamento do bloco (girado e na escala do insert). */
export function posicao(e, blocks, cache = null) {
  if (e.type !== 'insert' || !blocks) return { x: e.x, y: e.y };
  const k = [e.block, e.sx ?? 1, e.sy ?? 1, e.rot || 0].join('|');
  let d = cache?.get(k);
  if (d === undefined) { d = deslocamento({ ...e, x: 0, y: 0 }, blocks); cache?.set(k, d); }
  if (!d) return { x: e.x, y: e.y };
  const r = e.rot || 0;
  return { x: e.x + d.x * Math.cos(r) - d.y * Math.sin(r), y: e.y + d.x * Math.sin(r) + d.y * Math.cos(r) };
}

/** Um insert novo copiado do modelo, com o símbolo em p e um giro a mais. Com `blocks`, um modelo gravado antes do
 *  campo `desloc` ganha o deslocamento na hora. */
export function insertDoModelo(m, p, giro = 0, blocks = null) {
  const rot = (m.rot || 0) + giro;
  const d = m.desloc !== undefined ? m.desloc : blocks ? deslocamento({ type: 'insert', block: m.bloco, x: 0, y: 0, sx: m.sx, sy: m.sy, sz: m.sz, rot: m.rot || 0 }, blocks) : null;
  const x = d ? p.x - (d.x * Math.cos(rot) - d.y * Math.sin(rot)) : p.x;
  const y = d ? p.y - (d.x * Math.sin(rot) + d.y * Math.cos(rot)) : p.y;
  const e = { type: 'insert', block: m.bloco, x, y, sx: m.sx, sy: m.sy, rot };
  if (m.sz !== undefined) e.sz = m.sz;
  if (m.layer) e.layer = m.layer;
  if (m.color !== null && m.color !== undefined) e.color = m.color;
  if (m.attrs) e.attrs = { ...m.attrs };
  return e;
}
