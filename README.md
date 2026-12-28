# Hub de investimentos

Meu terminal pessoal de investimentos: posições, página de cada ativo com candles, mercado
(notícias, Focus, curva do Tesouro), inflexões e valuation, estudos, Markowitz e risco
(com a análise do projeto *Carteira vs BOVA11*), planejamento, ferramentas, visão dos bancos,
radar e glossário. Instala no celular como app.

## Páginas e comandos

Cinco páginas: **Início, Carteira, Ativo, Mercado e Planejar**. Cada função tem um botão e um comando.
Aperte `/` e digite o ativo, a função ou os dois:

| Página | Comandos |
|---|---|
| Carteira | `PORT` posições · `PERF` desempenho · `DVD` proventos · `RISCO` · `CORR` correlação · `DIARIO` · `IR` |
| Ativo (`VALE3 FA`) | `GP` gráfico · `DES` tese · `FA` balanços · `DCF` valuation · `RV` pares · `ANR` bancos · `DVD` proventos · `CN` notícias |
| Mercado | `WEI` painel · `MAPA` · `NEWS` · `FATOS` CVM · `EQS` filtro · `CURVA` juros · `ECO` agenda · `BANCOS` · `CICLO` momento |
| Planejar | `PLAN` alvo e aporte · `RF` renda fixa · `META` · `CHOQUE` cenários · `BT` backtest · `TREINO` |
| Extras | `MOVE`, `ERN`, `ATRIB`, `CONTAGIO`, `JANELAS` (quatro telas), `VALE3 NOTE` (PDF), `EM 15/12` (hub em outra data), `HOJE`, `GLOSS`, `HELP` |

Teclas: `1` a `5` trocam de página, `←` `→` trocam o ativo, `Esc` fecha. Os links antigos continuam funcionando.

Site: publicado pelo GitHub Pages (veja o link em *Settings → Pages*).

## Como funciona

| Pasta | O que tem |
|---|---|
| `index.html` | A página inteira (abas, cálculos e gráficos) |
| `assets/` | `runtime.js` (carrega os dados e desenha), `terminal.js` (páginas, comandos, fita, gráfico, Tesouro, projeto), `pro.js` e `pro.css` (balanços, valuation, pares, filtro, cenários, backtest, treino, janelas), `parte2.js`, `theme.css`, `d3.min.js` |
| `data/` | Uma base por arquivo JSON (ou CSV). `_datasets.json` guarda título, descrição e data de atualização de cada uma; `_params.json`, os valores iniciais dos simuladores |
| `scripts/` | `atualizar.py`, `coletar.py`, `universo.py`, `analise.py` e `cvm.py` (veja abaixo) |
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
3. `scripts/universo.py`: todas as ações do Ibovespa (candles, múltiplos, sensibilidade a dólar, S&P 500, petróleo e
   minério), mercados do mundo, previsto e realizado do Focus, e a agenda com Copom, Fed, IBGE e seus balanços.
4. `scripts/analise.py`: a metodologia do projeto *Carteira vs BOVA11* (Raphael Franco, Vinicius Verilo e
   Henrique Holtz) aplicada à carteira de hoje: Sharpe contra o CDI, regressão contra o BOVA11 (alfa, p-valor,
   beta, R²), CAPM, efeito da diversificação, carteira contra BOVA11 dia a dia, e Markowitz com cada ativo
   entre 5% e 35%.

À noite, `cvm.yml` roda `scripts/cvm.py`: fatos relevantes nos dias úteis e balanços (ITR e DFP) às terças e sábados, direto da CVM.

Não mexe em operações, renda fixa, visão dos bancos, estudos nem FIIs. Essas bases mudam quando eu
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
