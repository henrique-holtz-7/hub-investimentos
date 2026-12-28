"""Cobertura de mercado do terminal (roda no GitHub Actions depois de coletar.py).

- data/precos/<ATIVO>.json   candles das ações do Ibovespa que ainda não são acompanhadas (só no fechamento)
- data/universo.json         uma linha por ação: preço, retornos, risco e múltiplos (EQS, RV, MOVE)
- data/fatores.json          sensibilidade de cada ação a dólar, S&P 500, petróleo, minério e bolsa (CHOQUE, contágio)
- data/mundo.json            bolsas, moedas, juros e commodities (WEI)
- data/eco.json              previsto pelo Focus contra realizado (ECO)
- data/agenda.json           acrescenta Copom, Fed, IBGE e balanços das suas empresas

Uso: python scripts/universo.py
"""

from __future__ import annotations

import datetime as dt
import json
import math
import re
import urllib.parse
import urllib.request
from pathlib import Path
from zoneinfo import ZoneInfo

import numpy as np
import pandas as pd
import yfinance as yf

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
TZ = ZoneInfo("America/Sao_Paulo")
agora = dt.datetime.now(TZ)
hoje = agora.date()
log: list[str] = []


def ler(nome: str, padrao=None):
    try:
        return json.loads((DATA / f"{nome}.json").read_text(encoding="utf-8"))
    except Exception:
        return padrao


def gravar(nome: str, dados, compacto: bool = False) -> bool:
    arq = DATA / f"{nome}.json"
    arq.parent.mkdir(parents=True, exist_ok=True)
    novo = (json.dumps(dados, ensure_ascii=False, separators=(",", ":")) if compacto else json.dumps(dados, ensure_ascii=False, indent=1)) + "\n"
    if arq.exists() and arq.read_text(encoding="utf-8") == novo:
        return False
    arq.write_text(novo, encoding="utf-8")
    return True


