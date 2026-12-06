# Hub de investimentos

Meu terminal pessoal de investimentos: posições, página de cada ativo com candles, mercado
(notícias, Focus, curva do Tesouro), inflexões e valuation, estudos, Markowitz e risco
(com a análise do projeto *Carteira vs BOVA11*), planejamento, ferramentas, visão dos bancos,
radar e glossário. Instala no celular como app.

## Comandos

Aperte `/` e digite um ticker (`VALE3`, `PETR4`, `IBOV`, `BOVA11`, `SPX`, `USDBRL`) para abrir o
ativo, ou um comando: `CARTEIRA`, `NEWS`, `CURVA`, `FOCUS`, `CAPM`, `RISCO`, `PLAN`, `TOOLS`,
`BANCOS`, `RADAR`, `GLOSS`, `HELP`. As teclas `1`–`0` trocam de aba e `←` `→` trocam o ativo.

Site: publicado pelo GitHub Pages (veja o link em *Settings → Pages*).

## Como funciona

| Pasta | O que tem |
|---|---|
| `index.html` | A página inteira (abas, cálculos e gráficos) |
| `assets/` | `runtime.js` (carrega os dados e desenha), `terminal.js` (barra de comando, fita, aba Ativo, Tesouro, projeto), `parte2.js`, `theme.css`, `d3.min.js` |
| `data/` | Uma base por arquivo JSON (ou CSV). `_datasets.json` guarda título, descrição e data de atualização de cada uma; `_params.json`, os valores iniciais dos simuladores |
| `scripts/` | `atualizar.py`, `coletar.py` e `analise.py` (veja abaixo) |
| `.github/workflows/` | `atualizar.yml` (dias úteis, 3 vezes por dia) e `pages.yml` (publica o site) |

Os parâmetros que você muda na página (aporte, metas, filtros) ficam salvos só no seu navegador.

## Atualização automática

De segunda a sexta, às 7h40, 12h40 (parcial do pregão) e 18h40 de Brasília, o GitHub Actions roda:

1. `scripts/atualizar.py`: cotações do **Yahoo Finance** (carteira, radar, Ibovespa, S&P 500, dólar, VIX,
   Treasury, Brent, ouro, cobre) e do **Banco Central** (CDI desde a compra, Selic); histórico do patrimônio;
   no começo do mês, o mês fechado nas bases de retornos mensais.
2. `scripts/coletar.py`: dois anos de candles diários (`data/precos/`), corrigindo desdobramentos que o Yahoo
   não ajusta; notícias por RSS (Google Notícias e InfoMoney, só fontes de mercado, separadas por tema e ativo);
   **Boletim Focus** (API Olinda do BC); taxas do **Tesouro Direto** (Tesouro Transparente); resumo do dia
   montado com os números.
3. `scripts/analise.py`: a metodologia do projeto *Carteira vs BOVA11* (Raphael Franco, Vinicius Verilo e
   Henrique Holtz) aplicada à carteira de hoje: Sharpe contra o CDI, regressão contra o BOVA11 (alfa, p-valor,
   beta, R²), CAPM, efeito da diversificação, carteira contra BOVA11 dia a dia, e Markowitz com cada ativo
   entre 5% e 35%.

Não mexe em operações, renda fixa, agenda, visão dos bancos, estudos nem FIIs. Essas bases mudam quando eu
edito os arquivos (ou peço ao Claude).

Para rodar na hora: aba **Actions → Atualizar dados → Run workflow**.

## Registrar pelo celular

Na aba Carteira, o cartão **Registrar** abre formulários do GitHub: compra ou venda (atualiza quantidade,
preço médio e diário), renda fixa, acompanhar um ativo e nota no diário. O workflow `registrar.yml` aplica a
mudança, responde na própria issue e roda a atualização. Só o dono do repositório consegue usar.

## Alertas, relatório mensal e site privado

Veja [docs/CONFIGURAR.md](docs/CONFIGURAR.md): alertas no Telegram (`scripts/alertas.py`), PDF do mês por
e-mail (`scripts/relatorio.py`) e como deixar o site com senha no Cloudflare.

## Rodar no computador

```bash
python3 -m http.server 8000
# abra http://localhost:8000
```

Atualizar os dados localmente:

```bash
pip install -r requirements.txt
python scripts/atualizar.py && python scripts/coletar.py && python scripts/analise.py && python scripts/relatorio.py
python scripts/atualizar.py --dry-run  # só mostra o que mudaria
```

## Registrar uma operação

Edite `data/operacoes.json` (diário de decisões) e, se for compra ou venda, `data/posicoes.json`
(quantidade e preço médio). Renda fixa vai em `data/renda_fixa.csv`.

> Aviso: o site do GitHub Pages é público para quem tiver o link. Não é recomendação de investimento.
