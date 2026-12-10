/* SPDX-License-Identifier: Apache-2.0 */
/**
 * tabelas.js — as tabelas do dimensionamento elétrico (add-on Elétrica BR). Sem DOM.
 *
 * Origem: a aba "Dados" da planilha de quadro de cargas da Extratech (modelo PIRACANJUBA), que segue a ABNT NBR 5410:2004
 * (versão corrigida 2008): capacidade de condução de corrente para três condutores carregados, método de referência B1
 * (Tabelas 36 e 37), fator K de queda de tensão, seções mínimas (Tabela 47) e seção do condutor de proteção (Tabela 58).
 * Os números são os da planilha; a conferência contra a norma fica nos testes (test/test.mjs).
 */

/** Correntes nominais comerciais de disjuntor (A), a lista de validação da planilha. */
export const DISJUNTORES = [10, 16, 20, 25, 32, 40, 50, 63, 70, 80, 100, 125, 150, 160, 200, 225, 250, 300, 315, 350, 400, 450, 600, 630, 800, 1000, 1200, 1250, 1500, 1600, 2000, 2600, 3000, 3200, 4000, 6000];

/** Seções nominais de cobre (mm²). */
export const SECOES = [1.5, 2.5, 4, 6, 10, 16, 25, 35, 50, 70, 95, 120, 150, 185, 240];

/** Capacidade de condução Iz (A) por isolação e seção: B1, três condutores carregados, 30 °C (Dados L3:N18). */
export const IZ = {
  PVC: { 1.5: 15.5, 2.5: 21, 4: 28, 6: 36, 10: 50, 16: 68, 25: 89, 35: 110, 50: 134, 70: 171, 95: 207, 120: 239, 150: 275, 185: 314, 240: 370 },
  EPR: { 1.5: 20, 2.5: 28, 4: 37, 6: 48, 10: 66, 16: 88, 25: 117, 35: 144, 50: 175, 70: 222, 95: 269, 120: 312, 150: 358, 185: 408, 240: 481 },
};

/** Fator K de queda de tensão por seção (Dados T4:U19): ΔV = I · L · K / V / n / 1000 (fração; × 100 para %). */
export const K = { 1.5: 24.1, 2.5: 15, 4: 9.3, 6: 6.2, 10: 3.7, 16: 2.35, 25: 1.51, 35: 1.1, 50: 0.83, 70: 0.59, 95: 0.44, 120: 0.36, 150: 0.31, 185: 0.26, 240: 0.21, 300: 0.18 };

/** Tipos de circuito: disjuntor mínimo (A, configurável: o padrão da Extratech) e seção mínima (mm², NBR 5410 Tabela 47). */
export const TIPOS = {
  iluminacao: { djMin: 20, secMin: 1.5 },
  tomada: { djMin: 20, secMin: 2.5 },
  forca: { djMin: 0, secMin: 2.5 },
  quadro: { djMin: 0, secMin: 2.5 },
};

/** Alimentações aceitas e quantas fases cada uma usa. */
export const ALIMENTACOES = { 'F+N+T': 1, '2F+T': 2, '3F+T': 3, '3F+N+T': 3 };

/** Valores padrão de um quadro (cabeçalho da aba QDG). */
export const QUADRO_PADRAO = {
  nome: 'QDG', tensao: 380, sistema: '3F', reserva: 0.2, local: 'A. TECNICA', instalacao: 'SOBREPOR',
  isolAlim: 'EPR', ik: 10, dps: 'classe2', freq: '60Hz', aterr: 'TNS', dist: 10, quedaMax: 4,
};

/** Valores padrão de um circuito novo. */
export const CIRCUITO_PADRAO = { alim: 'F+N+T', fp: 0.92, isol: 'PVC', curva: 'C', tipo: 'tomada', demanda: 1, ncabos: 1, dr: null };

/** Seção do condutor de proteção (PE) para uma seção de fase S (NBR 5410 Tabela 58), arredondada à seção comercial. */
export function secaoTerra(s) {
  const pe = s <= 16 ? s : s <= 35 ? 16 : s / 2;
  return SECOES.find((x) => x >= pe - 1e-9) ?? pe;
}
