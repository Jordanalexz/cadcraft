/* SPDX-License-Identifier: Apache-2.0 */
/**
 * unifilar.js — o diagrama unifilar do quadro na prancha DUG (add-on Elétrica BR), sem DOM.
 *
 * A prancha DUG da Extratech já traz tudo desenhado com o bloco dinâmico CIRCUITO: o disjuntor geral (estado DJ_H), o DPS,
 * as barras de neutro e terra, o E-TXT QD e uma fileira de circuitos (estado DJ), um a cada 19,9 mm, cada um com o seu
 * pedaço de barramento; um DR horizontal (estado DR_H) ocupa uma posição da fileira e os circuitos atrás dele vêm logo
 * depois. O unifilar se monta só trocando a fileira: copiar o circuito-modelo em cada posição e preencher os atributos.
 *
 * O DR, como a Extratech faz: pelo disjuntor geral. Havendo DR comercial ≥ o geral (até 125 A), um DR geral protege todos
 * os circuitos; acima disso, não há DR geral e só os circuitos que a NBR 5410 exige (5.1.3.2.2; `dr` marcado no circuito,
 * as tomadas por padrão) levam DR próprio (CIRCUITO no estado DJ+DR), do tamanho comercial ≥ o disjuntor do circuito.
 *
 *   posicoes(linhas, sistema, djGeral) → a fileira: [DR geral,] os circuitos na ordem C.1, C.2…, cada um com o DR próprio
 *   attrsCircuito(l)  → NOME, CIRCUITO, IN_DJ_V, POLOS_DJ, III_V (e IN_DR, N_POLOS com DR próprio)
 *   drGeral(djGeral)  → o DR geral: o comercial ≥ o geral, ou null acima de 125 A
 *   drDe(dj)          → o DR próprio de um circuito: o comercial ≥ o disjuntor
 *   imin(djGeral)     → a corrente do barramento: o tamanho comercial logo acima do disjuntor geral (150 A → 160 A)
 */
import { DISJUNTORES } from './tabelas.js';

/** Correntes nominais comerciais de DR (interruptor diferencial). */
export const DRS = [25, 40, 63, 80, 100, 125];

const ordem = (id) => { const m = /(\d+)\s*$/.exec(String(id || '')); return m ? Number(m[1]) : 1e9; };
const porOrdem = (a, b) => ordem(a.id) - ordem(b.id) || String(a.id).localeCompare(String(b.id));

/** Polos e o traço de fases do símbolo, pela alimentação. */
export function polosDe(alim) {
  if (/^3F/.test(alim || '')) return { polos: '3P', traco: 'III' };
  if (/^2F/.test(alim || '')) return { polos: '2P', traco: 'II' };
  return { polos: '1P', traco: 'I' };
}

/** O DR geral: o comercial ≥ o disjuntor geral; null quando o geral passa do maior DR (então só os circuitos exigidos têm DR). */
export function drGeral(djGeral) {
  if (!djGeral) return null;
  return DRS.find((d) => d >= djGeral) ?? null;
}

/** O DR próprio de um circuito: o comercial ≥ o disjuntor dele (o maior, se passar). */
export const drDe = (dj) => DRS.find((d) => d >= (dj || 0)) ?? DRS[DRS.length - 1];

/** Polos do DR pela alimentação: 4P no trifásico, 2P no resto. */
const polosDR = (alim) => (/^3F/.test(alim || '') ? '4P' : '2P');

/** A corrente do barramento ("Imin" do Piracanjuba): o tamanho comercial logo acima do disjuntor geral. */
export function imin(djGeral) {
  if (!djGeral) return null;
  return DISJUNTORES.find((d) => d > djGeral) ?? djGeral;
}

/**
 * A fileira do unifilar. Com DR geral: o DR e todos os circuitos atrás dele; sem DR geral: os circuitos, os exigidos com DR
 * próprio. → [{ k:'dr', nome, in, polos } | { k:'dj', linha, dr?: { in, polos } }]
 */
export function posicoes(linhas, sistema = '3F', djGeral = null) {
  const ord = linhas.slice().sort(porOrdem);
  const g = drGeral(djGeral);
  if (g) return [{ k: 'dr', nome: 'DR', in: g, polos: sistema === 'F+N' ? '2P' : '4P' }, ...ord.map((linha) => ({ k: 'dj', linha }))];
  return ord.map((linha) => ({ k: 'dj', linha, ...(linha.dr ? { dr: { in: drDe(linha.dj), polos: polosDR(linha.alim) } } : {}) }));
}

/** Os atributos do CIRCUITO no estado DJ (e DJ+DR, com o DR próprio). */
export function attrsCircuito(l, dr = null) {
  const p = polosDe(l.alim);
  return { NOME: String(l.desc || '').toUpperCase(), CIRCUITO: l.id, IN_DJ_V: l.dj != null ? l.dj + 'A' : '—', POLOS_DJ: p.polos, III_V: p.traco, ...(dr ? { IN_DR: dr.in + 'A', N_POLOS: dr.polos } : {}) };
}

/** A tensão fase-neutro nominal de uma tensão de linha (380 → 220, como se escreve; não 219). */
export const faseNeutro = (v) => ({ 380: 220, 220: 127, 440: 254, 480: 277, 208: 120 }[v] ?? Math.round(v / Math.sqrt(3)));

/** O texto do barramento: "3ɸ-380/220V - Imin = 160A". */
export function textoBarramento(q, djGeral) {
  const v = q.tensao || 380, vfn = faseNeutro(v);
  const fases = q.sistema === 'F+N' ? '1ɸ' : '3ɸ';
  const i = imin(djGeral);
  return `${fases}-${v}/${vfn}V` + (i ? ` - Imin = ${i}A` : '');
}

/** A tensão do E-TXT QD: "3ɸ-380/220V". */
export function textoTensao(q) {
  const v = q.tensao || 380, vfn = faseNeutro(v);
  return `${q.sistema === 'F+N' ? '1ɸ' : '3ɸ'}-${v}/${vfn}V`;
}

/** O passo da fileira: a menor distância (> 1) entre posições vizinhas já desenhadas; sem duas, o do Piracanjuba. */
export function passoDe(xs) {
  const s = [...new Set(xs.map((x) => Math.round(x * 1000) / 1000))].sort((a, b) => a - b);
  let p = Infinity;
  for (let i = 1; i < s.length; i++) if (s[i] - s[i - 1] > 1) p = Math.min(p, s[i] - s[i - 1]);
  return Number.isFinite(p) ? p : 19.915;
}