def carimbar(nome: str, titulo: str | None = None, descricao: str | None = None, horas: int = 96) -> None:
    meta = ler("_datasets", {})
    m = meta.setdefault(nome, {})
    if titulo:
        m.update(title=titulo, description=descricao, staleAfterHours=horas)
    m.setdefault("file", f"{nome}.json")
    m["updated"] = {"at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "by": "GitHub Actions (coleta automática)"}
    gravar("_datasets", meta)


def baixar(url: str, timeout: int = 60) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (compatible; hub-investimentos/1.0)", "Accept": "*/*"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def passo(nome: str, fn) -> None:
    try:
        fn()
    except Exception as e:
        log.append(f"ERRO em {nome}: {type(e).__name__}: {e}")


def num(v, casas: int = 4):
    try:
        v = float(v)
    except (TypeError, ValueError):
        return None
    return round(v, casas) if math.isfinite(v) else None


posicoes, radar, watch = ler("posicoes", []), ler("radar", []), ler("watchlist", [])
CARTEIRA = [p["ativo"] for p in posicoes]
SEGUIDOS = list(dict.fromkeys(CARTEIRA + [r["ticker"] for r in radar] + [w["ativo"] for w in watch]))
MAPA = {x["ticker"]: x for x in ler("mapa_ibov", [])}
TODOS = list(dict.fromkeys(SEGUIDOS + list(MAPA)))
FATORES = {"dolar": "BRL=X", "spx": "^GSPC", "brent": "BZ=F", "minerio": "TIO=F", "ibov": "^BVSP"}
MUNDO = [
    ("Bolsas", "Ibovespa", "^BVSP"), ("Bolsas", "S&P 500", "^GSPC"), ("Bolsas", "Nasdaq", "^IXIC"), ("Bolsas", "Dow Jones", "^DJI"),
    ("Bolsas", "Russell 2000", "^RUT"), ("Bolsas", "Euro Stoxx 50", "^STOXX50E"), ("Bolsas", "FTSE 100", "^FTSE"), ("Bolsas", "DAX", "^GDAXI"),
    ("Bolsas", "Nikkei 225", "^N225"), ("Bolsas", "Hang Seng", "^HSI"), ("Bolsas", "Xangai", "000001.SS"), ("Bolsas", "México (IPC)", "^MXX"), ("Bolsas", "Argentina (Merval)", "^MERV"),
    ("Moedas", "Dólar / real", "BRL=X"), ("Moedas", "Euro / real", "EURBRL=X"), ("Moedas", "Euro / dólar", "EURUSD=X"), ("Moedas", "Dólar / iene", "JPY=X"),
    ("Moedas", "Dólar / yuan", "CNY=X"), ("Moedas", "Índice do dólar (DXY)", "DX-Y.NYB"), ("Moedas", "Bitcoin (US$)", "BTC-USD"),
    ("Juros e risco", "Treasury 5 anos (%)", "^FVX"), ("Juros e risco", "Treasury 10 anos (%)", "^TNX"), ("Juros e risco", "Treasury 30 anos (%)", "^TYX"), ("Juros e risco", "VIX", "^VIX"),
    ("Commodities", "Petróleo Brent", "BZ=F"), ("Commodities", "Petróleo WTI", "CL=F"), ("Commodities", "Gás natural", "NG=F"), ("Commodities", "Minério de ferro", "TIO=F"),
    ("Commodities", "Cobre", "HG=F"), ("Commodities", "Ouro", "GC=F"), ("Commodities", "Prata", "SI=F"), ("Commodities", "Soja", "ZS=F"),
    ("Commodities", "Milho", "ZC=F"), ("Commodities", "Café", "KC=F"), ("Commodities", "Açúcar", "SB=F"), ("Commodities", "Boi gordo", "LE=F"),
]

simbolos = sorted({t + ".SA" for t in TODOS} | set(FATORES.values()) | {m[2] for m in MUNDO})
bruto = yf.download(simbolos, period="2y", interval="1d", auto_adjust=False, progress=False, group_by="ticker", threads=True)


def quadro(sym: str) -> pd.DataFrame:
    d = bruto[sym][["Open", "High", "Low", "Close", "Volume"]].dropna(subset=["Close"]).astype(float)
    # desdobramentos que o Yahoo não ajustou (salto de um dia perto de razão inteira)
    c = d["Close"]
    for dia, raz in (c.shift(1) / c).iloc[1:].items():
        for k in (raz, 1 / raz):
            n = round(k) if math.isfinite(k) else 0
            if n >= 2 and abs(k - n) / n < 0.06:
                antes = d.index < dia
                d.loc[antes, ["Open", "High", "Low", "Close"]] /= raz
                d.loc[antes, "Volume"] *= raz
                break
    return d


precos: dict[str, pd.DataFrame] = {}
for t in TODOS:
    try:
        q = quadro(t + ".SA")
        if len(q) > 5:
            precos[t] = q
    except Exception as e:
        log.append(f"sem preços de {t}: {e}")


# ---------------------------------------------------------------- candles do resto do Ibovespa
def candles() -> None:
    indice = [i for i in ler("precos/_indice", []) if i.get("grupo") != "Ibovespa"]
    ja = {i["ativo"] for i in indice}
    fechamento = agora.hour >= 18 or agora.hour < 6
    n = 0
    for t, m in MAPA.items():
        if t in ja or t not in precos:
            continue
        arq = DATA / f"precos/{t}.json"
        q = precos[t]
        if fechamento or not arq.exists():
            linhas = [{"d": i.date().isoformat(), "o": round(r.Open, 2), "h": round(r.High, 2), "l": round(r.Low, 2), "c": round(r.Close, 2),
                       "v": int(r.Volume) if math.isfinite(r.Volume) else 0} for i, r in q.iterrows()]
            n += gravar(f"precos/{t}", linhas, compacto=True)
        indice.append({"ativo": t, "nome": m["nome"], "grupo": "Ibovespa", "simbolo": t + ".SA", "ultimo": q.index[-1].date().isoformat(), "n": len(q)})
    gravar("precos/_indice", indice)
    print("candles do Ibovespa:", n, "arquivos;", len(indice), "ativos no índice")


# ---------------------------------------------------------------- cadastro no Yahoo (semanal)
RAMOS = {"Banks": "Bancos", "Steel": "Siderurgia", "Oil & Gas": "Petróleo e gás", "Utilities": "Energia e saneamento", "Insurance": "Seguros", "Paper": "Papel e celulose",
         "Lumber": "Papel e celulose", "Real Estate": "Imóveis", "REIT": "Imóveis", "Residential Construction": "Construção", "Medical": "Saúde", "Health": "Saúde", "Drug": "Farmácias e remédios",
         "Pharma": "Farmácias e remédios", "Telecom": "Telecomunicações", "Software": "Tecnologia", "Information Technology": "Tecnologia", "Packaged Foods": "Alimentos", "Farm": "Agro", "Agric": "Agro",
         "Beverages": "Bebidas", "Grocery": "Supermercados", "Discount": "Varejo", "Specialty Retail": "Varejo", "Apparel": "Moda", "Department": "Varejo", "Internet Retail": "Varejo",
         "Rental": "Locação", "Aerospace": "Bens de capital", "Specialty Industrial": "Bens de capital", "Auto": "Bens de capital", "Railroads": "Transporte", "Infrastructure": "Transporte", "Airport": "Transporte",
         "Marine": "Transporte", "Airlines": "Transporte", "Education": "Educação", "Financial Data": "Bolsa e corretoras", "Capital Markets": "Bolsa e corretoras", "Credit": "Bolsa e corretoras",
         "Other Industrial Metals": "Mineração", "Mining": "Mineração", "Aluminum": "Mineração", "Chemicals": "Química", "Household": "Consumo", "Travel": "Turismo", "Shopping": "Imóveis"}


RAMO_FIXO = {"ITSA": "Bancos", "BPAC": "Bancos", "WEGE": "Bens de capital", "POMO": "Bens de capital", "HAPV": "Saúde", "VBBR": "Distribuição de combustíveis", "UGPA": "Distribuição de combustíveis", "CSAN": "Distribuição de combustíveis",
             "CURY": "Construção", "DIRR": "Construção", "TEND": "Construção", "MRVE": "Construção", "BRAP": "Mineração", "CMIN": "Mineração", "SPXI": "ETF", "IVVB": "ETF", "SMFT": "Consumo", "AZZA": "Moda", "VIVA": "Moda",
             "LREN": "Moda", "CEAB": "Moda", "ASAI": "Supermercados", "RADL": "Farmácias e remédios"}
# quantas ações formam uma unit
UNIT = {"KLBN11": 5, "TAEE11": 3, "SANB11": 2, "BPAC11": 3, "ENGI11": 5, "IGTI11": 3, "ALUP11": 3, "SAPR11": 5}


def valor_mercado(t: str, yahoo: float | None, acoes: float | None, preco: float) -> float | None:
    """Usa o Yahoo; quando ele erra (comum em units), refaz com as ações informadas à CVM. Em R$ milhões."""
    if not acoes:
        return yahoo
    unidades = [acoes * f * preco / UNIT.get(t, 1) / 1e6 for f in (1, 1000)]
    if not yahoo:
        return next((v for v in unidades if 1500 < v < 900_000), None)
    cvm = min(unidades, key=lambda v: abs(math.log(v / yahoo)))
    return yahoo if 0.7 < cvm / yahoo < 1.45 else next((v for v in unidades if 1500 < v < 900_000), yahoo)


def cadastro() -> dict:
    cad = ler("balancos/_cadastro", {}) or {}
    for t in TODOS:
        velho = cad.get(t)
        if velho and (hoje - dt.date.fromisoformat(velho["em"])).days < (1 if t in CARTEIRA else 6):
            continue
        try:
            info = yf.Ticker(t + ".SA").info or {}
        except Exception as e:
            log.append(f"cadastro {t}: {e}")
            continue
        if not info.get("marketCap") and velho:
            continue
        ramo = str(info.get("industry") or "")
        prox = info.get("earningsTimestampStart") or info.get("earningsTimestamp")
        prox = dt.datetime.fromtimestamp(prox, TZ).date().isoformat() if prox else None
        cad[t] = {"em": hoje.isoformat(), "mcap": num((info.get("marketCap") or 0) / 1e6, 1) or None, "preco_ref": num(info.get("currentPrice") or info.get("regularMarketPrice"), 2),
                  "ramo": next((v for k, v in RAMOS.items() if k in ramo), None), "ramo_en": ramo or None,
                  "balanco": prox if prox and prox >= hoje.isoformat() else None, "nome": info.get("shortName")}
    gravar("balancos/_cadastro", cad)
    return cad


# ---------------------------------------------------------------- universo
def universo() -> None:
    cad, ltm = cadastro(), ler("balancos/_ltm", {}) or {}
    linhas = []
    nomes = {p["ativo"]: p.get("nome") for p in posicoes} | {r["ticker"]: r.get("empresa") for r in radar} | {w["ativo"]: w.get("nome") for w in watch}
    for t in TODOS:
        if t not in precos:
            continue
        q = precos[t]
        c = q["Close"]
        u = float(c.iloc[-1])
        ret = lambda k: num(u / float(c.iloc[-1 - k]) - 1) if len(c) > k else None
        ano = c[c.index.year < c.index[-1].year]
        r = np.log(c / c.shift(1)).dropna().iloc[-252:]
        v21 = float(q["Volume"].iloc[-22:-1].mean() or 0)
        m, b = cad.get(t, {}), ltm.get(t, {})
        # valor de mercado acompanha o preço desde a leitura do cadastro
        mcap = m.get("mcap") * u / m["preco_ref"] if m.get("mcap") and m.get("preco_ref") else m.get("mcap")
        mcap = valor_mercado(t, mcap, b.get("acoes"), u)
        frac = lambda a, d: num(a / d) if a is not None and d not in (None, 0) else None
        pl = frac(mcap, b.get("lucro")) if mcap and b.get("lucro") else None
        divliq = b["divida"] - (b.get("caixa") or 0) if b.get("divida") is not None else None
        try:
            dv = yf.Ticker(t + ".SA").dividends if t in SEGUIDOS else bruto_div(t)
            dv.index = pd.to_datetime(dv.index).tz_localize(None)
            dy = num(float(dv[dv.index > pd.Timestamp(hoje - dt.timedelta(days=365))].sum()) / u)
        except Exception:
            dy = None
        linhas.append({
            "ticker": t, "nome": nomes.get(t) or MAPA.get(t, {}).get("nome") or m.get("nome") or t, "setor": MAPA.get(t, {}).get("setor") or "Outros", "ramo": RAMO_FIXO.get(t[:4]) or m.get("ramo") or MAPA.get(t, {}).get("setor") or "Outros",
            "peso": MAPA.get(t, {}).get("peso"), "meu": t in CARTEIRA, "data": c.index[-1].date().isoformat(), "preco": round(u, 2),
            "var": ret(1), "r5": ret(5), "r1m": ret(21), "r3m": ret(63), "r12m": ret(252), "ytd": num(u / float(ano.iloc[-1]) - 1) if len(ano) else None,
            "vol": num(float(r.std() * math.sqrt(252))), "giro": num(v21 * u / 1e6, 1), "volrel": num(float(q["Volume"].iloc[-1]) / v21, 2) if v21 else None,
            "mm200": num(u / float(c.iloc[-200:].mean()) - 1) if len(c) >= 200 else None, "topo52": num(u / float(q["High"].iloc[-252:].max()) - 1), "fundo52": num(u / float(q["Low"].iloc[-252:].min()) - 1),
            "mcap": num(mcap, 0), "pl": num(pl, 2) if pl and 0 < pl < 300 else None, "prejuizo": bool(b.get("lucro") is not None and b["lucro"] < 0),
            "pvp": num(frac(mcap, b.get("pl")), 2) if mcap and (b.get("pl") or 0) > 0 else None, "dy": dy if dy is not None and dy < 1 else None,
            "roe": frac(b.get("lucro"), b.get("pl")) if (b.get("pl") or 0) > 0 else None, "mliq": frac(b.get("lucro"), b.get("receita")), "mebitda": (lambda v: v if v is not None and v < 1 else None)(frac(b.get("ebitda"), b.get("receita"))),
            "dle": num(divliq / b["ebitda"], 2) if divliq is not None and (b.get("ebitda") or 0) > 0 else None,
            "evebitda": num((mcap + divliq) / b["ebitda"], 2) if mcap and divliq is not None and (b.get("ebitda") or 0) > 0 else None,
            "cresc": num(b["receita"] / b["receita_ant"] - 1) if b.get("receita") and (b.get("receita_ant") or 0) > 0 else None,
            "cresclucro": num(b["lucro"] / b["lucro_ant"] - 1) if b.get("lucro") is not None and (b.get("lucro_ant") or 0) > 0 else None,
            "tipo": b.get("tipo"), "ate": b.get("fim"), "balanco": m.get("balanco") if m.get("balanco") and m["balanco"] >= hoje.isoformat() else None,
        })
    if len(linhas) < 20:
        log.append("universo com poucas ações: mantido o anterior")
        return
    gravar("universo", linhas, compacto=True)
    carimbar("universo", "Universo de ações", "Ações do Ibovespa e as que você acompanha: preço e retornos do Yahoo Finance, múltiplos com os balanços da CVM.")
    # a carteira usa os mesmos múltiplos (CVM), para não haver dois P/L diferentes no hub
    fund, por = ler("fundamentos", []), {x["ticker"]: x for x in linhas if x["meu"] and x["tipo"]}
    for f in fund:
        x = por.get(f["ativo"])
        campo = {"P/L": "pl", "P/VP": "pvp", "ROE": "roe", "Valor de mercado": "mcap"}.get(f["indicador"])
        if x and campo and x.get(campo) is not None:
            f.update(valor=round(x[campo] / 1000, 4) if campo == "mcap" else x[campo], data=hoje.isoformat(), nota=f"12 meses até {x['ate']}", fonte="CVM e Yahoo Finance", url="https://dados.cvm.gov.br")
    gravar("fundamentos", fund)
    print("universo:", len(linhas), "| com P/L:", sum(1 for x in linhas if x["pl"]), "| com ROE:", sum(1 for x in linhas if x["roe"] is not None), "| com DY:", sum(1 for x in linhas if x["dy"] is not None))


_div = None


def bruto_div(t: str) -> pd.Series:
    """Proventos de todas as ações numa chamada só."""
    global _div
    if _div is None:
        _div = yf.download([x + ".SA" for x in TODOS], period="1y", interval="1d", auto_adjust=False, actions=True, progress=False, group_by="ticker", threads=True)
    s = _div[t + ".SA"]["Dividends"].dropna()
    return s[s > 0].copy()


# ---------------------------------------------------------------- sensibilidade a fatores
def fatores() -> None:
    sem = lambda s: s.resample("W-FRI").last().pct_change().dropna()
    F = {}
    for k, s in FATORES.items():
        try:
            F[k] = sem(quadro(s)["Close"])
        except Exception as e:
            log.append(f"fator {k}: {e}")
    base = pd.DataFrame(F).dropna()
    puros = [k for k in ("dolar", "spx", "brent", "minerio") if k in base]
    if "ibov" not in base or len(base) < 40:
        log.append("fatores: histórico curto")
        return
    X = np.column_stack([np.ones(len(base)), base[puros]])
    coef = np.linalg.lstsq(X, base["ibov"], rcond=None)[0]
    base["bolsa"] = base["ibov"] - X @ coef  # o que a bolsa fez além dos outros fatores
    ks = puros + ["bolsa"]
    linhas = []
    for t in TODOS:
        if t not in precos:
            continue
        y = sem(precos[t]["Close"]).clip(-0.35, 0.35)
        j = base.join(y.rename("y"), how="inner").dropna()
        if len(j) < 40:
            continue
        A = np.column_stack([np.ones(len(j)), j[ks]])
        b = np.linalg.lstsq(A, j["y"], rcond=None)[0]
        res = j["y"] - A @ b
        r2 = 1 - float((res ** 2).sum() / ((j["y"] - j["y"].mean()) ** 2).sum())
        uni = {k: num(float(np.cov(j[k], j["y"])[0, 1] / j[k].var()), 3) for k in puros + ["ibov"]}
        cor = {k: num(float(np.corrcoef(j[k], j["y"])[0, 1]), 2) for k in puros + ["ibov"]}
        linhas.append({"ticker": t, "b": {k: num(v, 3) for k, v in zip(ks, b[1:])}, "u": uni, "cor": cor, "r2": num(r2, 2), "semanas": len(j)})
    gravar("fatores", linhas, compacto=True)
    carimbar("fatores", "Sensibilidade a fatores", "Quanto cada ação costuma mexer quando dólar, S&P 500, petróleo, minério ou a bolsa mexem 1% (retornos semanais de 2 anos).")
    print("fatores:", len(linhas), "ações,", len(base), "semanas")


# ---------------------------------------------------------------- mundo
def mundo() -> None:
    linhas = []
    for g, nome, s in MUNDO:
        try:
            c = bruto[s]["Close"].dropna().astype(float)
            u = float(c.iloc[-1])
            if (hoje - c.index[-1].date()).days > 10:
                log.append(f"mundo {nome}: parado desde {c.index[-1].date()}")
                continue
            ret = lambda k: num(u / float(c.iloc[-1 - k]) - 1) if len(c) > k else None
            ano = c[c.index.year < c.index[-1].year]
            linhas.append({"grupo": g, "nome": nome, "simbolo": s, "valor": num(u, 4), "data": c.index[-1].date().isoformat(), "var": ret(1), "r5": ret(5), "r1m": ret(21),
                           "ytd": num(u / float(ano.iloc[-1]) - 1) if len(ano) else None, "r12m": ret(251), "serie": [num(v, 4) for v in c.iloc[-60::2]]})
        except Exception as e:
            log.append(f"mundo {nome}: {e}")
    if len(linhas) >= 15:
        gravar("mundo", linhas, compacto=True)
        carimbar("mundo", "Mercados do mundo", "Bolsas, moedas, juros e commodities (Yahoo Finance, com atraso).")
    print("mundo:", len(linhas))


# ---------------------------------------------------------------- economia: previsto e realizado
def sgs(serie: int, dias: int) -> list[dict]:
    ini = hoje - dt.timedelta(days=dias)
    return json.loads(baixar(f"https://api.bcb.gov.br/dados/serie/bcdata.sgs.{serie}/dados?formato=json&dataInicial={ini:%d/%m/%Y}&dataFinal={hoje:%d/%m/%Y}"))


def eco() -> None:
    linhas = []
    for nome, serie, focus, divulga in (("IPCA (mês)", 433, "IPCA", 9), ("IGP-M (mês)", 189, "IGP-M", 0), ("Desemprego", 24369, "Taxa de desocupação", 28)):
        try:
            real = {dt.datetime.strptime(x["data"], "%d/%m/%Y").strftime("%m/%Y"): float(x["valor"]) for x in sgs(serie, 480)}
            filtro = urllib.parse.quote(f"Indicador eq '{focus}' and Data ge '{hoje - dt.timedelta(days=460)}'")
            url = ("https://olinda.bcb.gov.br/olinda/servico/Expectativas/versao/v1/odata/ExpectativaMercadoMensais?$top=20000&$format=json"
                   f"&$select=Data,DataReferencia,Mediana,baseCalculo&$filter={filtro}")
            exp: dict[str, tuple[str, float]] = {}
            for x in json.loads(baixar(url.replace(" ", "%20"), 120))["value"]:
                if x.get("baseCalculo") not in (0, None):
                    continue
                m, a = map(int, x["DataReferencia"].split("/"))
                fim = (dt.date(a + m // 12, m % 12 + 1, 1) + dt.timedelta(days=divulga)).isoformat()  # antes da divulgação
                if x["Data"] < fim and (x["DataReferencia"] not in exp or x["Data"] > exp[x["DataReferencia"]][0]):
                    exp[x["DataReferencia"]] = (x["Data"], float(x["Mediana"]))
            chaves = sorted(set(real) | {k for k in exp if (int(k[3:]), int(k[:2])) <= (hoje.year + (hoje.month + 1) // 12, (hoje.month + 1) % 12 + 1)}, key=lambda k: (k[3:], k[:2]))[-14:]
            for k in chaves:
                linhas.append({"indicador": nome, "ref": k, "previsto": exp.get(k, (None, None))[1], "realizado": real.get(k), "unidade": "%"})
        except Exception as e:
            log.append(f"eco {nome}: {type(e).__name__}: {e}")
    if linhas:
        gravar("eco", linhas)
        carimbar("eco", "Previsto e realizado", "Mediana do Focus antes da divulgação contra o número oficial (Banco Central, IBGE e FGV).", 24 * 10)
    print("eco:", len(linhas))


# ---------------------------------------------------------------- agenda automática
COPOM = ["2027-01-27", "2027-03-17", "2027-04-28", "2027-06-16", "2027-08-04", "2027-09-22", "2027-10-27", "2027-12-08"]
FED = ["2027-01-27", "2027-03-17", "2027-04-28", "2027-06-09", "2027-07-28", "2027-09-15", "2027-11-17"]
IBGE = {"ipca": ("IPCA", "Inflação oficial: guia a Selic e corrige o Tesouro IPCA+."), "ipca-15": ("IPCA-15", "Prévia da inflação oficial."), "pib": ("PIB", "Ritmo da economia."),
        "pnad continua mensal": ("Desemprego (Pnad)", "Mercado de trabalho: pressiona a inflação de serviços."), "comercio": ("Vendas no varejo", "Consumo das famílias."),
        "industrial mensal": ("Produção industrial", "Atividade da indústria."), "servicos": ("Volume de serviços", "Maior setor da economia.")}


def agenda() -> None:
    import unicodedata
    simples = lambda s: "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn").lower()
    lim = (hoje + dt.timedelta(days=75)).isoformat()
    novos = [{"data": d, "evento": "Copom decide a Selic", "por_que": "Mexe com renda fixa, bancos e consumo. Sai depois das 18h30.", "categoria": "Macro Brasil"} for d in COPOM]
    novos += [{"data": d, "evento": "Fed decide os juros dos EUA", "por_que": "Mexe com dólar, S&P 500 e bolsas emergentes. Sai às 14h de Washington.", "categoria": "Global"} for d in FED]
    try:
        url = f"https://servicodados.ibge.gov.br/api/v3/calendario/?qtd=200&de={hoje:%m-%d-%Y}&ate={hoje + dt.timedelta(days=75):%m-%d-%Y}"
        itens = json.loads(baixar(url)).get("items", [])
        for i in itens:
            nome = simples(str(i.get("titulo") or i.get("nome_produto") or ""))
            try:
                d = dt.datetime.strptime(str(i.get("data_divulgacao"))[:10], "%d/%m/%Y").date().isoformat()
            except ValueError:
                continue
            chave = ("ipca-15" if "amplo 15" in nome or "ipca-15" in nome or "ipca15" in nome else "ipca" if "consumidor amplo" in nome else "pib" if "contas nacionais trimestrais" in nome
                     else "pnad continua mensal" if "domicilios continua mensal" in nome or "continua mensal" in nome else "comercio" if "mensal de comercio" in nome
                     else "industrial mensal" if "industrial mensal" in nome and "producao fisica" in nome and "regional" not in nome else "servicos" if "mensal de servicos" in nome else None)
            if chave:
                novos.append({"data": d, "evento": IBGE[chave][0] + " (IBGE, 9h)", "por_que": IBGE[chave][1], "categoria": "Macro Brasil"})
        print("IBGE:", len(itens), "itens no calendário")
    except Exception as e:
        log.append(f"calendário do IBGE: {e}")
    for t, m in (ler("balancos/_cadastro", {}) or {}).items():
        if t in CARTEIRA and m.get("balanco"):
            novos.append({"data": m["balanco"], "evento": f"Balanço de {t} (data estimada)", "por_que": "Resultado do trimestre. Data do Yahoo Finance: confira no site de RI.", "categoria": "Meus ativos"})
    atual = [a for a in ler("agenda", []) if not a.get("auto") and a["data"] >= (hoje - dt.timedelta(days=30)).isoformat()]
    tem = {(a["data"], a["evento"][:5].lower()) for a in atual}
    vistos = set()
    for n in novos:
        k = (n["data"], n["evento"])
        if hoje.isoformat() <= n["data"] <= lim and (n["data"], n["evento"][:5].lower()) not in tem and k not in vistos:
            vistos.add(k)
            atual.append({**n, "auto": True})
    if gravar("agenda", sorted(atual, key=lambda a: a["data"])):
        carimbar("agenda")
    print("agenda:", len(vistos), "eventos automáticos")


for nome, fn in (("candles", candles), ("universo", universo), ("fatores", fatores), ("mundo", mundo), ("eco", eco), ("agenda", agenda)):
    passo(nome, fn)
for l in log:
    print("-", l)
