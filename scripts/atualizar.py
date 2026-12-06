"""Atualização diária do Hub de investimentos (roda no GitHub Actions).

Fontes gratuitas:
- Yahoo Finance (biblioteca yfinance): fechamento das ações, ETF, índices,
  dólar, VIX, Treasury e commodities.
- Banco Central (API SGS): CDI diário, CDI mensal e Selic.

O que atualiza em data/:
- posicoes.json            preço atual de cada ativo
- historico_patrimonio.json um ponto por dia de pregão
- indices.json             Ibovespa, S&P 500 e CDI desde a compra
- indicadores.json         Ibovespa, dólar, Selic, S&P 500, Treasury, VIX, commodities
- fundamentos.json         linha "Cotação" de cada ativo
- radar.json               preço de referência das ações do radar
- retornos_mensais.json, ibov_historico.json, retornos_radar.json
                           acrescenta os meses fechados que faltarem
- _datasets.json           data e autor da atualização de cada base

Não mexe em operações, renda fixa, notícias, textos ou análises.
Uso: python scripts/atualizar.py [--dry-run]
"""

from __future__ import annotations

import datetime as dt
import json
import math
import sys
import urllib.request
from pathlib import Path
from zoneinfo import ZoneInfo

import pandas as pd
import yfinance as yf

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
TZ = ZoneInfo("America/Sao_Paulo")
AUTOR = "GitHub Actions (Yahoo Finance e Banco Central)"
DRY = "--dry-run" in sys.argv

agora = dt.datetime.now(TZ)
tocados: set[str] = set()
log: list[str] = []


# ---------------------------------------------------------------- utilidades
def ler(nome: str):
    return json.loads((DATA / f"{nome}.json").read_text(encoding="utf-8"))


def gravar(nome: str, dados) -> None:
    novo = json.dumps(dados, ensure_ascii=False, indent=1) + "\n"
    arq = DATA / f"{nome}.json"
    if arq.read_text(encoding="utf-8") == novo:
        return
    tocados.add(nome)
    if not DRY:
        arq.write_text(novo, encoding="utf-8")


def r2(v: float) -> float:
    return round(float(v) + 0.0, 2)


def br_data(d: dt.date) -> str:
    return d.strftime("%d/%m")


def num_br(v: float, casas: int = 2) -> str:
    return f"{v:,.{casas}f}".replace(",", "X").replace(".", ",").replace("X", ".")


def pct_br(v: float) -> str:
    return f"{v * 100:+.2f}%".replace(".", ",")


def historico(simbolos: list[str], periodo: str = "10d", ajustado: bool = False) -> dict[str, pd.Series]:
    """Fechamentos diários por símbolo (índice = data local do pregão)."""
    out: dict[str, pd.Series] = {}
    if not simbolos:
        return out
    df = yf.download(simbolos, period=periodo, interval="1d", auto_adjust=ajustado,
                     progress=False, group_by="ticker", threads=True)
    for s in simbolos:
        try:
            col = df[s]["Close"] if isinstance(df.columns, pd.MultiIndex) else df["Close"]
            serie = col.dropna()
            serie.index = pd.to_datetime(serie.index).date
            if len(serie):
                out[s] = serie
        except Exception as e:  # símbolo sem dados
            log.append(f"sem dados para {s}: {e}")
    return out


def ultimo(serie: pd.Series) -> tuple[dt.date, float, float | None]:
    d = serie.index[-1]
    v = float(serie.iloc[-1])
    var = float(serie.iloc[-1] / serie.iloc[-2] - 1) if len(serie) > 1 else None
    return d, v, var


