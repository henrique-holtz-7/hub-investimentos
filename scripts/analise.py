"""Análises de risco do Hub, com a metodologia do projeto "Carteira vs BOVA11"
(Python em Investimentos; Raphael Franco, Vinicius Verilo e Henrique Holtz).

Roda no GitHub Actions depois de coletar.py, sem acessar a internet: usa os
candles de data/precos/ e os retornos mensais de data/retornos_mensais.json.

- data/capm.json            para cada ativo e para a carteira: retorno e volatilidade anuais,
                            Sharpe contra o CDI, e a regressão dos retornos diários em excesso
                            ao CDI contra o BOVA11 (alfa, p-valor do alfa, beta, R²) e o retorno
                            esperado pelo CAPM
- data/diversificacao.json  volatilidade média ponderada das ações contra a da carteira e o
                            risco não sistemático eliminado pela diversificação
- data/carteira_bova.json   R$ 100 aplicados há dois anos com os pesos de hoje (comprar e manter),
                            contra BOVA11 e CDI, dia a dia
- data/otimizacao.json      Markowitz sobre os retornos mensais, com cada ativo entre 5% e 35%
                            como no projeto (mínima variância, máximo Sharpe, mesmo risco com
                            mais retorno, e a fronteira eficiente)

Diferenças do projeto: 252 pregões por ano em vez de 246; CDI diário real do Banco Central
(gravado por coletar.py em data/cdi_diario.json) em vez da média de três anos; e otimização
exata (scipy) em vez de 1.000 carteiras sorteadas.
"""

from __future__ import annotations

import datetime as dt
import json
import math
import sys
from pathlib import Path
from zoneinfo import ZoneInfo

import numpy as np
import pandas as pd
import statsmodels.api as sm
from scipy.optimize import minimize

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
TZ = ZoneInfo("America/Sao_Paulo")
DRY = "--dry-run" in sys.argv
DU = 252
PESO_MIN, PESO_MAX = 0.05, 0.35
agora = dt.datetime.now(TZ)
tocados: set[str] = set()
log: list[str] = []

META = {
    "capm": ("Risco, Sharpe e CAPM (diário)",
             "Regressão dos retornos diários de cada ativo e da carteira contra o BOVA11, em excesso ao CDI, nos últimos dois anos; método do projeto Carteira vs BOVA11."),
    "diversificacao": ("Efeito da diversificação",
                       "Volatilidade média ponderada das ações contra a volatilidade da carteira, e o risco não sistemático eliminado."),
    "carteira_bova": ("Carteira contra BOVA11 (diário)",
                      "R$ 100 aplicados há dois anos com os pesos de hoje, mantidos até hoje, contra BOVA11 e CDI."),
}


def ler(nome: str):
    return json.loads((DATA / f"{nome}.json").read_text(encoding="utf-8"))


def gravar(nome: str, dados) -> None:
    novo = json.dumps(dados, ensure_ascii=False, indent=1) + "\n"
    arq = DATA / f"{nome}.json"
    if arq.exists() and arq.read_text(encoding="utf-8") == novo:
        return
    tocados.add(nome)
    if not DRY:
        arq.write_text(novo, encoding="utf-8")


def r(v, casas=6):
    return None if v is None or (isinstance(v, float) and not math.isfinite(v)) else round(float(v), casas)


# ---------------------------------------------------------------- dados
posicoes = ler("posicoes")
ativos = [p["ativo"] for p in posicoes]
valor = {p["ativo"]: float(p["quantidade"]) * float(p["preco_atual"]) for p in posicoes}
total = sum(valor.values())
pesos_hoje = np.array([valor[a] / total for a in ativos])


def candles(t: str) -> pd.Series:
    linhas = ler(f"precos/{t}")
    s = pd.Series({pd.Timestamp(x["d"]): x["c"] for x in linhas}, dtype=float)
    return s[~s.index.duplicated()].sort_index()


def cdi_diario(indice: pd.DatetimeIndex) -> pd.Series:
    """Taxa diária do CDI (fração) em cada pregão; usa o último valor conhecido."""
    try:
        cdi = pd.Series({pd.Timestamp(x["data"]): x["taxa"] for x in ler("cdi_diario")}, dtype=float).sort_index()
        return cdi.reindex(indice, method="ffill").bfill().fillna(0.0)
    except Exception as e:
        log.append(f"CDI diário indisponível, usando 13,65% a.a.: {e}")
        return pd.Series((1.1365) ** (1 / DU) - 1, index=indice)


