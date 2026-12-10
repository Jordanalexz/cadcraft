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


// ---- os comandos num desenho em memória (BRQUADRO, BRPONTO, BRCIRCUITO, BRDIMENSIONAR)
{
  const { setup } = await import('./harness.mjs');
  const h = await setup({ units: 'meters' });
  const { doc, eng, type, log, started } = h;
  const linha = { type: 'line', x1: -0.1, y1: 0, x2: 0.1, y2: 0 };
  doc.change('teste', () => {
    for (const name of ['QUADRO NOVO', 'E-PF-MONO', 'iluminação', 'E-ROTA DE CABOS']) doc.defineBlock({ name, base: { x: 0, y: 0 }, entities: [linha] });
    doc.add({ type: 'insert', block: 'QUADRO NOVO', x: 0, y: 0, sx: 1, sy: 1, rot: 0 }, doc.entities);
  });
  const dados = (e) => started.kinds.getData('eletrica-br', e);
  // BRQUADRO: clica no quadro e aceita o cabeçalho padrão, com 10 m de alimentador
  await type('BRQUADRO'); eng.click({ x: 0, y: 0 }); await h.settle();
  await type('', '', '', '', '', '10', '');
  const qd = doc.all().find((e) => e.type === 'insert' && e.block === 'QUADRO NOVO');
  ok(dados(qd)?.k === 'qd' && dados(qd).nome === 'QDG' && dados(qd).tensao === 380 && dados(qd).sistema === '3F' && near(dados(qd).reserva, 0.2, 1e-9), 'BRQUADRO grava o cabeçalho no insert do quadro', JSON.stringify(dados(qd)));
  // BRPONTO: duas tomadas de 1500 VA no C.1 e três luminárias de 100 VA no C.2
  await type('BRPONTO', 'N', 'T', '1500', 'C.1', '5,0', '10,0', '');
  await type('BRPONTO', 'N', 'L', '100', 'C.2', '5,5', '10,5', '15,5', '');
  const pts = doc.all().filter((e) => dados(e)?.k === 'pt');
  ok(pts.length === 5 && pts.filter((e) => e.block === 'E-PF-MONO').length === 2 && pts.filter((e) => e.block === 'iluminação').length === 3, 'BRPONTO usa os blocos sugeridos pela biblioteca (E-PF-MONO, iluminação)', pts.map((e) => e.block).join());
  // BRCIRCUITO: aceita tudo (o tipo vem dos pontos)
  await type('BRCIRCUITO', 'C.1', '', '', '', '', '', '', '', '', '', '');
  await type('BRCIRCUITO', 'C.2', '', '', '', '', '', '', '', '', '', '');
  const circs = doc.all().filter((e) => dados(e)?.k === 'circ');
  ok(circs.length === 2 && circs.every((e) => e.type === 'point' && e.layer === '_BR-DADOS'), 'BRCIRCUITO cria um POINT por circuito na camada _BR-DADOS');
  const c1 = circs.map(dados).find((d) => d.id === 'C.1'), c2 = circs.map(dados).find((d) => d.id === 'C.2');
  ok(c1.tipo === 'tomada' && c2.tipo === 'iluminacao' && c1.djMan === null && c1.fases === '', 'o tipo vem dos pontos; disjuntor e fases ficam automáticos', JSON.stringify(c1));
  // BRDIMENSIONAR: distribui as fases e lista
  log.length = 0;
  await type('BRDIMENSIONAR');
  const d1 = doc.all().map(dados).find((d) => d?.k === 'circ' && d.id === 'C.1');
  const l1 = log.find((s) => /^\s+C\.1\b/.test(s)) || '';
  ok(/F\+N\+T R\b/.test(l1) && d1.fases === 'R', 'BRDIMENSIONAR põe o circuito mais pesado na fase R e grava no circuito', d1.fases);
  ok(/3[.,]000 VA/.test(l1) && /\b20 A\b/.test(l1) && /2[.,]5 mm²/.test(l1), 'a listagem do C.1: 3000 VA, disjuntor 20 A, 2,5 mm²', l1);
  ok(log.some((s) => /QDG/.test(s)) && !log.some((s) => /\{\w+\}|\[object|undefined|NaN/.test(s)), 'a listagem tem o cabeçalho e nenhum campo sem preencher', log.join('\n'));
  ok(log.some((s) => /2,5\/2,5\/2,5 mm²/.test(s)), 'alimentador pequeno fica em 2,5 mm² (mínimo de força, Tabela 47)');
  if (process.argv.includes('--verbose')) console.log(log.join('\n'));
}

console.log(`eletrica-br: ${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
