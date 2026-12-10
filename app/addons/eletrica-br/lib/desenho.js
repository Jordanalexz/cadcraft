/* SPDX-License-Identifier: Apache-2.0 */
/**
 * desenho.js — o que o add-on Elétrica BR desenha na planta de circuitos (fase 5), sem DOM:
 *   rota    uma spline tracejada por circuito, do quadro pelos pontos (como as rotas do Piracanjuba: splines DASHED, cor 6,
 *           desenhadas à mão do quadro até as tomadas); o comprimento do circuito passa a ser medido nela
 *   rótulo  o bloco E-ROTA DE CABOS em cada ponto: CIRCUITO2 = "C.x", BITOLA = "#2,5mm²" e o estado de visibilidade pela
 *           alimentação (1F-N-PE, 2F-PE, 3F-PE)
 * As funções devolvem entidades prontas para doc.add; main.js marca cada uma com { k:'ger', parte, circ }.
 */
import { fitSpline, points as pontosDaSpline } from '../../../spline.js';

/** O estado de visibilidade do E-ROTA DE CABOS para cada alimentação. */
export const ESTADO_ROTULO = { 'F+N+T': '1F-N-PE', 'F+N': '1F-N', '2F+T': '2F-PE', '3F+T': '3F-PE', '3F+N+T': '3F-N-PE' };

/** Onde o rótulo fica em relação ao ponto, em unidades do bloco do rótulo (o mais comum no Piracanjuba: −0,30; −0,21 a 0,864). */
export const DESLOC_ROTULO = { x: -0.35, y: -0.24 };

const manhattan = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

/** Os pontos na ordem da rota: do início ao mais perto e daí de vizinho em vizinho (a mesma ordem de auto.comprimento). */
export function cadeia(inicio, pts) {
  const livres = new Set(pts), out = [];
  let at = inicio;
  while (livres.size) {
    let best = null;
    for (const p of livres) if (!best || manhattan(p, at) < manhattan(best, at)) best = p;
    out.push(best); at = best; livres.delete(best);
  }
  return out;
}

/** O ponto da caixa do quadro mais perto do alvo: a rota sai da borda do quadro, não do meio dele. */
export function saidaDoQuadro(caixa, centro, alvo) {
  if (!caixa || !(caixa.minX <= caixa.maxX)) return { x: centro.x, y: centro.y };
  const cl = (v, a, b) => Math.min(Math.max(v, a), b);
  return { x: cl(alvo.x, caixa.minX, caixa.maxX), y: cl(alvo.y, caixa.minY, caixa.maxY) };
}

/**
 * A rota de um circuito: uma spline pelos pontos de passagem (saída do quadro e os pontos na ordem da cadeia), com uma leve
 * curva entre cada par (meio do trecho deslocado 12 % do comprimento, alternando o lado), como as rotas feitas à mão.
 * estilo: { layer, color, lt, lts }. → entidade spline, ou null com menos de dois pontos.
 */
export function rota(passagem, estilo = {}) {
  const pts = passagem.filter((p, i) => i === 0 || Math.hypot(p.x - passagem[i - 1].x, p.y - passagem[i - 1].y) > 1e-9);
  if (pts.length < 2) return null;
  const fit = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy), s = i % 2 ? 1 : -1;
    fit.push({ x: (a.x + b.x) / 2 - (dy / L) * L * 0.12 * s, y: (a.y + b.y) / 2 + (dx / L) * L * 0.12 * s }, b);
  }
  const sp = fitSpline(fit);
  if (!sp) return null;
  const e = { ...sp, type: 'spline' };
  if (estilo.layer) e.layer = estilo.layer;
  if (estilo.color !== null && estilo.color !== undefined) e.color = estilo.color;
  if (estilo.lt) e.lt = estilo.lt;
  if (estilo.lts) e.lts = estilo.lts;
  return e;
}

/** O comprimento de uma spline ou polilinha (unidades do desenho). */
export function comprimentoDe(e) {
  let pts = null;
  if (e?.type === 'spline') pts = pontosDaSpline(e, { tol: 1e-3 });
  else if (e?.type === 'poly') pts = e.pts;
  else if (e?.type === 'line') pts = [{ x: e.x1, y: e.y1 }, { x: e.x2, y: e.y2 }];
  if (!pts || pts.length < 2) return 0;
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  return L;
}

/**
 * O estilo das rotas já desenhadas na planta: a spline (ou polilinha) tracejada mais comum; sem nenhuma, o padrão da
 * Extratech (camada _ELE-ROTA CABOS, cor 6, DASHED, escala 0,3).
 */
export function estiloRota(entidades) {
  const conta = new Map();
  for (const e of entidades) {
    if (!e || (e.type !== 'spline' && e.type !== 'poly') || !/dash|trac/i.test(e.lt || '')) continue;
    const k = [e.layer, e.color, e.lt, e.lts].join('|');
    const c = conta.get(k) || { n: 0, e };
    c.n++; conta.set(k, c);
  }
  const best = [...conta.values()].sort((a, b) => b.n - a.n)[0];
  if (best) return { layer: best.e.layer, color: best.e.color ?? null, lt: best.e.lt, lts: best.e.lts || 0.3 };
  return { layer: '_ELE-ROTA CABOS', color: 6, lt: 'DASHED', lts: 0.3 };
}

/** A bitola como no rótulo do Piracanjuba: 2,5 → "#2,5mm²"; 4 → "#4,0mm²"; 16 → "#16,0mm²". */
export const bitolaTxt = (secao) => (secao == null ? '#—' : '#' + Number(secao).toFixed(1).replace('.', ',') + 'mm²');

/** Onde pôr o rótulo de um ponto, na escala do modelo do rótulo. */
export function lugarDoRotulo(p, modelo) {
  const s = Math.abs(modelo?.sy ?? 0.864);
  return { x: p.x + DESLOC_ROTULO.x * s, y: p.y + DESLOC_ROTULO.y * s };
}
