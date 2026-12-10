/* SPDX-License-Identifier: Apache-2.0 */
/**
 * Testes do add-on Elétrica BR. Os números esperados são os da planilha de quadro de cargas da Extratech (PIRACANJUBA,
 * aba QDG), com as regras combinadas: disjuntor automático (mínimo 20 A em tomadas e iluminação) e cabo por Iz ≥ In.
 *   node app/addons/eletrica-br/test/test.mjs [--verbose]
 */
import { DISJUNTORES, IZ, secaoTerra } from '../lib/tabelas.js';
import { corrente, disjuntor, caboPara, quedaPct, circuito, quadro, balancear, tensoes } from '../lib/dimensionamento.js';

let pass = 0, fail = 0;
const ok = (c, m, extra = '') => { if (c) { pass++; if (process.argv.includes('--verbose')) console.log('  ok  ', m); } else { fail++; console.log('FAIL', m, extra); } };
const near = (a, b, tol = 0.01) => a != null && Math.abs(a - b) <= tol;

// ---- tabelas (conferidas contra a NBR 5410:2004 corrigida 2008, Tabelas 36, 37, 47 e 58)
ok(IZ.PVC[2.5] === 21 && IZ.PVC[4] === 28 && IZ.EPR[50] === 175 && IZ.EPR[70] === 222, 'Iz B1 3 condutores: PVC 2,5 → 21 A, 4 → 28 A; EPR 50 → 175 A, 70 → 222 A');
ok(secaoTerra(16) === 16 && secaoTerra(25) === 16 && secaoTerra(35) === 16 && secaoTerra(70) === 35 && secaoTerra(95) === 50, 'PE pela Tabela 58: S ≤ 16 → S; até 35 → 16; acima → S/2 arredondado à seção comercial');
ok(DISJUNTORES[0] === 10 && DISJUNTORES.includes(63) && DISJUNTORES.includes(150), 'lista comercial de disjuntores da planilha');

// ---- peças do cálculo
const q = { tensao: 380, sistema: '3F', reserva: 0.2, dist: 10, isolAlim: 'EPR' };
ok(near(tensoes(q).vfn, 219.393, 0.001), 'Vfn = 380/√3');
ok(near(corrente(5000, 'F+N+T', q), 22.790, 0.001) && near(corrente(17000, '3F+T', q), 25.829, 0.001) && near(corrente(3800, '2F+T', q), 10, 1e-9), 'I-calc por alimentação');
ok(disjuntor(22.79) === 25 && disjuntor(6.84, 20) === 20 && disjuntor(59.25) === 63 && disjuntor(1e9) === null, 'disjuntor: menor comercial ≥ I e ≥ mínimo');
ok(caboPara(20, 'PVC', 2.5).secao === 2.5 && caboPara(25, 'PVC').secao === 4 && caboPara(63, 'PVC').secao === 16 && caboPara(150, 'EPR').secao === 50 && caboPara(9999, 'PVC') === null, 'cabo: menor seção com Iz ≥ In (20 A → 2,5 mm², como nas plantas)');
ok(caboPara(10, 'PVC', 1.5).secao === 1.5 && caboPara(10, 'PVC', 2.5).secao === 2.5, 'seção mínima da Tabela 47 (iluminação 1,5; força 2,5)');
ok(near(quedaPct(22.790, 15, 4, 219.393), 1.4493, 0.001), 'queda: I·L·K/V/1000 (C.1 a 15 m em 4 mm²: 1,449 %)');

