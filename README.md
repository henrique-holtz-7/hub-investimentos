# Hub de investimentos

Painel de acompanhamento e estudos da minha carteira: posições, resultado desde a compra,
mercado, inflexões e valuation, estudos por ativo, Markowitz e risco, planejamento,
ferramentas, visão dos bancos, radar de oportunidades e glossário.

Site: publicado pelo GitHub Pages (veja o link em *Settings → Pages*).

## Como funciona

| Pasta | O que tem |
|---|---|
| `index.html` | A página inteira (abas, cálculos e gráficos) |
| `assets/` | `runtime.js` (carrega os dados e desenha), `parte2.js` (estratégias e patrimônio geral), `theme.css`, `d3.min.js` |
| `data/` | Uma base por arquivo JSON (ou CSV). `_datasets.json` guarda título, descrição e data de atualização de cada uma; `_params.json`, os valores iniciais dos simuladores |
| `scripts/atualizar.py` | Atualização automática das cotações |
| `.github/workflows/` | `atualizar.yml` (dias úteis às 18h40 de Brasília) e `pages.yml` (publica o site) |

Os parâmetros que você muda na página (aporte, metas, filtros) ficam salvos só no seu navegador.

## Atualização automática

De segunda a sexta, às 18h40 de Brasília, o GitHub Actions roda `scripts/atualizar.py`:

- **Yahoo Finance**: fechamento de VALE3, ITUB4, BBAS3, GGBR4, SPXI11 e das ações do radar;
  Ibovespa, S&P 500, dólar, VIX, Treasury de 10 anos, Brent, ouro e cobre.
- **Banco Central (SGS)**: CDI diário desde a compra, CDI do mês e meta da Selic.
- No começo de cada mês, acrescenta o mês fechado em `retornos_mensais`, `ibov_historico` e `retornos_radar`.

Não mexe em operações, renda fixa, notícias, agenda, visão dos bancos, estudos, FIIs nem nas otimizações
de Markowitz. Essas bases mudam quando eu edito os arquivos (ou peço ao Claude).

Para rodar na hora: aba **Actions → Atualizar cotações → Run workflow**.

## Rodar no computador

```bash
python3 -m http.server 8000
# abra http://localhost:8000
```

Atualizar os dados localmente:

```bash
pip install -r requirements.txt
python scripts/atualizar.py            # grava em data/
python scripts/atualizar.py --dry-run  # só mostra o que mudaria
```

## Registrar uma operação

Edite `data/operacoes.json` (diário de decisões) e, se for compra ou venda, `data/posicoes.json`
(quantidade e preço médio). Renda fixa vai em `data/renda_fixa.csv`.

> Aviso: o site do GitHub Pages é público para quem tiver o link. Não é recomendação de investimento.
