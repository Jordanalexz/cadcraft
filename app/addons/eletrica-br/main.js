/* SPDX-License-Identifier: Apache-2.0 */
/**
 * main.js — o add-on Elétrica BR: projeto elétrico 2D no padrão de entrega da Extratech (pontos na planta, circuitos,
 * quadro de cargas dimensionado pela NBR 5410, planilha Excel, unifilar e aterramento), com os blocos do próprio escritório.
 *
 * Tudo o que o add-on guarda fica nos dados do add-on (xdata) dos inserts e de um POINT por circuito (lib/modelo.js):
 * o desenho abre, plota e salva em DWG/DXF igual com ou sem o add-on.
 *
 * O fluxo: põe o quadro, lança os pontos (sem pensar em circuito) e manda dimensionar; os circuitos saem sozinhos.
 *   BRQUADRO (BRQ)       insere o quadro (bloco da biblioteca) onde clicar; Editar muda o cabeçalho de um quadro já posto
 *   BRLUZ (BRL), BRTOMADA (BRT), BRFORCA (BRF), BRPONTO (BRP)
 *                        lança pontos com o bloco da biblioteca e a potência (VA); Selecionar marca blocos que já estão na planta
 *   BRDIMENSIONAR (BRD)  monta os circuitos dos pontos soltos (auto.js: iluminação e tomadas separadas, > 10 A sozinho, até 20 A
 *                        por circuito, os pontos mais próximos juntos), mede o comprimento, distribui as fases e lista o quadro
 *                        e desenha a planta: uma rota tracejada por circuito (do quadro pelos pontos; é nela que o comprimento
 *                        é medido) e o rótulo E-ROTA DE CABOS "C.x #bitola" em cada ponto
 *   BRROTA (BRR)         desenha de novo as rotas de todos os circuitos
 *   BRUNIFILAR (BRU)     monta o unifilar na prancha DUG: um CIRCUITO (estado DJ) por circuito, os de DR atrás do DR (DR_H),
 *                        o disjuntor geral, a tensão do E-TXT QD e o "Imin" do barramento (lib/unifilar.js)
 *   BRFRENTE (BRVF)      a vista frontal do quadro (montagem): caixa, trilhos, disjuntores, DPS, IDR e barras N/PE, num bloco leve
 *                        onde clicar; de novo, só redesenha o bloco (lib/frente.js)
 *   BRCIRCUITO (BRC)     detalha um circuito: descrição, tipo, alimentação, fases, isolação, DR, valores manuais; um circuito
 *                        editado deixa de ser automático (Refazer não mexe nele)
 *   BRBIBLIOTECA (BRB)   o modelo de cada papel: um insert já desenhado na planta (bloco, escala, camada), sugerido pelos
 *                        nomes dos blocos da Extratech; fica gravado no desenho (as cópias *U… mudam de nome de um DWG a outro)
 *   BRREGRAS             corrente máxima por circuito e o limite do circuito exclusivo
 */
import { setT, t } from './lib/text.js';
import { ler, circuitosDoQuadro, pontosSoltos, proximoCircuito, sugerirBiblioteca, modeloDe, insertDoModelo, ordem, nomeDe, PAPEIS, CAMADA_DADOS } from './lib/modelo.js';
import { montar as montarFrente } from './lib/frente.js';
import { posicoes, attrsCircuito, textoBarramento, textoTensao, passoDe, polosDe } from './lib/unifilar.js';
import { quadro as calcQuadro, balancear } from './lib/dimensionamento.js';
import { agrupar, comprimento, metrosPorUnidade, REGRAS_PADRAO } from './lib/auto.js';
import { QUADRO_PADRAO, CIRCUITO_PADRAO } from './lib/tabelas.js';
import { cadeia, saidaDoQuadro, rota, comprimentoDe, estiloRota, bitolaTxt, lugarDoRotulo, ESTADO_ROTULO } from './lib/desenho.js';
import { setVisibility } from '../../dyn-blocks.js';
import { entityBounds } from '../../geom.js';

const VA_PADRAO = { luminaria: 100, tomada: 200, forca: 1000 };
const TIPO_DO_PAPEL = { luminaria: 'iluminacao', tomada: 'tomada', forca: 'forca' };
const LETRA = { luminaria: 'L', tomada: 'T', forca: 'F' }, PAPEL_DA_LETRA = { L: 'luminaria', T: 'tomada', F: 'forca' };