// ---- o quadro do Piracanjuba
const PIR = [
  { id: 'C.1', desc: 'CIRCUITO AR CONDIC. 1', tipo: 'forca', alim: 'F+N+T', fases: 'R', va: 5000 },
  { id: 'C.2', desc: 'CIRCUITO AR CONDIC. 2', tipo: 'forca', alim: 'F+N+T', fases: 'S', va: 5000 },
  { id: 'C.3', desc: 'CIRCUITO TOMADAS', tipo: 'tomada', alim: 'F+N+T', fases: 'T', va: 1500 },
  { id: 'C.4', desc: 'CIRCUITO ILUMINAÇÃO 1', tipo: 'iluminacao', alim: 'F+N+T', fases: 'R', va: 4250 },
  { id: 'C.5', desc: 'CIRCUITO ILUMINAÇÃO 2', tipo: 'iluminacao', alim: 'F+N+T', fases: 'S', va: 4250 },
  { id: 'C.6', desc: 'CIRCUITO ILUMINAÇÃO 3', tipo: 'iluminacao', alim: 'F+N+T', fases: 'T', va: 4250 },
  { id: 'C.7', desc: 'CIRCUITO ILUMINAÇÃO 4', tipo: 'iluminacao', alim: 'F+N+T', fases: 'R', va: 4250 },
  { id: 'C.8', desc: 'CIRCUITO TOMADAS GELADEIRA', tipo: 'tomada', alim: 'F+N+T', fases: 'S', va: 7000 },
  { id: 'C.9', desc: 'CIRCUITO PAINEL DE LED', tipo: 'forca', alim: 'F+N+T', fases: 'T', va: 13000 },
  { id: 'C.10', desc: 'CIRCUITO SONORIZAÇÃO', tipo: 'forca', alim: 'F+N+T', fases: 'R', va: 6500 },
  { id: 'C.11', desc: 'QUADRO ILUM. CÊNICA (CLIENTE)', tipo: 'quadro', alim: '3F+T', fases: 'RST', va: 17000 },
];
const r = quadro(PIR, q);
const L = (id) => r.linhas.find((l) => l.id === id);
ok(near(L('C.1').i, 22.790, 0.001) && L('C.1').dj === 25 && L('C.1').secao === 4 && L('C.1').iz === 28 && near(L('C.1').w, 4600, 1e-9), 'C.1 5000 VA F+N+T: 22,79 A, 25 A, 4 mm² (Iz 28), 4600 W');
ok(near(L('C.3').i, 6.837, 0.001) && L('C.3').dj === 20 && L('C.3').secao === 2.5, 'C.3 tomadas 1500 VA: disjuntor 20 A pelo mínimo, 2,5 mm²');
ok(L('C.4').dj === 20 && L('C.4').secao === 2.5, 'C.4 iluminação 4250 VA (19,37 A): 20 A, 2,5 mm², como nas plantas');
ok(near(L('C.9').i, 59.254, 0.001) && L('C.9').dj === 63 && L('C.9').secao === 16 && L('C.9').iz === 68, 'C.9 13000 VA: 59,25 A, 63 A, 16 mm² (Iz 68)');
ok(near(L('C.11').i, 25.829, 0.001) && L('C.11').dj === 32 && L('C.11').secao === 6 && near(L('C.11').fases.R, 5666.667, 0.001) && near(L('C.11').fases.T, 5666.667, 0.001), 'C.11 17000 VA 3F+T: 25,83 A, 32 A, 6 mm², 5666,67 VA por fase');
ok(near(r.fases.R, 25666.667, 0.01) && near(r.fases.S, 21916.667, 0.01) && near(r.fases.T, 24416.667, 0.01), 'potência por fase R/S/T (linha SOMA DAS POTÊNCIAS)', JSON.stringify(r.fases));
ok(r.instalada === 72000 && r.demandada === 72000 && near(r.reserva, 14400, 1e-6) && near(r.demandaMax, 86400, 1e-6), 'cabeçalho: instalada 72.000, demandada 72.000, reserva 14.400, demanda máxima 86.400 VA');
ok(near(r.ib, 138.868, 0.001) && r.djGeral === 150, 'Ib 138,87 A e disjuntor geral 150 A', r.ib);
ok(near(r.balanc, 0.93506, 0.0001) && near(r.fp, 0.92, 1e-9), 'balanceamento 0,935 e FP 0,92');
ok(r.alimentador.fase === 50 && r.alimentador.neutro === 50 && r.alimentador.terra === 25, 'alimentador automático (EPR, Iz ≥ 150 A): 50/50/25 mm²', JSON.stringify(r.alimentador));
const rm = quadro(PIR, { ...q, caboAlim: 70, caboTerra: 35 });
ok(rm.alimentador.fase === 70 && rm.alimentador.neutro === 70 && rm.alimentador.terra === 35 && near(rm.alimentador.dv, 0.2156, 0.0001), 'alimentador com cabo manual 70/70/35 (como no projeto): queda 0,2156 % em 10 m', rm.alimentador.dv);
ok(r.avisos.length === 0, 'o quadro do Piracanjuba não tem avisos', JSON.stringify(r.avisos));

