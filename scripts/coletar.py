"""Coletas extras do Hub de investimentos (roda no GitHub Actions depois de atualizar.py).

- data/precos/<ATIVO>.json  dois anos de candles diários (abertura, máxima, mínima, fechamento, volume)
- data/noticias.json         manchetes por RSS (Google Notícias e InfoMoney), filtradas por tema e ativo
- data/indicadores.json      Boletim Focus (API Olinda do Banco Central)
- data/tesouro.json          taxas do Tesouro Direto do último dia (Tesouro Transparente)
- data/tesouro_hist.json     um ano de taxas de dois títulos de referência
- data/taxas_rf.json         Selic, CDI, Tesouro IPCA+ e Prefixado
- data/resumo_mercado.json   resumo do dia montado a partir dos números (sem IA)

Cada parte é independente: se uma fonte falhar, as outras seguem.
Uso: python scripts/coletar.py [--dry-run]
"""

from __future__ import annotations

import datetime as dt
import email.utils
import html
import io
import json
import math
import re
import sys
import unicodedata
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path
from zoneinfo import ZoneInfo

import pandas as pd
import yfinance as yf

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
TZ = ZoneInfo("America/Sao_Paulo")
DRY = "--dry-run" in sys.argv
UA = "Mozilla/5.0 (compatible; hub-investimentos/1.0; +https://github.com)"

agora = dt.datetime.now(TZ)
hoje = agora.date()
tocados: set[str] = set()
log: list[str] = []


# ---------------------------------------------------------------- utilidades
def ler(nome: str):
    return json.loads((DATA / f"{nome}.json").read_text(encoding="utf-8"))


def gravar(nome: str, dados, meta: dict | None = None) -> None:
    novo = json.dumps(dados, ensure_ascii=False, indent=1) + "\n"
    arq = DATA / f"{nome}.json"
    arq.parent.mkdir(parents=True, exist_ok=True)
    if arq.exists() and arq.read_text(encoding="utf-8") == novo:
        return
    tocados.add(nome)
    if meta is not None:
        novos_meta[nome] = meta
    if not DRY:
        arq.write_text(novo, encoding="utf-8")


novos_meta: dict[str, dict] = {}


def baixar(url: str, timeout: int = 60) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def sgs(serie: int, dias: int = 60) -> list[tuple[dt.date, float]]:
    ini = hoje - dt.timedelta(days=dias)
    url = (f"https://api.bcb.gov.br/dados/serie/bcdata.sgs.{serie}/dados?formato=json"
           f"&dataInicial={ini:%d/%m/%Y}&dataFinal={hoje:%d/%m/%Y}")
    return [(dt.datetime.strptime(x["data"], "%d/%m/%Y").date(), float(x["valor"])) for x in json.loads(baixar(url))]


def pct_br(v: float, casas: int = 2) -> str:
    return f"{v * 100:+.{casas}f}%".replace(".", ",")


def num_br(v: float, casas: int = 2) -> str:
    return f"{v:,.{casas}f}".replace(",", "X").replace(".", ",").replace("X", ".")