# ---------------------------------------------------------------- CAPM e Sharpe diários
def analisar_diario() -> None:
    precos = pd.DataFrame({t: candles(t) for t in ativos + ["BOVA11"]}).dropna()
    precos = precos[precos.index >= precos.index.max() - pd.Timedelta(days=730)]
    ret = precos.pct_change().dropna()
    rf = cdi_diario(ret.index)

    # carteira: comprar e manter com os pesos de hoje desde o início (função alocacao_ativos do projeto)
    norm = precos[ativos] / precos[ativos].iloc[0]
    valor_cart = (norm * pesos_hoje).sum(axis=1)
    ret["CARTEIRA"] = valor_cart.pct_change().dropna()
    exc = ret.sub(rf, axis=0)

    linhas = []
    rf_aa = float((1 + rf).prod() ** (DU / len(rf)) - 1)
    rm = float(ret["BOVA11"].mean() * DU)
    for a in ativos + ["CARTEIRA", "BOVA11"]:
        s = ret[a]
        media, vol = float(s.mean() * DU), float(s.std() * math.sqrt(DU))
        sharpe = float((exc[a].mean() / s.std()) * math.sqrt(DU))
        if a == "BOVA11":
            alfa = p_alfa = None
            beta, r2 = 1.0, 1.0
        else:
            m = sm.OLS(exc[a], sm.add_constant(exc["BOVA11"])).fit()
            alfa, p_alfa = float(m.params["const"] * DU), float(m.pvalues["const"])
            beta, r2 = float(m.params["BOVA11"]), float(m.rsquared)
        linhas.append({
            "ativo": "Minha carteira" if a == "CARTEIRA" else a,
            "peso": r(valor[a] / total, 4) if a in valor else (1.0 if a == "CARTEIRA" else None),
            "retorno_aa": r(media), "volatilidade": r(vol), "sharpe": r(sharpe, 3),
            "beta": r(beta, 3), "alfa_aa": r(alfa), "p_alfa": r(p_alfa, 3), "r2": r(r2, 3),
            "capm": r(rf_aa + beta * (rm - rf_aa)),
            "acumulado": r(float(precos[a].iloc[-1] / precos[a].iloc[0] - 1)) if a in precos else r(float(valor_cart.iloc[-1] - 1)),
            "inicio": precos.index[0].date().isoformat(), "fim": precos.index[-1].date().isoformat(),
            "rf_aa": r(rf_aa), "rm_aa": r(rm),
        })
    gravar("capm", linhas)

    # diversificação (item b do projeto)
    cov = ret[ativos].cov() * DU
    var_cart = float(pesos_hoje @ cov.values @ pesos_hoje)
    vols = np.sqrt(np.diag(cov.values))
    corr = ret[ativos].corr().values
    n = len(ativos)
    gravar("diversificacao", [{
        "vol_media_ponderada": r(float(vols @ pesos_hoje)),
        "vol_carteira": r(math.sqrt(var_cart)),
        "vol_bova": r(float(ret["BOVA11"].std() * math.sqrt(DU))),
        "variancia_ponderada": r(float((np.diag(cov.values) * pesos_hoje).sum())),
        "variancia_carteira": r(var_cart),
        "rns": r(float((np.diag(cov.values) * pesos_hoje).sum() - var_cart)),
        "correlacao_media": r(float((corr.sum() - n) / (n * n - n)), 3),
        "inicio": precos.index[0].date().isoformat(), "fim": precos.index[-1].date().isoformat(),
    }])

    # R$ 100 em cada (semanal para o arquivo ficar leve, com o último dia sempre incluído)
    cdi_idx = (1 + rf).cumprod()
    base = pd.DataFrame({"carteira": valor_cart * 100,
                         "bova": precos["BOVA11"] / precos["BOVA11"].iloc[0] * 100,
                         "cdi": pd.concat([pd.Series([1.0], index=[precos.index[0]]), cdi_idx]) * 100})
    base = base.dropna()
    sel = base[(base.index.dayofweek == 4) | (base.index == base.index[-1]) | (base.index == base.index[0])]
    gravar("carteira_bova", [{"data": i.date().isoformat(), "carteira": r(x.carteira, 2), "bova": r(x.bova, 2), "cdi": r(x.cdi, 2)}
                             for i, x in sel.iterrows()])


