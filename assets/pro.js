// Funções do terminal: balanços, valuation, pares, filtro, cenários, backtest, treino, janelas e folha do ativo.
// Tudo roda no navegador, com os dados que o GitHub Actions coleta.
(() => {
  const D = window.dash, H = window.hub;
  const {$, $$, el, css, nf, n0, n1, n2, pct, brl, big, tone, dataBR, ok, precos, atual, nomes, linhas, abrir, abrirAtivo, seguidos, tickers, mesAno, outros} = H;
  const P = () => D.params();
  const limpa = (b) => b.classList.remove('dash-skeleton');
  const vazio = (b, t) => { limpa(b); b.replaceChildren(el('p', 't-empty', t)); };
  // só desenha o que está na tela
  const draw = (nome, fn) => D.draw(nome, (b) => { if (!H.visivel(b)) return; limpa(b); fn(b); });
  const base = (id, b, txt) => { const d = D.data(id); if (d.status === 'ok') return d.data; vazio(b, d.status === 'loading' ? 'Carregando…' : txt || (D.viagem ? 'Esta função ainda não existia nessa data.' : 'Os dados aparecem depois da próxima coleta automática.')); return null; };
  const x1 = (v, s = 'x') => (v === null || v === undefined || !isFinite(v) ? '—' : n1.format(v) + s);
  const p1 = (v, sinal = false) => pct(v, 1, sinal);
  const mi = (v) => (v === null || v === undefined || !isFinite(v) ? '—' : (v < 0 ? '−' : '') + n0.format(Math.abs(v)));
  const bi = (v) => (v === null || v === undefined || !isFinite(v) ? '—' : 'R$ ' + (Math.abs(v) >= 1000 ? n1.format(v / 1000) + ' bi' : n0.format(v) + ' mi'));
  const mediana = (a) => { const s = a.filter((v) => v !== null && v !== undefined && isFinite(v)).sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };
  const btn = (t, fn, on) => { const b = el('button', 'p-btn', t); b.type = 'button'; if (on !== undefined) b.setAttribute('aria-pressed', String(on)); b.addEventListener('click', fn); return b; };
  const row = (...x) => { const d = el('div', 'p-linha'); d.append(...x); return d; };
  const nota = (t) => el('p', 'p-nota', t);
  const LS = (k, v) => { try { if (v === undefined) return JSON.parse(localStorage.getItem(k) || 'null'); localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* sem armazenamento */ } return null; };
  const ESQ = () => 'cw-left';
  // tabela simples: cols = [[título, fn(linha) -> texto|nó, classeFn]]
  function tabela(cols, rows, opt = {}) {
    const w = el('div', 'cw-table-wrap'), t = el('table', opt.cls || null), h = el('tr'), tb = el('tbody');
    cols.forEach(([n, , c, k]) => { const th = el('th', null, opt.ordenar && k ? null : n); if (opt.ordenar && k) { const b = el('button', null, n); b.type = 'button'; b.addEventListener('click', () => opt.ordenar(k)); th.append(b); if (opt.ord && opt.ord[0] === k) th.setAttribute('aria-sort', opt.ord[1] > 0 ? 'ascending' : 'descending'); } if (c === ESQ) th.className = 'cw-left'; h.append(th); });
    rows.forEach((r) => { const tr = el('tr', opt.linha ? opt.linha(r) : null); cols.forEach(([, f, c]) => { const v = f(r); const td = el('td', c ? c(r) : null); v instanceof Node ? td.append(v) : (td.textContent = v ?? '—'); tr.append(td); }); if (opt.abre && opt.abre(r)) { tr.classList.add('p-sel'); tr.addEventListener('click', () => opt.clique(r)); } tb.append(tr); });
    const th = el('thead'); th.append(h); t.append(th, tb); w.append(t); return w;
  }
  const doUniverso = (tk) => (ok('universo') || []).find((x) => x.ticker === tk) || null;
  const podeAbrir = (r) => r.ticker && tickers().includes(r.ticker);

  // balanço de uma empresa, sob demanda: undefined = carregando, null = não existe
  const bal = {}, pedindo = {};
  function balanco(tk) {
    if (tk in bal) return bal[tk];
    if (!pedindo[tk]) pedindo[tk] = fetch(D.base + 'balancos/' + tk + '.json?v=' + Date.now()).then((r) => (r.ok ? r.json() : null)).catch(() => null).then((x) => { bal[tk] = x; D.refresh(); });
    return undefined;
  }
  const semBalanco = (b, tk) => vazio(b, /11$|^IBOV|^SPX|^USD/.test(tk) && !doUniverso(tk)?.tipo ? tk + ' é um índice, moeda ou fundo: não tem balanço de empresa.' : 'A CVM não tem demonstrações desta empresa no hub.');

  // barras horizontais com zero no meio
  function barras(itens, fmt) {
    const mx = Math.max(...itens.map((i) => Math.abs(i.v)), 1e-9), d = el('div');
    itens.forEach((i) => {
      const r = el('div', 'p-barra' + (i.eu ? ' eu' : '')), t = el('span', 'tr'), f = el('i'), w = Math.abs(i.v) / mx * 50;
      f.style.cssText = `width:${w}%;${i.v >= 0 ? 'left:50%' : 'right:50%'};background:var(${i.v >= 0 ? '--color-ok' : '--color-bad'})`;
      t.append(f); r.append(el('span', null, i.n), t, el('span', 'v ' + tone(i.v), fmt(i.v)));
      if (i.tk && tickers().includes(i.tk)) { r.classList.add('p-sel'); r.addEventListener('click', () => abrirAtivo(i.tk)); }
      d.append(r);
    });
    return d;
  }
  // colunas por período (receita, lucro)
  function colunas(rows, k, cor, rot) {
    const W = 460, A = 150, m = {t: 16, b: 20}, v = rows.map((r) => r[k] || 0), mx = Math.max(0, ...v), mn = Math.min(0, ...v);
    const y = d3.scaleLinear().domain([mn, mx || 1]).range([A - m.b, m.t]), x = d3.scaleBand().domain(rows.map((_, i) => i)).range([0, W]).paddingInner(0.25);
    const s = d3.create('svg').attr('viewBox', `0 0 ${W} ${A}`).attr('width', '100%').attr('role', 'img').attr('aria-label', rot);
    rows.forEach((r, i) => {
      const val = r[k]; if (val === null || val === undefined) return;
      s.append('rect').attr('x', x(i)).attr('width', x.bandwidth()).attr('y', y(Math.max(0, val))).attr('height', Math.max(1, Math.abs(y(val) - y(0)))).attr('fill', val < 0 ? 'var(--color-bad)' : cor);
      s.append('text').attr('x', x(i) + x.bandwidth() / 2).attr('y', y(Math.max(0, val)) - 4).attr('text-anchor', 'middle').style('font-size', '10px').text(Math.abs(val) >= 1000 ? n1.format(val / 1000) + 'b' : n0.format(val));
      s.append('text').attr('x', x(i) + x.bandwidth() / 2).attr('y', A - 5).attr('text-anchor', 'middle').style('font-size', '10px').text(r.rot);
    });
    const d = el('div', 'cw-chart'); d.style.minHeight = '0'; d.append(el('p', 'p-h', rot), s.node()); return d;
  }
  const rotTri = (f) => Math.ceil(Number(f.slice(5, 7)) / 3) + 'T' + f.slice(2, 4);

  // ================================================================ FA: balanços
  draw('p-fa', (b) => {
    const tk = atual(), x = balanco(tk);
    if (x === undefined) return vazio(b, 'Carregando balanços…');
    if (!x || !x.trimestres.length) return semBalanco(b, tk);
    const tri = P().fa_p !== 'ano', fin = x.tipo === 'financeira';
    const cols = (tri ? x.trimestres.slice(-8) : x.anos).map((c) => ({...c, rot: tri ? rotTri(c.fim) : c.fim.slice(0, 4)}));
    if (x.ltm.receita !== undefined) cols.push({...x.ltm, rot: '12 meses', l: true});
    const dl = (c) => (c.divida === null || c.divida === undefined ? null : c.divida - (c.caixa || 0));
    const div = (a, d) => (a === null || a === undefined || !d ? null : a / d);
    const L = fin
      ? [['Receita da intermediação', (c) => c.receita], ['Resultado bruto', (c) => c.bruto], ['Lucro líquido', (c) => c.lucro, 1], ['ROE (anualizado)', (c) => (c.pl > 0 && c.lucro !== null ? c.lucro * (tri && !c.l ? 4 : 1) / c.pl : null), 0, p1], ['Patrimônio líquido', (c) => c.pl, 1], ['Ativo total', (c) => c.ativo]]
      : [['Receita', (c) => c.receita], ['Lucro bruto', (c) => c.bruto], ['Ebitda', (c) => c.ebitda], ['Ebit', (c) => c.ebit], ['Lucro líquido', (c) => c.lucro],
        ['Margem bruta', (c) => div(c.bruto, c.receita), 1, p1], ['Margem Ebitda', (c) => div(c.ebitda, c.receita), 0, p1], ['Margem líquida', (c) => div(c.lucro, c.receita), 0, p1],
        ['Caixa das operações', (c) => c.fco, 1], ['Investimentos (capex)', (c) => c.capex], ['Caixa livre', (c) => (c.fco === null || c.fco === undefined ? null : c.fco + (c.capex || 0))],
        ['Dívida bruta', (c) => c.divida, 1], ['Caixa e aplicações', (c) => c.caixa], ['Dívida líquida', dl], ['Dívida líq. / Ebitda', (c) => (c.l ? div(dl(c), c.ebitda) : null), 0, x1], ['Patrimônio líquido', (c) => c.pl], ['ROE', (c) => (c.l && c.pl > 0 ? div(c.lucro, c.pl) : null), 0, p1]];
    const t = tabela([['R$ milhões', (l) => l[0]], ...cols.map((c) => [c.rot, (l) => (l[3] || mi)(l[1](c)), (l) => (l[1](c) < 0 ? 'neg' : '')])], L, {cls: 'p-tab', linha: (l) => (l[2] ? 'sep' : null)});
    const g = el('div', 'p-duas'), so = cols.filter((c) => !c.l);
    g.append(colunas(so, 'receita', 'var(--chart-2)', 'Receita'), colunas(so, 'lucro', 'var(--chart-3)', 'Lucro líquido'));
    const u = x.trimestres[x.trimestres.length - 1], lk = el('a', null, 'documento na CVM'); lk.href = u.link; lk.target = '_blank'; lk.rel = 'noopener';
    const pe = nota('Último balanço: ' + rotTri(u.fim) + ', entregue em ' + dataBR(u.entregue) + '. '); if (/^https?:/.test(u.link || '')) pe.append(lk, '.');
    if (!fin) pe.append(' Ebitda aqui é Ebit mais depreciação, sem os ajustes que a empresa faz no release.');
    if (x.aviso) pe.append(' Atenção: os trimestres não somam o ano desta empresa, sinal de mudança de critério contábil. Confira os 12 meses no site de RI.');
    b.replaceChildren(row(btn('Trimestres', () => D.setParams({fa_p: null}), tri), btn('Anos', () => D.setParams({fa_p: 'ano'}), !tri)), g, t, pe);
  });

  // ================================================================ ERN: resultado e reação
  function reacoes(tk) {
    const x = balanco(tk), c = precos(tk);
    if (x === undefined || c === null) return undefined;
    if (!x) return null;
    const T = x.trimestres;
    return T.map((q, i) => {
      const a = T[i - 4], k = c && q.entregue ? c.findLastIndex((r) => r.d <= q.entregue) : -1;
      return {...q, rot: rotTri(q.fim), yoy: a && a.lucro > 0 && q.lucro !== null ? q.lucro / a.lucro - 1 : null, rec: a && a.receita > 0 && q.receita !== null ? q.receita / a.receita - 1 : null, reac: k >= 0 && c[k + 1] ? c[k + 1].c / c[k].c - 1 : null};
    }).slice(-12).reverse();
  }
  draw('p-ern', (b) => {
    const tk = atual(), r = reacoes(tk);
    if (r === undefined) return vazio(b, 'Carregando…');
    if (!r || !r.length) return semBalanco(b, tk);
    const u = doUniverso(tk), com = r.filter((q) => q.reac !== null), med = com.reduce((s, q) => s + Math.abs(q.reac), 0) / (com.length || 1);
    const f = el('p', 'p-frase');
    if (u && u.balanco) f.append('Próximo balanço: ', el('b', null, dataBR(u.balanco)), ' (estimativa do Yahoo). ');
    if (com.length) f.append('Em média, a ação anda ', el('b', null, p1(med)), ' para um lado ou outro no pregão seguinte.');
    b.replaceChildren(f, tabela([['Trimestre', (q) => q.rot], ['Entregue', (q) => dataBR(q.entregue)], ['Receita', (q) => mi(q.receita)], ['Contra 1 ano antes', (q) => p1(q.rec, true), (q) => tone(q.rec)], ['Lucro', (q) => mi(q.lucro), (q) => (q.lucro < 0 ? 'neg' : '')], ['Contra 1 ano antes', (q) => p1(q.yoy, true), (q) => tone(q.yoy)], ['Pregão seguinte', (q) => pct(q.reac), (q) => tone(q.reac)]], r),
      nota('A reação mistura o balanço com o que o mercado todo fez no dia. Entregas depois do fechamento aparecem no pregão seguinte.'));
  });

  // ================================================================ DCF
  const selic = () => { const s = (ok('taxas_rf') || []).find((x) => x.titulo === 'Selic'); return s ? s.taxa : 0.14; };
  function dcfBase(tk) {
    const x = balanco(tk), u = doUniverso(tk);
    if (x === undefined) return undefined;
    if (!x || !u || !u.mcap || !x.ltm.lucro) return null;
    const l = x.ltm, fin = x.tipo === 'financeira', lim = (v, a, z) => Math.max(a, Math.min(z, v));
    if (fin) { if (!(l.pl > 0)) return null; const roe = l.lucro / l.pl; return {tk, u, l, fin, padrao: {roe: Math.round(lim(roe, 0.04, 0.35) * 200) / 2, ke: 15, g: 6}}; }
    if (!l.receita || l.ebit === null || l.ebit === undefined || l.divida === null) return null;
    const an = x.anos.filter((a) => a.receita > 0), hist = an.length > 2 ? (an[an.length - 1].receita / an[0].receita) ** (1 / (an.length - 1)) - 1 : 0.05;
    const m3 = mediana(an.slice(-4).map((a) => (a.ebit ?? null) === null ? null : a.ebit / a.receita));
    return {tk, u, l, fin, hist, padrao: {cresc: Math.round(lim(hist, 0.02, 0.12) * 200) / 2, mg: Math.round(lim(((m3 ?? l.ebit / l.receita) + l.ebit / l.receita) / 2, 0.02, 0.6) * 200) / 2, inv: Math.round(lim((Math.abs(l.capex || 0) - (l.da || 0)) / l.receita, 0.005, 0.15) * 200) / 2, wacc: 14, g: 5}};
  }
  function dcfPreco(B, v) {
    const {u, l} = B, porAcao = u.preco / u.mcap;
    if (B.fin) { if (v.ke <= v.g) return null; const pvp = (v.roe - v.g) / (v.ke - v.g); return {preco: Math.max(0, pvp) * l.pl * porAcao, pvp}; }
    const w = v.wacc / 100, g = v.g / 100; if (w <= g) return null;
    let r = l.receita, vp = 0, f = 0;
    for (let t = 1; t <= 10; t++) { const c = t <= 5 ? v.cresc / 100 : v.cresc / 100 + (g - v.cresc / 100) * (t - 5) / 5; r *= 1 + c; f = r * (v.mg / 100) * 0.66 - r * (v.inv / 100); vp += f / (1 + w) ** t; }
    const tv = f * (1 + g) / (w - g) / (1 + w) ** 10, ev = vp + tv, eq = ev - (l.divida - (l.caixa || 0));
    return {preco: eq * porAcao, ev, eq, tv: tv / ev};
  }
  // que crescimento (ou ROE) o preço de hoje exige
  function implicito(B, v) {
    const k = B.fin ? 'roe' : 'cresc'; let a = B.fin ? 0 : -20, z = B.fin ? 60 : 40; const f = (q) => dcfPreco(B, {...v, [k]: q})?.preco ?? NaN;
    if (!(f(a) < B.u.preco && f(z) > B.u.preco)) return null;
    for (let i = 0; i < 40; i++) { const m = (a + z) / 2; f(m) < B.u.preco ? a = m : z = m; }
    return (a + z) / 2;
  }
  let dcfChave = '';
  draw('p-dcf', (b) => {
    const tk = atual(), B = dcfBase(tk);
    if (B === undefined || !ok('universo')) return vazio(b, 'Carregando…');
    if (!B) { dcfChave = ''; return vazio(b, 'Falta balanço, valor de mercado ou resultado operacional para calcular o valor deste ativo. Índices e ETFs não têm fluxo de caixa próprio.'); }
    const chave = tk + B.u.preco + B.l.fim; if (chave === dcfChave && b.childElementCount > 1) return; dcfChave = chave; // não reconstrói enquanto você arrasta
    const v = {...B.padrao, ...((P().dcf || {})[tk] || {})};
    const C = B.fin
      ? [['roe', 'ROE no longo prazo', 2, 40, 'Hoje: ' + p1(B.l.lucro / B.l.pl)], ['ke', 'Retorno que você exige', 8, 25, 'Selic hoje: ' + p1(selic()) + '. Ação precisa pagar mais que isso.'], ['g', 'Crescimento para sempre', 0, 9, 'Perto da inflação mais um pouco de PIB: 4 a 7']]
      : [['cresc', 'Crescimento da receita (5 anos)', -10, 30, 'Nos últimos anos: ' + p1(B.hist, true) + ' ao ano'], ['mg', 'Margem operacional (Ebit)', 0, 70, 'Últimos 12 meses: ' + p1(B.l.ebit / B.l.receita) + '. O ponto de partida fica entre isso e a média dos últimos anos.'], ['inv', 'Reinvestimento (% da receita)', 0, 20, 'Capex acima da depreciação, mais capital de giro'], ['wacc', 'Custo de capital', 8, 25, 'Selic hoje: ' + p1(selic())], ['g', 'Crescimento para sempre', 0, 9, 'Perto da inflação mais um pouco de PIB: 4 a 7']];
    const ctr = el('div'), res = el('div'), outs = {};
    const grava = () => { const t = {...(P().dcf || {})}; t[tk] = {...v}; D.setParams({dcf: t}); };
    const calc = () => {
      C.forEach(([k]) => { outs[k][0].value = v[k]; outs[k][1].textContent = n1.format(v[k]) + '%'; });
      const r = dcfPreco(B, v); if (!r) { res.replaceChildren(el('p', 't-empty', 'O retorno exigido precisa ser maior que o crescimento para sempre.')); return; }
      const up = r.preco / B.u.preco - 1, im = implicito(B, v), eixo = B.fin ? 'ke' : 'wacc';
      const f = el('p', 'p-frase', 'Com essas premissas, ' + tk + ' valeria'), num = el('div', 'p-num', r.preco > 0 ? brl(r.preco) : 'menos que a dívida'), dif = el('p', 'p-frase');
      dif.append('Preço hoje: ' + brl(B.u.preco) + '. Diferença: ', el('b', tone(up), pct(up, 0)), '.');
      const conta = el('p', 'p-frase'); if (im !== null) conta.append('Para justificar o preço de hoje, ' + (B.fin ? 'o ROE precisaria ficar em ' : 'a receita precisaria crescer '), el('b', null, n1.format(im) + '%' + (B.fin ? '' : ' ao ano')), B.fin ? ' para sempre.' : ' por 5 anos, com o resto igual.');
      const ws = [-2, -1, 0, 1, 2].map((d) => v[eixo] + d), gs = [-1, 0, 1].map((d) => v.g + d);
      const tb = tabela([[(B.fin ? 'Retorno exigido' : 'Custo de capital') + ' ↓ · cresc. →', (w) => n1.format(w) + '%'], ...gs.map((g) => [n1.format(g) + '%', (w) => { const q = dcfPreco(B, {...v, [eixo]: w, g}); return q && q.preco > 0 ? n2.format(q.preco) : '—'; }, (w) => { const q = dcfPreco(B, {...v, [eixo]: w, g}); return q && q.preco > B.u.preco ? 'pos' : 'neg'; }])], ws);
      res.replaceChildren(f, num, dif, conta, el('p', 'p-h', 'Se você errar um pouco'), tb, nota(B.fin ? 'Para bancos e seguradoras, o valor vem do patrimônio: quanto o ROE passa do retorno exigido. P/VP justo aqui: ' + n2.format(r.pvp) + 'x.' : 'Fluxo de caixa de 10 anos: 5 no ritmo escolhido e 5 desacelerando até o crescimento perpétuo. IR de 34%. ' + (r.tv > 0 && r.tv < 2 ? p1(r.tv) + ' do valor vem de depois do ano 10, por isso as duas últimas alavancas mexem tanto.' : '')));
    };
    C.forEach(([k, n, a, z, d]) => { const c = el('div', 'p-ctrl'), i = el('input'), o = el('output'), l = el('label', null, n); i.type = 'range'; i.min = a; i.max = z; i.step = 0.5; i.id = 'dcf-' + k; l.htmlFor = i.id; outs[k] = [i, o]; i.addEventListener('input', () => { v[k] = Number(i.value); calc(); }); i.addEventListener('change', grava); c.append(l, o, i, el('small', null, d)); ctr.append(c); });
    const usar = (x) => () => { Object.assign(v, x); calc(); grava(); }, p = B.padrao;
    const cen = B.fin ? [['Pessimista', {...p, roe: p.roe * 0.75, ke: p.ke + 1}], ['Base', p], ['Otimista', {...p, roe: p.roe * 1.15, ke: p.ke - 1}]] : [['Pessimista', {...p, cresc: p.cresc - 3, mg: p.mg * 0.8, wacc: p.wacc + 1}], ['Base', p], ['Otimista', {...p, cresc: p.cresc + 3, mg: p.mg * 1.12, wacc: p.wacc - 1}]];
    const g = el('div', 'p-duas'); g.append(ctr, res);
    b.replaceChildren(row(...cen.map(([n, x]) => btn(n, usar(x)))), g); calc();
  });

  // ================================================================ RV: pares
  const COLS = [['P/L', 'pl', x1], ['P/VP', 'pvp', x1], ['EV/Ebitda', 'evebitda', x1], ['DY', 'dy', p1], ['ROE', 'roe', p1], ['Marg. líq.', 'mliq', p1], ['Dív./Ebitda', 'dle', x1], ['Cresc. receita', 'cresc', (v) => p1(v, true)], ['12 meses', 'r12m', (v) => p1(v, true)]];
  function pares(tk) {
    const U = ok('universo'), u = doUniverso(tk); if (!U || !u || u.ramo === 'ETF') return null;
    let l = U.filter((x) => x.ramo === u.ramo && x.tipo), nome = u.ramo;
    if (l.length < 3) { l = U.filter((x) => x.setor === u.setor && x.tipo); nome = u.setor + ' (setor)'; }
    return {u, nome, l: l.sort((a, b) => (b.mcap || 0) - (a.mcap || 0)), med: Object.fromEntries(COLS.map(([, k]) => [k, mediana(l.map((x) => x[k]))]))};
  }
  draw('p-rv', (b) => {
    if (!base('universo', b)) return;
    const tk = atual(), R = pares(tk);
    if (!R || R.l.length < 2) return vazio(b, 'Não há empresas comparáveis no Ibovespa para ' + tk + '.');
    const f = el('p', 'p-frase'), {u, med} = R, frase = [];
    f.append('Ramo: ', el('b', null, R.nome), '. ');
    if (u.pl && med.pl) frase.push(`P/L ${p1(Math.abs(u.pl / med.pl - 1))} ${u.pl < med.pl ? 'abaixo' : 'acima'} da mediana`);
    if (u.roe !== null && med.roe !== null) frase.push(`ROE de ${p1(u.roe)} contra ${p1(med.roe)}`);
    if (frase.length) f.append(tk + ' tem ' + frase.join(' e ') + '. ' + (u.pl && med.pl && u.roe !== null ? (u.pl < med.pl && u.roe >= med.roe ? 'Mais barata e mais rentável: descubra o que o mercado teme.' : u.pl < med.pl ? 'Mais barata, mas também rende menos sobre o patrimônio.' : u.roe >= med.roe ? 'Mais cara, com rentabilidade melhor.' : 'Mais cara e menos rentável: o preço conta com melhora.') : ''));
    b.replaceChildren(f, tabela([['Ativo', (r) => r.ticker || 'Mediana'], ['Valor de mercado', (r) => (r.mcap ? bi(r.mcap) : '')], ...COLS.map(([n, k, fm]) => [n, (r) => (k === 'pl' && r.prejuizo ? 'prejuízo' : fm(r[k])), (r) => (k === 'r12m' ? tone(r[k]) : '')])], [...R.l, {...med, mediana: 1}], {cls: 'p-tab', linha: (r) => (r.ticker === tk ? 'p-eu' : r.mediana ? 'p-med' : null), abre: podeAbrir, clique: (r) => abrirAtivo(r.ticker, 'RV')}),
      nota('Múltiplos com o lucro contábil dos últimos 12 meses (CVM) e o preço mais recente. Um lucro fora do normal, para cima ou para baixo, distorce o P/L.'));
  });

  // ================================================================ EQS: filtro
  const CAMPOS = {pl: ['P/L', x1, 1], pvp: ['P/VP', x1, 1], evebitda: ['EV/Ebitda', x1, 1], dy: ['Dividend yield', p1, 100], roe: ['ROE', p1, 100], mliq: ['Margem líquida', p1, 100], mebitda: ['Margem Ebitda', p1, 100], dle: ['Dívida líq./Ebitda', x1, 1], cresc: ['Cresc. da receita', (v) => p1(v, true), 100], cresclucro: ['Cresc. do lucro', (v) => p1(v, true), 100], var: ['Dia', pct, 100], r1m: ['1 mês', (v) => p1(v, true), 100], r12m: ['12 meses', (v) => p1(v, true), 100], ytd: ['No ano', (v) => p1(v, true), 100], mm200: ['Dist. da MM200', (v) => p1(v, true), 100], topo52: ['Dist. do topo', (v) => p1(v, true), 100], vol: ['Volatilidade', p1, 100], giro: ['Giro diário (R$ mi)', (v) => (v === null ? '—' : n0.format(v)), 1], mcap: ['Valor de mercado (R$ mi)', (v) => (v ? n0.format(v) : '—'), 1]};
  const PRONTOS = {'Baratas e rentáveis': [['pl', '<', 9], ['roe', '>', 15]], 'Boas pagadoras': [['dy', '>', 7], ['dle', '<', 3]], 'Crescendo': [['cresc', '>', 10], ['cresclucro', '>', 15]], 'Pouca dívida': [['dle', '<', 1], ['roe', '>', 12]], 'Em tendência de alta': [['mm200', '>', 5], ['r12m', '>', 20]], 'Muito abaixo do topo': [['topo52', '<', -30], ['roe', '>', 10]]};
  draw('p-eqs', (b) => {
    const U = base('universo', b); if (!U) return;
    const F = P().eqs || PRONTOS['Baratas e rentáveis'], ord = P().eqs_o || ['mcap', -1], muda = (f) => D.setParams({eqs: f});
    const igual = (f) => JSON.stringify(f) === JSON.stringify(F);
    const passa = (r) => F.every(([k, o, v]) => { const x = r[k]; if (x === null || x === undefined) return false; const y = x * CAMPOS[k][2]; return o === '<' ? y < v : y > v; });
    const rows = U.filter((r) => r.tipo && passa(r)).sort((a, z) => { const x = a[ord[0]], y = z[ord[0]]; return x === null || x === undefined ? 1 : y === null || y === undefined ? -1 : (typeof x === 'string' ? x.localeCompare(y) : x - y) * ord[1]; });
    const mk = (tag, cls) => { const e = el(tag, 'p-in' + (cls || '')); return e; };
    const linhasF = F.map(([k, o, v], i) => {
      const s = mk('select'), op = mk('select'), n = mk('input', ' num'); s.setAttribute('aria-label', 'Indicador'); op.setAttribute('aria-label', 'Condição'); n.setAttribute('aria-label', 'Valor');
      Object.entries(CAMPOS).forEach(([c, [nm, , m]]) => s.append(new Option(nm + (m === 100 ? ' (%)' : ''), c, false, c === k))); op.append(new Option('acima de', '>', false, o === '>'), new Option('abaixo de', '<', false, o === '<'));
      n.type = 'number'; n.step = 'any'; n.value = v;
      const up = () => { const f = F.map((x) => [...x]); f[i] = [s.value, op.value, Number(n.value)]; muda(f); }; [s, op, n].forEach((e) => e.addEventListener('change', up));
      return row(s, op, n, btn('Tirar', () => muda(F.filter((_, j) => j !== i))));
    });
    const extra = [...new Set([...F.map((f) => f[0]), 'pl', 'roe', 'dy', 'r12m'])].slice(0, 8);
    b.replaceChildren(row(...Object.entries(PRONTOS).map(([n, f]) => btn(n, () => muda(f), igual(f)))), ...linhasF, row(btn('+ Condição', () => muda([...F, ['dy', '>', 5]]))),
      el('p', 'p-frase', rows.length + ' de ' + U.filter((r) => r.tipo).length + ' empresas passam.'),
      rows.length ? tabela([['Ativo', (r) => r.ticker, null, 'ticker'], ['Empresa', (r) => r.nome, ESQ, 'nome'], ['Ramo', (r) => r.ramo, ESQ, 'ramo'], ['Preço', (r) => n2.format(r.preco), null, 'preco'], ...extra.map((k) => [CAMPOS[k][0], (r) => CAMPOS[k][1](r[k]), (r) => (/^(var|r|ytd|cresc|mm|topo)/.test(k) && k !== 'roe' ? tone(r[k]) : ''), k])], rows, {cls: 'p-tab', linha: (r) => (r.meu ? 'p-eu' : null), ord, ordenar: (k) => D.setParams({eqs_o: [k, ord[0] === k ? -ord[1] : ['ticker', 'nome', 'ramo', 'pl', 'pvp', 'evebitda', 'dle'].includes(k) ? 1 : -1]}), abre: podeAbrir, clique: (r) => abrirAtivo(r.ticker, 'FA')}) : el('p', 't-empty', 'Nenhuma. Afrouxe uma condição.'),
      nota('Passar no filtro é ponto de partida para estudar, não recomendação. Linha destacada: você já tem. Bancos não têm Ebitda nem dívida líquida, então somem quando você filtra por eles.'));
  });

  // ================================================================ MOVE
  draw('p-move', (b) => {
    const U = base('universo', b); if (!U) return;
    const E = U.filter((r) => r.var !== null && r.peso), bl = (t, l, v, c) => { const d = el('div'); d.append(el('p', 'p-h', t), tabela([['Ativo', (r) => r.ticker], ['Preço', (r) => n2.format(r.preco)], [v, c, (r) => (v === 'Dia' ? tone(r.var) : '')], ['Volume', (r) => (r.volrel ? n1.format(r.volrel) + 'x' : '—')]], l, {linha: (r) => (r.meu ? 'p-eu' : null), abre: podeAbrir, clique: (r) => abrirAtivo(r.ticker)})); return d; };
    const s = [...E].sort((x, y) => y.var - x.var), g = el('div', 'p-duas');
    g.append(bl('Maiores altas', s.slice(0, 7), 'Dia', (r) => pct(r.var)), bl('Maiores quedas', s.slice(-7).reverse(), 'Dia', (r) => pct(r.var)), bl('Volume fora do normal', [...E].sort((x, y) => (y.volrel || 0) - (x.volrel || 0)).slice(0, 7), 'Dia', (r) => pct(r.var)));
    b.replaceChildren(g, nota('Pregão de ' + dataBR(E[0] && E[0].data) + '. Volume: quantas vezes a média dos 21 pregões anteriores; no meio do dia, ainda parcial.'));
  });

  // ================================================================ WEI
  draw('p-mundo', (b) => {
    const M = base('mundo', b); if (!M) return;
    const g = el('div', 'p-duas larga');
    [...new Set(M.map((m) => m.grupo))].forEach((gr) => {
      const d = el('div'), juro = (r) => /%\)|VIX/.test(r.nome);
      d.append(el('p', 'p-h', gr), tabela([['', (r) => r.nome], ['Último', (r) => (Math.abs(r.valor) >= 1000 ? n0 : Math.abs(r.valor) >= 20 ? n2 : nf(2, 4)).format(r.valor)], ['Dia', (r) => pct(r.var), (r) => tone(r.var)], ['1 mês', (r) => p1(r.r1m, true), (r) => tone(r.r1m)], ['No ano', (r) => p1(r.ytd, true), (r) => tone(r.ytd)], ['3 meses', (r) => { const y = d3.scaleLinear().domain(d3.extent(r.serie)).range([16, 2]), x = d3.scaleLinear().domain([0, r.serie.length - 1]).range([1, 71]); const s = d3.create('svg').attr('viewBox', '0 0 72 18').attr('class', 'p-spark'); s.append('path').attr('d', d3.line().x((_, i) => x(i)).y((v) => y(v))(r.serie)).attr('fill', 'none').attr('stroke', juro(r) ? 'var(--chart-8)' : r.serie[r.serie.length - 1] >= r.serie[0] ? 'var(--color-ok)' : 'var(--color-bad)').attr('stroke-width', 1.4); return s.node(); }]], M.filter((m) => m.grupo === gr)));
      g.append(d);
    });
    b.replaceChildren(g, nota('Nos juros e no VIX, a variação é da própria taxa: +1% num juro de 5% são 0,05 ponto. Commodities são contratos futuros: um salto grande num dia pode ser só a troca de contrato.'));
  });

  // ================================================================ FATOS
  function listaFatos(l) { const d = el('div', 'p-lista'); l.forEach((f) => { const a = el('a'); a.href = /^https?:/.test(f.url) ? f.url : '#'; a.target = '_blank'; a.rel = 'noopener'; const x = el('span', 'x', f.assunto); if (f.categoria !== 'Fato Relevante') x.append(el('em', null, f.categoria)); a.append(el('span', 'd', dataBR(f.data).slice(0, 5) + '/' + f.data.slice(2, 4)), el('span', 'a', f.ativos.split(',').join(' ')), x); d.append(a); }); return d; }
  let busca = '';
  draw('p-fatos', (b) => {
    const F = base('fatos', b); if (!F) return;
    const so = P().ft_c || 'rel', meus = new Set((ok('posicoes') || []).map((p) => p.ativo)), seg = new Set(seguidos());
    const cx = el('div'), pinta = () => {
      const q = busca.toLowerCase(), l = F.filter((f) => { const a = f.ativos.split(','); return (so === 'tudo' || (so === 'rel' ? f.categoria === 'Fato Relevante' : a.some((t) => (so === 'meus' ? meus : seg).has(t)))) && (!q || (f.assunto + ' ' + f.ativos + ' ' + a.map((t) => nomes[t] || '').join(' ')).toLowerCase().includes(q)); });
      cx.replaceChildren(l.length ? listaFatos(l.slice(0, 80)) : el('p', 't-empty', 'Nada encontrado.'), ...(l.length > 80 ? [nota('Mostrando os 80 mais novos de ' + l.length + '. Use a busca para achar o resto.')] : []));
    };
    const s = el('input', 'p-in'); s.placeholder = 'Buscar: dividendos, PETR4, recompra…'; s.value = busca; s.setAttribute('aria-label', 'Buscar nos fatos'); s.addEventListener('input', () => { busca = s.value; pinta(); });
    b.replaceChildren(row(...[['rel', 'Só fatos relevantes'], ['meus', 'Minha carteira'], ['seg', 'Acompanhadas'], ['tudo', 'Tudo']].map(([k, n]) => btn(n, () => D.setParams({ft_c: k}), so === k)), s), cx); pinta();
  });
  draw('p-fatos-ativo', (b) => { const F = base('fatos', b); if (!F) return; const l = F.filter((f) => f.ativos.split(',').includes(atual())); l.length ? b.replaceChildren(listaFatos(l.slice(0, 25))) : vazio(b, 'Nenhum documento nos últimos 120 dias.'); });

  // ================================================================ ECO
  draw('p-eco', (b) => {
    const E = base('eco', b); if (!E) return;
    const g = el('div', 'p-duas'), v = (x) => (x === null || x === undefined ? '—' : n2.format(x) + '%'), hoje = new Date(), lim = hoje.getFullYear() * 12 + hoje.getMonth();
    [...new Set(E.map((e) => e.indicador))].forEach((i) => {
      const l = E.filter((e) => e.indicador === i && Number(e.ref.slice(3)) * 12 + Number(e.ref.slice(0, 2)) - 1 <= lim).slice(-9).reverse(), d = el('div'), s = (r) => (r.previsto === null || r.realizado === null ? null : r.realizado - r.previsto);
      d.append(el('p', 'p-h', i), tabela([['Mês', (r) => r.ref], ['Previsto', (r) => v(r.previsto)], ['Realizado', (r) => v(r.realizado)], ['Surpresa', (r) => (s(r) === null ? '—' : (s(r) > 0 ? '+' : s(r) < 0 ? '−' : '') + n2.format(Math.abs(s(r))) + ' p.p.'), (r) => (s(r) === null ? '' : tone(-Math.round(s(r) * 100)))]], l)); g.append(d);
    });
    b.replaceChildren(g);
  });

  // ================================================================ CORR
  const retornos = (c, n) => { const m = new Map(); c.slice(-n - 1).forEach((x, i, a) => { if (i) m.set(x.d, x.c / a[i - 1].c - 1); }); return m; };
  function correl(a, z) { const k = [...a.keys()].filter((d) => z.has(d)); if (k.length < 15) return null; const x = k.map((d) => a.get(d)), y = k.map((d) => z.get(d)), mx = d3.mean(x), my = d3.mean(y); let sxy = 0, sx = 0, sy = 0; x.forEach((v, i) => { sxy += (v - mx) * (y[i] - my); sx += (v - mx) ** 2; sy += (y[i] - my) ** 2; }); return sxy / Math.sqrt(sx * sy); }
  draw('p-corr', (b) => {
    if (!base('posicoes', b)) return;
    const pad = [...ok('posicoes').map((p) => p.ativo), 'IBOV', 'USDBRL'], sel = P().corr || pad, n = P().corr_n || 252;
    const troca = (t) => D.setParams({corr: sel.includes(t) ? sel.filter((x) => x !== t) : [...sel, t].slice(-12)});
    const pk = el('div', 't-pick'); pk.append(...[...new Set([...seguidos(), ...sel])].map((t) => { const x = el('button', null, t); x.type = 'button'; x.setAttribute('aria-pressed', String(sel.includes(t))); x.addEventListener('click', () => troca(t)); return x; }), outros('', 'Somar outra', troca));
    const per = row(...[[63, '3 meses'], [252, '1 ano'], [500, '2 anos']].map(([k, r]) => btn(r, () => D.setParams({corr_n: k}), n === k)), btn('Só a carteira', () => D.setParams({corr: null})));
    const c = sel.map((t) => precos(t));
    if (c.some((x) => x === null)) { b.replaceChildren(pk, per, el('p', 't-empty', 'Carregando…')); return; }
    const R = c.map((x) => retornos(x, n)), M = sel.map((_, i) => sel.map((__, j) => (i === j ? 1 : correl(R[i], R[j]))));
    const w = el('div', 'cw-table-wrap'), t = el('table', 'p-heat p-tab'), h = el('tr'); h.append(el('th'), ...sel.map((s) => el('th', null, s))); t.append(h);
    M.forEach((l, i) => { const tr = el('tr'); tr.append(el('td', null, sel[i]), ...l.map((v, j) => { const td = el('td', null, i === j ? '·' : v === null ? '—' : n2.format(v)); if (i !== j && v !== null) td.style.background = `color-mix(in srgb, var(${v >= 0 ? '--chart-1' : '--chart-2'}) ${Math.round(Math.abs(v) * 60)}%, transparent)`; return td; })); t.append(tr); }); w.append(t);
    let par = null; M.forEach((l, i) => l.forEach((v, j) => { if (j > i && v !== null && ![sel[i], sel[j]].some((t) => ['IBOV', 'BOVA11', 'SPX', 'USDBRL'].includes(t)) && (!par || v > par[0])) par = [v, sel[i], sel[j]]; }));
    const f = el('p', 'p-frase'); if (par) f.append('Os mais parecidos: ', el('b', null, par[1] + ' e ' + par[2]), ` (${n2.format(par[0])}). ` + (par[0] > 0.6 ? 'Ter os dois diversifica pouco.' : 'Nenhum par é redundante.'));
    b.replaceChildren(pk, per, f, w);
  });

  // ================================================================ ATRIB
  draw('p-atrib', (b) => {
    const C = base('carteira', b); if (!C) return; const ib = precos('IBOV'); if (ib === null) return vazio(b, 'Carregando…');
    const apl = d3.sum(C, (r) => r.quantidade * r.preco_medio), u = ib[ib.length - 1];
    const L = C.map((r) => { const a = r.quantidade * r.preco_medio, i0 = ib.findLast((x) => x.d <= String(r.data_compra).slice(0, 10)), m = i0 ? u.c / i0.c - 1 : 0; return {n: r.ativo, tk: r.ativo, a, v: r.quantidade * (r.preco_atual - r.preco_medio), ret: r.preco_atual / r.preco_medio - 1, bolsa: a * m}; }).sort((x, y) => y.v - x.v);
    const tot = d3.sum(L, (l) => l.v), bol = d3.sum(L, (l) => l.bolsa), esc = tot - bol, f = el('p', 'p-frase'), s = (v) => (v < 0 ? '−' : '+') + brl(Math.abs(v));
    f.append('Resultado: ', el('b', tone(tot), s(tot)), '. Se cada compra tivesse ido para o Ibovespa, seria ', el('b', tone(bol), s(bol)), '. A escolha dos ativos fez ', el('b', tone(esc), s(esc)), ' de diferença.');
    const g = el('div', 'p-duas'), e = el('div'), d = el('div');
    e.append(el('p', 'p-h', 'Quanto cada um somou (R$)'), barras(L, s)); d.append(el('p', 'p-h', 'Contra o Ibovespa no mesmo período (R$)'), barras(L.map((l) => ({...l, v: l.v - l.bolsa})).sort((x, y) => y.v - x.v), s)); g.append(e, d);
    b.replaceChildren(f, g, nota(`Sobre ${brl(apl)} aplicados, sem proventos. Poucos meses dizem pouco: a escolha só se separa da sorte com anos de histórico.`));
  });

  // ================================================================ CHOQUE e contágio
  const FAT = {dolar: ['Dólar', 30], spx: ['S&P 500', 40], brent: ['Petróleo', 50], minerio: ['Minério de ferro', 50], bolsa: ['Bolsa brasileira, além do resto', 40]};
  const CEN = {'Crise no Brasil': {dolar: 15, spx: 0, brent: 0, minerio: 0, bolsa: -15}, 'Recessão global': {dolar: 8, spx: -25, brent: -30, minerio: -20, bolsa: -5}, 'China acelera': {dolar: -3, spx: 3, brent: 10, minerio: 25, bolsa: 3}, 'Alívio fiscal': {dolar: -10, spx: 0, brent: 0, minerio: 0, bolsa: 12}, 'Zerar': {dolar: 0, spx: 0, brent: 0, minerio: 0, bolsa: 0}};
  let ch = {...CEN['Crise no Brasil']}, chKey = '';
  draw('p-choque', (b) => {
    const F = base('fatores', b), C = ok('carteira'); if (!F || !C) return;
    const k = C.map((r) => r.ativo + r.posicao).join() + F.length; if (k === chKey && b.childElementCount > 1) return; chKey = k;
    const ctr = el('div'), res = el('div'), o = {};
    const calc = () => {
      Object.keys(FAT).forEach((f) => { o[f][0].value = ch[f]; o[f][1].textContent = (ch[f] > 0 ? '+' : ch[f] < 0 ? '−' : '') + Math.abs(ch[f]) + '%'; });
      const L = C.map((r) => { const f = F.find((x) => x.ticker === r.ativo); const e = f ? Object.keys(FAT).reduce((s, q) => s + (f.b[q] || 0) * ch[q] / 100, 0) : 0; return {n: r.ativo, tk: r.ativo, e: Math.max(-0.9, e), v: r.posicao * Math.max(-0.9, e), sem: !f}; }).sort((x, y) => y.v - x.v);
      const t = d3.sum(L, (l) => l.v), p = d3.sum(C, (r) => r.posicao), fr = el('p', 'p-frase'); fr.append('Sua carteira iria de ' + brl(p) + ' para cerca de ', el('b', null, brl(p + t)), ': ', el('b', tone(t), pct(t / p, 1)), '.');
      const maior = L.reduce((a, z) => (Math.abs(z.v) > Math.abs(a.v) ? z : a), L[0]), seg = L.filter((l) => l.v > 0 && t < 0);
      res.replaceChildren(fr, barras(L, (v) => (v < 0 ? '−' : '+') + brl(Math.abs(v))), el('p', 'p-frase', 'Quem mais pesa: ' + maior.n + ' (' + pct(maior.e, 0) + ').' + (seg.length ? ' Quem amortece: ' + seg.map((l) => l.n).join(', ') + '.' : '')));
    };
    Object.entries(FAT).forEach(([f, [n, m]]) => { const c = el('div', 'p-ctrl'), i = el('input'), q = el('output'), l = el('label', null, n); i.type = 'range'; i.min = -m; i.max = m; i.step = 1; i.id = 'ch-' + f; l.htmlFor = i.id; o[f] = [i, q]; i.addEventListener('input', () => { ch[f] = Number(i.value); calc(); }); c.append(l, q, i); ctr.append(c); });
    const g = el('div', 'p-duas'); g.append(ctr, res);
    b.replaceChildren(row(...Object.entries(CEN).map(([n, v]) => btn(n, () => { ch = {...v}; calc(); }))), g, nota('Estimado com a relação semanal de cada ativo com esses fatores nos últimos 2 anos. Numa crise de verdade tudo cai mais junto do que o histórico mostra, então leia como ordem de grandeza.')); calc();
  });
  draw('p-contagio', (b) => {
    const F = base('fatores', b), U = ok('universo') || []; if (!F) return;
    const NM = {dolar: 'Dólar', spx: 'S&P 500', brent: 'Petróleo', minerio: 'Minério', ibov: 'Ibovespa'}, f = NM[P().ctg] ? P().ctg : 'dolar', sg = P().ctg_s === -1 ? -1 : 1, meu = new Set((ok('posicoes') || []).map((p) => p.ativo));
    const L = F.filter((x) => x.u[f] !== null && x.u[f] !== undefined && U.some((u) => u.ticker === x.ticker && u.ramo !== 'ETF')).map((x) => ({n: x.ticker, tk: x.ticker, v: x.u[f] * sg * 0.05, eu: meu.has(x.ticker), c: x.cor[f]})).sort((x, y) => x.v - y.v);
    const g = el('div', 'p-duas'), a = el('div'), z = el('div'), fm = (v) => pct(v, 1);
    a.append(el('p', 'p-h', 'Costumam cair mais'), barras(L.slice(0, 10), fm)); z.append(el('p', 'p-h', 'Costumam aguentar ou subir'), barras(L.slice(-10).reverse(), fm)); g.append(a, z);
    const forte = L.filter((l) => Math.abs(l.c) >= 0.4).length;
    b.replaceChildren(row(...Object.entries(NM).map(([k, n]) => btn(n, () => D.setParams({ctg: k}), k === f)), btn('Cai 5%', () => D.setParams({ctg_s: -1}), sg < 0), btn('Sobe 5%', () => D.setParams({ctg_s: 1}), sg > 0)),
      el('p', 'p-frase', `Quando ${NM[f] === 'Petróleo' || NM[f] === 'Minério' || NM[f] === 'Dólar' || NM[f] === 'Ibovespa' || NM[f] === 'S&P 500' ? 'o ' : ''}${NM[f]} ${sg < 0 ? 'cai' : 'sobe'} 5% numa semana, foi assim que as ações do Ibovespa se mexeram, em média, nos últimos 2 anos.`), g,
      nota((forte < 5 ? 'Atenção: a ligação com este fator foi fraca para quase todas as ações no período, então o mapa vale pouco. ' : forte + ' ações têm ligação clara com este fator. ') + 'Nome laranja: está na sua carteira.'));
  });

  // ================================================================ BT: backtest
  const REG = {
    segurar: ['Comprar e segurar', () => 1], mm200: ['Só acima da MM200', (s, i) => (s.m200[i] === null ? null : s.c[i] > s.m200[i] ? 1 : 0)], cruz: ['MM20 acima da MM50', (s, i) => (s.m50[i] === null ? null : s.m20[i] > s.m50[i] ? 1 : 0)],
    ifr: ['Compra IFR < 30, vende > 70', (s, i, a) => (s.ifr[i] === null ? null : s.ifr[i] < 30 ? 1 : s.ifr[i] > 70 ? 0 : a)], topo: ['Compra na máxima de 3 meses, sai na mínima de 1 mês', (s, i, a) => (i < 63 ? null : s.c[i] >= Math.max(...s.c.slice(i - 63, i)) ? 1 : s.c[i] <= Math.min(...s.c.slice(i - 21, i)) ? 0 : a)],
  };
  function ifr(c, n = 14) { const r = c.map(() => null); let g = 0, p = 0; for (let i = 1; i < c.length; i++) { const d = c[i] - c[i - 1], u = Math.max(d, 0), w = Math.max(-d, 0); if (i <= n) { g += u / n; p += w / n; } else { g = (g * (n - 1) + u) / n; p = (p * (n - 1) + w) / n; } if (i >= n) r[i] = p === 0 ? 100 : 100 - 100 / (1 + g / p); } return r; }
  const media = (c, n) => { let s = 0; return c.map((v, i) => { s += v; if (i >= n) s -= c[i - n]; return i >= n - 1 ? s / n : null; }); };
  function testar(cd, regra, custo) {
    const c = cd.map((x) => x.c), s = {c, m20: media(c, 20), m50: media(c, 50), m200: media(c, 200), ifr: ifr(c)}, ini = regra === 'segurar' ? 0 : 200;
    if (c.length < ini + 60) return null;
    let pos = 0, cap = 100, topo = 100, dd = 0, ops = 0, dentro = 0; const pts = [], diario = [];
    for (let i = ini; i < c.length; i++) {
      const r = i > ini ? pos * (c[i] / c[i - 1] - 1) : 0; cap *= 1 + r; if (i > ini) { diario.push(r); dentro += pos; }
      topo = Math.max(topo, cap); dd = Math.min(dd, cap / topo - 1); pts.push({x: new Date(cd[i].d + 'T12:00:00Z'), y: cap});
      const q = REG[regra][1](s, i, pos); // decide no fechamento e vale a partir do dia seguinte
      if (q !== null && q !== pos && i < c.length - 1) { pos = q; ops++; cap *= 1 - custo; }
    }
    return {pts, ret: cap / 100 - 1, dd, ops, dentro: dentro / diario.length, vol: d3.deviation(diario) * Math.sqrt(252), ini: cd[ini].d};
  }
  draw('p-bt', (b) => {
    const tk = tickers().includes(P().bt) ? P().bt : 'IBOV', c = precos(tk), custo = 0.001;
    const s = el('select', 'p-in'); s.setAttribute('aria-label', 'Ativo do teste'); tickers().slice().sort().forEach((t) => s.append(new Option(t + ' · ' + (nomes[t] || ''), t, false, t === tk))); s.addEventListener('change', () => D.setParams({bt: s.value}));
    const reg = REG[P().bt_r] ? P().bt_r : 'mm200', cab = row(s, ...Object.entries(REG).filter(([k]) => k !== 'segurar').map(([k, [n]]) => btn(n, () => D.setParams({bt_r: k}), k === reg)));
    if (c === null) { b.replaceChildren(cab, el('p', 't-empty', 'Carregando…')); return; }
    const a = testar(c, reg, custo); if (!a) { b.replaceChildren(cab, el('p', 't-empty', 'Este ativo tem pouco histórico no hub para testar.')); return; }
    const h = testar(c.slice(200), 'segurar', custo), gf = el('div', 'cw-chart'), f = el('p', 'p-frase');
    f.append('De ' + dataBR(a.ini) + ' até hoje, a regra rendeu ', el('b', tone(a.ret), pct(a.ret, 1)), ' e segurar o ativo rendeu ', el('b', tone(h.ret), pct(h.ret, 1)), '. ' + (a.ret > h.ret ? 'A regra ganhou neste período.' : a.dd > h.dd + 0.03 ? 'A regra rendeu menos, mas a pior queda foi menor.' : 'Segurar foi melhor neste período.'));
    b.replaceChildren(cab, f, gf, tabela([['', (r) => r[0]], ['Retorno', (r) => pct(r[1].ret, 1), (r) => tone(r[1].ret)], ['Pior queda', (r) => pct(r[1].dd, 1)], ['Volatilidade', (r) => p1(r[1].vol)], ['Dias comprado', (r) => pct(r[1].dentro, 0, false)], ['Operações', (r) => r[1].ops]], [[REG[reg][0], a], ['Comprar e segurar', h]]),
      nota('Decisão no fechamento, execução no dia seguinte, custo de 0,1% por operação, sem proventos e sem render CDI quando está fora. São só cerca de 14 meses de teste, um único período: não prova que a regra funciona. Se testar várias até achar uma boa, ela provavelmente é sorte.'));
    linhas(gf, [{nome: 'Regra', cor: 'var(--chart-1)', pts: a.pts}, {nome: 'Segurar', cor: 'var(--chart-2)', pts: h.pts}], {fy: (v) => n0.format(v), fx: mesAno, tempo: true, direita: 100, rotulo: 'Backtest em base 100'});
  });

  // ================================================================ TREINO
  let jogo = null;
  function novoJogo() { const U = (ok('universo') || []).filter((u) => u.tipo && podeAbrir(u) && !u.meu); jogo = U.length ? {tk: U[Math.floor(Math.random() * U.length)].ticker, corte: 90 + Math.floor(Math.random() * 90), r: null} : null; }
  draw('p-treino', (b) => {
    if (!base('universo', b)) return; if (!jogo) novoJogo(); if (!jogo) return vazio(b, 'Carregando…');
    const c = precos(jogo.tk), ib = precos('IBOV'), x = balanco(jogo.tk); if (c === null || ib === null || x === undefined) return vazio(b, 'Sorteando uma empresa…');
    const i = c.length - 1 - jogo.corte, T = x && x.trimestres.filter((q) => q.entregue && q.entregue <= c[Math.max(0, i)]?.d); if (i < 200 || !T || T.length < 8) { novoJogo(); D.refresh(); return; }
    const dia = c[i].d, dep = c[c.length - 1], i0 = ib.findLast((r) => r.d <= dia), re = dep.c / c[i].c - 1, ri = ib[ib.length - 1].c / i0.c - 1, ltm = (k, o = 0) => { const v = T.slice(T.length - 4 - o, T.length - o).map((q) => q[k]); return v.some((q) => q === null || q === undefined) ? null : d3.sum(v); }, u = T[T.length - 1], uu = doUniverso(jogo.tk);
    const dv = (a, z) => (a === null || !z ? null : a / z), lu = ltm('lucro'), rc = ltm('receita'), eb = ltm('ebitda'), mc = uu.mcap ? uu.mcap * c[i].c / uu.preco : null;
    const pl = LS('hub-treino') || {n: 0, ok: 0}, g = el('div', 'p-duas'), gf = el('div', 'cw-chart'), dir = el('div');
    const f = [['Crescimento da receita', p1(rc !== null && ltm('receita', 4) ? rc / ltm('receita', 4) - 1 : null, true)], ['Crescimento do lucro', lu !== null && ltm('lucro', 4) > 0 ? p1(lu / ltm('lucro', 4) - 1, true) : 'sem base'], ['Margem líquida', p1(dv(lu, rc))], ['ROE', p1(u.pl > 0 ? dv(lu, u.pl) : null)], ['P/L na época', lu > 0 && mc ? x1(mc / lu) : lu <= 0 ? 'prejuízo' : '—'], ['P/VP na época', mc && u.pl > 0 ? x1(mc / u.pl) : '—'], ['Dívida líq./Ebitda', eb > 0 && u.divida !== null && u.divida !== undefined ? x1((u.divida - (u.caixa || 0)) / eb) : '—'], ['12 meses antes', p1(c[i].c / c[Math.max(0, i - 250)].c - 1, true)]];
    dir.append(el('p', 'p-h', 'O que se sabia em ' + dataBR(dia)), H.kv(f));
    const resp = (v) => () => { jogo.r = v; const acertou = v === (re > ri); LS('hub-treino', {n: pl.n + 1, ok: pl.ok + (acertou ? 1 : 0)}); D.refresh(); };
    const pe = el('div');
    if (jogo.r === null) pe.append(el('p', 'p-frase', 'Daquele dia até hoje (' + jogo.corte + ' pregões), ela rendeu mais que o Ibovespa?'), row(btn('Sim, bateu', resp(true)), btn('Não bateu', resp(false)), btn('Pular', () => { novoJogo(); D.refresh(); })));
    else { const a = jogo.r === (re > ri), p = el('p', 'p-frase'); p.append(el('b', a ? 'pos' : 'neg', a ? 'Acertou. ' : 'Errou. '), 'Era ', el('b', null, jogo.tk + ' (' + (nomes[jogo.tk] || '') + ')'), ', do ramo ' + uu.ramo + '. Rendeu ', el('b', tone(re), pct(re, 1)), ' contra ', el('b', tone(ri), pct(ri, 1)), ' do Ibovespa.'); pe.append(p, row(btn('Próxima', () => { novoJogo(); D.refresh(); }), btn('Abrir ' + jogo.tk, () => abrirAtivo(jogo.tk, 'FA')))); }
    g.append(gf, dir); b.replaceChildren(g, pe, nota('Placar: ' + pl.ok + ' de ' + pl.n + '. Acertar perto de metade é o esperado de quem chuta; o ganho está em anotar por que você decidiu e comparar depois.'));
    const fim = jogo.r === null ? i + 1 : c.length, mk = (cd, nome, cor) => { const l = cd.filter((r) => r.d >= c[Math.max(0, i - 250)].d && r.d <= c[fim - 1].d); return {nome, cor, pts: l.map((r) => ({x: new Date(r.d + 'T12:00:00Z'), y: r.c / l[0].c * 100}))}; };
    linhas(gf, [mk(c, jogo.r === null ? 'Empresa' : jogo.tk, 'var(--chart-1)'), mk(ib, 'Ibov', 'var(--chart-2)')], {fy: (v) => n0.format(v), fx: mesAno, tempo: true, direita: 100, rotulo: 'Empresa sorteada contra o Ibovespa'});
  });

  // ================================================================ Início: o que fazer agora
  draw('p-agir', (b) => {
    const it = [], hoje = new Date().toLocaleDateString('sv-SE', {timeZone: 'America/Sao_Paulo'}), em = (d) => Math.round((Date.parse(d) - Date.parse(hoje)) / 864e5);
    const add = (n, t, alvo, rot) => { const d = el('div', 'cw-alert ' + n), x = el('span', null, t + ' '); const a = el('button', 'cw-more', rot); a.type = 'button'; a.style.marginTop = 0; a.addEventListener('click', () => abrir(alvo)); x.append(a); d.append(x); it.push(d); };
    const al = ok('alvo_classes'), ap = Number(P().aporte) || 0;
    if (al) { const falta = al.map((r) => ({...r, g: r.alvo - r.peso_atual})).sort((x, y) => y.g - x.g)[0]; if (falta && falta.g > 0.05) add('alta', `${falta.classe} está em ${pct(falta.peso_atual, 0, false)} e o alvo é ${pct(falta.alvo, 0, false)}. O próximo aporte começa por aí.`, 'PLAN#simulador', 'Simular aporte'); }
    const rev = d3.groups((ok('operacoes') || []).filter((o) => o.revisar_em && em(o.revisar_em) <= 45), (o) => o.revisar_em).sort((x, y) => x[0].localeCompare(y[0]));
    rev.slice(0, 2).forEach(([d, l]) => { const n = em(d); add(n < 0 ? 'alta' : 'media', (n < 0 ? 'Revisão atrasada desde ' : 'Rever até ') + dataBR(d) + ': ' + [...new Set(l.map((o) => o.ativo))].join(', ') + '.', 'DIARIO', 'Abrir diário'); });
    const bal45 = (ok('universo') || []).filter((u) => u.meu && u.balanco && em(u.balanco) >= 0 && em(u.balanco) <= 21); bal45.forEach((u) => add('info', `${u.ticker} divulga balanço por volta de ${dataBR(u.balanco)}.`, 'FA#ern', 'Ver histórico'));
    it.length ? b.replaceChildren(...it) : vazio(b, ok('operacoes') ? 'Nada pendente. Bom momento para estudar uma empresa nova no Treino.' : 'Carregando…');
  });

  // ================================================================ gráfico: IFR, marcas e linhas
  draw('p-ifr', (b) => {
    const c = precos(atual()); if (!c || c.length < 20) { b.replaceChildren(); return; }
    const v = ifr(c.map((x) => x.c)), n = Math.min(Number(P().tr) || 126, c.length), r = c.slice(-n).map((x, i) => ({d: x.d, v: v[c.length - n + i]})), W = b.clientWidth || 800, A = 96, m = {r: 62, l: 8}, x = d3.scaleBand().domain(r.map((q) => q.d)).range([m.l, W - m.r]), y = d3.scaleLinear().domain([0, 100]).range([A - 6, 6]);
    const s = d3.create('svg').attr('viewBox', `0 0 ${W} ${A}`).attr('width', '100%').attr('role', 'img').attr('aria-label', 'IFR de 14 pregões');
    s.append('rect').attr('x', m.l).attr('width', W - m.r - m.l).attr('y', y(70)).attr('height', y(30) - y(70)).attr('fill', 'var(--cds-chart-grid)');
    [30, 70].forEach((t) => s.append('text').attr('x', W - m.r + 6).attr('y', y(t)).attr('dy', '.32em').text(t));
    const q = r.filter((z) => z.v !== null); s.append('path').attr('d', d3.line().x((z) => x(z.d) + x.bandwidth() / 2).y((z) => y(z.v))(q)).attr('fill', 'none').attr('stroke', 'var(--chart-6)').attr('stroke-width', 1.4);
    const u = q[q.length - 1]; s.append('text').attr('x', m.l + 4).attr('y', 16).text('IFR 14: ' + n0.format(u.v) + (u.v > 70 ? ' · esticado para cima' : u.v < 30 ? ' · esticado para baixo' : '')); b.replaceChildren(s.node());
  });
  let tracando = false, ponto = null; const linhasG = () => LS('hub-linhas') || {};
  $('#p-tracar').addEventListener('click', (e) => { tracando = !tracando; ponto = null; e.target.setAttribute('aria-pressed', String(tracando)); e.target.textContent = tracando ? 'Clique em 2 pontos' : 'Traçar linha'; });
  $('#p-apagar').addEventListener('click', () => { const l = linhasG(); delete l[atual()]; LS('hub-linhas', l); D.refresh(); });
  window.hubGrafico = ({svg, x, y, rows, tk, W, m, hP}) => {
    const cx = (d) => { const r = rows.find((q) => q.d >= d); return r ? x(r.d) + x.bandwidth() / 2 : null; }, marca = (d, t, cor, dica) => { if (!d || d < rows[0].d || d > rows[rows.length - 1].d) return; const px = cx(d); const g = svg.append('g'); g.append('circle').attr('cx', px).attr('cy', m.t + hP - 4).attr('r', 7).attr('fill', cor); g.append('text').attr('x', px).attr('y', m.t + hP - 4).attr('dy', '.34em').attr('text-anchor', 'middle').style('font-size', '9px').style('fill', 'var(--color-bg)').style('font-weight', 700).text(t); g.append('title').text(dica); };
    (ok('proventos_historico') || []).filter((p) => p.ativo === tk).forEach((p) => marca(String(p.data_com).slice(0, 10), 'D', 'var(--chart-5)', `${p.tipo}: R$ ${nf(4).format(p.valor_bruto_acao)} por ação, data-com ${dataBR(p.data_com)}`));
    if (doUniverso(tk)?.tipo) { const z = balanco(tk); if (z) z.trimestres.forEach((q) => marca(q.entregue, 'B', 'var(--chart-2)', 'Balanço do ' + rotTri(q.fim) + ', entregue em ' + dataBR(q.entregue))); }
    (linhasG()[tk] || []).forEach(([d1, p1_, d2, p2]) => { const a = cx(d1), z = cx(d2); if (a === null || z === null || a === z || d2 < rows[0].d) return; const inc = (y(p2) - y(p1_)) / (z - a); svg.append('line').attr('x1', a).attr('y1', y(p1_)).attr('x2', W - m.r).attr('y2', y(p1_) + inc * (W - m.r - a)).attr('stroke', 'var(--chart-4)').attr('stroke-width', 1.4); });
  };
  window.hubCliques = ({svg, x, y, rows, tk, m}) => { svg.select('.t-hit').on('click', (ev) => {
    if (!tracando) return; const [px, py] = d3.pointer(ev), r = rows[Math.max(0, Math.min(rows.length - 1, Math.floor((px - m.l) / x.step())))], p = [r.d, Math.round(y.invert(py) * 100) / 100];
    if (!ponto) { ponto = p; svg.append('circle').attr('cx', px).attr('cy', py).attr('r', 4).attr('fill', 'var(--chart-4)'); return; }
    const l = linhasG(), [a, z] = [ponto, p].sort((q, w) => q[0].localeCompare(w[0])); if (a[0] !== z[0]) { (l[tk] = l[tk] || []).push([...a, ...z]); LS('hub-linhas', l); } $('#p-tracar').click(); D.refresh();
  }); };

  // ================================================================ camadas: glossário, janelas, folha
  let camada = null;
  function abrirCamada(titulo, ...extra) { window.hubFechar(); camada = el('div', 'p-camada'); const t = el('div', 'topo'), a = el('span', 'p-linha'); a.style.margin = 0; a.append(...extra, btn('Fechar (Esc)', () => window.hubFechar())); t.append(el('b', null, titulo), a); camada.append(t); document.body.append(camada); document.body.style.overflow = 'hidden'; return camada; }
  const gl = $('#glossario'); { const t = row(btn('Fechar (Esc)', () => window.hubFechar())); gl.prepend(t); }
  window.hubFechar = () => { if (camada) camada.remove(); camada = null; gl.hidden = true; document.body.style.overflow = ''; pop.hidden = true; };
  function janelas() {
    const c = abrirCamada('JANELAS', btn('Voltar ao padrão', () => { LS('hub-janelas', PAD); janelas(); })), g = el('div', 'p-grade'), PADS = LS('hub-janelas') || PAD; c.append(g);
    PADS.forEach((cmd, i) => {
      const j = el('div', 'p-jan'), f = el('form'), n = el('input'), fr = el('iframe'); n.value = cmd; n.spellcheck = false; n.setAttribute('aria-label', 'Comando da janela ' + (i + 1)); f.append('>', n);
      const url = (t) => { const p = t.trim().toUpperCase().split(/\s+/), fn = H.FUNCOES; if (tickers().includes(p[0])) return 'ativo/' + p[0] + '/' + (p[1] || 'GP'); const pg = Object.keys(fn).find((k) => fn[k].some(([q]) => q === p[0])); return pg && pg !== 'ativo' ? pg + '/' + p[0] : null; };
      const vai = (t) => { const u = url(t); if (!u) { n.setCustomValidity('Use um comando como VALE3 FA ou NEWS.'); n.reportValidity(); setTimeout(() => n.setCustomValidity(''), 2000); return false; } fr.src = location.pathname + '?painel=' + i + '-' + Date.now() + '#' + u; fr.title = t; return true; };
      f.addEventListener('submit', (e) => { e.preventDefault(); if (vai(n.value)) { const l = [...(LS('hub-janelas') || PAD)]; l[i] = n.value.toUpperCase(); LS('hub-janelas', l); n.blur(); } }); j.append(f, fr); g.append(j); vai(cmd);
    });
  }
  const PAD = ['IBOV GP', 'NEWS', 'PORT', 'WEI'];
  $('#t-janelas').addEventListener('click', janelas);
  async function folha(tk) {
    const c = abrirCamada(tk + ' · folha do ativo', btn('Salvar em PDF', () => window.print())); const F = el('article', 'p-folha'); F.append('Montando…'); c.append(F);
    for (let i = 0; i < 60 && (balanco(tk) === undefined || precos(tk) === null || !ok('universo')); i++) await new Promise((r) => setTimeout(r, 150));
    const x = balanco(tk), u = doUniverso(tk), cd = precos(tk); if (!cd || !cd.length) { F.textContent = 'Sem dados para montar a folha deste ativo.'; return; }
    const s = H.estat(cd), sec = (t, ...n) => [el('h2', null, t), ...n], ho = el('p'), out = []; ho.append(el('b', null, H.px(tk, s.u.c)), ` em ${dataBR(s.u.d)} · 12 meses ${pct(s.r12m, 1)} · no ano ${pct(s.ytd, 1)} · volatilidade ${p1(s.vol)}`);
    out.push(el('h1', null, tk + ' · ' + (nomes[tk] || '')), ho); const gf = el('div', 'cw-chart'); gf.style.minHeight = 0; out.push(...sec('Preço, 12 meses', gf));
    const e = (ok('estudos') || []).find((q) => q.ativo === tk); if (e) { const ul = (t) => { const l = el('ul'); String(t || '').split('|').filter(Boolean).slice(0, 4).forEach((q) => l.append(el('li', null, q.trim()))); return l; }; out.push(...sec('Por que ter', ul(e.tese)), ...sec('Riscos', ul(e.riscos))); }
    if (x && x.anos.length) { const co = [...x.anos.slice(-4).map((a) => ({...a, rot: a.fim.slice(0, 4)})), {...x.ltm, rot: '12 meses'}]; out.push(...sec('Resultados (R$ milhões)', tabela([['', (l) => l[0]], ...co.map((q) => [q.rot, (l) => (l[2] || mi)(l[1](q))])], [['Receita', (q) => q.receita], ...(x.tipo === 'financeira' ? [] : [['Ebitda', (q) => q.ebitda]]), ['Lucro líquido', (q) => q.lucro], ['Margem líquida', (q) => (q.receita ? q.lucro / q.receita : null), p1], ['Patrimônio líquido', (q) => q.pl]]))); }
    const R = pares(tk); if (R && u && u.tipo) out.push(...sec('Contra ' + R.nome, tabela([['', (l) => l[0]], ...COLS.slice(0, 8).map(([n, k, f]) => [n, (l) => f(l[1][k])])], [[tk, u], ['Mediana', R.med]])));
    const B = x && u ? dcfBase(tk) : null; if (B) { const v = {...B.padrao, ...((P().dcf || {})[tk] || {})}, r = dcfPreco(B, v); if (r) out.push(...sec('Valuation', el('p', null, `Valor estimado: ${r.preco > 0 ? brl(r.preco) : 'negativo'} por ação, contra ${brl(B.u.preco)} hoje (${pct(r.preco / B.u.preco - 1, 0)}). Premissas: ` + (B.fin ? `ROE ${n1.format(v.roe)}%, retorno exigido ${n1.format(v.ke)}%` : `receita +${n1.format(v.cresc)}% ao ano, margem Ebit ${n1.format(v.mg)}%, custo de capital ${n1.format(v.wacc)}%`) + `, perpetuidade ${n1.format(v.g)}%.`))); }
    const ft = (ok('fatos') || []).filter((f) => f.ativos.split(',').includes(tk) && f.categoria === 'Fato Relevante').slice(0, 5); if (ft.length) { const l = el('ul'); ft.forEach((f) => l.append(el('li', null, dataBR(f.data) + ': ' + f.assunto))); out.push(...sec('Fatos relevantes recentes', l)); }
    out.push(nota('Fontes: CVM e Yahoo Finance. Gerado pelo Hub de investimentos em ' + new Date().toLocaleDateString('pt-BR') + '. Material de estudo, não é recomendação de investimento.')); F.replaceChildren(...out);
    linhas(gf, [{nome: tk, cor: 'var(--chart-1)', pts: cd.slice(-252).map((q) => ({x: new Date(q.d + 'T12:00:00Z'), y: q.c}))}], {fy: (v) => (v > 1000 ? n0 : n2).format(v), fx: mesAno, tempo: true, direita: 110, rotulo: 'Preço'});
  }

  // ================================================================ máquina do tempo
  async function viajar(txt) {
    const m = String(txt || '').match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/); if (!m) return false;
    const h = new Date(); let a = m[3] ? Number(m[3].length === 2 ? '20' + m[3] : m[3]) : h.getFullYear(); const iso = (y) => `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; if (!m[3] && Date.parse(iso(a)) > h.getTime()) a--;
    aviso('Procurando os dados de ' + dataBR(iso(a)) + '…');
    try {
      const r = await fetch('https://api.github.com/repos/henrique-holtz-7/hub-investimentos/commits?path=data/posicoes.json&per_page=1&until=' + iso(a) + 'T23:59:59-03:00'); if (!r.ok) throw new Error(r.status); const j = await r.json();
      if (!j.length) { aviso('Não há dados guardados antes dessa data: o hub começou no GitHub em dezembro de 2026.', 6000); return true; }
      sessionStorage.setItem('hub-em', JSON.stringify({sha: j[0].sha, data: j[0].commit.author.date})); location.reload();
    } catch (e) { aviso('Não consegui falar com o GitHub agora. Tente de novo em alguns minutos.', 6000); }
    return true;
  }
  const faixa = el('div', 'p-faixa'); faixa.hidden = true; $('.t-top').prepend(faixa); let tAv = 0;
  const hojeVolta = () => { try { sessionStorage.removeItem('hub-em'); } catch (e) { /* */ } location.reload(); };
  function aviso(t, ms) { clearTimeout(tAv); faixa.hidden = false; faixa.replaceChildren(t); if (ms) tAv = setTimeout(() => { faixa.hidden = true; }, ms); }
  if (D.viagem) { faixa.hidden = false; const v = el('button', null, 'Voltar para hoje'); v.addEventListener('click', hojeVolta); faixa.replaceChildren('Você está vendo o hub como estava em ' + new Date(D.viagem.data).toLocaleString('pt-BR', {day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo'}) + '.', v); }

  window.hubExtra = (p, ts) => {
    if (p[0] === 'GLOSS' || p[0] === 'GLOSSARIO') { gl.hidden = false; document.body.style.overflow = 'hidden'; return true; }
    if (p[0] === 'JANELAS' || p[0] === 'TELAS') { janelas(); return true; }
    if (p[0] === 'HOJE') { if (D.viagem) hojeVolta(); return true; }
    if (p[0] === 'EM') { viajar(p[1]).then((f) => { if (!f) aviso('Escreva a data assim: EM 15/12', 4000); }); return true; }
    if (p[0] === 'NOTE' || p[0] === 'NOTA') { folha(atual()); return true; }
    if (ts.includes(p[0]) && (p[1] === 'NOTE' || p[1] === 'NOTA')) { folha(p[0]); return true; }
    if (ts.includes(p[0]) && p[1] === 'CORR') { const s = P().corr || (ok('posicoes') || []).map((x) => x.ativo); D.setParams({corr: s.includes(p[0]) ? s : [...s, p[0]]}); abrir('CORR'); return true; }
    if (ts.includes(p[0]) && p[1] === 'BT') { D.setParams({bt: p[0]}); abrir('BT'); return true; }
    return false;
  };
  if (/^#glossario/.test(location.hash)) gl.hidden = false;

  // ================================================================ explicação nos termos e idade do dado
  const pop = el('div', 'p-pop'); pop.hidden = true; pop.setAttribute('role', 'tooltip'); document.body.append(pop);
  const limpaT = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[↑↓]/g, '').trim(), dic = new Map();
  $$('#glossario dt').forEach((d) => { const t = d.textContent, v = [t, d.nextElementSibling.textContent]; [t, t.replace(/\(.*\)/, ''), ...(t.match(/\((.+?)\)/) || []).slice(1)].forEach((k) => dic.set(limpaT(k), v)); });
  [['IFR', 'Índice de força relativa: compara altas e quedas dos últimos 14 pregões, de 0 a 100. Acima de 70, subiu rápido demais; abaixo de 30, caiu rápido demais.'], ['EV/Ebitda', 'Valor da empresa com a dívida, dividido pela geração operacional de caixa. Compara empresas com dívidas diferentes.'], ['Dív./Ebitda', 'Anos de geração de caixa para pagar a dívida líquida. Acima de 3 pede atenção.'], ['Dívida líq. / Ebitda', 'Anos de geração de caixa para pagar a dívida líquida. Acima de 3 pede atenção.'], ['Capex', 'Dinheiro investido em máquinas, obras e sistemas.'], ['Caixa livre', 'Caixa das operações menos os investimentos: o que sobra para pagar dívida e acionistas.'], ['Pior queda', 'Maior perda do topo até o fundo no período.'], ['Marg. líq.', 'Quanto de cada R$ 100 vendidos vira lucro.'], ['DY', 'Proventos de 12 meses divididos pelo preço atual da ação.'], ['Ebit', 'Resultado das operações, antes de juros e impostos.']].forEach(([k, v]) => { if (!dic.has(limpaT(k))) dic.set(limpaT(k), [k, v]); });
  const ALVOS = '.cw-page th, .cw-page dt, .cw-page .cw-kpi-label, .cw-page .cw-tile-l, .t-stats span, .p-tab td:first-child, .cw-page h2, .cw-page h3', feito = new WeakMap();
  function marcar() {
    $$(ALVOS).forEach((e) => { const t = (e.firstChild?.nodeType === 3 ? e.firstChild.textContent : e.textContent); if (feito.get(e) === t) return; feito.set(e, t); e.classList.toggle('p-termo', dic.has(limpaT(t))); });
    const meta = D.datasets(), agora = D.viagem ? Date.parse(D.viagem.data) : Date.now();
    $$('.cw-page .cw-card').forEach((c) => {
      const s = [...c.querySelectorAll('[data-source]'), c].flatMap((e) => (e.getAttribute('data-source') || '').split(/\s+/)).filter((i) => meta[i] && meta[i].updated && meta[i].updated.at && !['operacoes', 'renda_fixa', 'alocacao_alvo', 'classificacao', 'watchlist', 'relatorios', 'retornos_mensais', 'retornos_radar', 'ibov_historico', 'proventos_historico', 'proventos', 'tesouro_hist'].includes(i));
      const velho = s.map((i) => [Date.parse(meta[i].updated.at), (meta[i].staleAfterHours || 240) * 36e5]).filter(([a, l]) => agora - a > Math.max(l, 7 * 864e5)).sort((x, y) => x[0] - y[0])[0], h = c.querySelector('h2'); if (!h) return;
      let g = h.querySelector('.p-velho'); if (!velho) { if (g) g.remove(); return; } if (!g) { g = el('span', 'p-velho'); h.append(g); } g.textContent = 'dados de ' + new Date(velho[0]).toLocaleDateString('pt-BR', {day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo'});
    });
  }
  const mostra = (e) => { const t = e.target.closest?.('.p-termo'); if (!t) { pop.hidden = true; return; } const v = dic.get(limpaT(t.firstChild?.nodeType === 3 ? t.firstChild.textContent : t.textContent)); if (!v) return; pop.replaceChildren(el('b', null, v[0]), v[1]); pop.hidden = false; const r = t.getBoundingClientRect(); pop.style.left = Math.max(8, Math.min(innerWidth - pop.offsetWidth - 8, r.left)) + 'px'; pop.style.top = (r.bottom + pop.offsetHeight + 10 > innerHeight ? r.top - pop.offsetHeight - 6 : r.bottom + 6) + 'px'; };
  document.addEventListener('mouseover', mostra); document.addEventListener('click', mostra); document.addEventListener('scroll', () => { pop.hidden = true; }, true);
  document.addEventListener('hub:render', () => { marcar(); });
})();
