/* SPDX-License-Identifier: Apache-2.0 */
/**
 * dimensionamento.js — o cálculo do quadro de cargas (add-on Elétrica BR). Puro: sem DOM, sem desenho.
 *
 * Reproduz a planilha de quadro de cargas da Extratech (aba QDG), com três mudanças combinadas com o usuário:
 *   - o disjuntor sai sozinho: o menor comercial ≥ I-calc e ≥ o mínimo do tipo de circuito (20 A para tomadas e iluminação);
 *   - o cabo é o menor cuja capacidade Iz (NBR 5410 Tabelas 36/37, B1, 3 condutores) seja ≥ o disjuntor (In ≤ Iz, 5.3.4),
 *     respeitada a seção mínima da Tabela 47; a planilha usava uma tabela disjuntor → cabo que dava 4 mm² para 20 A;
 *   - a queda de tensão usa a tensão fase-neutro nos circuitos F+N+T (a coluna AH da planilha testava "F+N" e dava #DIV/0!).
 * Todo valor calculado pode ser trocado à mão (vaMan, djMan, caboMan, distMan); o valor manual vence.
 *
 *   circuito(c, q)            → { va, w, i, dj, secao, iz, k, dist, dv, fases:{R,S,T}, avisos[] }
 *   quadro(circs, q)          → { linhas[], fases, instalada, demandada, reserva, demandaMax, ib, djGeral, balanc, fp, alimentador, avisos[] }
 *   (cada linha traz `fases` = VA por fase {R,S,T} e `fasesTxt` = as fases marcadas, 'RST')
 *   balancear(circs)          → Map id → 'R'|'S'|'T' para os circuitos monofásicos sem fase fixada, o mais pesado primeiro na fase mais leve
 */
import { DISJUNTORES, SECOES, IZ, K, TIPOS, ALIMENTACOES, QUADRO_PADRAO, CIRCUITO_PADRAO, secaoTerra } from './tabelas.js';

const R3 = Math.sqrt(3);
export const FASES = ['R', 'S', 'T'];

/** Tensões do quadro: fase-fase e fase-neutro (V). Um quadro F+N tem só a tensão dada. */
export function tensoes(q = {}) {
  const v = q.tensao || QUADRO_PADRAO.tensao;
  return q.sistema === 'F+N' ? { vll: v, vfn: v } : { vll: v, vfn: v / R3 };
}

/** I-calc (A) de uma potência aparente (VA) pela alimentação: F+N+T fase-neutro, 2F+T fase-fase, 3F+T trifásica. */
export function corrente(va, alim, q) {
  const { vll, vfn } = tensoes(q);
  if (alim === '2F+T') return va / vll;
  if (alim === '3F+T' || alim === '3F+N+T') return va / vll / R3;
  return va / vfn;
}

/** O menor disjuntor comercial ≥ i e ≥ min (null quando passa do maior da lista). */
export function disjuntor(i, min = 0) {
  return DISJUNTORES.find((d) => d >= i - 1e-9 && d >= min) ?? null;
}

/** O menor cabo com Iz ≥ In e seção ≥ secMin, na isolação dada (PVC ou EPR). → { secao, iz } ou null (fora da tabela). */
export function caboPara(inom, isol = 'PVC', secMin = 0) {
  const t = IZ[isol] || IZ.PVC;
  for (const s of SECOES) if (s >= secMin - 1e-9 && t[s] >= inom - 1e-9) return { secao: s, iz: t[s] };
  return null;
}

/** Queda de tensão em % : I · L · K / V / n / 1000 × 100 (L em metros, K da tabela, n cabos por fase). */
export function quedaPct(i, dist, secao, v, n = 1) {
  const k = K[secao];
  if (!k || !(v > 0) || !(n > 0)) return null;
  return (i * dist * k) / v / n / 1000 * 100;
}

/** As fases marcadas de um circuito, como lista: 'RST' → ['R','S','T']; vazio → []. */
export const fasesDe = (f) => FASES.filter((x) => String(f || '').toUpperCase().includes(x));