def sgs(serie: int, inicio: dt.date, fim: dt.date | None = None) -> list[tuple[dt.date, float]]:
    fim = fim or agora.date()
    url = (f"https://api.bcb.gov.br/dados/serie/bcdata.sgs.{serie}/dados?formato=json"
           f"&dataInicial={inicio:%d/%m/%Y}&dataFinal={fim:%d/%m/%Y}")
    req = urllib.request.Request(url, headers={"User-Agent": "hub-investimentos/1.0", "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        linhas = json.load(resp)
    return [(dt.datetime.strptime(x["data"], "%d/%m/%Y").date(), float(x["valor"])) for x in linhas]


def passo(nome: str, fn) -> None:
    try:
        fn()
    except Exception as e:  # um passo com erro não derruba os outros
        log.append(f"ERRO em {nome}: {type(e).__name__}: {e}")


# ---------------------------------------------------------------- dados base
posicoes = ler("posicoes")
radar = ler("radar")
sym_pos = {p["ativo"]: p["ativo"] + ".SA" for p in posicoes}
sym_radar = {r["ticker"]: r["ticker"] + ".SA" for r in radar}
MERCADO = {
    "Ibovespa": "^BVSP", "S&P 500": "^GSPC", "Dólar": "BRL=X", "VIX": "^VIX",
    "Treasury 10 anos": "^TNX", "Petróleo Brent": "BZ=F", "Ouro": "GC=F", "Cobre": "HG=F",
}
precos = historico(sorted(set(sym_pos.values()) | set(sym_radar.values()) | set(MERCADO.values())))
data_pregao: dt.date | None = None


def parcial(d: dt.date) -> bool:
    """Pregão de hoje ainda aberto (antes das 18h05 de Brasília)."""
    return d == agora.date() and (agora.hour, agora.minute) < (18, 5)


# ---------------------------------------------------------------- posições
def atualizar_posicoes() -> None:
    global data_pregao
    for p in posicoes:
        s = precos.get(sym_pos[p["ativo"]])
        if s is None:
            log.append(f"{p['ativo']}: sem cotação, mantido {p['preco_atual']}")
            continue
        d, v, var = ultimo(s)
        p["preco_atual"] = r2(v)
        p["variacao_dia"] = None if var is None else round(var, 4)
        if parcial(d):
            p["cotado_em"] = agora.replace(second=0, microsecond=0).isoformat()
            p["fonte_cotacao"] = f"Parcial às {agora:%H:%M} de {br_data(d)}" + (f" ({pct_br(var)})" if var is not None else "") + ", Yahoo Finance (cerca de 15 min de atraso)"
        else:
            p["cotado_em"] = f"{d.isoformat()}T18:00:00-03:00"
            p["fonte_cotacao"] = f"Fechamento de {br_data(d)}" + (f" ({pct_br(var)})" if var is not None else "") + ", Yahoo Finance"
        data_pregao = max(data_pregao or d, d)
    gravar("posicoes", posicoes)


def atualizar_historico() -> None:
    if data_pregao is None:
        return
    h = ler("historico_patrimonio")
    patrimonio = r2(sum(float(p["quantidade"]) * float(p["preco_atual"]) for p in posicoes))
    aplicado = r2(sum(float(p["quantidade"]) * float(p["preco_medio"]) for p in posicoes))
    try:
        rf = sum(float(r.get("valor_atual") or 0) for r in pd.read_csv(DATA / "renda_fixa.csv").to_dict("records"))
    except Exception:
        rf = 0.0
    linha = {"data": data_pregao.isoformat(), "patrimonio": r2(patrimonio + rf), "aplicado": aplicado, "nota": f"Parcial às {agora:%H:%M} (automático)" if parcial(data_pregao) else "Fechamento (automático)"}
    h = [x for x in h if x["data"] != linha["data"]] + [linha]
    h.sort(key=lambda x: x["data"])
    gravar("historico_patrimonio", h)


# ---------------------------------------------------------------- índices desde a compra
def atualizar_indices() -> None:
    ind = ler("indices")
    for row in ind:
        if row["indicador"].startswith("Ibovespa") and "^BVSP" in precos:
            d, v, var = ultimo(precos["^BVSP"])
            row.update(referencia=d.isoformat(), valor_referencia=round(v, 2),
                       fonte=f"Fechamento de {dt.date.fromisoformat(row['inicio']):%d/%m/%Y}: {num_br(float(row['valor_inicio']))} pts; {br_data(d)}: {num_br(v)} pts ({pct_br(var or 0)} no dia), Yahoo Finance")
        elif row["indicador"].startswith("S&P 500") and "^GSPC" in precos:
            d, v, var = ultimo(precos["^GSPC"])
            row.update(referencia=d.isoformat(), valor_referencia=round(v, 2),
                       fonte=f"Fechamento de {dt.date.fromisoformat(row['inicio']):%d/%m/%Y}: {num_br(float(row['valor_inicio']))}; {br_data(d)}: {num_br(v)} ({pct_br(var or 0)} no dia), Yahoo Finance")
        elif row["indicador"] == "CDI":
            inicio = dt.date.fromisoformat(row["inicio"])
            diario = [(d, v) for d, v in sgs(12, inicio + dt.timedelta(days=1)) if d > inicio]
            if diario:
                fator = math.prod(1 + v / 100 for _, v in diario)
                du = len(diario)
                taxa = fator ** (252 / du) - 1
                row.update(referencia=diario[-1][0].isoformat(), taxa_anual=round(taxa, 4), dias_uteis=du,
                           fonte=f"CDI diário do Banco Central (SGS 12): {du} dias úteis de {br_data(inicio + dt.timedelta(days=1))} a {br_data(diario[-1][0])}, acumulado {pct_br(fator - 1)}")
    gravar("indices", ind)


# ---------------------------------------------------------------- indicadores
def atualizar_indicadores() -> None:
    ind = ler("indicadores")
    for row in ind:
        nome = row["indicador"]
        sym = MERCADO.get(nome)
        if sym and sym in precos:
            d, v, var = ultimo(precos[sym])
            if nome == "Treasury 10 anos":
                v, var = v / 100, None
            row.update(valor=round(v, 5 if v < 1 else 4 if v < 100 else 2), variacao=None if var is None else round(var, 4),
                       data=d.isoformat(), nota=f"Parcial às {agora:%H:%M}" if parcial(d) else "Fechamento", fonte="Yahoo Finance",
                       url=f"https://finance.yahoo.com/quote/{urllib.request.quote(sym)}")
        elif nome == "Selic":
            ult = sgs(432, agora.date() - dt.timedelta(days=60))
            if ult:
                d, v = ult[-1]
                if abs(v / 100 - float(row.get("valor") or 0)) > 1e-9:
                    row.update(valor=round(v / 100, 4), data=d.isoformat(), nota="Meta Selic", fonte="Banco Central (SGS 432)",
                               url="https://www.bcb.gov.br/controleinflacao/taxaselic")
    gravar("indicadores", ind)


def atualizar_fundamentos() -> None:
    fu = ler("fundamentos")
    for row in fu:
        if row.get("indicador") != "Cotação":
            continue
        s = precos.get(sym_pos.get(row.get("ativo"), ""))
        if s is None:
            continue
        d, v, var = ultimo(s)
        row.update(valor=r2(v), data=d.isoformat(), nota=f"Fechamento de {br_data(d)}" + (f" ({pct_br(var)})" if var is not None else ""),
                   fonte="Yahoo Finance", url=f"https://finance.yahoo.com/quote/{sym_pos[row['ativo']]}")
    gravar("fundamentos", fu)


def atualizar_radar() -> None:
    for row in radar:
        s = precos.get(sym_radar[row["ticker"]])
        if s is None:
            continue
        d, v, var = ultimo(s)
        row["preco_ref"] = r2(v)
        row["variacao_dia"] = None if var is None else round(var, 4)
        row["data_preco"] = d.isoformat()
    gravar("radar", radar)


# ---------------------------------------------------------------- meses fechados
def meses_faltando(ultimo_mes: str) -> list[str]:
    y, m = map(int, ultimo_mes.split("-"))
    fim = (agora.year, agora.month)  # mês corrente ainda não fechou
    out = []
    while True:
        m += 1
        if m == 13:
            y, m = y + 1, 1
        if (y, m) >= fim:
            return out
        out.append(f"{y:04d}-{m:02d}")


def retornos_mensais(simbolos: dict[str, str], meses: list[str]) -> dict[str, dict[str, float]]:
    """{mes: {coluna: retorno}} com fechamentos ajustados (dividendos reinvestidos)."""
    if not meses:
        return {}
    ini = dt.date.fromisoformat(meses[0] + "-01") - dt.timedelta(days=40)
    df = yf.download(sorted(set(simbolos.values())), start=ini.isoformat(), interval="1d", auto_adjust=True,
                     progress=False, group_by="ticker", threads=True)
    out: dict[str, dict[str, float]] = {m: {} for m in meses}
    for col, sym in simbolos.items():
        try:
            serie = (df[sym]["Close"] if isinstance(df.columns, pd.MultiIndex) else df["Close"]).dropna()
            fim_mes = serie.groupby(serie.index.to_period("M")).last()
            for m in meses:
                p = pd.Period(m, "M")
                if p in fim_mes.index and (p - 1) in fim_mes.index:
                    out[m][col] = round(float(fim_mes[p] / fim_mes[p - 1] - 1), 4)
        except Exception as e:
            log.append(f"retorno mensal sem {col}: {e}")
    return out


def cdi_mensal(meses: list[str]) -> dict[str, float]:
    if not meses:
        return {}
    ini = dt.date.fromisoformat(meses[0] + "-01")
    return {d.strftime("%Y-%m"): round(v / 100, 4) for d, v in sgs(4391, ini)}


def acrescentar_meses() -> None:
    rm = ler("retornos_mensais")
    ih = ler("ibov_historico")
    rr = ler("retornos_radar")
    faltam = sorted(set(meses_faltando(rm[-1]["mes"])) | set(meses_faltando(ih[-1]["mes"])) | set(meses_faltando(rr[-1]["mes"])))
    if not faltam:
        return
    colunas = {c: c + ".SA" for c in rm[0] if c not in ("mes", "SP500_TR_USD", "DOLAR", "IBOV", "CDI")}
    colunas.update(SP500_TR_USD="^SP500TR", DOLAR="BRL=X", IBOV="^BVSP")
    colunas.update({c: c + ".SA" for c in rr[0] if c != "mes"})
    ret = retornos_mensais(colunas, faltam)
    cdi = cdi_mensal(faltam)

    def completa(m: str, cols: list[str]) -> dict | None:
        linha = {"mes": m}
        for c in cols:
            v = cdi.get(m) if c == "CDI" else ret.get(m, {}).get(c)
            if v is None:
                return None
            linha[c] = v
        return linha

    for lista, nome in ((rm, "retornos_mensais"), (ih, "ibov_historico"), (rr, "retornos_radar")):
        cols = [c for c in lista[0] if c != "mes"]
        for m in meses_faltando(lista[-1]["mes"]):
            linha = completa(m, cols)
            if linha is None:
                log.append(f"{nome}: {m} incompleto, fica para a próxima rodada")
                break
            lista.append(linha)
        gravar(nome, lista)


# ---------------------------------------------------------------- execução
passo("posições", atualizar_posicoes)
passo("histórico", atualizar_historico)
passo("índices", atualizar_indices)
passo("indicadores", atualizar_indicadores)
passo("fundamentos", atualizar_fundamentos)
passo("radar", atualizar_radar)
passo("meses fechados", acrescentar_meses)

if tocados:
    meta = ler("_datasets")
    carimbo = agora.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    for nome in tocados:
        if nome in meta:
            meta[nome]["updated"] = {"at": carimbo, "by": AUTOR}
    if not DRY:
        (DATA / "_datasets.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")

print("Pregão de referência:", data_pregao)
print("Bases atualizadas:", ", ".join(sorted(tocados)) or "nenhuma")
for linha in log:
    print("-", linha)
if any(linha.startswith("ERRO") for linha in log) and not tocados:
    sys.exit(1)