// ---- valores manuais e avisos
const m = circuito({ id: 'X', tipo: 'tomada', va: 1500, djMan: 32 }, q);
ok(m.dj === 32 && m.djAuto === 20 && m.secao === 6, 'disjuntor manual: o cabo acompanha (32 A → 6 mm²)');
const z = circuito({ id: 'Y', tipo: 'tomada', va: 4000, caboMan: 2.5, djMan: 25 }, q);
ok(z.avisos.some((a) => a.cod === 'in.iz'), 'cabo manual menor que o disjuntor: aviso In > Iz');
const longe = circuito({ id: 'Z', tipo: 'forca', va: 5000, distMan: 120 }, q);
ok(longe.avisos.some((a) => a.cod === 'queda') && longe.dv > 4, 'queda acima de 4 % no circuito terminal (NBR 5410 6.2.7.2): aviso', longe.dv);

// ---- balanceamento automático
const b = balancear([{ id: 'a', va: 5000 }, { id: 'b', va: 4000 }, { id: 'c', va: 3000 }, { id: 'd', va: 2500 }, { id: 'e', alim: '3F+T', fases: 'RST', va: 3000 }]);
ok(b.get('a') === 'R' && b.get('b') === 'S' && b.get('c') === 'T' && b.get('d') === 'T' && !b.has('e'), 'balancear: o mais pesado na fase mais leve; trifásicos ficam', JSON.stringify([...b]));


// ---- circuitos automáticos (auto.js)
{
  const { agrupar, comprimento } = await import('../lib/auto.js');
  const Q = { x: 0, y: 0 };
  // 20 luminárias de 250 VA em duas fileiras longe uma da outra: 5000 VA > 20 A → dois circuitos, um por fileira
  const lum = [];
  for (let i = 0; i < 10; i++) lum.push({ id: 'a' + i, x: 10 + i * 3, y: 5, papel: 'luminaria', va: 250 }, { id: 'b' + i, x: 10 + i * 3, y: 40, papel: 'luminaria', va: 250 });
  const tom = [{ id: 't1', x: 2, y: 2, papel: 'tomada', va: 200 }, { id: 't2', x: 4, y: 2, papel: 'tomada', va: 200 }, { id: 't3', x: 6, y: 2, papel: 'tomada', va: 2500 }];
  const ar = [{ id: 'ar', x: 30, y: 30, papel: 'forca', va: 1500 }];
  const g = agrupar([...lum, ...tom, ...ar], Q);
  const il = g.filter((x) => x.tipo === 'iluminacao');
  ok(il.length === 2 && il.every((x) => x.va === 2500) && il.some((x) => x.pontos.every((id) => id[0] === 'a')) && il.some((x) => x.pontos.every((id) => id[0] === 'b')), 'iluminação: 5000 VA vira dois circuitos, um por fileira (os mais próximos juntos)', JSON.stringify(il.map((x) => x.pontos)));
  const tg = g.filter((x) => x.tipo === 'tomada');
  ok(tg.length === 2 && tg.some((x) => x.pontos.join() === 't1,t2') && tg.some((x) => x.pontos.join() === 't3'), 'tomadas separadas da iluminação; a de 2500 VA (11,4 A > 10 A) tem circuito próprio (NBR 5410 9.5.3.1)', JSON.stringify(tg));
  ok(g.filter((x) => x.tipo === 'forca').length === 1 && g.find((x) => x.tipo === 'forca').pontos[0] === 'ar', 'ponto de força: circuito próprio');
  const big = agrupar(Array.from({ length: 18 }, (_, i) => ({ id: 'L' + i, x: i, y: 1, papel: 'luminaria', va: 250 })), Q);
  ok(big.length === 2 && big.every((x) => x.va === 2250), '4500 VA passam de 20 A: dois circuitos de 2250 VA, a carga dividida por igual', JSON.stringify(big.map((x) => x.va)));
  ok(comprimento(Q, [{ x: 3, y: 4 }, { x: 10, y: 4 }]) === 14, 'comprimento em ângulo reto: 3+4 até o primeiro, mais 7');
}