def sem_acento(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn").lower()


def passo(nome: str, fn) -> None:
    try:
        fn()
    except Exception as e:
        log.append(f"ERRO em {nome}: {type(e).__name__}: {e}")


posicoes = ler("posicoes")
radar = ler("radar")
CARTEIRA = [p["ativo"] for p in posicoes]
RADAR = [r["ticker"] for r in radar]
try:
    WATCH = [w["ativo"] for w in ler("watchlist") if w["ativo"] not in CARTEIRA + RADAR]
    NOMES_WATCH = {w["ativo"]: w.get("nome") or w["ativo"] for w in ler("watchlist")}
except Exception:
    WATCH, NOMES_WATCH = [], {}
NOMES = NOMES_WATCH | {p["ativo"]: p.get("nome", p["ativo"]) for p in posicoes} | {r["ticker"]: r.get("empresa", r["ticker"]) for r in radar}
EXTRAS = {"IBOV": ("^BVSP", "Ibovespa"), "BOVA11": ("BOVA11.SA", "BOVA11 (ETF do Ibovespa)"),
          "SPX": ("^GSPC", "S&P 500"), "USDBRL": ("BRL=X", "Dólar comercial")}


# ---------------------------------------------------------------- candles
def ajustar_desdobramentos(t: str, sub: pd.DataFrame) -> pd.DataFrame:
    """Corrige desdobramentos e grupamentos que o Yahoo às vezes não ajusta (ex.: SPXI11 em jan/2026).

    Um salto de mais de 60% num dia, com razão perto de um número inteiro (2, 3, 4, 5, 8, 10...),
    é tratado como desdobramento: os preços anteriores são divididos pela razão.
    """
    sub = sub.astype(float)
    c = sub["Close"]
    razoes = (c.shift(1) / c).iloc[1:]
    for dia, razao in razoes.items():
        for k in (razao, 1 / razao):
            n = round(k)
            if n >= 2 and abs(k - n) / n < 0.06:
                fator = float(razao)  # preço anterior / preço novo
                antes = sub.index < dia
                sub.loc[antes, ["Open", "High", "Low", "Close"]] = sub.loc[antes, ["Open", "High", "Low", "Close"]] / fator
                sub.loc[antes, "Volume"] = sub.loc[antes, "Volume"] * fator
                log.append(f"{t}: ajuste de {'desdobramento' if fator > 1 else 'grupamento'} 1:{n} em {dia.date():%d/%m/%Y}")
                break
    return sub


def coletar_precos() -> None:
    simbolos = {t: t + ".SA" for t in CARTEIRA + RADAR + WATCH} | {k: v[0] for k, v in EXTRAS.items()}
    df = yf.download(sorted(set(simbolos.values())), period="2y", interval="1d", auto_adjust=False,
                     progress=False, group_by="ticker", threads=True)
    indice = []
    for t, sym in simbolos.items():
        try:
            sub = df[sym] if isinstance(df.columns, pd.MultiIndex) else df
            sub = sub[["Open", "High", "Low", "Close", "Volume"]].dropna(subset=["Close"])
            sub = ajustar_desdobramentos(t, sub)
            linhas = [{"d": i.date().isoformat(), "o": round(float(r.Open), 4), "h": round(float(r.High), 4),
                       "l": round(float(r.Low), 4), "c": round(float(r.Close), 4), "v": int(r.Volume or 0)}
                      for i, r in sub.iterrows()]
            if not linhas:
                raise ValueError("vazio")
            gravar(f"precos/{t}", linhas)
            grupo = "Carteira" if t in CARTEIRA else "Radar" if t in RADAR else "Acompanhando" if t in WATCH else "Mercado"
            indice.append({"ativo": t, "nome": EXTRAS[t][1] if t in EXTRAS else NOMES.get(t, t), "grupo": grupo,
                           "simbolo": sym, "ultimo": linhas[-1]["d"], "n": len(linhas)})
        except Exception as e:
            log.append(f"candles sem {t}: {e}")
    if indice:
        gravar("precos/_indice", indice)


# ---------------------------------------------------------------- proventos e indicadores
def coletar_proventos_e_indicadores() -> None:
    hist = ler("proventos_historico")
    futuros = ler("proventos")
    fund = ler("fundamentos")
    novos_hist, novos_fut = 0, 0
    for tk in CARTEIRA + RADAR:
        if tk.endswith("11"):
            continue  # ETF: sem proventos nem indicadores de empresa
        tkr = yf.Ticker(tk + ".SA")
        # proventos (o Yahoo dá a data-ex e o valor por ação, já ajustado por desdobramentos)
        try:
            divs = tkr.dividends
            divs.index = pd.to_datetime(divs.index).tz_localize(None)
        except Exception as e:
            log.append(f"proventos {tk}: {e}")
            divs = pd.Series(dtype=float)
        dy12 = None
        if len(divs):
            corte = pd.Timestamp(hoje - dt.timedelta(days=365))
            soma12 = float(divs[(divs.index > corte) & (divs.index <= pd.Timestamp(hoje))].sum())
            preco = None
            try:
                preco = float(json.loads((DATA / f"precos/{tk}.json").read_text())[-1]["c"])
            except Exception:
                pass
            dy12 = soma12 / preco if preco else None
            for ex, valor in divs[divs.index > pd.Timestamp(hoje - dt.timedelta(days=200))].items():
                ex_d = ex.date()
                ja = [h for h in hist + futuros if h.get("ativo") == tk and h.get("data_com")
                      and -2 <= (ex_d - dt.date.fromisoformat(str(h["data_com"])[:10])).days <= 6]
                if ja:
                    continue
                data_com = (pd.Timestamp(ex_d) - pd.offsets.BDay(1)).date().isoformat()
                linha = {"ativo": tk, "tipo": "Provento", "valor_bruto_acao": round(float(valor), 6), "data_com": data_com, "pagamento": None}
                if ex_d > hoje:
                    if tk in CARTEIRA:
                        futuros.append({**linha, "valor_liquido_acao": round(float(valor), 6), "situacao": "Anunciado",
                                        "fonte": f"Yahoo Finance (data-ex {ex_d:%d/%m/%Y}; tipo e pagamento a confirmar)"})
                        novos_fut += 1
                else:
                    hist.append(linha)
                    novos_hist += 1
        if tk not in CARTEIRA:
            continue
        # indicadores da empresa
        try:
            info = tkr.info or {}
        except Exception as e:
            log.append(f"indicadores {tk}: {e}")
            info = {}
        valores = {
            "Valor de mercado": (info.get("marketCap") or 0) / 1e9 or None,
            "P/L": info.get("trailingPE") if info.get("trailingPE") and 0 < info["trailingPE"] < 500 else None,
            "P/VP": info.get("priceToBook") if info.get("priceToBook") and 0 < info["priceToBook"] < 50 else None,
            "ROE": info.get("returnOnEquity"),
            "Margem Ebitda": info.get("ebitdaMargins"),
            "Dividend yield 12m": dy12,
        }
        formato = {"Valor de mercado": "bi", "P/L": "x", "P/VP": "x", "ROE": "pct", "Margem Ebitda": "pct", "Dividend yield 12m": "pct"}
        for ind, v in valores.items():
            if v is None or not isinstance(v, (int, float)) or not math.isfinite(v):
                continue
            linha = next((f for f in fund if f["ativo"] == tk and f["indicador"] == ind), None)
            if linha is None:
                if ind not in ("Dividend yield 12m", "Valor de mercado", "P/L", "P/VP"):
                    continue  # só acrescenta indicadores que fazem sentido para qualquer empresa
                linha = {"ativo": tk, "indicador": ind, "formato": formato[ind]}
                fund.append(linha)
            nota = "Soma dos proventos com data-ex nos últimos 12 meses sobre o preço de hoje" if ind == "Dividend yield 12m" else "Últimos 12 meses (Yahoo Finance)"
            linha.update(valor=round(float(v), 4), data=hoje.isoformat(), nota=nota, fonte="Yahoo Finance",
                         url=f"https://finance.yahoo.com/quote/{tk}.SA/key-statistics")
    # a receber: tira o que já foi pago; marca como garantido o que já passou da data-com
    vivos = []
    for f in futuros:
        pg = str(f.get("pagamento") or "")
        if pg and pg < hoje.isoformat():
            continue
        if not pg and str(f.get("data_com")) < (hoje - dt.timedelta(days=60)).isoformat():
            continue
        if str(f.get("data_com")) < hoje.isoformat() and f.get("situacao") == "Anunciado":
            f["situacao"] = "Garantido"
        vivos.append(f)
    futuros = vivos
    hist.sort(key=lambda h: (h["ativo"], str(h["data_com"])), reverse=False)
    ordem = {t: i for i, t in enumerate(CARTEIRA + RADAR)}
    fund.sort(key=lambda f: ordem.get(f["ativo"], 99))
    gravar("proventos_historico", hist)
    gravar("proventos", futuros)
    gravar("fundamentos", fund)
    if novos_hist or novos_fut:
        log.append(f"proventos: {novos_hist} no histórico e {novos_fut} a receber")


# ---------------------------------------------------------------- mapa do Ibovespa
SETORES_B3 = {
    "Bens Indls": "Bens industriais", "Cons N Básico": "Consumo não cíclico", "Cons N Cíclico": "Consumo não cíclico",
    "Consumo Cíclico": "Consumo cíclico", "Financ e Outros": "Financeiro", "Financeiro e Outros": "Financeiro",
    "Mats Básicos": "Materiais básicos", "Petróleo, Gás e Biocombustíveis": "Petróleo e gás", "Tec.Informação": "Tecnologia",
    "Telecomunicação": "Telecomunicações", "Utilidade Públ": "Utilidade pública", "Diversos": "Diversos", "Saúde": "Saúde",
}


def carteira_ibov() -> list[dict]:
    """Carteira teórica do Ibovespa do dia, com setor e peso (site da B3)."""
    import base64
    params = {"language": "pt-br", "pageNumber": 1, "pageSize": 150, "index": "IBOV", "segment": "2"}
    url = ("https://sistemaswebb3-listados.b3.com.br/indexProxy/indexCall/GetPortfolioDay/"
           + base64.b64encode(json.dumps(params).encode()).decode())
    res = json.loads(baixar(url, 60)).get("results", [])
    out = []
    for r in res:
        try:
            peso = float(str(r.get("part", "0")).replace(".", "").replace(",", ".")) / 100
        except ValueError:
            peso = 0.0
        setor = str(r.get("segment") or r.get("sector") or "Outros").split("/")[0].strip()
        setor = SETORES_B3.get(re.sub(r"\s+", " ", setor), setor)
        out.append({"ticker": r["cod"].strip(), "nome": str(r.get("asset", "")).strip().title(), "setor": setor or "Outros", "peso": peso})
    return out


def coletar_mapa() -> None:
    try:
        comp = carteira_ibov()
    except Exception as e:
        log.append(f"carteira do Ibovespa na B3: {e}")
        comp = []
    if len(comp) < 40:
        antigo = ler("mapa_ibov") if (DATA / "mapa_ibov.json").exists() else []
        comp = [{k: x[k] for k in ("ticker", "nome", "setor", "peso")} for x in antigo]
        if not comp:
            return
    df = yf.download([c["ticker"] + ".SA" for c in comp], period="7d", interval="1d", auto_adjust=False,
                     progress=False, group_by="ticker", threads=True)
    linhas = []
    for c in comp:
        try:
            s = df[c["ticker"] + ".SA"]["Close"].dropna()
            if len(s) < 2:
                continue
            linhas.append({**c, "preco": round(float(s.iloc[-1]), 2), "var": round(float(s.iloc[-1] / s.iloc[-2] - 1), 4),
                           "var5": round(float(s.iloc[-1] / s.iloc[0] - 1), 4), "data": s.index[-1].date().isoformat()})
        except Exception:
            continue
    if len(linhas) >= 30:
        gravar("mapa_ibov", sorted(linhas, key=lambda x: -x["peso"]),
               meta={"title": "Mapa do Ibovespa", "description": "Ações do Ibovespa com setor e peso da carteira teórica da B3 e a variação do dia (Yahoo Finance)."})


# ---------------------------------------------------------------- CDI diário (para analise.py)
def coletar_cdi() -> None:
    linhas = sgs(12, 800)
    if linhas:
        gravar("cdi_diario", [{"data": d.isoformat(), "taxa": round(v / 100, 8)} for d, v in linhas],
               meta={"title": "CDI diário", "description": "Taxa do CDI de cada dia útil nos últimos dois anos (Banco Central, SGS 12)."})


# ---------------------------------------------------------------- notícias
BUSCAS = [
    # (consulta no Google Notícias, categoria)
    ("Ibovespa fechamento", "Macro Brasil"),
    ("Copom OR Selic OR IPCA OR \"arcabouço fiscal\"", "Macro Brasil"),
    ("\"juros futuros\" OR \"Tesouro Direto\" OR debêntures OR \"risco-país\"", "Juros, bonds e crédito"),
    ("fusão OR aquisição OR \"oferta pública\" empresa brasileira", "M&A"),
    ("Fed OR Treasuries OR \"Wall Street\" OR \"S&P 500\"", "Global"),
    ("\"minério de ferro\" OR petróleo OR cobre preço", "Commodities"),
]
FEEDS = [("https://www.infomoney.com.br/feed/", "InfoMoney")]
TEMAS = [
    ("M&A", ["fusao", "aquisicao", "adquire", "incorporacao", "m&a", "oferta publica de aquisicao"]),
    ("Juros, bonds e crédito", ["juros futuros", "tesouro direto", "debenture", "debentures", "risco-pais", "rating", "curva de juros", "emissao de divida", "bonds"]),
    ("Commodities", ["minerio de ferro", "petroleo", "brent", "cobre", "commodities", "commodity", "siderurgia"]),
    ("Global", ["fed", "federal reserve", "treasuries", "treasury", "wall street", "s&p 500", "nasdaq", "payroll", "bce", "dow jones"]),
    ("Macro Brasil", ["ibovespa", "copom", "selic", "ipca", "inflacao", "arcabouco fiscal", "dolar", "pib", "boletim focus", "banco central"]),
]


def rss(url: str) -> list[dict]:
    raiz = ET.fromstring(baixar(url, 30))
    itens = []
    for it in raiz.iter("item"):
        titulo = html.unescape((it.findtext("title") or "").strip())
        link = (it.findtext("link") or "").strip()
        desc = re.sub(r"<[^>]+>", " ", html.unescape(it.findtext("description") or ""))
        desc = re.sub(r"\s+", " ", desc).strip()
        fonte = (it.findtext("source") or "").strip()
        quando = it.findtext("pubDate")
        try:
            data = email.utils.parsedate_to_datetime(quando).astimezone(TZ) if quando else agora
        except Exception:
            data = agora
        if fonte and titulo.endswith(" - " + fonte):
            titulo = titulo[: -len(fonte) - 3]
        itens.append({"titulo": titulo, "url": link, "resumo": desc, "fonte": fonte, "quando": data})
    return itens


CONSULTA_ATIVO = {
    "VALE3": "VALE3 OR \"mineradora Vale\" OR \"ações da Vale\"",
    "ITUB4": "ITUB4 OR \"Itaú Unibanco\"",
    "BBAS3": "BBAS3 OR \"Banco do Brasil\" ações",
    "GGBR4": "GGBR4 OR Gerdau",
    "SPXI11": "\"S&P 500\" \"Wall Street\"",
}
# nome da empresa no texto (sensível a maiúsculas) que, junto com um termo de mercado, indica o ativo
NOME_ATIVO = {"VALE3": r"\bVale\b(?! a pena)", "ITUB4": r"\bItaú\b", "BBAS3": r"\bBanco do Brasil\b|\bBB\b",
              "GGBR4": r"\bGerdau\b", "SPXI11": r"\bS&P 500\b"}
MERCADO_TERMOS = re.compile(r"\b(aç(ão|ões)|bolsa|ibovespa|b3|dividend\w*|jcp|lucro|balanço|resultado|minério|mineradora|"
                            r"preço-alvo|recomenda\w*|papéis|investidor\w*|mercado|trimestre|banco|siderúrgica|aço|wall street|índice)\b", re.I)
FONTES_BOAS = ["infomoney", "valor", "money times", "exame", "estadão", "estadao", "folha", "o globo", "globo", "g1", "cnn",
               "bloomberg", "reuters", "investnews", "seu dinheiro", "e-investidor", "brazil journal", "pipeline", "neofeed",
               "bp money", "bpmoney", "suno", "mais retorno", "poder360", "uol", "época negócios", "forbes", "veja", "btg",
               "xp ", "investing.com", "cnbc", "agência brasil", "agencia brasil", "istoé dinheiro", "istoe dinheiro",
               "o especialista", "investidor10", "spacemoney", "times brasil", "cnn brasil", "metrópoles", "jota",
               "valor investe", "the shift", "financial times", "wall street journal", "axios", "ap news", "bmc news"]
TITULO_LIXO = re.compile(r"cotação e indicadores|resultados, dividendos|ao vivo|horóscopo|loteria|mega-sena|futebol", re.I)


def fonte_boa(fonte: str) -> bool:
    f = fonte.lower()
    return any(k in f for k in FONTES_BOAS)


def ativos_citados(texto: str) -> list[str]:
    achados = []
    tem_mercado = bool(MERCADO_TERMOS.search(texto))
    for tk in CARTEIRA:
        if re.search(r"\b" + tk + r"\b", texto, re.I):
            achados.append(tk)
        elif tem_mercado and tk in NOME_ATIVO and re.search(NOME_ATIVO[tk], texto):
            achados.append(tk)
    return achados


def tema(texto: str, padrao: str) -> str:
    t = sem_acento(texto)
    for cat, chaves in TEMAS:
        if any(re.search(r"(?<![a-z0-9])" + re.escape(k.strip()) + r"(?![a-z0-9])", t) for k in chaves):
            return cat
    return padrao


def limpar_resumo(txt: str) -> str:
    """Tira restos de HTML (atributos, links) que alguns feeds deixam na descrição."""
    t = txt or ""
    if re.search(r'=\s*"|/>|data-[a-z-]+=', t):
        t = re.split(r'/?>', t)[-1] if ">" in t else ""
    t = re.sub(r"https?://\S+", "", t)
    t = re.sub(r"\s+", " ", t).strip(" \"'")
    return t if len(t) >= 20 else ""


def parecidas(a: str, b: str) -> bool:
    """Duas manchetes que contam a mesma coisa com palavras quase iguais."""
    import difflib
    a, b = sem_acento(a), sem_acento(b)
    return difflib.SequenceMatcher(None, a, b).ratio() >= 0.78


def chave(titulo: str) -> str:
    return re.sub(r"[^a-z0-9]", "", sem_acento(titulo))[:70]


def coletar_noticias() -> None:
    brutas: list[tuple[dict, str]] = []
    for tk in CARTEIRA:
        q = CONSULTA_ATIVO.get(tk, f"{tk} OR \"{NOMES.get(tk, tk)}\" ações")
        brutas += [(x, "Meus ativos") for x in rss_google(q)]
    for q, cat in BUSCAS:
        brutas += [(x, cat) for x in rss_google(q)]
    for url, nome in FEEDS:
        try:
            brutas += [({**x, "fonte": x["fonte"] or nome}, "") for x in rss(url)]
        except Exception as e:
            log.append(f"feed {nome}: {e}")

    limite = agora - dt.timedelta(days=3)
    novas: dict[str, dict] = {}
    for x, cat in brutas:
        if x["quando"] < limite or not x["titulo"] or TITULO_LIXO.search(x["titulo"]):
            continue
        if x["fonte"] and not fonte_boa(x["fonte"]):
            continue
        texto = x["titulo"] + " " + x["resumo"]
        ativos = ativos_citados(texto)
        # a categoria vem do texto, não da busca: sem ativo nem tema conhecido, a notícia fica de fora
        categoria = "Meus ativos" if ativos else tema(texto, "")
        if not categoria:
            continue  # feed geral sem tema que interesse
        k = chave(x["titulo"])
        if k in novas:
            continue
        resumo = limpar_resumo(x["resumo"])
        if not resumo or sem_acento(resumo).startswith(sem_acento(x["titulo"])[:40]):
            resumo = ""
        novas[k] = {
            "categoria": categoria, "data": x["quando"].date().isoformat(), "titulo": x["titulo"],
            "resumo": resumo[:280], "impacto": "", "ativos": ",".join(ativos),
            "relevancia": "alta" if ativos else "media", "fonte": x["fonte"] or "Google Notícias", "url": x["url"],
            "auto": True, "hora": x["quando"].strftime("%H:%M"),
        }

    atuais = ler("noticias")
    corte = (hoje - dt.timedelta(days=14)).isoformat()
    manuais = [n for n in atuais if not n.get("auto") and str(n.get("data")) >= corte]
    antigas_auto = [n for n in atuais if n.get("auto") and str(n.get("data")) >= (hoje - dt.timedelta(days=5)).isoformat()]
    vistos = {chave(n["titulo"]) for n in manuais}
    juntas: dict[str, dict] = {}
    for n in antigas_auto + list(novas.values()):
        k = chave(n["titulo"])
        if k not in vistos:
            juntas[k] = n
    auto = sorted(juntas.values(), key=lambda n: (n["data"], n.get("hora", "")), reverse=True)
    # no máximo 12 por categoria e 70 no total
    por_cat: dict[str, int] = {}
    escolhidas = []
    for n in auto:
        if por_cat.get(n["categoria"], 0) >= 12:
            continue
        if any(parecidas(n["titulo"], e["titulo"]) for e in escolhidas + manuais[:60]):
            continue
        por_cat[n["categoria"]] = por_cat.get(n["categoria"], 0) + 1
        escolhidas.append(n)
    final = sorted(manuais + escolhidas[:70], key=lambda n: (n["data"], n.get("hora", "")), reverse=True)
    gravar("noticias", final)


def rss_google(q: str) -> list[dict]:
    url = "https://news.google.com/rss/search?" + urllib.parse.urlencode({"q": q + " when:2d", "hl": "pt-BR", "gl": "BR", "ceid": "BR:pt-419"})
    try:
        return rss(url)[:15]
    except Exception as e:
        log.append(f"Google Notícias '{q}': {e}")
        return []


# ---------------------------------------------------------------- Focus
def focus(indicador: str, ano: int) -> list[tuple[dt.date, float]]:
    filtro = f"Indicador eq '{indicador}' and DataReferencia eq '{ano}' and baseCalculo eq 0"
    q = urllib.parse.quote
    url = ("https://olinda.bcb.gov.br/olinda/servico/Expectativas/versao/v1/odata/ExpectativasMercadoAnuais?"
           f"$filter={q(filtro)}&$orderby={q('Data desc')}&$top=10&$select=Data,Mediana&$format=json")
    linhas = json.loads(baixar(url)).get("value", [])
    return [(dt.date.fromisoformat(x["Data"][:10]), float(x["Mediana"])) for x in linhas]


def coletar_focus() -> None:
    ano = hoje.year if hoje.month < 12 or hoje.day < 20 else hoje.year + 1
    pedidos = [
        ("IPCA", ano, f"IPCA {ano}", "pct", 0.01), ("IPCA", ano + 1, f"IPCA {ano + 1}", "pct", 0.01),
        ("Selic", ano, f"Selic fim de {ano}", "pct", 0.01), ("Câmbio", ano, f"Dólar fim de {ano}", "brl", 1),
        ("PIB Total", ano, f"PIB {ano}", "pct", 0.01),
    ]
    novos = []
    for ind, a, nome, fmt, k in pedidos:
        try:
            serie = focus(ind, a)
        except Exception as e:
            log.append(f"Focus {nome}: {e}")
            continue
        if not serie:
            continue
        d, v = serie[0]
        antes = next((x for x in serie if (d - x[0]).days >= 7), None)
        nota = ""
        if antes:
            nota = "Semana anterior: " + (num_br(antes[1], 2) + "%" if fmt == "pct" else "R$ " + num_br(antes[1], 2))
        novos.append({"grupo": "Expectativas (Focus)", "indicador": nome, "valor": round(v * k, 4), "formato": fmt,
                      "variacao": None, "data": d.isoformat(), "nota": nota, "fonte": "Banco Central (Focus)",
                      "url": "https://www.bcb.gov.br/publicacoes/focus"})
    if not novos:
        return
    ind = ler("indicadores")
    pos = next((i for i, x in enumerate(ind) if x["grupo"] == "Expectativas (Focus)"), len(ind))
    resto = [x for x in ind if x["grupo"] != "Expectativas (Focus)"]
    gravar("indicadores", resto[:pos] + novos + resto[pos:])


# ---------------------------------------------------------------- Tesouro Direto
TESOURO_CSV = ("https://www.tesourotransparente.gov.br/ckan/dataset/df56aa42-484a-4a59-8184-7676580c81e3/"
               "resource/796d2059-14e9-44e3-80c9-2d9e30b405c1/download/PrecoTaxaTesouroDireto.csv")


def coletar_tesouro() -> None:
    df = pd.read_csv(io.BytesIO(baixar(TESOURO_CSV, 180)), sep=";", decimal=",", encoding="latin-1")
    df.columns = [sem_acento(c).strip().replace(" ", "_") for c in df.columns]
    df["base"] = pd.to_datetime(df["data_base"], format="%d/%m/%Y")
    df["venc"] = pd.to_datetime(df["data_vencimento"], format="%d/%m/%Y")
    ultimo = df["base"].max()
    dia = df[(df["base"] == ultimo) & (df["venc"] > ultimo)].sort_values(["tipo_titulo", "venc"])
    curva = [{"tipo": r.tipo_titulo, "vencimento": r.venc.date().isoformat(), "anos": round((r.venc - ultimo).days / 365.25, 2),
              "taxa_compra": None if pd.isna(r.taxa_compra_manha) or r.taxa_compra_manha == 0 else round(float(r.taxa_compra_manha) / 100, 5),
              "taxa_venda": None if pd.isna(r.taxa_venda_manha) else round(float(r.taxa_venda_manha) / 100, 5),
              "pu_compra": None if pd.isna(r.pu_compra_manha) or r.pu_compra_manha == 0 else round(float(r.pu_compra_manha), 2),
              "data": ultimo.date().isoformat()} for r in dia.itertuples()]
    gravar("tesouro", curva, meta={"title": "Tesouro Direto (taxas do dia)",
                                   "description": "Taxa de cada título do Tesouro Direto no último dia publicado pelo Tesouro Transparente."})

    # referências: IPCA+ e Prefixado sem cupom mais próximos de 2032 e 2029
    def ref(tipo: str, ano: int):
        sub = dia[dia["tipo_titulo"] == tipo]
        if sub.empty:
            return None
        return sub.iloc[(sub["venc"].dt.year - ano).abs().argsort().iloc[0]]

    refs = {"Tesouro IPCA+": ref("Tesouro IPCA+", 2032), "Tesouro Prefixado": ref("Tesouro Prefixado", 2029)}
    corte = ultimo - pd.Timedelta(days=370)
    hist = []
    for nome, r in refs.items():
        if r is None:
            continue
        s = df[(df["tipo_titulo"] == nome) & (df["venc"] == r.venc) & (df["base"] >= corte)].sort_values("base")
        rotulo = f"{nome} {r.venc.year}"
        hist += [{"titulo": rotulo, "data": b.date().isoformat(), "taxa": round(float(t) / 100, 5)}
                 for b, t in zip(s["base"], s["taxa_venda_manha"]) if not pd.isna(t)]
    gravar("tesouro_hist", hist, meta={"title": "Tesouro Direto (histórico)",
                                       "description": "Um ano de taxas do IPCA+ e do Prefixado de referência."})

    # taxas_rf e indicadores
    trf = ler("taxas_rf")
    for row in trf:
        alvo = "Tesouro IPCA+" if row["titulo"].startswith("Tesouro IPCA") else "Tesouro Prefixado" if row["titulo"].startswith("Tesouro Prefixado") else None
        r = refs.get(alvo) if alvo else None
        if r is None or pd.isna(r.taxa_venda_manha):
            continue
        row.update(titulo=f"{alvo} {r.venc.year}", taxa=round(float(r.taxa_venda_manha) / 100, 4), data=ultimo.date().isoformat(),
                   nota="Taxa da manhã no Tesouro Direto", fonte="Tesouro Transparente")
    try:
        cdi = sgs(4389, 20)
        selic = sgs(432, 60)
        for row in trf:
            if row["titulo"] == "CDI" and cdi:
                row.update(taxa=round(cdi[-1][1] / 100, 4), data=cdi[-1][0].isoformat(), nota="CDI anualizado (base 252)", fonte="Banco Central (SGS 4389)")
            if row["titulo"] == "Selic" and selic:
                row.update(taxa=round(selic[-1][1] / 100, 4), data=selic[-1][0].isoformat(), nota="Meta definida pelo Copom", fonte="Banco Central (SGS 432)")
    except Exception as e:
        log.append(f"SGS para taxas_rf: {e}")
    gravar("taxas_rf", trf)

    ind = ler("indicadores")
    r = refs.get("Tesouro IPCA+")
    for row in ind:
        if row["indicador"] == "Tesouro IPCA+" and r is not None:
            row.update(valor=round(float(r.taxa_venda_manha) / 100, 4), data=ultimo.date().isoformat(),
                       nota=f"IPCA+ {r.venc.year}, taxa da manhã", fonte="Tesouro Transparente",
                       url="https://www.tesourodireto.com.br/titulos/precos-e-taxas.htm")
    gravar("indicadores", ind)


# ---------------------------------------------------------------- resumo automático
def montar_resumo() -> None:
    ind = {x["indicador"]: x for x in ler("indicadores")}
    pos = ler("posicoes")
    hist = ler("historico_patrimonio")
    if not pos:
        return
    ib, usd, spx = ind.get("Ibovespa"), ind.get("Dólar"), ind.get("S&P 500")
    data = max(str(p.get("cotado_em", ""))[:10] for p in pos)
    parcial = any("Parcial" in str(p.get("fonte_cotacao", "")) for p in pos)
    frases = []

    def verbo(v: float, sobe: str, cai: str, subiu: str, caiu: str) -> str:
        return (sobe if v >= 0 else cai) if parcial else (subiu if v >= 0 else caiu)

    def mov(v: float) -> str:
        return pct_br(abs(v)).lstrip("+")

    if ib and ib.get("variacao") is not None:
        frases.append(f"O Ibovespa {verbo(ib['variacao'], 'sobe', 'cai', 'subiu', 'caiu')} {mov(ib['variacao'])}, a {num_br(ib['valor'], 0)} pontos.")
    if usd and usd.get("variacao") is not None:
        frases.append(f"O dólar {verbo(usd['variacao'], 'sobe', 'cai', 'subiu', 'caiu')} {mov(usd['variacao'])}, a R$ {num_br(usd['valor'], 3)}.")
    if spx and spx.get("variacao") is not None:
        frases.append(f"Nos EUA, o S&P 500 {verbo(spx['variacao'], 'avança', 'recua', 'avançou', 'recuou')} {mov(spx['variacao'])}.")
    com_var = [p for p in pos if p.get("variacao_dia") is not None]
    if com_var:
        melhor = max(com_var, key=lambda p: p["variacao_dia"])
        pior = min(com_var, key=lambda p: p["variacao_dia"])
        frases.append(f"Na carteira, o melhor do dia {'é' if parcial else 'foi'} {melhor['ativo']} ({pct_br(melhor['variacao_dia'])}) e o pior, {pior['ativo']} ({pct_br(pior['variacao_dia'])}).")
    if hist:
        h = hist[-1]
        res = h["patrimonio"] - h["aplicado"]
        frases.append(f"O patrimônio em ações e ETF está em R$ {num_br(h['patrimonio'])}, {'+' if res >= 0 else '−'}R$ {num_br(abs(res))} "
                      f"({pct_br(res / h['aplicado'] if h['aplicado'] else 0)}) desde a compra.")
    sel = ind.get("Selic")
    if sel:
        frases.append(f"Selic em {num_br(sel['valor'] * 100)}% ao ano.")
    if ib and ib.get("variacao") is not None:
        titulo = (f"{'Parcial' if parcial else 'Fechamento'}: Ibovespa {pct_br(ib['variacao'])}"
                  + (f", dólar {pct_br(usd['variacao'])}" if usd and usd.get('variacao') is not None else "")
                  + (f", S&P {pct_br(spx['variacao'])}" if spx and spx.get('variacao') is not None else ""))
    else:
        titulo = "Resumo do mercado"
    gravar("resumo_mercado", [{"data": data, "titulo": titulo, "texto": " ".join(frases),
                               "auto": True, "hora": agora.strftime("%H:%M")}])


# ---------------------------------------------------------------- execução
passo("candles", coletar_precos)
passo("CDI diário", coletar_cdi)
passo("proventos e indicadores", coletar_proventos_e_indicadores)
passo("mapa do Ibovespa", coletar_mapa)
passo("notícias", coletar_noticias)
passo("Focus", coletar_focus)
passo("Tesouro", coletar_tesouro)
passo("resumo", montar_resumo)

if tocados and not DRY:
    meta = ler("_datasets")
    carimbo = agora.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    for nome in tocados:
        if nome.startswith("precos/"):
            continue
        if nome not in meta and nome in novos_meta:
            meta[nome] = {**novos_meta[nome], "file": f"{nome}.json"}
        if nome in meta:
            meta[nome]["updated"] = {"at": carimbo, "by": "GitHub Actions (coleta automática)"}
    (DATA / "_datasets.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")

print("Bases atualizadas:", ", ".join(sorted(t for t in tocados if not t.startswith("precos/"))) or "nenhuma")
print("Candles:", sum(1 for t in tocados if t.startswith("precos/")), "arquivos")
for linha in log:
    print("-", linha)