export function activate(api) {
  setT(api.t);
  const opt = (k, l) => api.commands.option(k, l);
  const yes = (r) => (r?.option ?? r);
  const cmd = (name, aliases, fn) => api.commands.add(name, aliases.filter((a) => !api.commands.has(a)), fn, { help: () => t('cmd.' + name.toLowerCase() + '.help') });
  const dados = (e) => { try { return e && e.xd ? api.data.get(e) : null; } catch { return null; } };
  const gravarEm = (doc, map, id, d) => { const e = map.get(id); if (e) doc.update(id, api.data.set(e, d), map); };
  const gravar = (doc, id, d) => gravarEm(doc, doc.entities, id, d);
  const projeto = (doc) => ler(doc.entities.values(), dados, doc.blocks);
  const ultimo = { circ: '', papel: 'tomada', va: { ...VA_PADRAO } };
  const regras = () => ({ ...REGRAS_PADRAO, ...(api.storage.get('regras') || {}) });

  // ---- a biblioteca: os modelos escolhidos (um POINT {k:'bib'} na camada _BR-DADOS) sobre as sugestões pelo que está na planta
  const bibSalva = (doc) => { for (const e of doc.entities.values()) { const d = e.xd ? dados(e) : null; if (d?.k === 'bib') return { id: e.id, papeis: d.papeis || {} }; } return null; };
  const biblioteca = (doc) => {
    const out = { ...sugerirBiblioteca(doc.entities.values(), doc.blocks), ...(bibSalva(doc)?.papeis || {}) };
    for (const k of Object.keys(out)) if (!doc.blocks.has(out[k].bloco)) delete out[k];
    return out;
  };
  const camadaDados = (doc) => { if (!doc.layers.has(CAMADA_DADOS)) doc.addLayer({ name: CAMADA_DADOS, color: 8, plot: false }); };
  const gravarBib = (doc, papel, m) => {
    const tem = bibSalva(doc);
    const papeis = { ...(tem?.papeis || {}), [papel]: m };
    if (tem) { gravar(doc, tem.id, { k: 'bib', papeis }); return; }
    camadaDados(doc);
    const ent = doc.add({ type: 'point', x: 0, y: 0, layer: CAMADA_DADOS }, doc.entities);
    gravar(doc, ent.id, { k: 'bib', papeis });
  };
  /** Pede um exemplo do papel: clique num bloco já desenhado (ou N para digitar o nome do bloco). → modelo ou null. */
  const escolherModelo = async (c, papel) => {
    const doc = c.doc;
    const r = await c.entity(t('ask.modelo', { papel: t('papel.' + papel) }), { none: true, options: [opt('N', t('opt.nome'))] });
    let m = null;
    if (r?.option === 'N') {
      const nome = await str(c, 'ask.modelo.nome', {}, '');
      if (nome && doc.blocks.has(nome)) m = { bloco: nome, nome, sx: 1, sy: 1, rot: 0, layer: undefined, color: null };
      else if (nome) c.print(t('err.bloco', { bloco: nome }));
    } else if (r) {
      const e = doc.entities.get(r.id ?? r);
      if (e?.type === 'insert') m = modeloDe(e, doc.blocks); else c.print(t('err.modelo.insert'));
    }
    if (!m) return null;
    doc.change('BRBIBLIOTECA', () => gravarBib(doc, papel, m));
    c.print(t('done.modelo', { papel: t('papel.' + papel), nome: m.nome, esc: fmt(Math.abs(m.sx), 3) }));
    return m;
  };
  /** O modelo de um papel; sem nenhum, pede um exemplo na hora. */
  const modeloPara = async (c, papel) => biblioteca(c.doc)[papel] || (c.print(t('aviso.sem.modelo', { papel: t('papel.' + papel) })), await escolherModelo(c, papel));
  // Enter vazio num prompt de texto devolve '' (o motor não aplica o padrão sozinho); Esc cancela o comando inteiro
  const str = async (c, key, vars, def) => { const v = String((await c.string(t(key, vars), def ? { default: def } : {})) ?? '').trim(); return v === '' ? (def ?? '') : v; };
  /** Um valor manual: Enter mantém o atual, A volta ao automático (null), um número troca. */
  const manual = async (c, key, atual) => { const v = await str(c, key, {}, atual != null ? String(atual) : t('auto')); if (/^a(uto(m[aá]tico)?)?$/i.test(v) || v === t('auto')) return null; return numOu(v, atual ?? null); };
  const numOu = (s, def) => { if (s === null || s === '') return def; const n = Number(String(s).replace(',', '.')); return Number.isFinite(n) ? n : def; };
  const fmt = (n, d = 2) => (n === null || n === undefined || !Number.isFinite(n) ? '—' : n.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d }));
  const sec = (s) => (s == null ? '—' : fmt(s, s % 1 ? 1 : 0));
  const manh = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

  // ---- biblioteca e regras

  cmd('BRBIBLIOTECA', ['BRB'], async (c) => {
    const doc = c.doc;
    const papeis = Object.keys(PAPEIS);
    for (;;) {
      const atual = biblioteca(doc);
      papeis.forEach((papel, i) => { const m = atual[papel]; c.print(t('bib.linha', { n: i + 1, papel: t('papel.' + papel), bloco: m ? m.nome + (m.bloco !== m.nome ? ' (' + m.bloco + ')' : '') + ' · ' + t('bib.escala') + ' ' + fmt(Math.abs(m.sx), 3) : t('bib.nenhum') })); });
      const r = yes(await c.keyword(t('ask.bib.qual'), { options: papeis.map((p, i) => opt(String(i + 1), t('papel.' + p))), none: true }));
      const papel = papeis[Number(r) - 1];
      if (!papel) return;
      await escolherModelo(c, papel);
    }
  });

  cmd('BRREGRAS', [], async (c) => {
    const r0 = regras();
    const imax = numOu(await str(c, 'ask.regras.imax', {}, String(r0.imax)), r0.imax);
    const dedicado = numOu(await str(c, 'ask.regras.dedicado', {}, String(r0.dedicado)), r0.dedicado);
    api.storage.set('regras', { imax, dedicado });
    c.print(t('done.regras', { imax, dedicado }));
  });

  // ---- quadro

  cmd('BRQUADRO', ['BRQ'], async (c) => {
    const doc = c.doc;
    let rot = 0;
    const mod = await modeloPara(c, 'quadro');
    for (;;) {
      const p = mod ? await c.point(t('ask.quadro.onde'), { options: [opt('G', t('opt.girar')), opt('E', t('opt.editar'))] }) : { option: 'E' };
      if (p?.option === 'G') { rot = (rot + Math.PI / 2) % (2 * Math.PI); continue; }
      if (p?.option === 'E') { await editarQuadro(c); return; }
      if (!p) return;
      const m = projeto(doc);
      const nomes = new Set(m.quadros.map((q) => q.d.nome));
      const def = !nomes.has('QDG') ? 'QDG' : 'QD' + (m.quadros.filter((q) => !q.d.copia).length + 1);
      const nome = (await str(c, 'ask.quadro.nome', {}, def)).toUpperCase();
      const copia = nomes.has(nome);
      const d = copia ? { k: 'qd', nome, copia: true } : { ...QUADRO_PADRAO, k: 'qd', nome };
      doc.change('BRQUADRO', () => { const ent = doc.add(insertDoModelo(mod, p, rot, doc.blocks), doc.entities); gravar(doc, ent.id, d); });
      c.print(t(copia ? 'done.quadro.copia' : 'done.quadro.posto', { nome, tensao: d.tensao, sistema: d.sistema }));
      return;
    }
  });

  /** Muda o cabeçalho de um quadro já posto (ou transforma um bloco qualquer em quadro). */
  const editarQuadro = async (c) => {
    const doc = c.doc;
    const pick = await c.entity(t('ask.quadro.pick'));
    if (!pick) return;
    const id = pick.id ?? pick, e = doc.entities.get(id);
    if (!e || e.type !== 'insert') { c.print(t('err.quadro.insert')); return; }
    const m = projeto(doc);
    const tem = dados(e);
    const d0 = { ...QUADRO_PADRAO, ...(tem && tem.k === 'qd' ? tem : {}) };
    const nome = (await str(c, 'ask.quadro.nome', {}, d0.nome)).toUpperCase();
    if (m.quadros.some((q) => q.id !== id && q.d.nome === nome && !q.d.copia)) {
      doc.change('BRQUADRO', () => gravar(doc, id, { k: 'qd', nome, copia: true }));
      c.print(t('done.quadro.copia', { nome }));
      return;
    }
    const tensao = numOu(await str(c, 'ask.quadro.tensao', {}, String(d0.tensao)), d0.tensao);
    const sistema = yes(await c.keyword(t('ask.quadro.sistema'), { options: [opt('3F', '3F'), opt('2F', '2F'), opt('F+N', 'F+N')], default: d0.sistema })) || d0.sistema;
    const reserva = numOu(await str(c, 'ask.quadro.reserva', {}, String(Math.round(d0.reserva * 100))), d0.reserva * 100) / 100;
    const local = await str(c, 'ask.quadro.local', {}, d0.local);
    const dist = numOu(await str(c, 'ask.quadro.dist', {}, String(d0.dist)), d0.dist);
    const origem = await str(c, 'ask.quadro.origem', {}, d0.origem || 'GERADOR');
    const d = { ...d0, k: 'qd', nome, tensao, sistema: ['3F', '2F', 'F+N'].includes(sistema) ? sistema : d0.sistema, reserva, local, dist, origem };
    delete d.copia;
    doc.change('BRQUADRO', () => gravar(doc, id, d));
    c.print(t('done.quadro', { nome: d.nome, tensao: d.tensao, sistema: d.sistema }));
  };

  // ---- pontos

  /** Lança pontos de um papel; no prompt dá para trocar o tipo, a potência, girar ou marcar blocos existentes. */
  const lancar = async (c, papel0) => {
    const doc = c.doc;
    let papel = papel0;
    if (!papel) {
      const r = yes(await c.keyword(t('ask.ponto.papel'), { options: [opt('L', t('papel.luminaria')), opt('T', t('papel.tomada')), opt('F', t('papel.forca'))], default: LETRA[ultimo.papel] }));
      papel = PAPEL_DA_LETRA[r];
      if (!papel) return;
    }
    let rot = 0, n = 0;
    for (;;) {
      ultimo.papel = papel;
      const va = ultimo.va[papel];
      const mod = await modeloPara(c, papel === 'forca' ? 'tomada' : papel);
      if (!mod) return;
      const outros = Object.keys(LETRA).filter((x) => x !== papel).map((x) => opt(LETRA[x], t('papel.' + x)));
      const p = await c.point(t('ask.ponto.onde', { papel: t('papel.' + papel), va: fmt(va, 0) }), { none: true, options: [opt('P', t('opt.potencia')), ...outros, opt('G', t('opt.girar')), opt('S', t('opt.selecionar'))] });
      if (p?.option === 'P') { ultimo.va[papel] = numOu(await str(c, 'ask.ponto.va', {}, String(va)), va); continue; }
      if (p?.option && PAPEL_DA_LETRA[p.option]) { papel = PAPEL_DA_LETRA[p.option]; continue; }
      if (p?.option === 'G') { rot = (rot + Math.PI / 2) % (2 * Math.PI); continue; }
      if (p?.option === 'S') {
        const ids = await c.select(t('ask.ponto.sel'));
        let k = 0;
        if (ids?.size) doc.change('BRPONTO', () => { for (const id of ids) { const e = doc.entities.get(id), pd = dados(e); if (e?.type === 'insert' && (!pd || pd.k === 'pt')) { gravar(doc, id, { k: 'pt', papel, va, circ: pd?.circ || '' }); k++; } } });
        c.print(t('done.marcados', { n: k, papel: t('papel.' + papel), va: fmt(va, 0) }));
        n += k;
        continue;
      }
      if (!p || p.option) break;
      doc.change('BRPONTO', () => { const ent = doc.add(insertDoModelo(mod, p, rot, doc.blocks), doc.entities); gravar(doc, ent.id, { k: 'pt', papel, va, circ: '' }); });
      n++;
    }
    if (n) c.print(t('done.pontos', { n }));
  };
  cmd('BRPONTO', ['BRP'], (c) => lancar(c, null));
  cmd('BRLUZ', ['BRL'], (c) => lancar(c, 'luminaria'));
  cmd('BRTOMADA', ['BRT'], (c) => lancar(c, 'tomada'));
  cmd('BRFORCA', ['BRF'], (c) => lancar(c, 'forca'));

  // ---- circuitos

  /** O quadro principal mais perto de um ponto. */
  const quadroPerto = (m, p) => {
    let best = null;
    for (const q of m.quadros.filter((x) => !x.d.copia)) if (!best || manh(q.p, p) < manh(best.p, p)) best = q;
    return best;
  };

  /** Cria os circuitos dos pontos soltos (sem circuito ou com um circuito que não existe). → quantos circuitos. */
  const montarCircuitos = (doc, refazer) => {
    let m = projeto(doc);
    if (refazer) {
      const autos = m.circuitos.filter((c) => c.d.auto);
      const ids = new Set(autos.map((c) => c.d.id));
      for (const c of autos) doc.remove(c.id, doc.entities);
      for (const p of m.pontos) if (ids.has(p.d.circ)) gravar(doc, p.id, { ...p.d, circ: '' });
      m = projeto(doc);
    }
    const soltos = pontosSoltos(m);
    if (!soltos.length) return 0;
    const porQuadro = new Map();
    for (const p of soltos) { const q = quadroPerto(m, p.p); if (!q) continue; if (!porQuadro.has(q)) porQuadro.set(q, []); porQuadro.get(q).push(p); }
    let prox = ordem(proximoCircuito(m));
    const conta = {};
    for (const c of m.circuitos) conta[c.d.tipo] = (conta[c.d.tipo] || 0) + 1;
    camadaDados(doc);
    let n = 0;
    for (const [q, pts] of porQuadro) {
      const vfn = (q.d.tensao || 380) / (q.d.sistema === 'F+N' ? 1 : Math.sqrt(3));
      const grupos = agrupar(pts.map((p) => ({ id: p.id, x: p.p.x, y: p.p.y, papel: p.d.papel, va: p.d.va })), q.p, { ...regras(), vfn });
      for (const g of grupos) {
        const id = 'C.' + prox++;
        conta[g.tipo] = (conta[g.tipo] || 0) + 1;
        const d = { ...CIRCUITO_PADRAO, k: 'circ', auto: true, quadro: q.d.nome, id, desc: t('desc.' + g.tipo) + ' ' + conta[g.tipo], tipo: g.tipo, fases: '', djMan: null, caboMan: null, distMan: null, dr: g.tipo === 'tomada' };
        const ent = doc.add({ type: 'point', x: q.p.x, y: q.p.y, layer: CAMADA_DADOS }, doc.entities);
        gravar(doc, ent.id, d);
        for (const pid of g.pontos) { const pe = doc.entities.get(pid); gravar(doc, pid, { ...dados(pe), circ: id }); }
        n++;
      }
    }
    return n;
  };

  /** O comprimento (m) de cada circuito: medido na rota desenhada; sem rota, do quadro pelos pontos, em ângulo reto. */
  const distancias = (doc, m) => {
    const k = metrosPorUnidade(doc.meta.units), out = new Map();
    for (const g of m.gerados) if (g.d.parte === 'rota' && g.d.circ) out.set(g.d.circ, Math.round(comprimentoDe(g.e) * k * 10) / 10);
    for (const c of m.circuitos) {
      if (out.has(c.d.id)) continue;
      const q = m.quadros.find((x) => x.d.nome === c.d.quadro && !x.d.copia);
      const pts = m.pontos.filter((p) => p.d.circ === c.d.id).map((p) => p.p);
      if (q && pts.length) out.set(c.d.id, Math.round(comprimento(q.p, pts) * k * 10) / 10);
    }
    return out;
  };

  // ---- o desenho dos circuitos: rotas e rótulos (lib/desenho.js), marcados { k:'ger', parte, circ }

  /**
   * Uma rota por circuito, do quadro pelos pontos. A rota que já existe fica (pode ter sido ajeitada à mão) enquanto o
   * circuito tiver os mesmos pontos; com pontos novos ou tirados, é refeita. `todas` refaz todas. → quantas desenhou.
   */
  const desenharRotas = (doc, todas = false) => {
    const m = projeto(doc), estilo = estiloRota(doc.entities.values());
    const rotas = new Map(m.gerados.filter((g) => g.d.parte === 'rota').map((g) => [g.d.circ, g]));
    let n = 0;
    for (const c of m.circuitos) {
      const pts = m.pontos.filter((p) => p.d.circ === c.d.id);
      const q = m.quadros.find((x) => x.d.nome === c.d.quadro && !x.d.copia);
      const chave = pts.map((p) => p.id).sort((a, b) => a - b).join(',');
      const tem = rotas.get(c.d.id);
      rotas.delete(c.d.id);
      if (tem && !todas && tem.d.pts === chave && q) continue;
      if (tem) doc.remove(tem.id, doc.entities);
      if (!q || !pts.length) continue;
      const ordem = cadeia(q.p, pts.map((p) => p.p));
      const ini = saidaDoQuadro(entityBounds(q.e, doc.blocks), q.p, ordem[0]);
      const e = rota([ini, ...ordem], estilo);
      if (!e) continue;
      if (e.layer && !doc.layers.has(e.layer)) doc.addLayer({ name: e.layer, color: 6 });
      const ent = doc.add(e, doc.entities);
      gravar(doc, ent.id, { k: 'ger', parte: 'rota', circ: c.d.id, pts: chave });
      n++;
    }
    for (const g of rotas.values()) doc.remove(g.id, doc.entities);   // rotas de circuitos que não existem mais
    return n;
  };

  /** Os rótulos E-ROTA DE CABOS de todos os pontos (refeitos a cada cálculo). secoes: Map circuito → seção (mm²). */
  const desenharRotulos = (doc, secoes, alims) => {
    const m = projeto(doc);
    for (const g of m.gerados) if (g.d.parte === 'rotulo') doc.remove(g.id, doc.entities);
    const mod = biblioteca(doc).rotulo;
    if (!mod) return -1;
    let n = 0;
    for (const p of m.pontos) {
      if (!p.d.circ || !m.circuitos.some((x) => x.d.id === p.d.circ)) continue;
      const e = insertDoModelo(mod, lugarDoRotulo(p.p, mod), 0, doc.blocks);
      e.attrs = { ...(e.attrs || {}), CIRCUITO2: p.d.circ, BITOLA: bitolaTxt(secoes.get(p.d.circ)) };
      const ent = doc.add(e, doc.entities);
      gravar(doc, ent.id, { k: 'ger', parte: 'rotulo', circ: p.d.circ });
      const est = ESTADO_ROTULO[alims.get(p.d.circ)];
      if (est) { try { setVisibility(doc, ent.id, est, doc.entities); } catch { /* bloco sem esse estado: fica como está */ } }
      n++;
    }
    return n;
  };

  cmd('BRDIMENSIONAR', ['BRD'], async (c) => {
    const doc = c.doc;
    if (!projeto(doc).quadros.some((q) => !q.d.copia)) { c.print(t('err.sem.quadro')); return; }
    const temAuto = projeto(doc).circuitos.some((x) => x.d.auto);
    let refazer = false;
    if (temAuto) refazer = yes(await c.keyword(t('ask.dim.acao'), { options: [opt('C', t('opt.calcular')), opt('R', t('opt.refazer'))], default: 'C' })) === 'R';
    let novos = 0;
    doc.change('BRDIMENSIONAR', () => { novos = montarCircuitos(doc, refazer); });
    if (novos) c.print(t('done.circuitos', { n: novos }));
    let nr = 0;
    doc.change('BRDIMENSIONAR', () => { nr = desenharRotas(doc, refazer); });
    if (nr) c.print(t('done.rotas', { n: nr }));
    let m = projeto(doc);
    const secoes = new Map(), alims = new Map();
    for (const q of m.quadros.filter((x) => !x.d.copia)) {
      let circs = circuitosDoQuadro(m, q.d.nome, distancias(doc, m));
      if (!circs.length) { c.print(t('aviso.sem.circ', { nome: q.d.nome })); continue; }
      const fases = balancear(circs);
      if (fases.size) {
        doc.change('BRDIMENSIONAR', () => { for (const cc of circs) if (fases.has(cc.id)) { const ent = m.circuitos.find((x) => x.d.id === cc.id); if (ent) gravar(doc, ent.id, { ...ent.d, fases: fases.get(cc.id) }); } });
        m = projeto(doc);
        circs = circuitosDoQuadro(m, q.d.nome, distancias(doc, m));
      }
      const res = calcQuadro(circs, q.d);
      for (const l of res.linhas) { secoes.set(l.id, l.secao); alims.set(l.id, l.alim); }
      listar(c, res);
    }
    let nl = 0;
    doc.change('BRDIMENSIONAR', () => { nl = desenharRotulos(doc, secoes, alims); });
    c.print(nl < 0 ? t('aviso.sem.rotulo') : t('done.rotulos', { n: nl }));
    const soltos = pontosSoltos(projeto(doc));
    if (soltos.length) c.print(t('aviso.soltos', { n: soltos.length }));
  });

  // ---- o unifilar na prancha DUG (lib/unifilar.js): troca a fileira de circuitos e preenche geral, tensão e barramento

  /** A folha do unifilar: o layout DUG, ou o que tiver o disjuntor geral (CIRCUITO no estado DJ_H). */
  const folhaUnifilar = (doc) => {
    const geral = (e) => e?.type === 'insert' && nomeDe(doc.blocks, e.block) === 'CIRCUITO' && e.dyn?.state === 'DJ_H';
    return doc.layouts.find((l) => /^dug$/i.test(l.name)) || doc.layouts.find((l) => [...l.entities.values()].some(geral)) || null;
  };
  const copiaDe = (e) => { const { id, key, ...resto } = e; return JSON.parse(JSON.stringify(resto)); };   // eslint-disable-line no-unused-vars

  /** O quadro a desenhar: o único, ou o que o usuário digitar. */
  const escolherQuadro = async (c, m) => {
    const qs = m.quadros.filter((x) => !x.d.copia);
    if (qs.length < 2) return qs[0] || null;
    const nome = await str(c, 'ask.qual.quadro', { lista: qs.map((x) => x.d.nome).join(', ') }, qs[0].d.nome);
    return qs.find((x) => String(x.d.nome).toUpperCase() === nome.toUpperCase()) || qs[0];
  };

  /** O quadro calculado como no BRD. → { q, res } ou null (com a mensagem já impressa) */
  const calcular = async (c) => {
    const doc = c.doc, m = projeto(doc);
    const q = await escolherQuadro(c, m);
    if (!q) { c.print(t('err.sem.quadro')); return null; }
    const circs = circuitosDoQuadro(m, q.d.nome, distancias(doc, m));
    if (!circs.length) { c.print(t('aviso.sem.circ', { nome: q.d.nome })); return null; }
    return { q, res: calcQuadro(circs, q.d) };
  };

  cmd('BRUNIFILAR', ['BRU'], async (c) => {
    const doc = c.doc;
    const L = folhaUnifilar(doc);
    if (!L) { c.print(t('err.sem.dug')); return; }
    const r = await calcular(c);
    if (!r) return;
    const { q, res } = r, map = L.entities;
    const circ = [...map.values()].filter((e) => e.type === 'insert' && nomeDe(doc.blocks, e.block) === 'CIRCUITO');
    const est = (s) => circ.filter((e) => e.dyn?.state === s);
    const fileira = [...est('DJ'), ...est('DR_H'), ...est('DJ+DR')];
    const modDJ = est('DJ').find((e) => dados(e)?.k !== 'ger') || est('DJ')[0], modDR = est('DR_H').find((e) => dados(e)?.k !== 'ger') || est('DR_H')[0];
    const modDJDR = est('DJ+DR')[0] || null;
    if (!modDJ && !modDJDR) { c.print(t('err.unif.modelo')); return; }
    const g0 = fileira.map((e) => dados(e)).find((d) => d?.k === 'ger' && d.parte === 'unifilar' && d.x0 != null);
    const x0 = g0 ? g0.x0 : Math.min(...fileira.map((e) => e.x));
    const passo = g0 ? g0.passo : passoDe(fileira.map((e) => e.x));
    const pos = posicoes(res.linhas, q.d.sistema, res.djGeral);
    let semDR = 0;
    doc.change('BRUNIFILAR', () => {
      const mDJ = copiaDe(modDJ || modDJDR), mDR = modDR ? copiaDe(modDR) : null, mDJDR = modDJDR ? copiaDe(modDJDR) : null;
      for (const e of fileira) doc.remove(e.id, map);
      pos.forEach((p, i) => {
        const mod = p.k === 'dj' ? (p.dr && mDJDR ? mDJDR : mDJ) : mDR;
        if (!mod) { semDR++; return; }
        const e = { ...JSON.parse(JSON.stringify(mod)), x: x0 + i * passo, y: mDJ.y };
        e.attrs = { ...(e.attrs || {}), ...(p.k === 'dj' ? attrsCircuito(p.linha, p.dr) : { IN_DR_H: p.in + 'A', POLOS_DR_H: p.polos }) };
        const ent = doc.add(e, map);
        gravarEm(doc, map, ent.id, { k: 'ger', parte: 'unifilar', quadro: q.d.nome, ...(p.k === 'dj' ? { circ: p.linha.id } : { dr: p.nome }), x0, passo });
        // o estado certo quando o modelo copiado é de outro (DR próprio sem um DJ+DR na prancha, ou o contrário)
        const quer = p.k === 'dj' ? (p.dr ? 'DJ+DR' : 'DJ') : null;
        if (quer && e.dyn?.state !== quer) { try { if (setVisibility(doc, ent.id, quer, map)?.error && p.dr) semDR++; } catch { if (p.dr) semDR++; } }
      });
      for (const e of [...map.values()]) {
        if (e.type === 'insert' && nomeDe(doc.blocks, e.block) === 'CIRCUITO' && e.dyn?.state === 'DJ_H') {
          const pg = polosDe(q.d.sistema === 'F+N' ? 'F+N+T' : '3F+T');
          doc.update(e.id, { ...e, attrs: { ...(e.attrs || {}), IN_DJ_H: (res.djGeral ?? '—') + 'A', POLOS_DJ_H: pg.polos } }, map);
        } else if (e.type === 'insert' && nomeDe(doc.blocks, e.block) === 'E-TXT QD') {
          const a = { ...(e.attrs || {}) };
          for (const k of Object.keys(a)) { if (/ɸ|^3|^1/.test(k)) a[k] = textoTensao(q.d); if (/^QD-/.test(k)) a[k] = q.d.nome; }
          doc.update(e.id, { ...e, attrs: a }, map);
        } else if ((e.type === 'text' || e.type === 'mtext') && /Imin\s*=/i.test(e.s || '')) {
          doc.update(e.id, { ...e, s: textoBarramento(q.d, res.djGeral) }, map);
        }
      }
      // o contorno tracejado do quadro acompanha a fileira quando ela passa da borda
      const fim = x0 + pos.length * passo;
      for (const e of [...map.values()]) {
        if (e.type !== 'poly' || !e.closed || !/dash/i.test(e.lt || '') || e.pts.length !== 4) continue;
        const xs = e.pts.map((p) => p.x), ys = e.pts.map((p) => p.y), mx = Math.max(...xs);
        if (!(Math.min(...xs) < x0 && mx > x0 && Math.min(...ys) < mDJ.y && Math.max(...ys) > mDJ.y)) continue;
        if (fim + passo > mx) doc.update(e.id, { ...e, pts: e.pts.map((p) => (p.x === mx ? { ...p, x: fim + passo } : p)) }, map);
      }
    });
    if (semDR) c.print(t('aviso.unif.dr', { n: semDR }));
    c.print(t('done.unif', { n: res.linhas.length, nome: q.d.nome, folha: L.name, dj: res.djGeral ?? '—' }));
  });

  // ---- a vista frontal do quadro (lib/frente.js): um bloco leve "BR-FRENTE <quadro>", complemento do unifilar

  cmd('BRFRENTE', ['BRVF'], async (c) => {
    const doc = c.doc;
    const r = await calcular(c);
    if (!r) return;
    const { q, res } = r;
    const nomeBloco = 'BR-FRENTE ' + String(q.d.nome || 'QDG').replace(/[<>/\\":;?*|,=`]/g, '-');
    const { entities } = montarFrente(res, q.d, { max: regras().modulos || 24 });
    let ja = null;
    for (const e of doc.everyEntity()) if (e.type === 'insert' && e.block === nomeBloco) { ja = e; break; }
    if (ja) {
      doc.change('BRFRENTE', () => doc.defineBlock({ name: nomeBloco, base: { x: 0, y: 0 }, entities }));
      c.print(t('done.frente.atual', { nome: q.d.nome }));
      return;
    }
    const p = await c.point(t('ask.frente.onde'), { none: true });
    if (!p || p.option) return;
    const s = doc.space === doc.model ? 3 * 0.001 / metrosPorUnidade(doc.meta.units) : 1;   // na prancha, mm; na planta, tamanho real
    doc.change('BRFRENTE', () => {
      doc.defineBlock({ name: nomeBloco, base: { x: 0, y: 0 }, entities });
      const ent = doc.add({ type: 'insert', block: nomeBloco, x: p.x, y: p.y, sx: s, sy: s, rot: 0 }, doc.entities);
      gravar(doc, ent.id, { k: 'ger', parte: 'frente', quadro: q.d.nome });
    });
    c.print(t('done.frente', { nome: q.d.nome }));
  });

  cmd('BRROTA', ['BRR'], async (c) => {
    const doc = c.doc;
    let n = 0;
    doc.change('BRROTA', () => { n = desenharRotas(doc, true); });
    c.print(t('done.rotas', { n }));
  });

  const listar = (c, r) => {
    c.print(t('res.cab', { nome: r.q.nome, tensao: r.q.tensao, sistema: r.q.sistema }));
    for (const l of r.linhas) {
      c.print(t('res.linha', { id: l.id, desc: l.desc || '', alim: l.alim, fases: l.fasesTxt || '—', va: fmt(l.va, 0), i: fmt(l.i), dj: l.dj ?? '—', curva: l.curva, cabo: sec(l.secao), isol: l.isol, dist: fmt(l.dist, 1), dv: fmt(l.dv), n: l.pontos ?? 0 }));
    }
    c.print(t('res.fases', { r: fmt(r.fases.R, 0), s: fmt(r.fases.S, 0), t: fmt(r.fases.T, 0), bal: fmt(r.balanc * 100, 1) }));
    c.print(t('res.quadro', { inst: fmt(r.instalada, 0), res: fmt(r.reserva, 0), max: fmt(r.demandaMax, 0), ib: fmt(r.ib), dj: r.djGeral ?? '—', fp: fmt(r.fp) }));
    const a = r.alimentador;
    c.print(t('res.alim', { de: a.de, fase: sec(a.fase), neutro: sec(a.neutro), terra: sec(a.terra), dist: fmt(a.dist, 0), dv: fmt(a.dv) }));
    for (const av of r.avisos) c.print('  ! ' + t('av.' + av.cod, { ...av, dv: fmt(av.dv), i: fmt(av.i) }));
    if (!r.avisos.length) c.print(t('res.ok'));
  };

  cmd('BRCIRCUITO', ['BRC'], async (c) => {
    const doc = c.doc;
    const m = projeto(doc);
    // o circuito: pelo nome, ou clicando num ponto dele
    const r = await c.entity(t('ask.circ.pick'), { none: true, options: [opt('N', t('opt.nome'))] });
    let id = '';
    if (r?.option === 'N' || r === null) id = await str(c, 'ask.circ.id', {}, ultimo.circ || proximoCircuito(m));
    else if (r) { const pd = dados(doc.entities.get(r.id ?? r)); id = pd?.k === 'pt' ? pd.circ : pd?.k === 'circ' ? pd.id : ''; if (!id) { c.print(t('err.circ.ponto')); return; } }
    if (!id) return;
    ultimo.circ = id;
    const tem = m.circuitos.find((x) => x.d.id === id);
    const q = tem ? m.quadros.find((x) => x.d.nome === tem.d.quadro) : m.quadros.find((x) => !x.d.copia);
    const pontos = m.pontos.filter((p) => p.d.circ === id);
    const d0 = { ...CIRCUITO_PADRAO, quadro: q?.d.nome || '', ...(tem?.d || {}) };
    if (!tem && pontos.length) { const papeis = new Set(pontos.map((p) => p.d.papel)); if (papeis.size === 1) d0.tipo = TIPO_DO_PAPEL[[...papeis][0]] || d0.tipo; }
    c.print(t('circ.atual', { id, n: pontos.length, va: fmt(pontos.reduce((a, p) => a + (Number(p.d.va) || 0), 0), 0) }));
    const desc = (await str(c, 'ask.circ.desc', {}, d0.desc || t('desc.' + d0.tipo))).toUpperCase();
    const tipo = { I: 'iluminacao', T: 'tomada', F: 'forca', Q: 'quadro' }[yes(await c.keyword(t('ask.circ.tipo'), { options: [opt('I', t('tipo.iluminacao')), opt('T', t('tipo.tomada')), opt('F', t('tipo.forca')), opt('Q', t('tipo.quadro'))], default: { iluminacao: 'I', tomada: 'T', forca: 'F', quadro: 'Q' }[d0.tipo] }))] || d0.tipo;
    const alim = { 1: 'F+N+T', 2: '2F+T', 3: '3F+T' }[yes(await c.keyword(t('ask.circ.alim'), { options: [opt('1', 'F+N+T'), opt('2', '2F+T'), opt('3', '3F+T')], default: { 'F+N+T': '1', '2F+T': '2', '3F+T': '3' }[d0.alim] || '1' }))] || d0.alim;
    const fv = await str(c, 'ask.circ.fases', {}, alim === '3F+T' ? 'RST' : d0.fases || t('auto'));
    const fases = fv === t('auto') || /^a(uto)?$/i.test(fv) ? '' : fv.toUpperCase();
    const isol = yes(await c.keyword(t('ask.circ.isol'), { options: [opt('PVC', 'PVC'), opt('EPR', 'EPR')], default: d0.isol })) || d0.isol;
    const va = pontos.length ? null : numOu(await str(c, 'ask.circ.va', {}, String(d0.va ?? 0)), d0.va ?? 0);
    const djMan = await manual(c, 'ask.circ.dj', d0.djMan);
    const caboMan = await manual(c, 'ask.circ.cabo', d0.caboMan);
    const distMan = await manual(c, 'ask.circ.dist', d0.distMan);
    const dr = yes(await c.keyword(t('ask.circ.dr'), { options: [opt('S', t('sim')), opt('N', t('nao'))], default: d0.dr ? 'S' : 'N' })) === 'S';
    const d = { ...d0, k: 'circ', auto: false, id, desc, tipo, alim, fases, isol: isol === 'EPR' ? 'EPR' : 'PVC', ...(va != null ? { va } : {}), djMan, caboMan, distMan, dr };
    doc.change('BRCIRCUITO', () => {
      if (tem) { gravar(doc, tem.id, d); return; }
      camadaDados(doc);
      const at = q?.p || { x: 0, y: 0 };
      const ent = doc.add({ type: 'point', x: at.x, y: at.y, layer: CAMADA_DADOS }, doc.entities);
      gravar(doc, ent.id, d);
    });
    c.print(t(tem ? 'done.circ.editado' : 'done.circ.novo', { id, n: pontos.length }));
  });

  // mover pontos para outro circuito: BRC não muda pontos; BRMOVER põe os selecionados num circuito
  cmd('BRMOVER', [], async (c) => {
    const doc = c.doc;
    const ids = await c.select(t('ask.ponto.sel'));
    if (!ids?.size) return;
    const id = await str(c, 'ask.mover.para', {}, ultimo.circ || proximoCircuito(projeto(doc)));
    if (!id) return;
    ultimo.circ = id;
    let n = 0;
    doc.change('BRMOVER', () => {
      const m = projeto(doc);
      const alvo = m.circuitos.find((x) => x.d.id === id);
      if (alvo?.d.auto) gravar(doc, alvo.id, { ...alvo.d, auto: false });   // mexido à mão: Refazer não desfaz
      for (const pid of ids) { const pd = dados(doc.entities.get(pid)); if (pd?.k === 'pt') { gravar(doc, pid, { ...pd, circ: id }); n++; } }
    });
    c.print(t('done.mover', { n, circ: id }));
    if (!projeto(doc).circuitos.some((x) => x.d.id === id)) c.print(t('aviso.circ.novo', { circ: id }));
  });
}