// ---- unifilar (lib/unifilar.js), com os números do Piracanjuba
{
  const { imin, drGeral, drDe, posicoes, textoBarramento } = await import('../lib/unifilar.js');
  ok(imin(150) === 160 && imin(63) === 70, 'Imin: o tamanho acima do geral (150 → 160 A, como no Piracanjuba)');
  ok(drGeral(100) === 100 && drGeral(90) === 100 && drGeral(125) === 125 && drGeral(150) === null && drDe(20) === 25 && drDe(32) === 40 && drDe(63) === 63, 'DR pelo disjuntor geral (comercial ≥ geral, até 125 A); acima disso, DR próprio do tamanho ≥ o disjuntor do circuito');
  const ls = [{ id: 'C.3', dr: true, dj: 20, alim: 'F+N+T' }, { id: 'C.1', dj: 25 }, { id: 'C.10', dr: true, dj: 32, alim: '3F+T' }, { id: 'C.2', dj: 20 }];
  const pg = posicoes(ls, '3F', 100);
  ok(pg.map((p) => (p.k === 'dr' ? 'DR' + p.in : p.linha.id + (p.dr ? '+DR' : ''))).join() === 'DR100,C.1,C.2,C.3,C.10' && pg[0].polos === '4P', 'geral até 125 A: um DR geral do tamanho do geral protege todos os circuitos', JSON.stringify(pg));
  const pg2 = posicoes(ls, '3F', 150);
  ok(pg2.map((p) => (p.k === 'dr' ? 'DR' : p.linha.id + (p.dr ? '+DR' + p.dr.in + '/' + p.dr.polos : ''))).join() === 'C.1,C.2,C.3+DR25/2P,C.10+DR40/4P', 'geral acima de 125 A: sem DR geral; DR próprio só nos circuitos marcados', JSON.stringify(pg2));
  ok(textoBarramento({ tensao: 380, sistema: '3F' }, 150) === '3ɸ-380/220V - Imin = 160A', 'texto do barramento igual ao da prancha');
}

