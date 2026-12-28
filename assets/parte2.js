(() => {

dash.calc('diario_calc', {
  inputs: ['operacoes', 'carteira'],
  title: 'Diário de decisões',
  description: 'Operações e decisões registradas, com a variação do preço desde então (para vendas, positivo quando o preço caiu depois).',
  fn: (operacoes, carteira) => operacoes.map((o, i) => {
    const c = carteira.find((x) => x.ativo === o.ativo);
    const preco = o.preco === '' || o.preco === null || o.preco === undefined ? null : Number(o.preco);
    const tipo = String(o.tipo || '').toUpperCase();
    let desde = null;
    if (c && preco) desde = tipo.startsWith('V') ? preco / c.preco_atual - 1 : c.preco_atual / preco - 1;
    return {chave: o.data + '|' + o.ativo + '|' + i, data: o.data, ativo: o.ativo, tipo: tipo.startsWith('C') ? 'Compra' : tipo.startsWith('V') ? 'Venda' : 'Nota', quantidade: Number(o.quantidade || 0), preco, desde, motivo: o.motivo || '', revisar_em: o.revisar_em || null};
  }).sort((a, b) => String(b.data).localeCompare(String(a.data))),
});

dash.calc('estrategias_curvas', {
  inputs: ['ibov_serie', 'ibov_historico'],
  title: 'Estratégias de aporte mês a mês',
  description: 'Simulação de R$ 1.000 por mês desde 2001 em seis estratégias: todo mês na bolsa; só CDI; guardar no CDI e entrar na bolsa quando ela fica abaixo da média de 10 meses; guardar no CDI e entrar após queda de 10% do topo; seguir a tendência (bolsa acima da média, CDI abaixo); metade em cada um, rebalanceado. Sinais do fim do mês anterior.',
  fn: (ibov_serie, ibov_historico) => {
    const A = 1000;
    const nomes = ['Todo mês na bolsa', 'Só CDI', 'Esperar a bolsa ficar abaixo da média', 'Esperar queda de 10% do topo', 'Seguir a tendência', 'Metade bolsa, metade CDI'];
    const out = [];
    const inicio = ibov_serie.findIndex((r) => r.media10 !== null) + 1;
    const janelas = {tudo: inicio, '10a': ibov_serie.length - 120, '5a': ibov_serie.length - 60};
    Object.entries(janelas).forEach(([jan, i0]) => {
      const st = nomes.map(() => ({b: 0, c: 0}));
      for (let i = i0; i < ibov_serie.length; i++) {
        const prev = ibov_serie[i - 1];
        const rb = Number(ibov_historico[i].IBOV), rc = Number(ibov_historico[i].CDI);
        const abaixo = prev.nivel < prev.media10, queda = prev.queda_topo <= -0.10;
        st[0].b += A; st[1].c += A;
        st[2].c += A; if (abaixo) { st[2].b += st[2].c; st[2].c = 0; }
        st[3].c += A; if (queda) { st[3].b += st[3].c; st[3].c = 0; }
        const tot4 = st[4].b + st[4].c + A; if (abaixo) { st[4].b = 0; st[4].c = tot4; } else { st[4].b = tot4; st[4].c = 0; }
        const tot5 = st[5].b + st[5].c + A; st[5].b = tot5 / 2; st[5].c = tot5 / 2;
        st.forEach((s) => { s.b *= 1 + rb; s.c *= 1 + rc; });
        st.forEach((s, k) => out.push({janela: jan, mes: ibov_serie[i].mes, estrategia: nomes[k], valor: Math.round((s.b + s.c) * 100) / 100, em_bolsa: s.b + s.c > 0 ? s.b / (s.b + s.c) : 0, n: i - i0 + 1}));
      }
    });
    return out;
  },
});

dash.calc('estrategias_aporte', {
  inputs: ['estrategias_curvas'],
  title: 'Resultado das estratégias de aporte',
  description: 'Para cada estratégia e período: valor final, total aportado, taxa interna de retorno anual dos aportes, peso em bolsa no fim e maior queda do patrimônio.',
  fn: (estrategias_curvas) => {
    const A = 1000;
    const grupos = new Map();
    estrategias_curvas.forEach((r) => { const k = r.janela + '|' + r.estrategia; if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(r); });
    const out = [];
    grupos.forEach((rows, k) => {
      const [janela, estrategia] = k.split('|');
      const n = rows.length, final = rows[n - 1].valor;
      const vf = (m) => { let v = 0; for (let i = 0; i < n; i++) v = (v + A) * (1 + m); return v; };
      let lo = -0.05, hi = 0.1;
      for (let it = 0; it < 80; it++) { const mid = (lo + hi) / 2; if (vf(mid) > final) hi = mid; else lo = mid; }
      let pico = 0, pior = 0, apt = 0;
      rows.forEach((r) => { apt += A; const ganho = r.valor; pico = Math.max(pico, ganho); pior = Math.min(pior, ganho / pico - 1); });
      out.push({janela, estrategia, final, aportado: A * n, tir: Math.pow(1 + (lo + hi) / 2, 12) - 1, em_bolsa: rows[n - 1].em_bolsa, pior_queda: pior});
    });
    return out;
  },
});

(() => {
  const C = window.cw;
  const M = window.cwMk;
  const el$ = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const cell = (text, cls) => el$('td', cls, text);
  const dia = new Intl.DateTimeFormat('pt-BR', {day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC'});
  const fd = (v) => (v ? dia.format(new Date(String(v).slice(0, 10))) : '—');
  const brl0 = new Intl.NumberFormat('pt-BR', {style: 'currency', currency: 'BRL', maximumFractionDigits: 0});
  const n1 = new Intl.NumberFormat('pt-BR', {minimumFractionDigits: 1, maximumFractionDigits: 1});
  const safeUrl = (u) => (typeof u === 'string' && /^https:\/\//.test(u) ? u : null);
  const link = (text, url) => { const u = safeUrl(url); if (!u) return el$('span', null, text); const a = el$('a', null, text); a.href = u; a.target = '_blank'; a.rel = 'noopener noreferrer'; return a; };

  document.querySelectorAll('[data-janela]').forEach((b) => b.addEventListener('click', () => dash.setParams({janela: b.getAttribute('data-janela')})));
  dash.onData(() => {
    const j = dash.params().janela || 'tudo';
    document.querySelectorAll('[data-janela]').forEach((b) => b.setAttribute('aria-pressed', String(b.getAttribute('data-janela') === j)));
  });
  const janela = () => dash.params().janela || 'tudo';

  dash.draw('estrategias-linhas', (el) => {
    const d = dash.data('estrategias_aporte');
    if (d.status !== 'ok') { el.replaceChildren(); return; }
    const rows = d.data.filter((r) => r.janela === janela()).sort((a, b) => b.tir - a.tir);
    const cdi = rows.find((r) => r.estrategia === 'Só CDI');
    el.replaceChildren(...rows.map((r, i) => {
      const tr = el$('tr', i === 0 ? 'cw-hl' : '');
      tr.setAttribute('data-key', encodeURIComponent(r.estrategia) + ',' + encodeURIComponent(r.janela));
      tr.append(cell(r.estrategia, 'cw-ticker cw-left'), cell(M.p1.format(r.tir), cdi ? (r.tir >= cdi.tir ? 'pos' : 'neg') : ''), cell(brl0.format(r.final)), cell(brl0.format(r.aportado), 'cw-hide'),
        cell(M.p0.format(r.em_bolsa), 'cw-hide'), cell(r.pior_queda < -0.0005 ? M.p1.format(r.pior_queda) : '—', r.pior_queda < -0.2 ? 'neg' : ''));
      return tr;
    }));
  });

  dash.draw('estrategias-grafico', (el) => {
    const d = C.ready(el, 'estrategias_curvas', true);
    if (!d) return;
    const j = janela();
    const rows = d.data.filter((r) => r.janela === j);
    const nomes = [...new Set(rows.map((r) => r.estrategia))];
    const series = nomes.map((nm, k) => ({nm, c: dash.colors[k % dash.colors.length], pts: rows.filter((r) => r.estrategia === nm).map((r) => ({d: new Date(r.mes + '-01'), v: r.valor}))}));
    const W = el.clientWidth || 640, H = Math.round(Math.max(240, Math.min(340, W * 0.48)));
    el.replaceChildren();
    const svg = d3.select(el).append('svg').attr('width', '100%').attr('viewBox', `0 0 ${W} ${H}`).attr('role', 'img').attr('aria-label', 'Patrimônio de cada estratégia');
    const all = rows.map((r) => r.valor);
    const y0 = d3.scaleLinear([0, d3.max(all) * 1.05], [0, 1]).nice();
    const ticks = y0.ticks(4);
    const fmtY = (v) => (v >= 1e6 ? 'R$ ' + n1.format(v / 1e6) + ' mi' : v >= 1e3 ? 'R$ ' + Math.round(v / 1e3) + ' mil' : brl0.format(v));
    const tmp = svg.append('text'); let ml = 0; ticks.forEach((t) => { tmp.text(fmtY(t)); ml = Math.max(ml, tmp.node().getComputedTextLength()); });
    const last = series.map((s) => ({s, v: s.pts[s.pts.length - 1].v}));
    const lbl = last.map((x) => x.s.nm + ' ' + fmtY(x.v));
    let mr = 0; lbl.forEach((t) => { tmp.text(t); mr = Math.max(mr, tmp.node().getComputedTextLength()); }); tmp.remove();
    ml += 10; mr = Math.min(W * 0.45, mr + 14);
    const mt = 10, mb = 22;
    const x = d3.scaleUtc(d3.extent(series[0].pts, (p) => p.d), [ml, W - mr]);
    const y = d3.scaleLinear(y0.domain(), [H - mb, mt]);
    ticks.forEach((t) => { svg.append('line').attr('x1', ml).attr('x2', W - mr).attr('y1', y(t)).attr('y2', y(t)).attr('stroke', 'var(--cds-chart-grid)'); svg.append('text').attr('x', ml - 6).attr('y', y(t)).attr('dy', '0.32em').attr('text-anchor', 'end').text(fmtY(t)); });
    x.ticks(W < 480 ? 4 : 7).forEach((t) => svg.append('text').attr('x', x(t)).attr('y', H - 4).attr('text-anchor', 'middle').text(d3.utcFormat('%Y')(t)));
    series.slice().reverse().forEach((s) => svg.append('path').attr('d', d3.line().x((p) => x(p.d)).y((p) => y(p.v))(s.pts)).attr('fill', 'none').attr('stroke', s.c).attr('stroke-width', s.nm === 'Todo mês na bolsa' || s.nm === 'Só CDI' ? 2 : 1.5).attr('stroke-linejoin', 'round'));
    const ey = last.map((x2, i) => ({t: lbl[i], y: y(x2.v), c: x2.s.c})).sort((a, b) => a.y - b.y);
    for (let i = 1; i < ey.length; i++) if (ey[i].y - ey[i - 1].y < 14) ey[i].y = ey[i - 1].y + 14;
    const over = ey.length ? ey[ey.length - 1].y - (H - mb) : 0;
    if (over > 0) ey.forEach((e) => { e.y -= over; });
    ey.forEach((e) => { const t = svg.append('text').attr('class', 'cw-lbl').attr('x', W - mr + 6).attr('y', e.y).attr('dy', '0.32em').text(e.t); t.style('fill', e.c); });
    const tip = el$('div', 'cw-tip'); tip.hidden = true; el.append(tip);
    const bis = d3.bisector((p) => p.d).center;
    const rule = svg.append('line').attr('y1', mt).attr('y2', H - mb).attr('stroke', 'var(--cds-chart-axis)').attr('visibility', 'hidden');
    svg.append('rect').attr('x', ml).attr('y', mt).attr('width', W - ml - mr).attr('height', H - mt - mb).attr('fill', 'transparent')
      .on('pointermove', (ev) => {
        const sb = svg.node().getBoundingClientRect(), k = sb.width / W, i = bis(series[0].pts, x.invert((ev.clientX - sb.left) / k));
        const dd = series[0].pts[i].d;
        rule.attr('x1', x(dd)).attr('x2', x(dd)).attr('visibility', 'visible');
        tip.replaceChildren(el$('div', 'cw-tip-head', d3.utcFormat('%m/%Y')(dd)), ...series.map((s) => el$('div', '', s.nm + ': ' + brl0.format(s.pts[i].v))));
        tip.hidden = false;
        const er = el.getBoundingClientRect(), px = sb.left - er.left + x(dd) * k;
        tip.style.left = Math.max(0, Math.min(el.clientWidth - tip.offsetWidth, px + 10)) + 'px';
        tip.style.top = (mt * k) + 'px';
      })
      .on('pointerleave', () => { tip.hidden = true; rule.attr('visibility', 'hidden'); });
  });

  dash.draw('bandas-linhas', (el) => {
    const d = dash.data('bandas');
    if (d.status !== 'ok') { el.replaceChildren(); return; }
    el.replaceChildren(...d.data.map((r) => {
      const tr = el$('tr');
      let como = 'Nada a fazer';
      if (r.status === 'Abaixo') como = 'Aportar ' + C.brl.format(r.aporte) + ' nesta classe';
      else if (r.status === 'Acima') como = 'Aportar ' + C.brl.format(r.diluir) + ' nas outras classes';
      tr.append(cell(r.classe, 'cw-ticker'), cell(M.p0.format(r.peso_atual)), cell(M.p0.format(r.alvo)), cell((r.desvio > 0 ? '+' : '') + n1.format(r.desvio * 100) + ' p.p.', Math.abs(r.desvio) > 0.05 ? 'neg' : ''),
        cell(r.status === 'Dentro' ? 'Dentro da banda' : r.status + ' da banda', 'cw-left ' + (r.status === 'Dentro' ? 'pos' : 'neg')), cell(como, 'cw-left'));
      return tr;
    }));
  });

  dash.draw('diario-linhas', (el) => {
    const d = dash.data('diario_calc');
    if (d.status !== 'ok') { el.replaceChildren(); return; }
    if (!d.data.length) { const tr = el$('tr'); const td = cell('Nenhuma decisão registrada.', 'cw-left'); td.colSpan = 7; tr.append(td); el.replaceChildren(tr); return; }
    const hoje = new Date().toISOString().slice(0, 10);
    el.replaceChildren(...d.data.map((r) => {
      const tr = el$('tr');
      const dec = r.tipo === 'Nota' ? 'Nota' : r.tipo + ' de ' + C.num.format(r.quantidade);
      const rev = el$('td', r.revisar_em && r.revisar_em <= hoje ? 'neg' : '', r.revisar_em ? fd(r.revisar_em) + (r.revisar_em <= hoje ? ' (agora)' : '') : '—');
      tr.append(cell(fd(r.data)), cell(r.ativo, 'cw-left cw-ticker'), cell(dec, 'cw-left'), cell(r.preco ? C.brl.format(r.preco) : '—', 'cw-hide'),
        cell(r.desde === null ? '—' : C.pct.format(r.desde), r.desde === null ? '' : r.desde >= 0 ? 'pos' : 'neg'), cell(r.motivo || '—', 'cw-left cw-hide cw-wrap'), rev);
      return tr;
    }));
  });

  dash.draw('fiis-linhas', (el) => {
    const d = dash.data('fiis');
    if (d.status !== 'ok') { el.replaceChildren(); return; }
    el.replaceChildren(...d.data.slice().sort((a, b) => Number(b.peso_btg) - Number(a.peso_btg)).map((r) => {
      const tr = el$('tr');
      const f = el$('td', 'cw-ticker'); f.textContent = r.fundo; if (r.nota) f.title = r.nota;
      tr.append(f, cell(r.segmento + (r.nota ? ' · ' + r.nota : ''), 'cw-left cw-wrap'), cell(M.p1.format(Number(r.dy))), cell(M.p1.format(Number(r.peso_btg)), 'cw-hide'));
      return tr;
    }));
  });

  dash.draw('fiis-tipos', (el) => {
    const d = C.ready(el, 'fiis', true);
    if (!d) return;
    const m = new Map();
    d.data.forEach((r) => m.set(r.segmento, (m.get(r.segmento) || 0) + Number(r.peso_btg)));
    const rows = [...m].sort((a, b) => b[1] - a[1]);
    el.replaceChildren(...rows.map(([seg, w], i) => {
      const row = el$('div', 'cw-bar-row');
      const track = el$('div', 'cw-track'); const fill = el$('div', 'cw-fill'); fill.style.left = '0'; fill.style.width = (w * 100) + '%'; fill.style.background = dash.colors[i % dash.colors.length]; track.append(fill);
      row.append(el$('span', 'cw-bar-name', seg), track, el$('span', 'cw-bar-val', M.p0.format(w)));
      return row;
    }));
  });

  dash.draw('fiis-contexto', (el) => {
    const d = C.ready(el, 'fiis_contexto', true);
    if (!d) return;
    el.replaceChildren(...d.data.map((r) => {
      const it = el$('div', 'cw-item');
      it.append(el$('div', 'cw-item-m', fd(r.data)));
      const p = el$('p', null, r.texto + ' '); p.append(link('(' + r.fonte + ')', r.url));
      it.append(p);
      return it;
    }));
  });
})();

(() => {
  const C = window.cw;
  const M = window.cwMk;
  const el$ = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const curto = new Intl.DateTimeFormat('pt-BR', {weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC'});
  const n2 = new Intl.NumberFormat('pt-BR', {minimumFractionDigits: 2, maximumFractionDigits: 2});
  const n0 = new Intl.NumberFormat('pt-BR', {maximumFractionDigits: 0});

  document.querySelectorAll('[data-goto]').forEach((b) => b.addEventListener('click', () => {
    const alvo = b.getAttribute('data-goto');
    document.querySelectorAll('.cw-tabs [data-tab="' + alvo + '"]').forEach((t) => t.click());
    document.querySelectorAll('.cw-tabs').forEach((t) => t.scrollIntoView({block: 'nearest'}));
  }));

  dash.draw('inicio-agenda', (el) => {
    const d = C.ready(el, 'agenda', true);
    if (!d) return;
    const hoje = new Date().toISOString().slice(0, 10);
    const lim = new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10);
    const rows = d.data.filter((r) => String(r.data) >= hoje && String(r.data) <= lim).sort((a, b) => String(a.data).localeCompare(String(b.data)) || (a.categoria === 'Meus ativos' ? -1 : 1));
    if (!rows.length) { el.replaceChildren(el$('p', 'cw-empty', 'Nada marcado para os próximos 14 dias.')); return; }
    el.replaceChildren(...rows.map((r) => {
      const ev = el$('div', 'cw-ev');
      const t = el$('div'); t.append(el$('div', r.categoria === 'Meus ativos' ? 'cw-item-t' : '', r.evento)); if (r.por_que) t.append(el$('div', 'cw-item-m', r.por_que));
      ev.append(el$('div', 'd', curto.format(new Date(String(r.data).slice(0, 10)))), t);
      return ev;
    }));
  });

  dash.draw('inicio-ind', (el) => {
    const ds = ['indicadores', 'ibov_estado', 'bandas'].map((i) => dash.data(i));
    if (ds.some((d) => d.status === 'loading')) { el.classList.add('dash-skeleton'); el.textContent = '—'; return; }
    el.classList.remove('dash-skeleton');
    const [ind, est, bd] = ds.map((d) => (d.status === 'ok' ? d.data : []));
    const tile = (l, v, sub, cls) => { const t = el$('div', 'cw-tile'); t.append(el$('div', 'cw-tile-l', l)); const vv = el$('div', 'cw-tile-v', v); if (cls) vv.classList.add(cls); t.append(vv); if (sub) t.append(el$('div', 'cw-tile-s', sub)); return t; };
    const pega = (nome) => ind.find((r) => r.indicador === nome);
    const out = [];
    const ib = pega('Ibovespa'); if (ib) out.push(tile('Ibovespa', n0.format(Number(ib.valor)) + ' pts', ib.variacao !== null && ib.variacao !== '' ? C.pct.format(Number(ib.variacao)) + ' no dia' : '', ib.variacao < 0 ? 'neg' : ''));
    const dl = pega('Dólar'); if (dl) out.push(tile('Dólar', 'R$ ' + n2.format(Number(dl.valor)), dl.variacao !== null && dl.variacao !== '' ? C.pct.format(Number(dl.variacao)) + ' no dia' : ''));
    const se = pega('Selic'); if (se) out.push(tile('Selic', M.p1.format(Number(se.valor)), se.nota || ''));
    const cd = pega('Risco-país (CDS 5 anos)'); if (cd) out.push(tile('Risco-país', n0.format(Number(cd.valor)) + ' pts', 'CDS de 5 anos, em ' + String(cd.data).slice(8, 10) + '/' + String(cd.data).slice(5, 7)));
    const e = est[0];
    if (e) out.push(tile('Ibovespa x topo', M.p1.format(e.queda_topo), 'Tendência de ' + (e.acima_media ? 'alta' : 'baixa'), e.acima_media ? 'pos' : 'neg'));
    const fora = bd.filter((b) => b.status !== 'Dentro');
    out.push(tile('Alocação', fora.length ? fora.length + (fora.length === 1 ? ' classe fora' : ' classes fora') : 'No alvo', fora.length ? fora.map((b) => b.classe).join(', ') : 'Todas dentro da banda', fora.length ? 'neg' : 'pos'));
    const row = el$('div', 'cw-ind-row'); row.append(...out);
    el.replaceChildren(row);
  });
})();

dash.calc('patrimonio_geral', {
  inputs: ['totais', 'renda_fixa'],
  title: 'Patrimônio total',
  description: 'Ações e ETF a mercado mais renda fixa pelo valor atual informado.',
  fn: (totais, renda_fixa) => {
    const acoes = totais.length ? totais[0].patrimonio : 0;
    const rf = Math.round(renda_fixa.reduce((s, x) => s + Number(x.valor_atual || 0), 0) * 100) / 100;
    return [{acoes, renda_fixa: rf, total: Math.round((acoes + rf) * 100) / 100}];
  },
});
(() => {
  const C = window.cw;
  const pg = (name, f) => dash.draw(name, (el) => { const d = C.ready(el, 'patrimonio_geral'); if (d && d.data[0]) el.textContent = C.brl.format(d.data[0][f]); });
  pg('pg-total', 'total');
  pg('pg-rf', 'renda_fixa');
})();

})();
