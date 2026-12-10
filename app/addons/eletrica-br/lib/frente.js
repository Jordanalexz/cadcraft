/* SPDX-License-Identifier: Apache-2.0 */
/**
 * frente.js — a vista frontal do quadro (montagem), complemento do unifilar (add-on Elétrica BR), sem DOM.
 *
 * Um desenho leve, para não pesar o DWG nem o PDF: a caixa com uma leve profundidade (quatro linhas nos cantos), um trilho
 * por fileira, os dispositivos em retângulos com a alavanca vermelha (um preenchimento sólido por polo) e a etiqueta
 * ("C20"), o DPS, o IDR e as barras de neutro (azul) e terra (verde). Tudo em milímetros de prancha: um módulo DIN vale
 * 6 mm (o real é 18 mm, então a vista sai a 1:3).
 *
 *   montar(res, q, opts) → { entities, w, h }: as entidades de um bloco com a base no canto inferior esquerdo da caixa
 *     res: o quadro calculado (dimensionamento.quadro): linhas[], djGeral; q: o cabeçalho do quadro { nome, tensao, sistema }
 */
import { posicoes, polosDe, textoTensao } from './unifilar.js';

const M = 6;          // largura de um módulo
const H = 26;         // altura de um dispositivo
const FILA = 36;      // distância entre fileiras
const MARGEM = 14;    // da caixa às fileiras
const COR = { caixa: 8, corpo: 7, alavanca: 1, dps: 1, trilho: 9, neutro: 5, terra: 3, texto: 7 };

const ret = (x, y, w, h, color, layer) => ({ type: 'poly', closed: true, pts: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }], color, layer });
const cheio = (x, y, w, h, color, layer) => ({ type: 'hatch', solid: true, loops: [[x, y, x + w, y, x + w, y + h, x, y + h]], color, layer });
const linha = (x1, y1, x2, y2, color, layer) => ({ type: 'line', x1, y1, x2, y2, color, layer });
const texto = (x, y, h, s, color, layer, rot = 0) => ({ type: 'text', x, y, h, s, rot, ha: 'center', va: 'middle', color, layer });

/** Um dispositivo de `n` módulos com o canto inferior esquerdo em (x, y). */
function dispositivo(out, x, y, n, rotulo, layer, { vermelho = false, sobre = '' } = {}) {
  const w = n * M;
  if (vermelho) out.push(cheio(x, y + 6, w, H - 12, COR.dps, layer));
  out.push(ret(x, y, w, H, COR.corpo, layer));
  out.push(linha(x, y + 5, x + w, y + 5, COR.corpo, layer), linha(x, y + H - 5, x + w, y + H - 5, COR.corpo, layer));   // bornes
  if (!vermelho) for (let i = 0; i < n; i++) out.push(cheio(x + i * M + 1.2, y + 6.5, M - 2.4, 4.5, COR.alavanca, layer));   // alavancas
  const linhas = String(rotulo).split('\n');
  if (n === 1 && linhas.length === 1) out.push(texto(x + w / 2, y + H / 2 + 2.5, 2.2, rotulo, COR.texto, layer, Math.PI / 2));
  else linhas.forEach((s, i) => out.push(texto(x + w / 2, y + H / 2 + 3 + (linhas.length - 1) * 1.4 - i * 2.8, 2.2, s, COR.texto, layer)));
  if (sobre) out.push(texto(x + w / 2, y + H + 2.5, 1.6, sobre, COR.texto, layer));
}