// ---- os comandos num desenho em memória: BRQUADRO, BRLUZ/BRTOMADA, BRDIMENSIONAR, BRCIRCUITO, BRMOVER
{
  const { setup } = await import('./harness.mjs');
  const h = await setup({ units: 'meters' });
  const { doc, eng, type, log, started } = h;
  const linha = { type: 'line', x1: -0.1, y1: 0, x2: 0.1, y2: 0 };
  doc.change('teste', () => {
    // como no DWG da Extratech: "QUADRO NOVO" e "iluminação" são invólucros sem uso na planta; o quadro desenhado é o E-QUADRO
    // dinâmico (cópia *U64 a 0,7), a tomada é a E-PF-MONO a 0,8; a luminária da planta (LUM-X) não tem nome reconhecível
    for (const name of ['E-QUADRO', 'E-PF-MONO', 'E-ROTA DE CABOS', 'LUM-X', 'oct']) doc.defineBlock({ name, base: { x: 0, y: 0 }, entities: [linha] });
    doc.defineBlock({ name: '*U64', base: { x: 0, y: 0 }, entities: [linha], dyn: { of: 'E-QUADRO' } });
    doc.defineBlock({ name: 'QUADRO NOVO', base: { x: 0, y: 0 }, entities: [{ type: 'insert', block: 'E-QUADRO', x: 20, y: -4, sx: 20, sy: 20, rot: 0 }] });
    doc.defineBlock({ name: 'iluminação', base: { x: 0, y: 0 }, entities: [{ type: 'insert', block: 'oct', x: 481, y: 97, sx: 1, sy: 1, rot: 0 }] });
    doc.add({ type: 'insert', block: '*U64', x: 100, y: 0, sx: 0.7, sy: 0.7, rot: 0, layer: 'ELE' }, doc.entities);
    doc.add({ type: 'insert', block: 'E-PF-MONO', x: 100, y: 10, sx: 0.8, sy: 0.8, rot: 0, layer: 'ELE' }, doc.entities);
    doc.add({ type: 'insert', block: 'LUM-X', x: 200, y: 200, sx: 1.25, sy: 1.25, rot: 0, layer: 'ILUM' }, doc.entities);
    // o rótulo, espelhado como no Piracanjuba, com os atributos do bloco da Extratech
    doc.defineBlock({ name: 'E-ROTA DE CABOS', base: { x: 0, y: 0 }, entities: [linha], attdefs: ['CIRCUITO1', 'CIRCUITO2', 'BITOLA', 'DIAMETRO'].map((tag, i) => ({ type: 'attdef', tag, prompt: tag, s: '', x: 0.375, y: 0.4 - i * 0.2, h: 0.1 })) });
    doc.add({ type: 'insert', block: 'E-ROTA DE CABOS', x: 300, y: 300, sx: -0.864, sy: 0.864, rot: 0, layer: '0', attrs: { CIRCUITO1: '', CIRCUITO2: 'C.1', BITOLA: '#4,0mm²', DIAMETRO: '' } }, doc.entities);
  });
  {
    const { sugerirBiblioteca } = await import('../lib/modelo.js');
    const sug = sugerirBiblioteca(doc.entities.values(), doc.blocks);
    ok(sug.quadro?.bloco === '*U64' && sug.quadro.nome === 'E-QUADRO' && sug.quadro.sx === 0.7 && sug.tomada?.bloco === 'E-PF-MONO' && sug.tomada.sx === 0.8 && !sug.luminaria, 'sugestão: o quadro é o E-QUADRO usado na planta (não o invólucro QUADRO NOVO); tomada E-PF-MONO a 0,8; luminária sem nome reconhecível fica sem modelo', JSON.stringify(sug));
    // o `iluminação` da Extratech desenha o símbolo 481 unidades longe da base: o ponto novo tem de cair onde se clicou
    const { modeloDe, insertDoModelo, posicao } = await import('../lib/modelo.js');
    const ex = { type: 'insert', block: 'iluminação', x: -310, y: 80, sx: 0.8, sy: 0.8, rot: 0 };
    const mod = modeloDe(ex, doc.blocks);
    ok(near(mod.desloc?.x, 384.8, 1e-6) && near(mod.desloc?.y, 77.6, 1e-6) && !modeloDe({ type: 'insert', block: 'E-PF-MONO', x: 5, y: 5, sx: 0.8, sy: 0.8 }, doc.blocks).desloc, 'bloco invólucro: o modelo guarda o deslocamento do símbolo; bloco comum não', JSON.stringify(mod.desloc));
    for (const giro of [0, Math.PI / 2]) {
      const novo = insertDoModelo(mod, { x: 95, y: 155 }, giro);
      const p = posicao(novo, doc.blocks);
      ok(near(p.x, 95, 1e-6) && near(p.y, 155, 1e-6), 'o símbolo novo aparece onde se clicou (giro ' + giro.toFixed(2) + ')', JSON.stringify([novo.x, novo.y, p]));
    }
    const semDesloc = { ...mod }; delete semDesloc.desloc;   // modelo gravado antes do campo desloc
    const p2 = posicao(insertDoModelo(semDesloc, { x: 95, y: 155 }, 0, doc.blocks), doc.blocks);
    ok(near(p2.x, 95, 1e-6) && near(p2.y, 155, 1e-6), 'modelo antigo, sem desloc: calcula na hora', JSON.stringify(p2));
  }
  const dados = (e) => started.kinds.getData('eletrica-br', e);
  const de = (k) => doc.all().filter((e) => dados(e)?.k === k);
  // BRQUADRO: insere o QUADRO NOVO na origem, nome padrão QDG
  await type('BRQUADRO', '0,0', '');
  const qd = de('qd');
  ok(qd.length === 1 && qd[0].block === '*U64' && qd[0].sx === 0.7 && qd[0].layer === 'ELE' && qd[0].x === 0 && qd[0].y === 0 && dados(qd[0]).nome === 'QDG' && dados(qd[0]).tensao === 380, 'BRQUADRO insere uma cópia do quadro da planta (*U64, 0,7, camada ELE) onde clica, com o cabeçalho padrão', JSON.stringify(qd.map(dados)));
  // pontos sem circuito: duas tomadas de 1500 VA e três luminárias de 100 VA; um ar-condicionado de 5000 VA
  await type('BRTOMADA', 'P', '1500', '5,0', '10,0', '');
  await type('BRLUZ'); eng.click({ x: 200, y: 200 }); await h.settle();   // sem modelo de luminária: clica num exemplo
  await type('5,5', '10,5', '15,5', '');
  await type('BRFORCA', 'P', '5000', '20,0', '');
  const pts = de('pt');
  ok(pts.length === 6 && pts.every((e) => dados(e).circ === '') && pts.filter((e) => e.block === 'E-PF-MONO').length === 3 && pts.filter((e) => e.block === 'LUM-X' && e.sx === 1.25 && e.layer === 'ILUM').length === 3 && pts.filter((e) => e.block === 'E-PF-MONO').every((e) => e.sx === 0.8), 'os pontos entram sem circuito, com os blocos da biblioteca', pts.map((e) => e.block + ':' + dados(e).va).join());
  // BRDIMENSIONAR monta os circuitos, mede e dimensiona
  log.length = 0;
  await type('BRDIMENSIONAR');
  const cs = de('circ').map(dados);
  ok(cs.length === 3 && cs.every((d) => d.auto && d.quadro === 'QDG') && cs.every((e) => e.fases), 'BRDIMENSIONAR monta 3 circuitos (luz, tomadas, força), automáticos, com fase', JSON.stringify(cs.map((d) => [d.id, d.tipo, d.fases])));
  ok(de('pt').every((e) => dados(e).circ), 'todos os pontos ganharam circuito');
  const ac = cs.find((d) => d.tipo === 'forca');
  const lac = log.find((s) => s.includes(' ' + ac.id + ' ')) || '';
  const mdist = /(\d+,\d) m/.exec(lac);
  ok(/5\.000 VA/.test(lac) && /\b25 A\b/.test(lac) && / 4 mm²/.test(lac) && mdist && +mdist[1].replace(',', '.') >= 20 && +mdist[1].replace(',', '.') < 22, 'o ar-condicionado: 5000 VA, 25 A, 4 mm² (como o C.1 do Piracanjuba), ~20 m medidos na rota desenhada', lac);
  // a planta desenhada: uma rota por circuito e um rótulo por ponto
  const ger = (parte) => doc.all().filter((e) => dados(e)?.k === 'ger' && dados(e).parte === parte);
  const rotas1 = ger('rota'), rotulos1 = ger('rotulo');
  ok(rotas1.length === 3 && rotas1.every((e) => e.type === 'spline' && e.lt === 'DASHED' && e.layer === '_ELE-ROTA CABOS') && new Set(rotas1.map((e) => dados(e).circ)).size === 3, 'uma rota tracejada (spline) por circuito', JSON.stringify(rotas1.map((e) => [e.type, e.layer, e.lt, dados(e).circ])));
  const r0 = rotas1.find((e) => dados(e).circ === ac.id);
  ok(r0 && Math.hypot(r0.fit[0].x, r0.fit[0].y) < 0.2 && Math.hypot(r0.fit.at(-1).x - 20, r0.fit.at(-1).y) < 1e-6, 'a rota sai da borda do quadro e chega no ponto', JSON.stringify([r0?.fit[0], r0?.fit.at(-1)]));
  ok(rotulos1.length === 6 && rotulos1.every((e) => e.block === 'E-ROTA DE CABOS' && e.sx === -0.864) && rotulos1.every((e) => cs.some((d) => d.id === e.attrs.CIRCUITO2)), 'um rótulo E-ROTA DE CABOS (espelhado, como no modelo) por ponto, com o circuito', JSON.stringify(rotulos1.map((e) => e.attrs)));
  ok(rotulos1.some((e) => e.attrs.CIRCUITO2 === ac.id && e.attrs.BITOLA === '#4,0mm²') && rotulos1.filter((e) => e.attrs.BITOLA === '#2,5mm²').length === 5, 'BITOLA como no Piracanjuba: #4,0mm² e #2,5mm²', JSON.stringify(rotulos1.map((e) => e.attrs.BITOLA)));
  await type('BRDIMENSIONAR', 'C');
  ok(ger('rota').map((e) => e.id).sort().join() === rotas1.map((e) => e.id).sort().join() && ger('rotulo').length === 6, 'calcular de novo sem mudar pontos mantém as rotas (podem ter sido ajeitadas à mão) e refaz os rótulos');
  ok(!log.some((s) => /\{\w+\}|\[object|undefined|NaN/.test(s)), 'a listagem não tem campo sem preencher', log.join('\n'));
  // BRCIRCUITO: clica num ponto, muda a descrição e fixa o disjuntor
  const t1 = de('pt').find((e) => e.block === 'E-PF-MONO' && dados(e).va === 1500);
  await type('BRCIRCUITO'); eng.click({ x: t1.x, y: t1.y }); await h.settle();
  await type('TOMADAS BAR', '', '', '', '', '25', '', '', '');
  const ct = de('circ').map(dados).find((d) => d.id === dados(t1).circ);
  ok(ct.desc === 'TOMADAS BAR' && ct.djMan === 25 && ct.auto === false, 'BRCIRCUITO pelo clique no ponto: descrição e disjuntor manual; deixa de ser automático', JSON.stringify(ct));
  // um ponto novo e Refazer: o circuito editado fica, os automáticos são refeitos
  await type('BRLUZ', '30,5', '');
  await type('BRDIMENSIONAR', 'R');
  const cs2 = de('circ').map(dados);
  ok(cs2.some((d) => d.desc === 'TOMADAS BAR') && de('pt').every((e) => dados(e).circ) && cs2.length === 3, 'Refazer mantém o circuito editado e refaz os automáticos com o ponto novo', JSON.stringify(cs2.map((d) => [d.id, d.desc, d.auto])));
  ok(ger('rota').length === 3 && ger('rotulo').length === 7 && new Set(ger('rota').map((e) => dados(e).circ)).size === 3, 'depois de Refazer: 3 rotas e 7 rótulos, sem sobras', ger('rota').length + ' / ' + ger('rotulo').length);
  await type('BRROTA');
  ok(ger('rota').length === 3, 'BRROTA refaz as rotas sem duplicar');
  // BRMOVER
  const luz = de('pt').filter((e) => e.block === 'LUM-X');
  h.host.selection = new Set([luz[0].id]);   // selecionado antes do comando
  await type('BRMOVER', 'C.99');
  ok(dados(doc.get(luz[0].id)).circ === 'C.99' && log.some((s) => /C\.99.*BRCIRCUITO/.test(s)), 'BRMOVER passa o ponto para outro circuito', dados(doc.get(luz[0].id)).circ);
  // BRUNIFILAR: a prancha DUG como no Piracanjuba (CIRCUITO dinâmico: geral DJ_H, circuitos DJ a cada 19,915, um DR_H)
  {
    const L = { name: 'DUG', paper: { w: 1189, h: 841, unit: 'mm', x0: 0, y0: 0 }, entities: new Map() };
    doc.layouts.push(L);
    const tags = ['NOME', 'CIRCUITO', 'IN_DJ_V', 'POLOS_DJ', 'III_V', 'IN_DJ_H', 'POLOS_DJ_H', 'IN_DR_H', 'POLOS_DR_H'];
    const a0 = Object.fromEntries(tags.map((k) => [k, 'X']));
    doc.change('dug', () => {
      doc.defineBlock({ name: 'CIRCUITO', base: { x: 0, y: 0 }, entities: [linha], attdefs: tags.map((tag, i) => ({ type: 'attdef', tag, prompt: tag, s: '', x: 0, y: -i, h: 1 })) });
      doc.defineBlock({ name: 'E-TXT QD', base: { x: 0, y: 0 }, entities: [linha], attdefs: ['QD-XX', '3ɸ-YYY/XXXV'].map((tag, i) => ({ type: 'attdef', tag, prompt: tag, s: '', x: 0, y: -i, h: 1 })) });
      doc.add({ type: 'insert', block: 'CIRCUITO', x: 490, y: 798, sx: 1.53, sy: 1.53, rot: 0, layer: '0', dyn: { state: 'DJ_H' }, attrs: { ...a0 } }, L.entities);
      for (let i = 0; i < 6; i++) doc.add({ type: 'insert', block: 'CIRCUITO', x: 489.05 + i * 19.915, y: 719.8, sx: 1.53, sy: 1.53, rot: 0, layer: '0', dyn: { state: i === 4 ? 'DR_H' : 'DJ' }, attrs: { ...a0 } }, L.entities);
      doc.add({ type: 'insert', block: 'E-TXT QD', x: 662, y: 828, sx: 1.53, sy: 1.53, rot: 0, layer: '0', attrs: { 'QD-XX': '', '3ɸ-YYY/XXXV': '3ɸ-YYY/XXXV' } }, L.entities);
      doc.add({ type: 'text', x: 524, y: 721, h: 3, s: '3ɸ-380/220V - Imin = 160A', layer: '_TXT' }, L.entities);
      doc.add({ type: 'poly', closed: true, lt: 'DASHED', layer: '_DUG-EQUIP NOVO', pts: [{ x: 540, y: 593 }, { x: 540, y: 828 }, { x: 432, y: 828 }, { x: 432, y: 593 }] }, L.entities);
    });
    await type('BRUNIFILAR');
    const ins = [...L.entities.values()].filter((e) => e.block === 'CIRCUITO');
    const fil = ins.filter((e) => e.dyn?.state === 'DJ' || e.dyn?.state === 'DR_H').sort((a, b) => a.x - b.x);
    const circsQ = de('circ').map(dados);
    ok(fil.length === circsQ.length + 1 && fil.every((e, i) => near(e.x, 489.05 + i * 19.915, 1e-6) && e.y === 719.8), 'a fileira: um CIRCUITO por circuito e um DR, a cada 19,915 a partir do primeiro', JSON.stringify(fil.map((e) => [e.dyn.state, +e.x.toFixed(2), e.attrs.CIRCUITO])));
    const dr = fil.findIndex((e) => e.dyn.state === 'DR_H');
    ok(dr === 0 && fil.slice(1).every((e) => e.dyn.state === 'DJ'), 'geral pequeno: o DR geral primeiro e todos os circuitos atrás dele', JSON.stringify(fil.map((e) => e.dyn.state + ':' + e.attrs.CIRCUITO)));
    const forca = circsQ.find((d) => d.tipo === 'forca');
    const fAc = fil.find((e) => e.attrs.CIRCUITO === forca.id);
    ok(fAc && fAc.attrs.IN_DJ_V === '25A' && fAc.attrs.POLOS_DJ === '1P' && fAc.attrs.III_V === 'I' && fAc.attrs.NOME === forca.desc.toUpperCase(), 'atributos do circuito: nome, C.x, 25A, 1P', JSON.stringify(fAc?.attrs));
    ok(/^\d+A$/.test(fil[dr].attrs.IN_DR_H) && fil[dr].attrs.POLOS_DR_H === '4P', 'o DR: corrente comercial e 4P', JSON.stringify(fil[dr].attrs));
    const geral = ins.find((e) => e.dyn?.state === 'DJ_H'), txq = [...L.entities.values()].find((e) => e.block === 'E-TXT QD'), tim = [...L.entities.values()].find((e) => e.type === 'text');
    ok(/^\d+A$/.test(geral.attrs.IN_DJ_H) && geral.attrs.POLOS_DJ_H === '3P' && txq.attrs['3ɸ-YYY/XXXV'] === '3ɸ-380/220V' && txq.attrs['QD-XX'] === 'QDG' && /^3ɸ-380\/220V - Imin = \d+A$/.test(tim.s), 'geral, E-TXT QD e o texto do barramento preenchidos', JSON.stringify([geral.attrs.IN_DJ_H, txq.attrs, tim.s]));
    await type('BRUNIFILAR');
    ok([...L.entities.values()].filter((e) => e.block === 'CIRCUITO' && (e.dyn?.state === 'DJ' || e.dyn?.state === 'DR_H')).length === fil.length, 'BRUNIFILAR de novo não duplica a fileira');
  }
  // BRFRENTE: a vista frontal num bloco leve, onde clicar (na planta, em tamanho real: módulo de 6 mm × 3)
  {
    await type('BRFRENTE', '1000,0');
    const vf = doc.all().filter((e) => e.type === 'insert' && /^BR-FRENTE /.test(e.block));
    const def = vf[0] && doc.blocks.get(vf[0].block);
    const txs = (def?.entities || []).filter((e) => e.type === 'text').map((e) => e.s);
    ok(vf.length === 1 && near(vf[0].sx, 0.003, 1e-12) && vf[0].x === 1000 && dados(vf[0])?.parte === 'frente', 'BRFRENTE insere um bloco onde clica, na escala real', JSON.stringify(vf.map((e) => [e.block, e.sx, e.x])));
    ok(txs.includes('C25') && txs.includes('DPS') && txs.includes('GERAL') && txs.some((s) => /^IDR/.test(s) || s === 'IDR') && txs.includes('N') && txs.includes('PE') && txs.some((s) => /^QDG - 3ɸ-380\/220V$/.test(s)), 'a vista tem o disjuntor C25 do ar-condicionado, geral, DPS, IDR, barras N e PE e o título', JSON.stringify(txs));
    ok(def.entities.length < 300 && def.entities.filter((e) => e.type === 'hatch').length < 60, 'leve: poucas entidades', def.entities.length + ' entidades');
    await type('BRFRENTE');
    ok(doc.all().filter((e) => e.type === 'insert' && /^BR-FRENTE /.test(e.block)).length === 1, 'BRFRENTE de novo atualiza o bloco, sem outra cópia');
  }
  if (process.argv.includes('--verbose')) console.log(log.join('\n'));
}

console.log(`eletrica-br: ${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
