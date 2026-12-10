/* SPDX-License-Identifier: Apache-2.0 */
/**
 * auto.js — monta os circuitos sozinho a partir dos pontos lançados na planta (add-on Elétrica BR). Puro: sem DOM.
 *
 * Regras (NBR 5410:2004):
 *   - iluminação e tomadas em circuitos separados (4.2.5.5);
 *   - ponto com corrente acima de 10 A, ou marcado como força, tem circuito próprio (9.5.3.1);
 *   - um circuito junta pontos do mesmo tipo, os mais próximos entre si, até a corrente máxima (padrão 20 A,
 *     como nos projetos da Extratech: 4250 VA de iluminação = 19,4 A num disjuntor de 20 A com cabo 2,5 mm²);
 *     quando a carga pede mais de um circuito, ela é dividida por igual entre eles;
 *   - as fases são distribuídas depois, pelo balanceamento (dimensionamento.js).
 *
 *   agrupar(pontos, quadro, regras) → [{ tipo, pontos: [id…], va, comp }]
 *     pontos: [{ id, x, y, papel: 'luminaria'|'tomada'|'forca', va }]   quadro: { x, y }   comp em unidades do desenho
 *   comprimento(quadro, pts) → o caminho ortogonal do quadro passando pelos pontos, do mais perto ao mais longe
 */
export const REGRAS_PADRAO = { imax: 20, dedicado: 10, vfn: 380 / Math.sqrt(3) };

const TIPO = { luminaria: 'iluminacao', tomada: 'tomada', forca: 'forca' };
const manhattan = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

export function agrupar(pontos, quadro, regras = {}) {
  const r = { ...REGRAS_PADRAO, ...regras };
  const vaMax = r.imax * r.vfn, vaDed = r.dedicado * r.vfn;
  const out = [];
  for (const papel of ['luminaria', 'tomada', 'forca']) {
    const deste = pontos.filter((p) => (p.papel || 'tomada') === papel);
    const ded = deste.filter((p) => papel === 'forca' || (Number(p.va) || 0) > vaDed + 1e-9);
    const resto = deste.filter((p) => !ded.includes(p));
    // os pontos que juntam: quantos circuitos a carga pede, e cada um com a sua parte (não enche um e deixa o resto no outro);
    // cada circuito começa no ponto livre mais perto do quadro e cresce pelo vizinho mais perto de qualquer ponto dele
    const livres = new Set(resto);
    const total = resto.reduce((a, p) => a + (Number(p.va) || 0), 0);
    const alvo = total / Math.max(1, Math.ceil(total / vaMax - 1e-9));
    while (livres.size) {
      let ini = null;
      for (const p of livres) if (!ini || manhattan(p, quadro) < manhattan(ini, quadro)) ini = p;
      const grupo = [ini]; livres.delete(ini);
      let va = Number(ini.va) || 0;
      while (va < alvo - 1e-6) {
        let best = null, bd = Infinity;
        for (const p of livres) {
          if (va + (Number(p.va) || 0) > vaMax + 1e-9) continue;
          for (const g of grupo) { const d = manhattan(p, g); if (d < bd) { bd = d; best = p; } }
        }
        if (!best) break;
        grupo.push(best); livres.delete(best); va += Number(best.va) || 0;
      }
      out.push({ tipo: TIPO[papel], pontos: grupo.map((p) => p.id), va, comp: comprimento(quadro, grupo) });
    }
    for (const p of ded) out.push({ tipo: papel === 'forca' ? 'forca' : TIPO[papel], pontos: [p.id], va: Number(p.va) || 0, comp: comprimento(quadro, [p]) });
  }
  return out;
}

/** O comprimento do circuito: do quadro ao ponto mais perto e daí de vizinho em vizinho, em ângulo reto (unidades do desenho). */
export function comprimento(quadro, pts) {
  if (!pts.length) return 0;
  const livres = new Set(pts);
  let at = quadro, total = 0;
  while (livres.size) {
    let best = null;
    for (const p of livres) if (!best || manhattan(p, at) < manhattan(best, at)) best = p;
    total += manhattan(best, at); at = best; livres.delete(best);
  }
  return total;
}

/** Metros por unidade do desenho. */
export function metrosPorUnidade(units) {
  return { meters: 1, millimeters: 0.001, centimeters: 0.01, decimeters: 0.1, kilometers: 1000, inches: 0.0254, feet: 0.3048 }[units] ?? 1;
}
