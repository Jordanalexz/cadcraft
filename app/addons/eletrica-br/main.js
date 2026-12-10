/* SPDX-License-Identifier: Apache-2.0 */
/**
 * main.js — o add-on Elétrica BR: projeto elétrico 2D no padrão de entrega da Extratech (pontos na planta, circuitos,
 * quadro de cargas dimensionado pela NBR 5410, planilha Excel, unifilar e aterramento), com os blocos do próprio escritório.
 *
 * Tudo o que o add-on guarda fica nos dados do add-on (xdata) dos inserts e de um POINT por circuito (lib/modelo.js):
 * o desenho abre, plota e salva em DWG/DXF igual com ou sem o add-on.
 *
 * Comandos (fase 3):
 *   BRBIBLIOTECA (BRB)   que bloco faz cada papel (luminária, tomada, quadro, rótulo…): sugere pelos nomes, a pessoa confirma
 *   BRQUADRO (BRQ)       escolhe o quadro (insert) e preenche o cabeçalho: nome, tensão, sistema, reserva, local, distância
 *   BRPONTO (BRP)        lança pontos (ou marca inserts que já existem) com papel, potência (VA) e circuito
 *   BRCIRCUITO (BRC)     cria ou edita um circuito: descrição, tipo, alimentação, fases, isolação, DR e valores manuais
 *   BRDIMENSIONAR (BRD)  dimensiona os circuitos do quadro (disjuntor, cabo, queda), distribui as fases e lista o quadro de cargas
 */
import { setT, t } from './lib/text.js';
import { ler, quadroDe, circuitosDoQuadro, pontosSoltos, proximoCircuito, sugerirBiblioteca, escalaDe, PAPEIS, CAMADA_DADOS } from './lib/modelo.js';
import { quadro as calcQuadro, balancear } from './lib/dimensionamento.js';
import { QUADRO_PADRAO, CIRCUITO_PADRAO } from './lib/tabelas.js';

const VA_PADRAO = { luminaria: 100, tomada: 200, forca: 1000 };
const TIPO_DO_PAPEL = { luminaria: 'iluminacao', tomada: 'tomada', forca: 'forca' };