/** Um circuito dimensionado. c: { id, desc, tipo, alim, fases, va|vaMan, fp, isol, curva, demanda, ncabos, dist|distMan, djMan, caboMan, dr }. */
export function circuito(c0, q0 = {}) {
  const c = { ...CIRCUITO_PADRAO, ...c0 }, q = { ...QUADRO_PADRAO, ...q0 };
  const avisos = [];
  const va = num(c.vaMan) ?? num(c.va) ?? 0;
  const nf = ALIMENTACOES[c.alim] ?? 1;
  const marcadas = fasesDe(c.fases);
  if (marcadas.length && marcadas.length !== nf) avisos.push({ cod: 'fases', n: nf, tem: marcadas.length });
  const fases = { R: 0, S: 0, T: 0 };
  for (const f of marcadas) fases[f] = va / marcadas.length;
  const i = corrente(va, c.alim, q);
  const tipo = TIPOS[c.tipo] || TIPOS.forca;
  const djAuto = disjuntor(i, tipo.djMin);
  const dj = num(c.djMan) ?? djAuto;
  if (dj == null) avisos.push({ cod: 'dj.fora' });
  else if (dj < i - 1e-9) avisos.push({ cod: 'dj.menor', dj, i });
  const auto = dj == null ? null : caboPara(dj, c.isol, tipo.secMin);
  const secao = num(c.caboMan) ?? auto?.secao ?? null;
  const iz = secao != null ? (IZ[c.isol] || IZ.PVC)[secao] ?? null : null;
  if (secao == null) avisos.push({ cod: 'cabo.fora' });
  else if (iz != null && dj != null && dj > iz + 1e-9) avisos.push({ cod: 'in.iz', dj, iz });   // In ≤ Iz (NBR 5410 5.3.4)
  if (secao != null && secao < tipo.secMin) avisos.push({ cod: 'secao.min', secao, min: tipo.secMin });   // Tabela 47
  const { vll, vfn } = tensoes(q);
  const v = c.alim === 'F+N+T' ? vfn : vll;
  const dist = num(c.distMan) ?? num(c.dist) ?? q.dist;
  const dv = secao != null ? quedaPct(i, dist, secao, v, c.ncabos || 1) : null;
  if (dv != null && dv > (q.quedaMax ?? 4) + 1e-9) avisos.push({ cod: 'queda', dv, max: q.quedaMax ?? 4 });   // 6.2.7.2: terminal ≤ 4 %
  const dem = num(c.demanda) ?? 1;
  const demandadas = { R: fases.R * dem, S: fases.S * dem, T: fases.T * dem };
  return { ...c, fasesTxt: marcadas.join(''), va, w: va * (num(c.fp) ?? 0.92), i, dj, djAuto, secao, iz, k: secao != null ? K[secao] ?? null : null, dist, v, dv, fases, demandadas, avisos };
}

/**
 * O quadro inteiro: cada circuito dimensionado, as somas por fase, o cabeçalho da aba QDG e o alimentador.
 *   carga instalada  = Σ VA                       (I11)
 *   fd               = Σ VA demandado / Σ VA       (G10 = AC30)
 *   carga demandada  = instalada × fd             (I10)
 *   reserva          = demandada × reserva        (I9, 20 %)
 *   demanda máxima   = demandada + reserva        (I8)
 *   Ib               = (fase mais carregada × nº de fases × fd + reserva) / V / (√3 se 3F)   (I7)
 *   balanceamento    = média / máxima das fases   (I12)
 *   FP               = Σ W / Σ VA das fases       (I13)
 */