# ---------------------------------------------------------------- Markowitz mensal
def otimizar() -> None:
    rm = pd.DataFrame(ler("retornos_mensais")).set_index("mes")
    rm["SPXI11"] = (1 + rm["SP500_TR_USD"]) * (1 + rm["DOLAR"]) - 1
    X = rm[ativos].astype(float)
    mu = X.mean().values * 12
    cov = X.cov().values * 12
    n_meses = len(rm)
    rf = float((1 + rm["CDI"].astype(float)).prod() ** (12 / n_meses) - 1)
    n = len(ativos)
    lim = [(PESO_MIN, PESO_MAX)] * n
    soma = {"type": "eq", "fun": lambda w: w.sum() - 1}
    w0 = np.full(n, 1 / n)

    vol = lambda w: math.sqrt(max(w @ cov @ w, 0))
    ret_ = lambda w: float(w @ mu)

    def resolve(obj, extra=()):
        res = minimize(obj, w0, method="SLSQP", bounds=lim, constraints=[soma, *extra], options={"maxiter": 500, "ftol": 1e-10})
        if not res.success:
            raise RuntimeError(res.message)
        return np.clip(res.x, 0, 1)

    w_min = resolve(vol)
    w_sharpe = resolve(lambda w: -(ret_(w) - rf) / vol(w))
    risco_hoje = vol(pesos_hoje)
    try:
        w_mesmo = resolve(lambda w: -ret_(w), [{"type": "ineq", "fun": lambda w: risco_hoje - vol(w)}])
    except Exception:
        w_mesmo = w_min  # se o risco de hoje está abaixo do mínimo possível com os limites
    r_min = ret_(w_min)
    r_max = ret_(resolve(lambda w: -ret_(w)))

    linhas = []
    for i, alvo in enumerate(np.linspace(r_min, r_max, 25), start=1):
        try:
            w = resolve(vol, [{"type": "eq", "fun": lambda w, a=alvo: ret_(w) - a}])
            linhas.append({"carteira": f"Fronteira {i:02d}", "tipo": "fronteira", "retorno": r(ret_(w)), "volatilidade": r(vol(w))})
        except Exception:
            continue
    for nome, w in (("Mínima variância", w_min), ("Máximo Sharpe", w_sharpe), ("Mesmo risco, mais retorno", w_mesmo)):
        linhas.append({"carteira": nome, "tipo": "otima", "retorno": r(ret_(w)), "volatilidade": r(vol(w)),
                       **{a: r(float(w[j]), 4) for j, a in enumerate(ativos)}})
    gravar("otimizacao", linhas)


for nome, fn in (("CAPM e diversificação", analisar_diario), ("Markowitz", otimizar)):
    try:
        fn()
    except Exception as e:
        log.append(f"ERRO em {nome}: {type(e).__name__}: {e}")

if tocados and not DRY:
    meta = ler("_datasets")
    carimbo = agora.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    for nome in tocados:
        if nome not in meta and nome in META:
            meta[nome] = {"title": META[nome][0], "description": META[nome][1], "file": f"{nome}.json"}
        if nome in meta:
            meta[nome]["updated"] = {"at": carimbo, "by": "GitHub Actions (análise do projeto Carteira vs BOVA11)"}
    if "otimizacao" in tocados:
        meta["otimizacao"]["description"] = ("Fronteira eficiente e carteiras de mínima variância, máximo Sharpe (CDI como taxa livre de risco) "
                                             "e mais retorno com o risco de hoje, com cada ativo entre 5% e 35% (limites do projeto Carteira vs BOVA11), "
                                             "recalculadas em Python (scipy) sobre os retornos mensais.")
    (DATA / "_datasets.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")

print("Bases atualizadas:", ", ".join(sorted(tocados)) or "nenhuma")
for linha in log:
    print("-", linha)
