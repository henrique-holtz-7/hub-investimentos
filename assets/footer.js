// Rodapé: quando cada base de dados foi atualizada.
(() => {
  const fmt = new Intl.DateTimeFormat('pt-BR', {day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo'});
  const box = document.getElementById('hub-fresh');
  const btn = document.getElementById('hub-fresh-btn');
  const upd = document.getElementById('hub-upd');
  btn.addEventListener('click', () => {
    box.hidden = !box.hidden;
    btn.setAttribute('aria-expanded', String(!box.hidden));
  });
  const paint = () => {
    const meta = window.dash.datasets();
    const ids = Object.keys(meta);
    if (!ids.length) return;
    const pos = meta.posicoes && meta.posicoes.updated;
    upd.textContent = pos && pos.at ? 'Cotações atualizadas em ' + fmt.format(new Date(pos.at)) + (pos.by ? ' · ' + pos.by : '') : 'Dados carregados';
    const now = Date.now();
    box.replaceChildren(...ids.sort((a, b) => (meta[a].title || a).localeCompare(meta[b].title || b, 'pt-BR')).map((id) => {
      const m = meta[id];
      const s = document.createElement('span');
      const at = m.updated && m.updated.at ? new Date(m.updated.at) : null;
      s.textContent = (m.title || id) + ': ' + (at ? fmt.format(at) : '—');
      if (at && m.staleAfterHours && now - at.getTime() > m.staleAfterHours * 3600e3) s.className = 'old';
      return s;
    }));
  };
  document.addEventListener('hub:render', paint);
})();
