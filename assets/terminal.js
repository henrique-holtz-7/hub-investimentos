// Camada "terminal" do hub: tema, relógio, fita de cotações, barra de comando,
// atalhos, aba Ativo (candles), curva do Tesouro e a análise do projeto Carteira vs BOVA11.
(() => {
  const D = window.dash;
  if (typeof D.refresh !== 'function') D.refresh = () => D.setParams({});
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt !== undefined && txt !== null) e.textContent = txt; return e; };
  const nf = (min, max = min) => new Intl.NumberFormat('pt-BR', {minimumFractionDigits: min, maximumFractionDigits: max});
  const n2 = nf(2), n0 = nf(0), n1 = nf(1);
  const pct = (v, casas = 2, sinal = true) => (v === null || v === undefined || !isFinite(v)) ? '—' : (sinal && v > 0 ? '+' : v < 0 ? '−' : '') + nf(casas).format(Math.abs(v * 100)) + '%';
  const brl = (v) => (v === null || v === undefined || !isFinite(v)) ? '—' : 'R$ ' + n2.format(v);
  const tone = (v) => (v > 0 ? 'pos' : v < 0 ? 'neg' : '');
  const big = (v) => !isFinite(v) ? '—' : v >= 1e9 ? nf(1).format(v / 1e9) + ' bi' : v >= 1e6 ? nf(1).format(v / 1e6) + ' mi' : v >= 1e3 ? nf(0).format(v / 1e3) + ' mil' : n0.format(v);
  const dataBR = (iso) => iso ? new Date(String(iso).slice(0, 10) + 'T12:00:00Z').toLocaleDateString('pt-BR', {day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC'}) : '—';
  const ok = (id) => { const d = D.data(id); return d.status === 'ok' ? d.data : null; };

  // ---------------------------------------------------------------- tema
  const temaBtn = $('#t-theme');
  temaBtn.addEventListener('click', () => {
    const atual = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', atual);
    try { localStorage.setItem('hub-tema', atual); } catch (e) { /* sem armazenamento */ }
    D.refresh();
  });

  // ---------------------------------------------------------------- relógio e pregão
  const relogio = $('#t-clock');
  const hora = new Intl.DateTimeFormat('pt-BR', {weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo'});
  const partes = new Intl.DateTimeFormat('en-US', {weekday: 'short', hour: 'numeric', minute: 'numeric', hour12: false, timeZone: 'America/Sao_Paulo'});
  const tick = () => {
    const p = Object.fromEntries(partes.formatToParts(new Date()).map((x) => [x.type, x.value]));
    const min = Number(p.hour) % 24 * 60 + Number(p.minute);
    const util = !['Sat', 'Sun'].includes(p.weekday);
    const aberto = util && min >= 600 && min < 1075;
    relogio.replaceChildren(el('span', aberto ? 'open' : 'closed', aberto ? '● B3 ABERTA' : '● B3 FECHADA'), el('span', 't-hide-sm', ' · ' + hora.format(new Date()).replace('.', '') + ' BRT'));
  };
  tick();
  setInterval(tick, 30000);

  // ---------------------------------------------------------------- universo de ativos
  let indice = [];
  const nomes = {IBOV: 'Ibovespa', BOVA11: 'BOVA11', SPX: 'S&P 500', USDBRL: 'Dólar comercial'};
  fetch(D.base + 'precos/_indice.json?v=' + Date.now()).then((r) => r.ok ? r.json() : []).then((x) => { indice = x; x.forEach((i) => { nomes[i.ativo] = i.nome; }); preencherLista(); D.refresh(); }).catch(() => {});
  const tickers = () => indice.length ? indice.map((i) => i.ativo) : [...(ok('posicoes') || []).map((p) => p.ativo), ...(ok('radar') || []).map((r) => r.ticker)];

  // ---------------------------------------------------------------- páginas, funções, comando e atalhos
  // Cada página tem funções; cada função tem um botão e um comando.
  const FUNCOES = {
    carteira: [['PORT', 'Posições'], ['PERF', 'Desempenho'], ['DVD', 'Proventos'], ['RISCO', 'Risco'], ['CORR', 'Correlação'], ['DIARIO', 'Diário'], ['IR', 'Imposto']],
    ativo: [['GP', 'Gráfico'], ['DES', 'Tese'], ['FA', 'Balanços'], ['DCF', 'Valuation'], ['RV', 'Pares'], ['ANR', 'Bancos'], ['DVDA', 'Proventos'], ['CN', 'Notícias']],
    mercado: [['WEI', 'Painel'], ['MAPA', 'Mapa'], ['NEWS', 'Notícias'], ['FATOS', 'Fatos'], ['EQS', 'Filtro'], ['CURVA', 'Juros'], ['ECO', 'Agenda'], ['BANCOS', 'Bancos e radar'], ['CICLO', 'Momento']],
    planejar: [['PLAN', 'Alvo e aporte'], ['RF', 'Renda fixa'], ['META', 'Metas'], ['CHOQUE', 'Cenários'], ['BT', 'Backtest'], ['TREINO', 'Treino']],
  };
  const paginaDe = {};
  Object.entries(FUNCOES).forEach(([pg, l]) => l.forEach(([c]) => { paginaDe[c] = pg; }));
  // outros nomes, com âncora opcional
  const APELIDOS = {
    HOME: 'inicio', INICIO: 'inicio', CARTEIRA: 'PORT', ATIVO: 'GP', MERCADO: 'WEI', PLANEJAR: 'PLAN', PLANEJAMENTO: 'PLAN', NOTICIAS: 'NEWS', TESOURO: 'CURVA', JUROS: 'CURVA', FOCUS: 'WEI#indicadores', AGENDA: 'ECO',
    MUNDO: 'WEI#mundo', INFLEX: 'CICLO', MOMENTO: 'CICLO', INFLEXOES: 'CICLO', VALUATION: 'DCF', ESTUDOS: 'DES', TESE: 'DES', MARKOWITZ: 'RISCO', RISK: 'RISCO', CAPM: 'RISCO#projeto-bova', BOVA: 'RISCO#projeto-bova',
    TOOLS: 'META', FERRAMENTAS: 'META', RADAR: 'BANCOS#radar', HEAT: 'MAPA', MOVE: 'MAPA#move', MOST: 'MAPA#move', EXTRATO: 'PERF#extrato', RELATORIO: 'PERF#extrato', ATRIB: 'PERF#atrib', REGISTRAR: 'PORT#registrar', COMPRA: 'PORT#registrar', VENDA: 'PORT#registrar',
    COMP: 'GP#comparar', COMPARAR: 'GP#comparar', MC: 'META#monte-carlo', ERN: 'FA#ern', BALANCO: 'FA', PARES: 'RV', FILTRO: 'EQS', APORTE: 'PLAN#simulador', CONTAGIO: 'CHOQUE#contagio', CENARIOS: 'CHOQUE', BACKTEST: 'BT', TREINAR: 'TREINO', IMPOSTO: 'IR', PROVENTOS: 'DVD', FII: 'BANCOS#radar-fiis', FIIS: 'BANCOS#radar-fiis',
  };
  const ALIAS = {DOLAR: 'USDBRL', USD: 'USDBRL', SP500: 'SPX', 'S&P': 'SPX', IBOVESPA: 'IBOV'};
  const EXTRAS_CMD = {HELP: 'Todos os comandos', GLOSS: 'Glossário', JANELAS: 'Quatro telas ao mesmo tempo', NOTE: 'Folha do ativo em PDF', EM: 'Ver o hub em outra data (EM 15/12)', HOJE: 'Voltar para hoje'};
  const abas = $$('.cw-tabs [data-tab]');
  abas.forEach((b, i) => b.prepend(el('span', 't-key', String(i + 1))));
  const seguidos = () => indice.length ? indice.filter((i) => i.grupo !== 'Ibovespa').map((i) => i.ativo) : tickers();
  function outros(valor, rotulo, fn) {
    const lst = indice.filter((i) => i.grupo === 'Ibovespa').map((i) => i.ativo).sort();
    const s = el('select', 'p-outros'); s.setAttribute('aria-label', rotulo); if (!lst.length) s.hidden = true;
    s.append(new Option(rotulo + '…', ''), ...lst.map((t) => new Option(t + ' · ' + (nomes[t] || ''), t, false, t === valor)));
    s.addEventListener('change', () => { if (s.value) fn(s.value); });
    return s;
  }
  let pagina = 'inicio';
  const subAtual = (pg) => { const l = FUNCOES[pg]; if (!l) return null; const s = D.params()['s_' + pg]; return l.some(([c]) => c === s) ? s : l[0][0]; };
  const codigo = (c) => (c === 'DVDA' ? 'DVD' : c);
  function mostrarTese() {
    if (pagina !== 'ativo' || subAtual('ativo') !== 'DES') return;
    const est = ok('estudos'), tem = !est || est.some((e) => e.ativo === atual());
    ['estudo-resumo', 'estudo-tese', 'estudo-numeros'].forEach((i) => { document.getElementById(i).hidden = !tem; });
    document.getElementById('sem-estudo').hidden = tem;
  }
  function aplicar() {
    const s = subAtual(pagina);
    $$('.cw-page').forEach((p) => { p.hidden = p.id !== pagina; });
    abas.forEach((b) => b.setAttribute('aria-selected', String(b.getAttribute('data-tab') === pagina)));
    if (s) $$('#' + pagina + ' > [data-sub]').forEach((x) => { x.hidden = x.getAttribute('data-sub') !== s; });
    $('#ativo .t-stats').hidden = s !== 'GP'; // números do pregão só junto do gráfico
    mostrarTese();
    const nav = $('#p-subs'); nav.hidden = !s;
    if (s) nav.replaceChildren(...FUNCOES[pagina].map(([c, n]) => {
      const b = el('button', null, n); b.type = 'button'; b.dataset.fn = c; b.setAttribute('aria-pressed', String(c === s)); b.title = 'Comando: ' + (pagina === 'ativo' ? atual() + ' ' : '') + codigo(c);
      b.append(el('kbd', null, codigo(c))); b.addEventListener('click', () => abrir(c)); return b;
    }));
    D.setLink(pagina + (pagina === 'ativo' ? '/' + atual() : '') + (s ? '/' + codigo(s) : '/'));
  }
  // abrir('mercado'), abrir('NEWS'), abrir('mercado/NEWS') ou abrir('MAPA#move')
  function abrir(alvo) {
    let [a, ancora] = String(alvo).split('#');
    if (a.includes('/')) a = a.split('/').pop();
    const mudou = pagina;
    if (paginaDe[a]) { pagina = paginaDe[a]; D.setParams({['s_' + pagina]: a}); } else pagina = a in FUNCOES ? a : 'inicio';
    aplicar(); D.refresh();
    const nav = $('#p-subs [aria-pressed="true"]'); if (nav) nav.scrollIntoView({block: 'nearest', inline: 'center'});
    if (ancora) setTimeout(() => document.getElementById(ancora)?.scrollIntoView({behavior: 'smooth', block: 'start'}), 120);
    else if (mudou !== pagina || window.scrollY > 200) window.scrollTo({top: 0});
  }
  const abrirAtivo = (tk, fn) => { D.setParams({tk}); abrir(fn || 'GP'); };
  abas.forEach((b) => b.addEventListener('click', () => abrir(b.getAttribute('data-tab'))));
  document.addEventListener('click', (e) => { const g = e.target.closest('[data-goto]'); if (g) { e.stopPropagation(); abrir(g.getAttribute('data-goto')); } }, true);
  const ANTIGOS = {inflexoes: 'CICLO', estudos: 'DES', markowitz: 'RISCO', planejamento: 'PLAN', ferramentas: 'META', bancos: 'BANCOS'};
  function irPeloLink() {
    const p = decodeURIComponent(location.hash.slice(1)).split(/[:/]/).filter(Boolean);
    if (!p.length) { aplicar(); return; }
    if (p[0].toLowerCase() === 'ativo' && p[1]) { D.setParams({tk: p[1].toUpperCase()}); const f = (p[2] || 'GP').toUpperCase(); abrir(f === 'DVD' ? 'DVDA' : paginaDe[f] === 'ativo' ? f : 'GP'); return; }
    const f = (p[1] || '').toUpperCase();
    abrir(ANTIGOS[p[0]] || (paginaDe[f] ? f : p[0]));
  }

  const lista = $('#t-cmd-list');
  const cmdIn = $('#t-cmd-in');
  const ajuda = $('#t-help');
  const opcao = (v, r) => { const o = el('option'); o.value = v; if (r) o.label = r; return o; };
  function preencherLista() {
    const m = cmdIn.value.toUpperCase().match(/^(\S+)\s/);
    if (m && tickers().includes(m[1])) { lista.replaceChildren(...[...FUNCOES.ativo, ['NOTE', 'Folha em PDF']].map(([c, n]) => opcao(m[1] + ' ' + codigo(c), n))); return; }
    lista.replaceChildren(...tickers().map((t) => opcao(t, nomes[t] || t)), ...Object.values(FUNCOES).flat().filter(([c]) => c !== 'DVDA').map(([c, n]) => opcao(c, n)), ...Object.entries(EXTRAS_CMD).map(([c, n]) => opcao(c, n)));
  }
  preencherLista();
  cmdIn.addEventListener('input', preencherLista);
  function montarAjuda() {
    const col = (t, l) => { const d = el('div'); d.append(el('b', null, t)); l.forEach(([c, n]) => { const b = el('button', null, n); b.type = 'button'; b.prepend(el('kbd', null, c)); b.addEventListener('click', () => { ajuda.hidden = true; rodarComando(c); }); d.append(b); }); return d; };
    const g = el('div', 'p-ajuda');
    g.append(col('Carteira', FUNCOES.carteira), col('Ativo (ex.: VALE3 FA)', FUNCOES.ativo.map(([c, n]) => [atual() + ' ' + codigo(c), n])), col('Mercado', FUNCOES.mercado), col('Planejar', FUNCOES.planejar),
      col('Extras', [['MOVE', 'Maiores altas e baixas'], ['ERN', 'Resultados e reação'], ['ATRIB', 'Origem do resultado'], ['CONTAGIO', 'Quem sente primeiro'], ['JANELAS', 'Quatro telas'], [atual() + ' NOTE', 'Folha em PDF'], ['EM 15/12', 'Hub em outra data'], ['GLOSS', 'Glossário']]));
    const p = el('p', null, 'Teclas: '); [['/', 'comando'], ['1 a 5', 'páginas'], ['← →', 'troca o ativo'], ['Esc', 'fecha']].forEach(([k, n]) => p.append(el('kbd', null, k), ' ' + n + '  '));
    ajuda.replaceChildren(g, p);
  }
  // devolve false quando não reconhece
  function rodarComando(texto) {
    let p = String(texto).trim().toUpperCase().replace(/\s+GO$/, '').split(/\s+/).map((x) => x.replace(/\.SA$/, '')).map((x) => ALIAS[x] || x);
    if (!p[0]) return true;
    const ts = tickers();
    if (p.length > 1 && !ts.includes(p[0]) && ts.includes(p[1])) p = [p[1], p[0], ...p.slice(2)];
    const nome = (c) => { const x = APELIDOS[c] || c; const f = x.split('#')[0]; return paginaDe[f] || f === 'inicio' ? x : null; };
    if (p[0] === 'HELP' || p[0] === '?') { montarAjuda(); ajuda.hidden = !ajuda.hidden; return true; }
    if (window.hubExtra && window.hubExtra(p, ts)) return true;
    if (ts.includes(p[0])) {
      if (!p[1]) { abrirAtivo(p[0]); return true; }
      const f = p[1] === 'DVD' ? 'DVDA' : nome(p[1]);
      if (!f || paginaDe[f.split('#')[0]] !== 'ativo') return false;
      abrirAtivo(p[0], f); return true;
    }
    const f = nome(p[0]);
    if (!f) return false;
    abrir(f); return true;
  }
  $('.t-cmd').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!rodarComando(cmdIn.value)) { cmdIn.setCustomValidity('Não reconheci "' + cmdIn.value.trim().toUpperCase() + '". Digite HELP.'); cmdIn.reportValidity(); setTimeout(() => cmdIn.setCustomValidity(''), 2500); return; }
    cmdIn.value = ''; preencherLista(); cmdIn.blur();
  });
  document.addEventListener('keydown', (e) => {
    const digitando = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable;
    if (e.key === 'Escape') { if (digitando) document.activeElement.blur(); ajuda.hidden = true; if (window.hubFechar) window.hubFechar(); return; }
    if (digitando || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === '/') { e.preventDefault(); cmdIn.focus(); return; }
    if (/^[1-5]$/.test(e.key)) { abas[Number(e.key) - 1].click(); return; }
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && pagina === 'ativo') {
      const l = seguidos(); const i = l.indexOf(atual());
      abrirAtivo(l[(i + (e.key === 'ArrowRight' ? 1 : -1) + l.length) % l.length], subAtual('ativo'));
    }
  });
  // âncoras para os comandos
  const noticiasCard = $('[data-draw="noticias"]')?.closest('section'); if (noticiasCard && !noticiasCard.id) noticiasCard.id = 'noticias';
  const curvaCard = $('[data-draw="t-curva"]')?.closest('section'); if (curvaCard) curvaCard.id = 'curva';
  const indCard = $('#mercado [data-draw="indicadores"]')?.closest('section'); if (indCard && !indCard.id) indCard.id = 'indicadores';

  // ---------------------------------------------------------------- fita de cotações
  const fita = $('#t-tape');
  let fitaChave = '';
  function desenharFita() {
    const pos = ok('posicoes') || [], ind = ok('indicadores') || [], rad = ok('radar') || [];
    const itens = [];
    const add = (rot, val, varr, tk) => itens.push({rot, val, varr, tk});
    const achar = (n) => ind.find((x) => x.indicador === n);
    const fmtInd = (x) => x.formato === 'pts' ? n0.format(x.valor) : x.formato === 'brl' ? n2.format(x.valor) : x.formato === 'pct' || x.formato === 'pct_real' ? nf(2).format(x.valor * 100) + '%' : nf(2).format(x.valor);
    [['Ibovespa', 'IBOV', 'IBOV'], ['Dólar', 'USD/BRL', 'USDBRL'], ['S&P 500', 'S&P 500', 'SPX'], ['VIX', 'VIX'], ['Treasury 10 anos', 'UST 10A'], ['DI janeiro 2029', 'DI29'], ['Tesouro IPCA+', 'IPCA+'], ['Selic', 'SELIC'], ['Petróleo Brent', 'BRENT'], ['Ouro', 'OURO'], ['Cobre', 'COBRE'], ['Minério de ferro', 'MINÉRIO']]
      .forEach(([n, rot, tk]) => { const x = achar(n); if (x && x.valor !== null && !(Date.now() - Date.parse(x.data) > 12 * 864e5 && !D.viagem)) add(rot, fmtInd(x), x.variacao, tk); });
    pos.forEach((p) => add(p.ativo, n2.format(p.preco_atual), p.variacao_dia, p.ativo));
    rad.forEach((r) => add(r.ticker, n2.format(r.preco_ref), r.variacao_dia, r.ticker));
    const chave = JSON.stringify(itens);
    if (chave === fitaChave) return;
    fitaChave = chave;
    const bloco = () => itens.map((i) => {
      const a = el('a'); a.href = i.tk ? '#ativo' : '#mercado';
      a.addEventListener('click', (e) => { e.preventDefault(); i.tk ? abrirAtivo(i.tk) : abrir('mercado'); });
      a.append(el('b', null, i.rot), el('span', null, i.val));
      if (i.varr !== null && i.varr !== undefined) a.append(el('span', tone(i.varr), (i.varr > 0 ? '▲ ' : i.varr < 0 ? '▼ ' : '') + pct(i.varr).replace(/^[+−]/, '')));
      return a;
    });
    fita.replaceChildren(...bloco(), ...bloco());
    fita.style.setProperty('--t-dur', Math.max(40, itens.length * 4) + 's');
  }

  // ---------------------------------------------------------------- dados de candles
  const candles = {}, pedidos = {};
  function precos(tk) {
    if (candles[tk]) return candles[tk];
    if (!pedidos[tk]) {
      pedidos[tk] = fetch(D.base + 'precos/' + encodeURIComponent(tk) + '.json?v=' + Date.now())
        .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
        .then((x) => { candles[tk] = x; D.refresh(); })
        .catch(() => { candles[tk] = []; D.refresh(); });
    }
    return null;
  }
  const atual = () => { const p = D.params().tk; const ts = tickers(); return p && (ts.includes(p) || !ts.length) ? p : (ts[0] || 'VALE3'); };
  const mm = (arr, n, i) => { if (i + 1 < n) return null; let s = 0; for (let k = i - n + 1; k <= i; k++) s += arr[k].c; return s / n; };

  function estat(c) {
    const n = c.length, u = c[n - 1], ant = c[n - 2];
    const janela = c.slice(-252);
    const ret = (k) => n > k ? u.c / c[n - 1 - k].c - 1 : null;
    const ano = String(u.d).slice(0, 4);
    const iniAno = c.find((x) => String(x.d).slice(0, 4) === ano);
    const ultAnoAnt = [...c].reverse().find((x) => String(x.d).slice(0, 4) < ano);
    const diarios = janela.slice(1).map((x, i) => Math.log(x.c / janela[i].c));
    const media = diarios.reduce((s, x) => s + x, 0) / diarios.length;
    const vol = Math.sqrt(diarios.reduce((s, x) => s + (x - media) ** 2, 0) / (diarios.length - 1) * 252);
    return {
      u, varDia: ant ? u.c / ant.c - 1 : null, max52: Math.max(...janela.map((x) => x.h)), min52: Math.min(...janela.map((x) => x.l)),
      mm20: mm(c, 20, n - 1), mm50: mm(c, 50, n - 1), mm200: mm(c, 200, n - 1),
      r1m: ret(21), r3m: ret(63), r12m: ret(252), ytd: ultAnoAnt ? u.c / ultAnoAnt.c - 1 : iniAno ? u.c / iniAno.o - 1 : null,
      vol, volMed: janela.slice(-21).reduce((s, x) => s + x.v, 0) / Math.min(21, janela.length),
    };
  }
  const moeda = (tk) => (tk === 'IBOV' || tk === 'SPX') ? 'pts' : tk === 'SPX' ? 'US$' : 'R$';
  const px = (tk, v) => (moeda(tk) === 'pts' ? nf(0).format(v) + ' pts' : (tk === 'USDBRL' ? 'R$ ' + nf(4).format(v) : brl(v)));

  // ---------------------------------------------------------------- aba Ativo
  D.draw('t-pick', (box) => {
    const ts = tickers(); if (!ts.length) return;
    const grupos = indice.length ? ['Carteira', 'Radar', 'Acompanhando', 'Mercado'].map((g) => [g, indice.filter((i) => i.grupo === g).map((i) => i.ativo)]) : [['Ativos', ts]];
    const tk = atual();
    box.replaceChildren(...grupos.flatMap(([g, lst]) => lst.length ? [el('span', 'g', g), ...lst.map((t) => {
      const b = el('button', null, t); b.type = 'button'; b.title = nomes[t] || t; b.setAttribute('aria-pressed', String(t === tk));
      b.addEventListener('click', () => abrirAtivo(t, subAtual('ativo')));
      return b;
    })] : []), outros(tk, 'Outra ação do Ibovespa', (t) => abrirAtivo(t, subAtual('ativo'))));
  });

  D.draw('t-quote', (box) => {
    const tk = atual(); const c = precos(tk);
    box.classList.remove('dash-skeleton');
    if (!c) { box.replaceChildren(el('span', 'tk', tk), el('span', 'nm', 'Carregando…')); return; }
    if (!c.length) { box.replaceChildren(el('span', 'tk', tk), el('span', 'nm', 'Sem histórico de preços para este ativo.')); return; }
    const s = estat(c);
    const pos = (ok('posicoes') || []).find((p) => p.ativo === tk);
    const ultimo = pos && String(pos.cotado_em).slice(0, 10) >= s.u.d ? pos.preco_atual : s.u.c;
    box.replaceChildren(el('span', 'tk', tk), el('span', 'nm', nomes[tk] || ''), el('span', 'px', px(tk, ultimo)),
      el('span', 'ch ' + tone(s.varDia), pct(s.varDia) + ' no dia'),
      el('span', 'ts', 'Último pregão: ' + dataBR(s.u.d) + (pos && /Parcial/.test(pos.fonte_cotacao || '') ? ' · ' + pos.fonte_cotacao : ' · fechamento, Yahoo Finance')));
  });

  D.draw('t-stats', (box) => {
    const tk = atual(); const c = precos(tk);
    box.classList.remove('dash-skeleton');
    if (!c || !c.length) { box.replaceChildren(); return; }
    const s = estat(c);
    const cel = (rot, val, cls) => { const d = el('div'); d.append(el('span', null, rot), el('b', cls || null, val)); return d; };
    const dist = (v) => v ? ' (' + pct(s.u.c / v - 1, 1) + ')' : '';
    box.replaceChildren(
      cel('Abertura', px(tk, s.u.o)), cel('Máxima', px(tk, s.u.h)), cel('Mínima', px(tk, s.u.l)), cel('Volume', big(s.u.v)),
      cel('Máx. 52 sem.', px(tk, s.max52)), cel('Mín. 52 sem.', px(tk, s.min52)),
      cel('MM20', s.mm20 ? n2.format(s.mm20) + dist(s.mm20) : '—'), cel('MM50', s.mm50 ? n2.format(s.mm50) + dist(s.mm50) : '—'),
      cel('MM200', s.mm200 ? n2.format(s.mm200) + dist(s.mm200) : '—'),
      cel('1 mês', pct(s.r1m), tone(s.r1m)), cel('3 meses', pct(s.r3m), tone(s.r3m)), cel('No ano', pct(s.ytd), tone(s.ytd)),
      cel('12 meses', pct(s.r12m), tone(s.r12m)), cel('Volat. 12m', pct(s.vol, 1, false)), cel('Vol. médio 21d', big(s.volMed)));
  });

  // botões de período
  $$('.t-range [data-range]').forEach((b) => b.addEventListener('click', () => D.setParams({tr: Number(b.getAttribute('data-range'))})));

  D.draw('t-candles', (box) => {
    const tk = atual(); const c = precos(tk);
    const faixa = Number(D.params().tr) || 126;
    $$('.t-range [data-range]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.getAttribute('data-range')) === faixa)));
    box.classList.remove('dash-skeleton');
    if (!c) { box.replaceChildren(el('p', 't-empty', 'Carregando candles…')); return; }
    if (!c.length) { box.replaceChildren(el('p', 't-empty', 'Sem candles para este ativo.')); return; }
    const todos = c.map((x, i) => ({...x, m20: mm(c, 20, i), m50: mm(c, 50, i), m200: mm(c, 200, i)}));
    const rows = todos.slice(-faixa);
    const W = box.clientWidth || 800, H = Math.round(Math.max(300, Math.min(460, W * 0.5)));
    const m = {t: 10, r: 62, b: 24, l: 8};
    const hV = Math.round((H - m.t - m.b) * 0.2), hP = H - m.t - m.b - hV - 8;
    const x = d3.scaleBand().domain(rows.map((r) => r.d)).range([m.l, W - m.r]).paddingInner(0.25);
    const vals = rows.flatMap((r) => [r.h, r.l, r.m20, r.m50, r.m200].filter((v) => v !== null && faixa <= 252 ? v >= d3.min(rows, (q) => q.l) * 0.9 && v <= d3.max(rows, (q) => q.h) * 1.1 : v !== null));
    const y = d3.scaleLinear().domain(d3.extent(vals)).nice(6).range([m.t + hP, m.t]);
    const yv = d3.scaleLinear().domain([0, d3.max(rows, (r) => r.v) || 1]).range([H - m.b, H - m.b - hV]);
    const up = css('--color-ok'), dn = css('--color-bad');
    const svg = d3.create('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('width', '100%').attr('role', 'img').attr('aria-label', `Candles de ${tk}`);
    y.ticks(6).forEach((t) => {
      svg.append('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', y(t)).attr('y2', y(t)).attr('stroke', 'var(--cds-chart-grid)');
      svg.append('text').attr('x', W - m.r + 6).attr('y', y(t)).attr('dy', '0.32em').text(n2.format(t));
    });
    const passo = Math.max(1, Math.round(rows.length / Math.max(3, Math.floor(W / 110))));
    rows.forEach((r, i) => { if (i % passo === 0) svg.append('text').attr('x', x(r.d) + x.bandwidth() / 2).attr('y', H - 6).attr('text-anchor', 'middle').text(new Date(r.d + 'T12:00:00Z').toLocaleDateString('pt-BR', {day: '2-digit', month: 'short', timeZone: 'UTC'}).replace('.', '')); });
    const g = svg.append('g');
    rows.forEach((r) => {
      const cor = r.c >= r.o ? up : dn, cx = x(r.d) + x.bandwidth() / 2;
      g.append('line').attr('x1', cx).attr('x2', cx).attr('y1', y(r.h)).attr('y2', y(r.l)).attr('stroke', cor);
      g.append('rect').attr('x', x(r.d)).attr('width', Math.max(1, x.bandwidth())).attr('y', y(Math.max(r.o, r.c))).attr('height', Math.max(1, Math.abs(y(r.o) - y(r.c)))).attr('fill', cor);
      g.append('rect').attr('x', x(r.d)).attr('width', Math.max(1, x.bandwidth())).attr('y', yv(r.v)).attr('height', H - m.b - yv(r.v)).attr('fill', cor).attr('opacity', 0.35);
    });
    [['m20', '--chart-1'], ['m50', '--chart-2'], ['m200', '--chart-4']].forEach(([k, cor]) => {
      const pts = rows.filter((r) => r[k] !== null);
      if (pts.length > 1) svg.append('path').attr('d', d3.line().x((r) => x(r.d) + x.bandwidth() / 2).y((r) => y(r[k]))(pts)).attr('fill', 'none').attr('stroke', `var(${cor})`).attr('stroke-width', 1.4);
    });
    const u = rows[rows.length - 1];
    svg.append('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', y(u.c)).attr('y2', y(u.c)).attr('stroke', 'var(--accent)').attr('stroke-dasharray', '2 3');
    svg.append('rect').attr('x', W - m.r + 2).attr('y', y(u.c) - 9).attr('width', m.r - 4).attr('height', 18).attr('fill', 'var(--accent)');
    svg.append('text').attr('x', W - m.r + 6).attr('y', y(u.c)).attr('dy', '0.32em').attr('fill', 'var(--accent-ink)').style('fill', 'var(--accent-ink)').text(n2.format(u.c));
    if (window.hubGrafico) window.hubGrafico({svg, x, y, rows, tk, W, H, m, hP, box});
    // mira e dica
    const cross = svg.append('line').attr('y1', m.t).attr('y2', H - m.b).attr('stroke', 'var(--color-fg-muted)').attr('stroke-dasharray', '2 2').attr('opacity', 0);
    const tip = el('div', 'cw-tip'); tip.style.display = 'none';
    svg.append('rect').attr('x', m.l).attr('y', m.t).attr('width', W - m.r - m.l).attr('height', H - m.t - m.b).attr('fill', 'transparent').attr('class', 't-hit')
      .on('pointermove', (ev) => {
        const [mx] = d3.pointer(ev);
        const i = Math.max(0, Math.min(rows.length - 1, Math.floor((mx - m.l) / (x.step()))));
        const r = rows[i], ant = todos[todos.length - rows.length + i - 1];
        cross.attr('x1', x(r.d) + x.bandwidth() / 2).attr('x2', x(r.d) + x.bandwidth() / 2).attr('opacity', 1);
        tip.replaceChildren(el('div', 'cw-tip-head', dataBR(r.d)), el('div', null, `A ${n2.format(r.o)}  M ${n2.format(r.h)}  m ${n2.format(r.l)}  F ${n2.format(r.c)}`),
          el('div', ant ? tone(r.c / ant.c - 1) : null, (ant ? pct(r.c / ant.c - 1) : '') + ' · vol. ' + big(r.v)));
        tip.style.display = 'block';
        const k = box.clientWidth / W; const left = (x(r.d) + x.bandwidth() / 2) * k;
        tip.style.left = Math.min(box.clientWidth - tip.offsetWidth - 4, Math.max(0, left + 12)) + 'px'; tip.style.top = '8px';
      })
      .on('pointerleave', () => { cross.attr('opacity', 0); tip.style.display = 'none'; });
    box.replaceChildren(svg.node(), tip);
    if (window.hubCliques) window.hubCliques({svg, x, y, rows, tk, m});
  });

  const kv = (pares) => { const dl = el('dl', 't-kv'); pares.forEach(([k, v, cls, sub]) => { dl.append(el('dt', null, k), el('dd', cls || null, v)); if (sub) dl.append(el('dd', 'sub', sub)); }); return dl; };

  D.draw('t-posicao', (box) => {
    const tk = atual();
    const cart = ok('carteira'); if (!cart) return;
    const p = cart.find((r) => r.ativo === tk);
    if (p) {
      box.replaceChildren(kv([['Quantidade', n0.format(p.quantidade)], ['Preço médio', brl(p.preco_medio)], ['Preço atual', brl(p.preco_atual)],
        ['Posição', brl(p.posicao)], ['Resultado', (p.resultado >= 0 ? '+' : '−') + brl(Math.abs(p.resultado)).replace('R$ ', 'R$ ') + ' (' + pct(p.resultado_pct) + ')', tone(p.resultado)],
        ['Peso na carteira', pct(p.peso, 1, false)], ['Compra', dataBR(p.data_compra)]]));
      return;
    }
    const r = (ok('radar') || []).find((x) => x.ticker === tk);
    if (r) {
      box.replaceChildren(el('p', 't-empty', 'Você não tem este ativo. Ele está no radar.'),
        kv([['Setor', r.setor || '—'], ['Consenso', r.consenso || '—'], ['Preço-alvo', r.alvo ? brl(r.alvo) + (r.alvo_banco ? ' (' + r.alvo_banco + ')' : '') : '—'],
          ['Potencial', r.alvo && r.preco_ref ? pct(r.alvo / r.preco_ref - 1, 1) : '—', r.alvo && r.preco_ref ? tone(r.alvo / r.preco_ref - 1) : null]]),
        el('p', 'cw-note', r.tese || ''));
      return;
    }
    box.replaceChildren(el('p', 't-empty', 'Índice ou referência de mercado: não faz parte da carteira.'));
  });

  const fmtFund = (r) => r.formato === 'brl' ? brl(r.valor) : r.formato === 'bi' ? 'R$ ' + nf(1).format(r.valor) + ' bi' : r.formato === 'x' ? nf(1).format(r.valor) + 'x' : r.formato === 'pct' ? nf(1).format(r.valor * 100) + '%' : n0.format(r.valor);
  D.draw('t-fund', (box) => {
    const tk = atual();
    const u = (ok('universo') || []).find((x) => x.ticker === tk && x.tipo);
    if (u) { // balanços da CVM com o preço mais novo: os mesmos números de Pares e Filtro
      const x = (v) => (v === null || v === undefined ? '—' : nf(1).format(v) + 'x'), q = (v) => pct(v, 1, false);
      box.replaceChildren(kv([['Valor de mercado', u.mcap ? 'R$ ' + nf(1).format(u.mcap / 1000) + ' bi' : '—'], ['P/L', u.prejuizo ? 'prejuízo' : x(u.pl)], ['P/VP', x(u.pvp)], ...(u.tipo === 'financeira' ? [] : [['EV/Ebitda', x(u.evebitda)], ['Margem Ebitda', q(u.mebitda)], ['Dívida líq. / Ebitda', x(u.dle)]]),
        ['ROE', q(u.roe)], ['Margem líquida', q(u.mliq)], ['Dividend yield (DY)', q(u.dy)], ['Ramo', u.ramo]]), el('p', 'cw-note', 'Últimos 12 meses até ' + dataBR(u.ate) + ', com balanços da CVM.'));
      return;
    } const f = ok('fundamentos'); if (!f) return;
    const rows = f.filter((r) => r.ativo === tk && r.indicador !== 'Cotação');
    box.replaceChildren(rows.length ? kv(rows.map((r) => [r.indicador, fmtFund(r), null, (r.nota ? r.nota + ' · ' : '') + (r.fonte || '') + (r.data ? ', ' + dataBR(r.data) : '')])) : el('p', 't-empty', 'Sem indicadores guardados para este ativo.'));
  });

  D.draw('t-bancos', (box) => {
    const tk = atual(); const v = ok('visao_bancos'); if (!v) return;
    const rows = v.filter((r) => r.ativo === tk).sort((a, b) => String(b.data).localeCompare(String(a.data)));
    const r = (ok('radar') || []).find((x) => x.ticker === tk);
    if (!rows.length && !r) { box.replaceChildren(el('p', 't-empty', 'Nenhuma visão de banco guardada para este ativo.')); return; }
    const itens = rows.map((x) => {
      const it = el('article', 'cw-item');
      const h = el('div', 'cw-item-t'); h.append(el('span', null, x.banco + ': '), el('span', 'cw-sig ' + (x.sinal || ''), x.recomendacao || ''));
      it.append(h, el('div', 'cw-item-m', (x.preco_alvo ? 'Alvo ' + (x.unidade === 'R$' ? brl(x.preco_alvo) : n2.format(x.preco_alvo) + ' ' + (x.unidade || '')) + ' · ' : '') + dataBR(x.data)), el('p', null, x.tese || ''));
      return it;
    });
    if (r && r.bancos) itens.push(el('p', 'cw-note', r.bancos));
    const lst = el('div', 'cw-list'); lst.append(...itens); box.replaceChildren(lst);
  });

  D.draw('t-prov', (box) => {
    const tk = atual(); const h = ok('proventos_historico'); if (!h) return;
    const fut = (ok('proventos') || []).filter((r) => r.ativo === tk);
    const rows = h.filter((r) => r.ativo === tk).sort((a, b) => String(b.data_com).localeCompare(String(a.data_com)));
    if (!rows.length && !fut.length) { box.replaceChildren(el('p', 't-empty', 'Sem proventos registrados.')); return; }
    const c = candles[tk]; const preco = c && c.length ? c[c.length - 1].c : null;
    const umAno = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10);
    const soma12 = rows.filter((r) => String(r.data_com) >= umAno).reduce((s, r) => s + Number(r.valor_bruto_acao || 0), 0);
    const topo = kv([['Pago nos últimos 12 meses', soma12 ? 'R$ ' + nf(4).format(soma12) + ' por ação' : '—'], ['Dividend yield 12m', preco && soma12 ? pct(soma12 / preco, 1, false) : '—']]);
    const t = el('table'); const th = el('thead'); const trh = el('tr');
    ['Data-com', 'Tipo', 'R$/ação', 'Pagamento'].forEach((x, i) => trh.append(el('th', i === 1 ? 'cw-left' : null, x))); th.append(trh);
    const tb = el('tbody');
    [...fut.map((r) => ({...r, futuro: true})), ...rows.slice(0, 8)].forEach((r) => {
      const tr = el('tr'); tr.append(el('td', null, dataBR(r.data_com)), el('td', 'cw-left', r.tipo + (r.futuro ? ' · a receber' : '')), el('td', null, nf(4).format(r.valor_bruto_acao)), el('td', null, dataBR(r.pagamento)));
      tb.append(tr);
    });
    t.append(th, tb); const w = el('div', 'cw-table-wrap cw-sub'); w.append(t);
    box.replaceChildren(topo, w);
  });

  D.draw('t-news', (box) => {
    const tk = atual(); const n = ok('noticias'); if (!n) return;
    const nome = (nomes[tk] || '').split(' ')[0];
    const rows = n.filter((r) => String(r.ativos || '').split(',').includes(tk) || (tk.length > 3 && String(r.titulo).includes(tk)) || (nome.length > 3 && !['Banco', 'Dólar'].includes(nome) && new RegExp('\\b' + nome + '\\b').test(r.titulo)))
      .sort((a, b) => String(b.data).localeCompare(String(a.data)) || String(b.hora || '').localeCompare(String(a.hora || ''))).slice(0, 8);
    if (!rows.length) { box.replaceChildren(el('p', 't-empty', 'Nenhuma notícia recente deste ativo.')); return; }
    box.replaceChildren(...rows.map((r) => {
      const it = el('article', 'cw-item');
      const t = el('div', 'cw-item-t'); const a = el('a', null, r.titulo); a.href = r.url; a.target = '_blank'; a.rel = 'noopener'; t.append(a);
      it.append(el('div', 'cw-item-m', dataBR(r.data) + (r.hora ? ' ' + r.hora : '') + ' · ' + (r.fonte || '')), t);
      if (r.resumo) it.append(el('p', null, r.resumo));
      return it;
    }));
  });

  // ---------------------------------------------------------------- linhas genéricas (Tesouro e projeto)
  function linhas(box, series, opt) {
    const W = box.clientWidth || 640, H = Math.round(Math.max(220, Math.min(320, W * 0.45)));
    const m = {t: 12, r: opt.direita || 120, b: 26, l: 46};
    const todos = series.flatMap((s) => s.pts);
    if (!todos.length) { box.replaceChildren(el('p', 't-empty', 'Sem dados.')); return; }
    const x = (opt.tempo ? d3.scaleUtc() : d3.scaleLinear()).domain(d3.extent(todos, (p) => p.x)).range([m.l, W - m.r]);
    const y = d3.scaleLinear().domain(d3.extent(todos, (p) => p.y)).nice(5).range([H - m.b, m.t]);
    const svg = d3.create('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('width', '100%').attr('role', 'img').attr('aria-label', opt.rotulo || 'Gráfico');
    y.ticks(5).forEach((t) => {
      svg.append('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', y(t)).attr('y2', y(t)).attr('stroke', 'var(--cds-chart-grid)');
      svg.append('text').attr('x', m.l - 6).attr('y', y(t)).attr('dy', '0.32em').attr('text-anchor', 'end').text(opt.fy(t));
    });
    x.ticks(Math.max(3, Math.floor(W / 120))).forEach((t) => svg.append('text').attr('x', x(t)).attr('y', H - 6).attr('text-anchor', 'middle').text(opt.fx(t)));
    const fim = [];
    series.forEach((s) => {
      svg.append('path').attr('d', d3.line().x((p) => x(p.x)).y((p) => y(p.y))(s.pts)).attr('fill', 'none').attr('stroke', s.cor).attr('stroke-width', 2);
      if (opt.pontos) s.pts.forEach((p) => svg.append('circle').attr('cx', x(p.x)).attr('cy', y(p.y)).attr('r', 3).attr('fill', s.cor));
      const u = s.pts[s.pts.length - 1]; fim.push({y: y(u.y), txt: s.nome + ' ' + opt.fy(u.y), cor: s.cor});
    });
    fim.sort((a, b) => a.y - b.y).forEach((f, i, arr) => { if (i && f.y - arr[i - 1].y < 14) f.y = arr[i - 1].y + 14; });
    fim.forEach((f) => svg.append('text').attr('x', W - m.r + 6).attr('y', f.y).attr('dy', '0.32em').style('fill', f.cor).text(f.txt));
    box.classList.remove('dash-skeleton');
    box.replaceChildren(svg.node());
  }
  const pctEixo = (v) => nf(1).format(v * 100) + '%';
  const mesAno = (d) => d.toLocaleDateString('pt-BR', {month: 'short', year: '2-digit', timeZone: 'UTC'}).replace('. de ', '/').replace('.', '');

  D.draw('t-curva', (box) => {
    const t = ok('tesouro'); if (!t) return;
    const serie = (tipo, cor, nome) => ({nome, cor, pts: t.filter((r) => r.tipo === tipo && (r.taxa_compra ?? r.taxa_venda) !== null).map((r) => ({x: r.anos, y: r.taxa_compra ?? r.taxa_venda})).sort((a, b) => a.x - b.x)});
    linhas(box, [serie('Tesouro IPCA+', 'var(--chart-1)', 'IPCA+'), serie('Tesouro Prefixado', 'var(--chart-2)', 'Pré')].filter((s) => s.pts.length),
      {fy: pctEixo, fx: (v) => n0.format(v) + 'a', pontos: true, direita: 90, rotulo: 'Curva do Tesouro Direto'});
    const d = t[0] && t[0].data; const nota = box.closest('.cw-card').querySelector('.cw-note');
    if (d && nota && !nota.dataset.dia) { nota.dataset.dia = '1'; nota.append(' Dia: ' + dataBR(d) + '.'); }
  });

  D.draw('t-tes-hist', (box) => {
    const h = ok('tesouro_hist'); if (!h) return;
    const nomesT = [...new Set(h.map((r) => r.titulo))];
    linhas(box, nomesT.map((n, i) => ({nome: n.replace('Tesouro ', ''), cor: i ? 'var(--chart-2)' : 'var(--chart-1)', pts: h.filter((r) => r.titulo === n).map((r) => ({x: new Date(r.data + 'T12:00:00Z'), y: r.taxa}))})),
      {fy: pctEixo, fx: mesAno, tempo: true, direita: 150, rotulo: 'Taxas do Tesouro no último ano'});
  });

  // ---------------------------------------------------------------- projeto Carteira vs BOVA11
  D.draw('t-div', (box) => {
    const d = ok('diversificacao'); if (!d || !d.length) return;
    const x = d[0];
    const queda = 1 - x.vol_carteira / x.vol_media_ponderada;
    box.classList.remove('dash-skeleton');
    box.replaceChildren('Correlação média entre os seus ativos: ', el('b', null, nf(2).format(x.correlacao_media)), '. As ações têm volatilidade média ponderada de ',
      el('b', null, pct(x.vol_media_ponderada, 1, false)), ', mas a carteira tem ', el('b', null, pct(x.vol_carteira, 1, false)), ' (', el('b', null, nf(0).format(queda * 100) + '% menor'),
      '), contra ', el('b', null, pct(x.vol_bova, 1, false)), ' do BOVA11. A diversificação eliminou ', el('b', null, nf(2).format(x.rns * 100) + ' pontos'),
      ' de variância anual: o risco não sistemático. Período: ', dataBR(x.inicio), ' a ', dataBR(x.fim), '.');
  });

  D.draw('t-bova', (box) => {
    const b = ok('carteira_bova'); if (!b) return;
    const pts = (k) => b.map((r) => ({x: new Date(r.data + 'T12:00:00Z'), y: r[k]}));
    linhas(box, [{nome: 'Carteira', cor: 'var(--chart-1)', pts: pts('carteira')}, {nome: 'BOVA11', cor: 'var(--chart-2)', pts: pts('bova')}, {nome: 'CDI', cor: 'var(--chart-3)', pts: pts('cdi')}],
      {fy: (v) => 'R$ ' + n0.format(v), fx: mesAno, tempo: true, direita: 120, rotulo: 'R$ 100 na carteira contra BOVA11 e CDI'});
  });

  D.draw('t-capm', (tb) => {
    const c = ok('capm'); if (!c) return;
    tb.replaceChildren(...c.map((r) => {
      const tr = el('tr', r.ativo === 'Minha carteira' ? 'cw-hl' : '');
      const sig = r.p_alfa !== null && r.p_alfa < 0.05;
      tr.append(el('td', 'cw-left cw-ticker', r.ativo), el('td', null, r.peso === null ? '—' : pct(r.peso, 1, false)), el('td', tone(r.retorno_aa), pct(r.retorno_aa, 1)),
        el('td', 'cw-hide', pct(r.volatilidade, 1, false)), el('td', tone(r.sharpe), nf(2).format(r.sharpe)), el('td', null, nf(2).format(r.beta)),
        el('td', r.alfa_aa === null ? null : tone(r.alfa_aa), r.alfa_aa === null ? '—' : pct(r.alfa_aa, 1) + (sig ? ' *' : '')),
        el('td', 'cw-hide', r.p_alfa === null ? '—' : nf(3).format(r.p_alfa)), el('td', 'cw-hide', nf(2).format(r.r2)), el('td', 'cw-hide', pct(r.capm, 1, false)));
      return tr;
    }));
  });

  D.draw('t-capm-nota', (box) => {
    const c = ok('capm'); if (!c || !c.length) return;
    const x = c[0];
    const sig = c.filter((r) => r.p_alfa !== null && r.p_alfa < 0.05).map((r) => r.ativo);
    box.classList.remove('dash-skeleton');
    box.textContent = `De ${dataBR(x.inicio)} a ${dataBR(x.fim)}: CDI de ${pct(x.rf_aa, 2, false)} ao ano (taxa livre de risco) e BOVA11 com ${pct(x.rm_aa, 2)} ao ano (retorno de mercado). ` +
      'Beta acima de 1 amplifica o mercado; abaixo de 1, amortece. Alfa é o retorno que o mercado não explica; com p-valor acima de 0,05 ele não é estatisticamente diferente de zero. ' +
      (sig.length ? `Alfa significativo a 5% (marcado com *): ${sig.join(', ')}. ` : 'Nenhum alfa foi significativo a 5%, como no projeto. ') +
      'CAPM é o retorno que o modelo esperaria pelo beta de cada um.';
  });


  // ---------------------------------------------------------------- comparador base 100
  const CORES = ['--chart-1', '--chart-2', '--chart-3', '--chart-4', '--chart-5', '--chart-6', '--chart-7', '--chart-8'];
  const comparados = () => { const c = D.params().cmp; return Array.isArray(c) && c.length ? c : [atual(), 'IBOV']; };
  D.draw('t-comp-pick', (box) => {
    const ts = tickers(); if (!ts.length) return;
    const sel = comparados();
    box.classList.remove('dash-skeleton');
    const mudar = (t) => { const a = comparados(); D.setParams({cmp: a.includes(t) ? a.filter((x) => x !== t) : [...a, t].slice(-8)}); };
    box.replaceChildren(...[...new Set([...seguidos(), ...sel])].map((t) => {
      const b = el('button', null, t); b.type = 'button'; b.setAttribute('aria-pressed', String(sel.includes(t)));
      b.addEventListener('click', () => { const atualSel = comparados(); D.setParams({cmp: atualSel.includes(t) ? atualSel.filter((x) => x !== t) : [...atualSel, t].slice(-8)}); });
      return b;
    }), outros('', 'Somar outra', mudar));
  });
  D.draw('t-comp', (box) => {
    const sel = comparados();
    const faixa = Number(D.params().tr) || 126;
    const dados = sel.map((t) => [t, precos(t)]);
    if (dados.some(([, c]) => c === null)) { box.replaceChildren(el('p', 't-empty', 'Carregando…')); return; }
    const validos = dados.filter(([, c]) => c && c.length);
    if (!validos.length) { box.replaceChildren(el('p', 't-empty', 'Escolha ao menos um ativo.')); return; }
    const inicio = validos.map(([, c]) => c[Math.max(0, c.length - faixa)].d).sort().pop();
    linhas(box, validos.map(([t, c], i) => {
      const fat = c.filter((x) => x.d >= inicio); const b = fat[0].c;
      return {nome: t, cor: `var(${CORES[sel.indexOf(t) % CORES.length]})`, pts: fat.map((x) => ({x: new Date(x.d + 'T12:00:00Z'), y: x.c / b * 100}))};
    }), {fy: (v) => n0.format(v), fx: mesAno, tempo: true, direita: 110, rotulo: 'Comparação em base 100'});
  });

  // ---------------------------------------------------------------- mapa do Ibovespa
  $$('.t-mapa-per [data-mper]').forEach((b) => b.addEventListener('click', () => D.setParams({mper: b.getAttribute('data-mper')})));
  D.draw('t-mapa-nota', (box) => {
    const m = ok('mapa_ibov'); if (!m || !m.length) return;
    const k = D.params().mper === 'var5' ? 'var5' : 'var';
    const sobe = m.filter((x) => x[k] > 0).length;
    const pond = m.reduce((s, x) => s + x.peso * x[k], 0) / (m.reduce((s, x) => s + x.peso, 0) || 1);
    box.textContent = `Cada bloco é uma ação do Ibovespa, do tamanho do seu peso na carteira teórica da B3, agrupada por setor. ${sobe} de ${m.length} subiram ${k === 'var' ? 'no dia' : 'em 5 pregões'}; média ponderada de ${pct(pond)}. Pregão de ${dataBR(m[0].data)}. Clique em qualquer ação para abrir. Borda laranja: carteira e acompanhadas.`;
  });
  D.draw('t-mapa', (box) => {
    const m = ok('mapa_ibov');
    box.classList.remove('dash-skeleton');
    if (!m || !m.length) { box.replaceChildren(el('p', 't-empty', 'O mapa aparece depois da próxima atualização automática.')); return; }
    const k = D.params().mper === 'var5' ? 'var5' : 'var';
    $$('.t-mapa-per [data-mper]').forEach((b) => b.setAttribute('aria-pressed', String(b.getAttribute('data-mper') === k)));
    const W = box.clientWidth || 800, H = Math.round(Math.max(340, Math.min(560, W * 0.55)));
    const setores = d3.group(m, (x) => x.setor);
    const raiz = d3.hierarchy({children: [...setores].map(([nome, filhos]) => ({nome, children: filhos}))}).sum((x) => x.peso || 0.0005).sort((a, b) => b.value - a.value);
    d3.treemap().size([W, H]).paddingOuter(2).paddingTop(16).paddingInner(1).round(true)(raiz);
    const lim = k === 'var' ? 0.03 : 0.08;
    const cor = d3.scaleLinear().domain([-lim, 0, lim]).range([css('--color-bad'), css('--color-panel'), css('--color-ok')]).clamp(true);
    const svg = d3.create('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('width', '100%').attr('role', 'img').attr('aria-label', 'Mapa de calor do Ibovespa');
    raiz.children.forEach((g) => {
      svg.append('rect').attr('x', g.x0).attr('y', g.y0).attr('width', g.x1 - g.x0).attr('height', g.y1 - g.y0).attr('fill', 'none').attr('stroke', 'var(--color-border-line)');
      if (g.x1 - g.x0 > 50) svg.append('text').attr('x', g.x0 + 4).attr('y', g.y0 + 11).style('font-size', '10px').style('text-transform', 'uppercase').text(g.data.nome.slice(0, Math.floor((g.x1 - g.x0) / 6.5)));
    });
    const meus = new Set(seguidos()), abre = new Set(tickers());
    raiz.leaves().forEach((f) => {
      const x = f.data, w = f.x1 - f.x0, h = f.y1 - f.y0;
      const gg = svg.append('g').attr('transform', `translate(${f.x0},${f.y0})`).style('cursor', abre.has(x.ticker) ? 'pointer' : 'default');
      gg.append('rect').attr('width', w).attr('height', h).attr('fill', cor(x[k])).attr('stroke', meus.has(x.ticker) ? 'var(--accent)' : 'none').attr('stroke-width', 1.5);
      gg.append('title').text(`${x.ticker} · ${x.nome}\n${x.setor}\nPeso ${nf(2).format(x.peso * 100)}%\n${brl(x.preco)} · dia ${pct(x.var)} · 5 dias ${pct(x.var5)}`);
      if (w > 34 && h > 22) {
        const fs = Math.max(9, Math.min(16, Math.sqrt(w * h) / 5));
        gg.append('text').attr('x', w / 2).attr('y', h / 2 - (h > 34 ? fs * 0.35 : 0)).attr('text-anchor', 'middle').attr('dy', '0.35em').style('font-size', fs + 'px').style('font-weight', 600).style('fill', 'var(--color-fg)').text(x.ticker);
        if (h > 34) gg.append('text').attr('x', w / 2).attr('y', h / 2 + fs * 0.75).attr('text-anchor', 'middle').attr('dy', '0.35em').style('font-size', Math.max(8, fs * 0.75) + 'px').style('fill', 'var(--color-fg)').text(pct(x[k], 1));
      }
      if (abre.has(x.ticker)) gg.on('click', () => abrirAtivo(x.ticker));
    });
    box.replaceChildren(svg.node());
  });

  // ---------------------------------------------------------------- extrato e relatórios
  D.draw('t-extrato', (tb) => {
    const e = ok('extrato_mensal'); if (!e) return;
    const meses = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
    const linhasE = e.slice().reverse().map((r) => {
      const tr = el('tr', r.parcial ? 'cw-past' : '');
      const [a, mm] = r.mes.split('-');
      const dif = r.carteira - r.cdi;
      tr.append(el('td', 'cw-left cw-ticker', meses[Number(mm) - 1] + '/' + a + (r.parcial ? ' (até ' + dataBR(r.ate).slice(0, 5) + ')' : '')),
        el('td', tone(r.carteira), pct(r.carteira)), el('td', null, pct(r.cdi)), el('td', tone(r.ibov), pct(r.ibov)),
        el('td', 'cw-hide ' + tone(dif), (dif >= 0 ? '+' : '−') + nf(2).format(Math.abs(dif * 100)) + ' p.p.'), el('td', null, brl(r.patrimonio)), el('td', 'cw-hide', r.aportes ? brl(r.aportes) : '—'));
      return tr;
    });
    const acum = (k) => e.reduce((p, r) => p * (1 + (r[k] || 0)), 1) - 1;
    const tot = el('tr', 'cw-hl');
    tot.append(el('td', 'cw-left cw-ticker', 'Desde o início'), el('td', tone(acum('carteira')), pct(acum('carteira'))), el('td', null, pct(acum('cdi'))), el('td', tone(acum('ibov')), pct(acum('ibov'))),
      el('td', 'cw-hide', ''), el('td', null, ''), el('td', 'cw-hide', brl(e.reduce((s, r) => s + (r.aportes || 0), 0))));
    tb.replaceChildren(tot, ...linhasE);
  });
  D.draw('t-relatorios', (box) => {
    const r = D.data('relatorios');
    box.classList.remove('dash-skeleton');
    if (r.status !== 'ok' || !r.data.length) { box.textContent = 'O relatório em PDF de cada mês aparece aqui quando o mês fecha.'; return; }
    box.replaceChildren('Relatórios em PDF: ', ...r.data.flatMap((x, i) => { const a = el('a', null, x.titulo.replace('Relatório de ', '')); a.href = x.arquivo; a.target = '_blank'; return i ? [' · ', a] : [a]; }));
  });

  // ---------------------------------------------------------------- Monte Carlo
  let mcCache = {key: '', res: null};
  function monteCarlo() {
    const P = window.cwP || ((n) => Number(D.params()[n]));
    const aporte = P('proj_aporte'), anos = Math.max(1, Math.min(50, Math.round(P('proj_anos')))), ret = P('proj_ret') / 100, meta = P('proj_meta');
    const capm = ok('capm'); const cart = capm && capm.find((x) => x.ativo === 'Minha carteira');
    const vol = cart && cart.volatilidade ? cart.volatilidade : 0.15;
    const pg = ok('patrimonio_geral'); const tot = ok('totais');
    const ini = pg && pg[0] && pg[0].total ? pg[0].total : tot && tot[0] ? tot[0].patrimonio : 0;
    const key = [aporte, anos, ret, meta, vol, ini].join('|');
    if (mcCache.key === key) return mcCache.res;
    let seed = 20261206;
    const rnd = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    const normal = () => Math.sqrt(-2 * Math.log(rnd() || 1e-12)) * Math.cos(2 * Math.PI * rnd());
    const N = 5000, meses = anos * 12, sm = vol / Math.sqrt(12), mu = Math.log(1 + ret) / 12 - sm * sm / 2;
    const porAno = Array.from({length: anos + 1}, () => new Float64Array(N));
    let bate = 0;
    for (let i = 0; i < N; i++) {
      let v = ini; porAno[0][i] = v;
      for (let mth = 1; mth <= meses; mth++) { v = v * Math.exp(mu + sm * normal()) + aporte; if (mth % 12 === 0) porAno[mth / 12][i] = v; }
      if (v >= meta) bate++;
    }
    const q = (arr, p) => { const s = Array.from(arr).sort((a, b) => a - b); return s[Math.floor(p * (s.length - 1))]; };
    const serie = porAno.map((arr, a) => ({ano: a, p10: q(arr, 0.1), p50: q(arr, 0.5), p90: q(arr, 0.9)}));
    const investido = ini + aporte * meses;
    const res = {serie, prob: bate / N, meta, anos, aporte, ret, vol, ini, investido};
    mcCache = {key, res};
    return res;
  }
  D.draw('t-mc-sum', (box) => {
    if (!ok('capm') && !ok('totais')) return;
    const r = monteCarlo(); const u = r.serie[r.serie.length - 1];
    box.classList.remove('dash-skeleton');
    box.replaceChildren('Com ', el('b', null, brl(r.aporte)), ' por mês por ', el('b', null, r.anos + ' anos'), ', retorno real de ', el('b', null, nf(1).format(r.ret * 100) + '% ao ano'),
      ' e volatilidade de ', el('b', null, nf(1).format(r.vol * 100) + '%'), ', a chance de chegar a ', el('b', null, brl(r.meta)), ' é de ', el('b', r.prob >= 0.5 ? 'pos' : 'neg', nf(0).format(r.prob * 100) + '%'),
      '. Cenário mediano: ', el('b', null, brl(u.p50)), ' (entre ', brl(u.p10), ' e ', brl(u.p90), ' em 80% dos casos), para ', brl(r.investido), ' investidos.');
  });
  D.draw('t-mc', (box) => {
    if (!ok('capm') && !ok('totais')) return;
    const r = monteCarlo();
    const W = box.clientWidth || 640, H = Math.round(Math.max(240, Math.min(340, W * 0.45)));
    const m = {t: 12, r: 120, b: 26, l: 70};
    const x = d3.scaleLinear().domain([0, r.anos]).range([m.l, W - m.r]);
    const y = d3.scaleLinear().domain([0, Math.max(r.meta * 1.1, d3.max(r.serie, (s) => s.p90))]).nice(5).range([H - m.b, m.t]);
    const svg = d3.create('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('width', '100%').attr('role', 'img').attr('aria-label', 'Leque de cenários do Monte Carlo');
    y.ticks(5).forEach((t) => { svg.append('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', y(t)).attr('y2', y(t)).attr('stroke', 'var(--cds-chart-grid)'); svg.append('text').attr('x', m.l - 6).attr('y', y(t)).attr('dy', '0.32em').attr('text-anchor', 'end').text(big(t)); });
    x.ticks(Math.min(r.anos, 10)).forEach((t) => svg.append('text').attr('x', x(t)).attr('y', H - 6).attr('text-anchor', 'middle').text(t + 'a'));
    svg.append('path').attr('d', d3.area().x((s) => x(s.ano)).y0((s) => y(s.p10)).y1((s) => y(s.p90))(r.serie)).attr('fill', 'var(--chart-1)').attr('opacity', 0.18);
    svg.append('path').attr('d', d3.line().x((s) => x(s.ano)).y((s) => y(s.p50))(r.serie)).attr('fill', 'none').attr('stroke', 'var(--chart-1)').attr('stroke-width', 2);
    const inv = r.serie.map((s) => ({ano: s.ano, v: r.ini + r.aporte * 12 * s.ano}));
    svg.append('path').attr('d', d3.line().x((s) => x(s.ano)).y((s) => y(s.v))(inv)).attr('fill', 'none').attr('stroke', 'var(--cds-chart-reference)').attr('stroke-dasharray', '4 3');
    svg.append('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', y(r.meta)).attr('y2', y(r.meta)).attr('stroke', 'var(--color-warn)').attr('stroke-dasharray', '2 3');
    const u = r.serie[r.serie.length - 1];
    const labs = [[y(u.p90), 'Otimista ' + big(u.p90), 'var(--chart-1)'], [y(u.p50), 'Mediano ' + big(u.p50), 'var(--chart-1)'], [y(u.p10), 'Pessimista ' + big(u.p10), 'var(--chart-1)'], [y(r.meta), 'Meta ' + big(r.meta), 'var(--color-warn)'], [y(inv[inv.length - 1].v), 'Investido ' + big(inv[inv.length - 1].v), 'var(--cds-chart-reference)']]
      .sort((a, b) => a[0] - b[0]);
    labs.forEach((l, i) => { if (i && l[0] - labs[i - 1][0] < 13) l[0] = labs[i - 1][0] + 13; svg.append('text').attr('x', W - m.r + 6).attr('y', l[0]).attr('dy', '0.32em').style('fill', l[2]).text(l[1]); });
    box.classList.remove('dash-skeleton');
    box.replaceChildren(svg.node());
  });

  // ---------------------------------------------------------------- a cada renderização
  document.addEventListener('hub:render', () => {
    desenharFita(); mostrarTese();
    if (!lista.children.length || lista.children.length < tickers().length) preencherLista();
  });

  // endereço inicial: #ativo/VALE3/FA, #mercado/NEWS (os nomes antigos continuam valendo)
  irPeloLink();
  window.addEventListener('hashchange', irPeloLink);

  window.hub = {$, $$, el, css, nf, n0, n1, n2, pct, brl, big, tone, dataBR, ok, precos, atual, nomes, linhas, kv, abrir, abrirAtivo, seguidos, tickers, mesAno, pctEixo, outros, mm, subAtual, FUNCOES, px, estat, rodarComando,
    indice: () => indice, visivel: (e) => e.offsetParent !== null};

  // app no celular (cache para abrir rápido e sem internet)
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
