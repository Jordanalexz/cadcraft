/* SPDX-License-Identifier: Apache-2.0 */
/**
 * unifilar.js — o diagrama unifilar do quadro na prancha DUG (add-on Elétrica BR), sem DOM.
 *
 * A prancha DUG da Extratech já traz tudo desenhado com o bloco dinâmico CIRCUITO: o disjuntor geral (estado DJ_H), o DPS,
 * as barras de neutro e terra, o E-TXT QD e uma fileira de circuitos (estado DJ), um a cada 19,9 mm, cada um com o seu
 * pedaço de barramento; um DR horizontal (estado DR_H) ocupa uma posição da fileira e os circuitos atrás dele vêm logo
 * depois. O unifilar se monta só trocando a fileira: copiar o circuito-modelo em cada posição e preencher os atributos.
 *
 *   posicoes(linhas)  → a fileira: circuitos sem DR (na ordem C.1, C.2…), depois cada DR e os circuitos dele
 *   attrsCircuito(l)  → NOME, CIRCUITO, IN_DJ_V, POLOS_DJ, III_V
 *   drPara(linhas)    → o DR: menor corrente comercial ≥ o maior disjuntor atrás dele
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

/** O DR de um grupo de circuitos. → corrente (A) */
export function drPara(linhas) {
  const maior = Math.max(0, ...linhas.map((l) => l.dj || 0));
  return DRS.find((d) => d >= maior) ?? DRS[DRS.length - 1];
}

/** A corrente do barramento ("Imin" do Piracanjuba): o tamanho comercial logo acima do disjuntor geral. */
export function imin(djGeral) {
  if (!djGeral) return null;
  return DISJUNTORES.find((d) => d > djGeral) ?? djGeral;
}

/** A fileira do unifilar. → [{ k:'dj', linha } | { k:'dr', nome, in, polos, linhas }] */
export function posicoes(linhas, sistema = '3F') {
  const sem = linhas.filter((l) => !l.dr).sort(porOrdem);
  const grupos = new Map();
  for (const l of linhas.filter((x) => x.dr).sort(porOrdem)) {
    const k = String(l.dr).toUpperCase();
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(l);
  }
  const out = sem.map((linha) => ({ k: 'dj', linha }));
  for (const [nome, ls] of [...grupos].sort((a, b) => a[0].localeCompare(b[0]))) {
    out.push({ k: 'dr', nome, in: drPara(ls), polos: sistema === '3F' ? '4P' : '2P', linhas: ls });
    for (const linha of ls) out.push({ k: 'dj', linha });
  }
  return out;
}

/** Os atributos do CIRCUITO no estado DJ. */
export function attrsCircuito(l) {
  const p = polosDe(l.alim);
  return { NOME: String(l.desc || '').toUpperCase(), CIRCUITO: l.id, IN_DJ_V: l.dj != null ? l.dj + 'A' : '—', POLOS_DJ: p.polos, III_V: p.traco };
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
