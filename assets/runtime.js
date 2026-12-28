/* Runtime do Hub de investimentos.
 * Carrega os JSON de data/, roda os cálculos (dash.calc), desenha os elementos
 * marcados com data-draw (dash.draw) e guarda os parâmetros no navegador.
 */
(() => {
  // Máquina do tempo: com uma data escolhida, lê os dados do commit daquele dia.
  let viagem = null;
  try { viagem = JSON.parse(sessionStorage.getItem('hub-em') || 'null'); } catch (e) { /* sem armazenamento */ }
  const DATA_DIR = viagem ? 'https://raw.githubusercontent.com/henrique-holtz-7/hub-investimentos/' + viagem.sha + '/data/' : 'data/';
  const PAINEL = new URLSearchParams(location.search).has('painel'); // janela dentro de outra: não grava preferências
  if (PAINEL) document.documentElement.classList.add('painel');
  const datasets = {};   // id -> {status, data, meta}
  const calcs = {};      // id -> {inputs, fn, title, description}
  const draws = {};      // name -> [fn]
  const onData = [];
  let meta = {};
  let defaults = {};
  let cache = {};        // resultado dos cálculos na rodada atual
  let loaded = false;

  const LS_KEY = 'hub-investimentos:params';
  const readLS = () => { try { return JSON.parse(localStorage.getItem(LS_KEY) || '{}') || {}; } catch (e) { return {}; } };
  const writeLS = (p) => { if (PAINEL) return; try { localStorage.setItem(LS_KEY, JSON.stringify(p)); } catch (e) { /* sem armazenamento */ } };
  let userParams = readLS();

  const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const palette = () => ['--chart-1', '--chart-2', '--chart-3', '--chart-4', '--chart-5', '--chart-6', '--chart-7', '--chart-8'].map(cssVar);

  function parseCSV(text) {
    const rows = [];
    let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) {
        if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (ch === '"') q = false;
        else cell += ch;
      } else if (ch === '"') q = true;
      else if (ch === ',') { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); rows.push(row); row = []; cell = '';
      } else cell += ch;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    const clean = rows.filter((r) => r.some((c) => c !== ''));
    if (!clean.length) return [];
    const head = clean[0];
    return clean.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
  }

  function data(id) {
    if (datasets[id]) return datasets[id];
    if (calcs[id]) {
      if (cache[id]) return cache[id];
      cache[id] = {status: 'loading', data: []}; // proteção contra ciclos
      const ins = calcs[id].inputs.map(data);
      let out;
      if (ins.every((d) => d.status === 'ok')) {
        try {
          const rows = calcs[id].fn(...ins.map((d) => d.data));
          out = {status: 'ok', data: Array.isArray(rows) ? rows : []};
        } catch (e) {
          console.error('[hub] cálculo "' + id + '" falhou', e);
          out = {status: 'error', data: [], error: String(e)};
        }
      } else if (ins.some((d) => d.status === 'loading')) out = {status: 'loading', data: []};
      else out = {status: 'error', data: []};
      cache[id] = out;
      return out;
    }
    return {status: loaded ? 'missing' : 'loading', data: []};
  }

  function runDraw(el) {
    const fns = draws[el.getAttribute('data-draw')] || [];
    fns.forEach((fn) => {
      try { fn(el); } catch (e) { console.error('[hub] desenho "' + el.getAttribute('data-draw') + '" falhou', e); }
    });
  }

  let pending = false;
  function render() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      cache = {};
      document.querySelectorAll('[data-draw]').forEach(runDraw);
      onData.forEach((cb) => { try { cb(); } catch (e) { console.error('[hub] onData falhou', e); } });
      document.dispatchEvent(new CustomEvent('hub:render'));
    });
  }

  // Redesenha um gráfico quando ele muda de tamanho (por exemplo, ao abrir uma aba).
  const sizes = new WeakMap();
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver((entries) => {
    if (!loaded) return;
    entries.forEach((en) => {
      const w = Math.round(en.contentRect.width);
      if (w > 0 && sizes.get(en.target) !== w) {
        const first = !sizes.has(en.target);
        sizes.set(en.target, w);
        if (!first || en.target.offsetParent !== null) runDraw(en.target);
      }
    });
  }) : null;

  const params = () => ({...defaults, ...userParams});

  window.dash = {
    base: DATA_DIR, viagem, painel: PAINEL,
    get colors() { return palette(); },
    data,
    calc(id, spec) { calcs[id] = {inputs: spec.inputs || [], fn: spec.fn, title: spec.title, description: spec.description}; if (loaded) render(); },
    draw(name, fn) { (draws[name] = draws[name] || []).push(fn); if (loaded) render(); },
    onData(cb) { onData.push(cb); if (loaded) render(); },
    params,
    setParams(p) {
      Object.entries(p).forEach(([k, v]) => { if (v === null || v === undefined) delete userParams[k]; else userParams[k] = v; });
      writeLS(userParams);
      render();
    },
    refresh() { render(); },
    setLink(name) { try { history.replaceState(null, '', '#' + name); } catch (e) { location.hash = name; } },
    meta: (id) => meta[id] || null,
    datasets: () => meta,
  };

  async function load() {
    const bust = '?v=' + Date.now();
    try {
      meta = await (await fetch(DATA_DIR + '_datasets.json' + bust)).json();
    } catch (e) { console.error('[hub] _datasets.json não carregou', e); meta = {}; }
    try {
      defaults = await (await fetch(DATA_DIR + '_params.json' + bust)).json();
    } catch (e) { defaults = {}; }
    Object.keys(meta).forEach((id) => { datasets[id] = {status: 'loading', data: [], meta: meta[id]}; });
    loaded = true;
    render();
    await Promise.all(Object.entries(meta).map(async ([id, m]) => {
      try {
        const res = await fetch(DATA_DIR + m.file + bust);
        if (!res.ok) throw new Error(res.status + ' ' + res.statusText);
        const text = await res.text();
        const rows = m.file.endsWith('.csv') ? parseCSV(text) : JSON.parse(text);
        datasets[id] = {status: 'ok', data: Array.isArray(rows) ? rows : [], meta: m};
      } catch (e) {
        console.error('[hub] dados "' + id + '" não carregaram', e);
        datasets[id] = {status: 'error', data: [], meta: m};
      }
    }));
    render();
    if (ro) document.querySelectorAll('[data-draw]').forEach((el) => ro.observe(el));
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', load);
  else load();
})();