/** As fileiras: a primeira com geral, DPS e o DR geral; depois os circuitos, cada DR próprio ao lado do disjuntor dele. */
export function fileiras(res, q, max = 24) {
  const pg = polosDe(q.sistema === 'F+N' ? 'F+N+T' : '3F+T');
  const pos = posicoes(res.linhas, q.sistema, res.djGeral);
  const topo = [{ n: Number(pg.polos[0]), rotulo: 'C' + (res.djGeral ?? '?'), sobre: 'GERAL' }, { n: pg.polos === '3P' ? 4 : 2, rotulo: 'DPS', dps: true }];
  for (const p of pos) if (p.k === 'dr') topo.push({ n: p.polos === '4P' ? 4 : 2, rotulo: `IDR\n${p.in}A\n30mA`, sobre: 'DR GERAL' });
  const out = [topo];
  let atual = [], usados = 0;
  const fecha = () => { if (atual.length) out.push(atual); atual = []; usados = 0; };
  for (const p of pos) {
    if (p.k === 'dr') continue;
    const l = p.linha, n = Number(polosDe(l.alim).polos[0]), nd = p.dr ? (p.dr.polos === '4P' ? 4 : 2) : 0;
    if (usados + n + nd > max) fecha();
    if (nd) atual.push({ n: nd, rotulo: `IDR\n${p.dr.in}A\n30mA`, sobre: '' });
    atual.push({ n, rotulo: (l.curva || 'C') + (l.dj ?? '?'), sobre: l.id });
    usados += n + nd;
  }
  fecha();
  return out;
}

/** A vista frontal inteira. → { entities, w, h } */
export function montar(res, q, { max = 24, layer = '0' } = {}) {
  const filas = fileiras(res, q, max);
  const larg = Math.max(...filas.map((f) => f.reduce((a, d) => a + d.n, 0) + Math.max(0, f.length - 1) * 0.5)) * M;
  const W = larg + 2 * MARGEM, Hc = filas.length * FILA + 30;
  const out = [];
  // a caixa: o contorno, o fundo um pouco para dentro e os cantos ligados (a profundidade)
  const p = 5;
  out.push(ret(0, 0, W, Hc, COR.caixa, layer), ret(p, p, W - 2 * p, Hc - 2 * p, COR.caixa, layer));
  out.push(linha(0, 0, p, p, COR.caixa, layer), linha(W, 0, W - p, p, COR.caixa, layer), linha(W, Hc, W - p, Hc - p, COR.caixa, layer), linha(0, Hc, p, Hc - p, COR.caixa, layer));
  // as fileiras, de cima para baixo
  filas.forEach((f, i) => {
    const y = Hc - 12 - (i + 1) * FILA + (FILA - H) / 2;
    let x = MARGEM;
    const vaos = [];   // o trilho DIN só aparece entre os dispositivos (nada tem preenchimento: ele não pode cruzá-los)
    let livre = MARGEM - 3;
    for (const d of f) { vaos.push([livre, x]); dispositivo(out, x, y, d.n, d.rotulo, layer, { vermelho: !!d.dps, sobre: d.sobre }); x += d.n * M; livre = x; x += 0.5 * M; }
    vaos.push([livre, MARGEM + larg + 3]);
    for (const [a, b] of vaos) if (b - a > 0.05) out.push(linha(a, y + H / 2 - 2, b, y + H / 2 - 2, COR.trilho, layer), linha(a, y + H / 2 + 2, b, y + H / 2 + 2, COR.trilho, layer));
    out.push(linha(MARGEM - 3, y + H / 2 - 2, MARGEM - 3, y + H / 2 + 2, COR.trilho, layer), linha(MARGEM + larg + 3, y + H / 2 - 2, MARGEM + larg + 3, y + H / 2 + 2, COR.trilho, layer));
  });
  // barras de neutro e terra, embaixo
  const bw = Math.min(40, (W - 3 * MARGEM) / 2);
  out.push(cheio(MARGEM, 10, bw, 3, COR.neutro, layer), texto(MARGEM + bw / 2, 17, 2.2, 'N', COR.neutro, layer));
  out.push(cheio(W - MARGEM - bw, 10, bw, 3, COR.terra, layer), texto(W - MARGEM - bw / 2, 17, 2.2, 'PE', COR.terra, layer));
  // o título
  out.push(texto(W / 2, Hc + 8, 3.5, `${q.nome || 'QDG'} - ${textoTensao(q)}`, COR.texto, layer));
  out.push(texto(W / 2, -6, 2, 'VISTA FRONTAL - SEM ESCALA', COR.texto, layer));
  return { entities: out, w: W, h: Hc };
}