export function activate(api) {
  setT(api.t);
  const opt = (k, l) => api.commands.option(k, l);
  const yes = (r) => (r?.option ?? r);
  const cmd = (name, aliases, fn) => api.commands.add(name, aliases.filter((a) => !api.commands.has(a)), fn, { help: () => t('cmd.' + name.toLowerCase() + '.help') });
  const dados = (e) => { try { return e && e.xd ? api.data.get(e) : null; } catch { return null; } };
  const gravar = (doc, id, d) => { const e = doc.entities.get(id); if (e) doc.update(id, api.data.set(e, d), doc.entities); };
  const projeto = (doc) => ler(doc.entities.values(), dados);
  const ultimo = { circ: '', papel: 'tomada', va: { ...VA_PADRAO } };

  /** A biblioteca: o que a pessoa escolheu (guardado no navegador), sobre as sugestões pelos nomes de bloco do desenho. */
  const biblioteca = (doc) => ({ ...sugerirBiblioteca(doc.blocks.keys()), ...(api.storage.get('biblioteca') || {}) });
  // Enter vazio num prompt de texto devolve '' (o motor não aplica o padrão sozinho); Esc cancela o comando inteiro
  const str = async (c, key, vars, def) => { const v = String((await c.string(t(key, vars), def ? { default: def } : {})) ?? '').trim(); return v === '' ? (def ?? '') : v; };
  /** Um valor manual: Enter mantém o atual, A volta ao automático (null), um número troca. */
  const manual = async (c, key, atual) => { const v = await str(c, key, {}, atual != null ? String(atual) : t('auto')); if (/^a(uto(m[aá]tico)?)?$/i.test(v) || v === t('auto')) return null; return numOu(v, atual ?? null); };
  const numOu = (s, def) => { if (s === null || s === '') return def; const n = Number(String(s).replace(',', '.')); return Number.isFinite(n) ? n : def; };
  const sec = (s) => (s == null ? '—' : fmt(s, s % 1 ? 1 : 0));
  const fmt = (n, d = 2) => (n === null || n === undefined || !Number.isFinite(n) ? '—' : n.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d }));

  cmd('BRBIBLIOTECA', ['BRB'], async (c) => {
    const doc = c.doc;
    const sug = sugerirBiblioteca(doc.blocks.keys());
    const atual = biblioteca(doc);
    for (const papel of Object.keys(PAPEIS)) c.print(t('bib.linha', { papel: t('papel.' + papel), bloco: atual[papel] || t('bib.nenhum') }));
    const r = yes(await c.keyword(t('ask.bib.acao'), { options: [opt('A', t('opt.aceitar')), opt('E', t('opt.editar'))], default: 'A' }));
    if (r !== 'A' && r !== 'E') return;
    const out = { ...atual };
    if (r === 'E') {
      for (const papel of Object.keys(PAPEIS)) {
        const v = await str(c, 'ask.bib.papel', { papel: t('papel.' + papel) }, atual[papel] || sug[papel] || '');
        if (v === null) return;
        if (v && !doc.blocks.has(v)) { c.print(t('err.bloco', { bloco: v })); continue; }
        if (v) out[papel] = v; else delete out[papel];
      }
    }
    api.storage.set('biblioteca', out);
    c.print(t('done.bib', { n: Object.keys(out).length }));
  });

  cmd('BRQUADRO', ['BRQ'], async (c) => {
    const doc = c.doc;
    const pick = await c.entity(t('ask.quadro.pick'));
    if (!pick) return;
    const id = pick.id ?? pick, e = doc.entities.get(id);
    if (!e || e.type !== 'insert') { c.print(t('err.quadro.insert')); return; }
    const m = projeto(doc);
    const tem = dados(e);
    const d0 = { ...QUADRO_PADRAO, ...(tem && tem.k === 'qd' ? tem : {}) };
    const nome = await str(c, 'ask.quadro.nome', {}, d0.nome); if (nome === null) return;
    const outro = m.quadros.find((q) => q.id !== id && q.d.nome === (nome || d0.nome) && !q.d.copia);
    if (outro) {
      gravar0(doc, id, { k: 'qd', nome: nome || d0.nome, copia: true });
      c.print(t('done.quadro.copia', { nome: nome || d0.nome }));
      return;
    }
    const tensao = numOu(await str(c, 'ask.quadro.tensao', {}, String(d0.tensao)), d0.tensao);
    const sistema = yes(await c.keyword(t('ask.quadro.sistema'), { options: [opt('3F', '3F'), opt('2F', '2F'), opt('F+N', 'F+N')], default: d0.sistema })) || d0.sistema;
    const reserva = numOu(await str(c, 'ask.quadro.reserva', {}, String(Math.round(d0.reserva * 100))), d0.reserva * 100) / 100;
    const local = await str(c, 'ask.quadro.local', {}, d0.local); if (local === null) return;
    const dist = numOu(await str(c, 'ask.quadro.dist', {}, String(d0.dist)), d0.dist);
    const origem = await str(c, 'ask.quadro.origem', {}, d0.origem || 'GERADOR'); if (origem === null) return;
    const d = { ...d0, k: 'qd', nome: nome || d0.nome, tensao, sistema: ['3F', '2F', 'F+N'].includes(sistema) ? sistema : d0.sistema, reserva, local: local || d0.local, dist, origem: origem || 'GERADOR' };
    delete d.copia;
    gravar0(doc, id, d);
    c.print(t('done.quadro', { nome: d.nome, tensao: d.tensao, sistema: d.sistema }));
  });
  const gravar0 = (doc, id, d) => doc.change('BRQUADRO', () => gravar(doc, id, d));

  cmd('BRPONTO', ['BRP'], async (c) => {
    const doc = c.doc;
    const modo = yes(await c.keyword(t('ask.ponto.modo'), { options: [opt('N', t('opt.novo')), opt('S', t('opt.selecionar'))], default: 'N' }));
    if (modo !== 'N' && modo !== 'S') return;
    const pr = yes(await c.keyword(t('ask.ponto.papel'), { options: [opt('L', t('papel.luminaria')), opt('T', t('papel.tomada')), opt('F', t('papel.forca'))], default: { luminaria: 'L', tomada: 'T', forca: 'F' }[ultimo.papel] }));
    const papel = { L: 'luminaria', T: 'tomada', F: 'forca' }[pr];
    if (!papel) return;
    ultimo.papel = papel;
    const va = numOu(await str(c, 'ask.ponto.va', {}, String(ultimo.va[papel])), ultimo.va[papel]);
    ultimo.va[papel] = va;
    const m = projeto(doc);
    const circ = await str(c, 'ask.ponto.circ', {}, ultimo.circ || proximoCircuito(m)); if (circ === null) return;
    ultimo.circ = circ;
    const d = { k: 'pt', papel, va, circ };
    if (modo === 'S') {
      const ids = await c.select(t('ask.ponto.sel'));
      if (!ids?.size) return;
      let n = 0;
      doc.change('BRPONTO', () => { for (const id of ids) { const e = doc.entities.get(id); if (e?.type === 'insert') { gravar(doc, id, d); n++; } } });
      c.print(t('done.ponto', { n, circ, va }));
      avisaCircuito(c, doc, circ);
      return;
    }
    const bloco = biblioteca(doc)[papel === 'forca' ? 'tomada' : papel];
    if (!bloco || !doc.blocks.has(bloco)) { c.print(t('err.bib.falta', { papel: t('papel.' + papel) })); return; }
    const { sx, sy } = escalaDe(doc.entities.values(), bloco);
    let rot = 0, n = 0;
    for (;;) {
      const p = await c.point(t('ask.ponto.onde', { circ }), { none: true, options: [opt('R', t('opt.girar'))] });
      if (p?.option === 'R') { rot = (rot + Math.PI / 2) % (2 * Math.PI); continue; }
      if (!p || p.option) break;
      doc.change('BRPONTO', () => { const ent = doc.add({ type: 'insert', block: bloco, x: p.x, y: p.y, sx, sy, rot }, doc.entities); gravar(doc, ent.id, d); });
      n++;
    }
    if (n) { c.print(t('done.ponto', { n, circ, va })); avisaCircuito(c, doc, circ); }
  });
  const avisaCircuito = (c, doc, circ) => { if (!projeto(doc).circuitos.some((x) => x.d.id === circ)) c.print(t('aviso.circ.novo', { circ })); };

  cmd('BRCIRCUITO', ['BRC'], async (c) => {
    const doc = c.doc;
    let m = projeto(doc);
    const id = await str(c, 'ask.circ.id', {}, ultimo.circ || proximoCircuito(m)); if (!id) return;
    ultimo.circ = id;
    const tem = m.circuitos.find((x) => x.d.id === id);
    const q = quadroDe(m, tem?.d.quadro);
    const d0 = { ...CIRCUITO_PADRAO, quadro: q?.d.nome || '', ...(tem?.d || {}) };
    const pontos = m.pontos.filter((p) => p.d.circ === id);
    if (!tem && pontos.length) { const papeis = new Set(pontos.map((p) => p.d.papel)); if (papeis.size === 1) d0.tipo = TIPO_DO_PAPEL[[...papeis][0]] || d0.tipo; }
    const desc = await str(c, 'ask.circ.desc', {}, d0.desc || descPadrao(d0.tipo, id)); if (desc === null) return;
    const tipo = { I: 'iluminacao', T: 'tomada', F: 'forca', Q: 'quadro' }[yes(await c.keyword(t('ask.circ.tipo'), { options: [opt('I', t('tipo.iluminacao')), opt('T', t('tipo.tomada')), opt('F', t('tipo.forca')), opt('Q', t('tipo.quadro'))], default: { iluminacao: 'I', tomada: 'T', forca: 'F', quadro: 'Q' }[d0.tipo] }))] || d0.tipo;
    const alim = { 1: 'F+N+T', 2: '2F+T', 3: '3F+T' }[yes(await c.keyword(t('ask.circ.alim'), { options: [opt('1', 'F+N+T'), opt('2', '2F+T'), opt('3', '3F+T')], default: { 'F+N+T': '1', '2F+T': '2', '3F+T': '3' }[d0.alim] || '1' }))] || d0.alim;
    const fv = await str(c, 'ask.circ.fases', {}, alim === '3F+T' ? 'RST' : d0.fases || t('auto'));
    const fases = fv === t('auto') || /^a(uto)?$/i.test(fv) ? '' : fv;
    const isol = yes(await c.keyword(t('ask.circ.isol'), { options: [opt('PVC', 'PVC'), opt('EPR', 'EPR')], default: d0.isol })) || d0.isol;
    const va = pontos.length ? null : numOu(await str(c, 'ask.circ.va', {}, String(d0.va ?? 0)), d0.va ?? 0);
    const djMan = await manual(c, 'ask.circ.dj', d0.djMan);
    const caboMan = await manual(c, 'ask.circ.cabo', d0.caboMan);
    const distMan = await manual(c, 'ask.circ.dist', d0.distMan);
    const drv = await str(c, 'ask.circ.dr', {}, d0.dr || t('nenhum'));
    const dr = !drv || drv === t('nenhum') || /^n(enhum)?$/i.test(drv) ? null : drv.toUpperCase();
    const d = { ...d0, k: 'circ', id, desc, tipo, alim, fases: String(fases).toUpperCase(), isol: isol === 'EPR' ? 'EPR' : 'PVC', ...(va != null ? { va } : {}), djMan, caboMan, distMan, dr };
    let at = null;
    if (!tem) {
      const base = q?.e;
      if (base) at = { x: base.x, y: base.y };
      else { const p = await c.point(t('ask.circ.onde')); if (!p || p.option) return; at = p; }
    }
    doc.change('BRCIRCUITO', () => {
      if (tem) { gravar(doc, tem.id, d); return; }
      if (!doc.layers.has(CAMADA_DADOS)) doc.addLayer({ name: CAMADA_DADOS, color: 8, plot: false });
      const ent = doc.add({ type: 'point', x: at.x, y: at.y, layer: CAMADA_DADOS }, doc.entities);
      gravar(doc, ent.id, d);
    });
    c.print(t(tem ? 'done.circ.editado' : 'done.circ.novo', { id, n: pontos.length }));
    const r = yes(await c.keyword(t('ask.circ.atribuir'), { options: [opt('A', t('opt.atribuir')), opt('N', t('opt.nao'))], default: pontos.length ? 'N' : 'A' }));
    if (r !== 'A') return;
    const ids = await c.select(t('ask.ponto.sel'));
    if (!ids?.size) return;
    let n = 0;
    doc.change('BRCIRCUITO', () => { for (const pid of ids) { const e = doc.entities.get(pid), pd = dados(e); if (e?.type === 'insert') { gravar(doc, pid, { k: 'pt', papel: pd?.k === 'pt' ? pd.papel : papelDoTipo(tipo), va: pd?.k === 'pt' ? pd.va : VA_PADRAO[papelDoTipo(tipo)], circ: id }); n++; } } });
    c.print(t('done.ponto', { n, circ: id, va: '' }));
  });
  const papelDoTipo = (tipo) => ({ iluminacao: 'luminaria', tomada: 'tomada' }[tipo] || 'forca');
  const descPadrao = (tipo, id) => t('desc.' + tipo, { id });

  cmd('BRDIMENSIONAR', ['BRD'], async (c) => {
    const doc = c.doc;
    let m = projeto(doc);
    const principais = m.quadros.filter((q) => !q.d.copia);
    if (!principais.length) { c.print(t('err.sem.quadro')); return; }
    for (const q of principais) {
      let circs = circuitosDoQuadro(m, q.d.nome);
      if (!circs.length) { c.print(t('aviso.sem.circ', { nome: q.d.nome })); continue; }
      const novas = balancear(circs);
      if (novas.size) {
        doc.change('BRDIMENSIONAR', () => { for (const cc of circs) if (novas.has(cc.id)) { const ent = m.circuitos.find((x) => x.d.id === cc.id); if (ent) gravar(doc, ent.id, { ...ent.d, fases: novas.get(cc.id) }); } });
        c.print(t('done.balancear', { n: novas.size }));
        m = projeto(doc);
        circs = circuitosDoQuadro(m, q.d.nome);
      }
      const r = calcQuadro(circs, q.d);
      c.print(t('res.cab', { nome: q.d.nome, tensao: r.q.tensao, sistema: r.q.sistema }));
      for (const l of r.linhas) {
        c.print(t('res.linha', { id: l.id, desc: l.desc || '', alim: l.alim, fases: l.fasesTxt || '—', va: fmt(l.va, 0), i: fmt(l.i), dj: l.dj ?? '—', curva: l.curva, cabo: sec(l.secao), isol: l.isol, dv: fmt(l.dv), n: l.pontos ?? 0 }));
      }
      c.print(t('res.fases', { r: fmt(r.fases.R, 0), s: fmt(r.fases.S, 0), t: fmt(r.fases.T, 0), bal: fmt(r.balanc * 100, 1) }));
      c.print(t('res.quadro', { inst: fmt(r.instalada, 0), res: fmt(r.reserva, 0), max: fmt(r.demandaMax, 0), ib: fmt(r.ib), dj: r.djGeral ?? '—', fp: fmt(r.fp) }));
      const a = r.alimentador;
      c.print(t('res.alim', { de: a.de, fase: sec(a.fase), neutro: sec(a.neutro), terra: sec(a.terra), dist: fmt(a.dist, 0), dv: fmt(a.dv) }));
      for (const av of r.avisos) c.print('  ! ' + t('av.' + av.cod, { ...av, dv: fmt(av.dv), i: fmt(av.i) }));
      if (!r.avisos.length) c.print(t('res.ok'));
    }
    const soltos = pontosSoltos(m);
    if (soltos.length) c.print(t('aviso.soltos', { n: soltos.length }));
  });
}