export function quadro(circs, q0 = {}) {
  const q = { ...QUADRO_PADRAO, ...q0 };
  const linhas = circs.map((c) => circuito(c, q));
  const fases = { R: 0, S: 0, T: 0 }, dem = { R: 0, S: 0, T: 0 };
  for (const l of linhas) for (const f of FASES) { fases[f] += l.fases[f]; dem[f] += l.demandadas[f]; }
  const somaF = fases.R + fases.S + fases.T, somaD = dem.R + dem.S + dem.T;
  const instalada = linhas.reduce((a, l) => a + l.va, 0);
  const w = linhas.reduce((a, l) => a + l.w, 0);
  const fd = somaF > 0 ? somaD / somaF : 1;
  const demandada = instalada * fd;
  const reserva = demandada * (q.reserva ?? 0.2);
  const demandaMax = demandada + reserva;
  const nfq = q.sistema === '3F' ? 3 : q.sistema === '2F' ? 2 : 1;
  const maxF = Math.max(fases.R, fases.S, fases.T);
  const ib = (maxF * nfq * fd + reserva) / (q.tensao || 380) / (q.sistema === '3F' ? R3 : 1);
  const djGeral = num(q.djGeral) ?? disjuntor(ib);
  const balanc = maxF > 0 ? (somaF / 3) / maxF : 1;
  const fp = somaF > 0 ? w / somaF : null;
  const alimentador = alimentadorDe(q, ib, djGeral);
  const avisos = [];
  for (const l of linhas) for (const a of l.avisos) avisos.push({ ...a, circ: l.id });
  for (const a of alimentador.avisos) avisos.push({ ...a, circ: q.nome });
  if (alimentador.dv != null) for (const l of linhas) if (l.dv != null && alimentador.dv + l.dv > 7 + 1e-9) avisos.push({ cod: 'queda.total', dv: alimentador.dv + l.dv, circ: l.id });   // 6.2.7.1 d): 7 % do gerador
  return { q, linhas, fases, demandadasFases: dem, instalada, w, fd, demandada, reserva, demandaMax, ib, djGeral, balanc, fp, alimentador, avisos };
}

/** O alimentador do quadro: cabo de fase pela regra Iz ≥ disjuntor geral (isolação do alimentador), neutro = fase, terra pela Tabela 58. */
export function alimentadorDe(q0, ib, djGeral) {
  const q = { ...QUADRO_PADRAO, ...q0 };
  const avisos = [];
  const auto = djGeral != null ? caboPara(djGeral, q.isolAlim, 2.5) : null;   // alimentador é circuito de força: 2,5 mm² no mínimo (Tabela 47)
  const fase = num(q.caboAlim) ?? auto?.secao ?? null;
  const neutro = num(q.caboNeutro) ?? fase;
  const terra = num(q.caboTerra) ?? (fase != null ? secaoTerra(fase) : null);
  const iz = fase != null ? (IZ[q.isolAlim] || IZ.EPR)[fase] ?? null : null;
  if (fase == null) avisos.push({ cod: 'cabo.fora' });
  else if (iz != null && djGeral != null && djGeral > iz + 1e-9) avisos.push({ cod: 'in.iz', dj: djGeral, iz });
  const n = q.ncabosAlim || 1;
  const dv = fase != null ? quedaPct(ib, q.dist, fase, q.tensao || 380, n) : null;
  return { de: q.origem || 'GERADOR', para: q.nome, v: q.tensao || 380, ib, dj: djGeral, fase, neutro, terra, iz, k: fase != null ? K[fase] ?? null : null, n, metodo: q.metodoAlim || 'B1', dist: q.dist, dv, avisos };
}

/**
 * Distribui os circuitos monofásicos sem fase fixada (fases vazias) entre R, S e T: o mais pesado primeiro na fase mais leve.
 * Os de duas ou três fases, e os que já têm fase, contam onde estão. → Map id → fase.
 */
export function balancear(circs) {
  const carga = { R: 0, S: 0, T: 0 };
  const soltos = [];
  for (const c of circs) {
    const va = num(c.vaMan) ?? num(c.va) ?? 0;
    const f = fasesDe(c.fases), nf = ALIMENTACOES[c.alim || 'F+N+T'] ?? 1;
    if (nf === 1 && !f.length) { soltos.push({ id: c.id, va }); continue; }
    const usa = f.length ? f : nf === 3 ? FASES : [];
    for (const x of usa) carga[x] += va / usa.length;
  }
  soltos.sort((a, b) => b.va - a.va);
  const out = new Map();
  for (const s of soltos) {
    const f = FASES.reduce((m, x) => (carga[x] < carga[m] ? x : m), 'R');
    carga[f] += s.va; out.set(s.id, f);
  }
  return out;
}

function num(v) { if (v === null || v === undefined || v === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null; }
