"""Balanços e fatos relevantes das empresas do Ibovespa, direto dos dados abertos da CVM.

- data/balancos/<ATIVO>.json  até 5 anos de trimestres e anos (DRE, balanço e caixa), em R$ milhões
- data/balancos/_ltm.json     últimos 12 meses de cada empresa (usado por universo.py)
- data/fatos.json             fatos relevantes, comunicados e avisos dos últimos 120 dias

Fontes: ITR, DFP, FCA e IPE em https://dados.cvm.gov.br. Sem IA.
Uso: python scripts/cvm.py [--so-fatos]
"""

from __future__ import annotations

import datetime as dt
import io
import json
import re
import sys
import unicodedata
import urllib.error
import urllib.request
import zipfile
from pathlib import Path
from zoneinfo import ZoneInfo

import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
TZ = ZoneInfo("America/Sao_Paulo")
agora = dt.datetime.now(TZ)
hoje = agora.date()
BASE = "https://dados.cvm.gov.br/dados/CIA_ABERTA/DOC"
SO_FATOS = "--so-fatos" in sys.argv
log: list[str] = []
acoes: dict[str, tuple] = {}  # CNPJ -> (data, ações em circulação; a escala varia por empresa)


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


def carimbar(nome: str, titulo: str, descricao: str, horas: int) -> None:
    meta = ler("_datasets", {})
    m = meta.setdefault(nome, {})
    m.update(title=titulo, description=descricao, file=f"{nome}.json", staleAfterHours=horas,
             updated={"at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "by": "GitHub Actions (CVM)"})
    gravar("_datasets", meta)


def sem_acento(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", str(s)) if unicodedata.category(c) != "Mn").lower()


def zip_cvm(doc: str, ano: int) -> zipfile.ZipFile | None:
    url = f"{BASE}/{doc.upper()}/DADOS/{doc}_cia_aberta_{ano}.zip"
    for tentativa in range(3):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (hub-investimentos)"})
            with urllib.request.urlopen(req, timeout=180) as r:
                return zipfile.ZipFile(io.BytesIO(r.read()))
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            erro = e
        except Exception as e:
            erro = e
    log.append(f"{doc} {ano}: {erro}")
    return None


def csv(z: zipfile.ZipFile, nome: str, cnpjs: set[str] | None = None, col: str = "CNPJ_CIA") -> pd.DataFrame:
    if nome not in z.namelist():
        return pd.DataFrame()
    partes = []
    with z.open(nome) as f:
        for p in pd.read_csv(f, sep=";", encoding="latin-1", dtype=str, chunksize=200_000, quoting=3, on_bad_lines="skip"):
            partes.append(p[p[col].isin(cnpjs)] if cnpjs is not None else p)
    return pd.concat(partes, ignore_index=True) if partes else pd.DataFrame()


# ---------------------------------------------------------------- quem é quem
def universo() -> list[str]:
    ts = [x["ticker"] for x in ler("mapa_ibov", [])]
    for base, campo in (("posicoes", "ativo"), ("radar", "ticker"), ("watchlist", "ativo")):
        ts += [x[campo] for x in ler(base, [])]
    return [t for t in dict.fromkeys(ts) if re.fullmatch(r"[A-Z0-9]{4}\d{1,2}", t)]


def mapa_cnpj(tickers: list[str]) -> dict[str, str]:
    achados: dict[str, str] = dict(ler("balancos/_cnpj", {}) or {})
    # empresas cujo código de negociação não aparece no cadastro da CVM
    raiz: dict[str, str] = {"BPAC": "30.306.294/0001-45", "MBRF": "03.853.896/0001-40", "CMIN": "08.902.291/0001-15", "CSNA": "33.042.730/0001-04"}
    for ano in (hoje.year - 1, hoje.year):
        z = zip_cvm("fca", ano)
        if not z:
            continue
        d = csv(z, f"fca_cia_aberta_valor_mobiliario_{ano}.csv")
        if d.empty:
            continue
        for _, r in d.iterrows():
            for cod in re.findall(r"[A-Z0-9]{4}\d{1,2}", str(r.get("Codigo_Negociacao", "")).upper()):
                achados[cod] = r["CNPJ_Companhia"]
                raiz[cod[:4]] = r["CNPJ_Companhia"]
    out = {}
    for t in tickers:
        c = achados.get(t) or raiz.get(t[:4])
        if c:
            out[t] = c
        else:
            log.append(f"sem CNPJ na CVM: {t}")
    gravar("balancos/_cnpj", out)
    return out


# ---------------------------------------------------------------- demonstrações
CONTAS = ["CNPJ_CIA", "DT_REFER", "VERSAO", "ESCALA_MOEDA", "ORDEM_EXERC", "DT_INI_EXERC", "DT_FIM_EXERC", "CD_CONTA", "DS_CONTA", "VL_CONTA"]


def carregar(cnpjs: set[str]) -> tuple[pd.DataFrame, dict]:
    quadros, recebidos = [], {}
    for ano in range(hoje.year - 5, hoje.year + 1):
        for doc in ("dfp", "itr"):
            z = zip_cvm(doc, ano)
            if not z:
                continue
            cab = csv(z, f"{doc}_cia_aberta_{ano}.csv", cnpjs)
            for _, r in cab.iterrows():
                k = (r["CNPJ_CIA"], r["DT_REFER"])
                # a primeira entrega é a que mexeu com o preço
                if k not in recebidos or str(r.get("DT_RECEB")) < recebidos[k][0]:
                    recebidos[k] = (str(r.get("DT_RECEB")), str(r.get("LINK_DOC", "")))
            cap = csv(z, f"{doc}_cia_aberta_composicao_capital_{ano}.csv", cnpjs)
            for _, r in cap.iterrows():
                try:
                    n = float(r["QT_ACAO_TOTAL_CAP_INTEGR"]) - float(r.get("QT_ACAO_TOTAL_TESOURO") or 0)
                except (KeyError, TypeError, ValueError):
                    continue
                if n > 0 and r["DT_REFER"] >= acoes.get(r["CNPJ_CIA"], ("",))[0]:
                    acoes[r["CNPJ_CIA"]] = (r["DT_REFER"], n)
            for dem in ("DRE", "BPA", "BPP", "DFC_MI", "DFC_MD"):
                for tipo in ("con", "ind"):
                    d = csv(z, f"{doc}_cia_aberta_{dem}_{tipo}_{ano}.csv", cnpjs)
                    if d.empty:
                        continue
                    if "DT_INI_EXERC" not in d:
                        d["DT_INI_EXERC"] = ""
                    d = d[d["ORDEM_EXERC"].map(sem_acento) == "ultimo"][CONTAS].copy()
                    d["dem"], d["tipo"], d["doc"] = dem[:3], tipo, doc
                    quadros.append(d)
    if not quadros:
        return pd.DataFrame(), recebidos
    d = pd.concat(quadros, ignore_index=True)
    d["VERSAO"] = pd.to_numeric(d["VERSAO"], errors="coerce").fillna(0)
    d["v"] = pd.to_numeric(d["VL_CONTA"], errors="coerce")
    d.loc[d["ESCALA_MOEDA"].map(sem_acento) == "mil", "v"] *= 1000
    d["v"] /= 1e6
    d["ds"] = d["DS_CONTA"].map(sem_acento)
    # há empresas que entregam o consolidado todo zerado: conta como inexistente
    chave = ["CNPJ_CIA", "DT_REFER", "doc", "tipo"]
    tem = d[d["dem"] == "DRE"].assign(a=lambda q: q["v"].abs()).groupby(chave)["a"].sum()
    zerados = tem[tem == 0].index
    if len(zerados):
        d = d[~pd.MultiIndex.from_frame(d[chave]).isin(zerados)]
    # fica com a versão mais nova de cada documento
    mx = d.groupby(["CNPJ_CIA", "DT_REFER", "doc", "dem", "tipo"])["VERSAO"].transform("max")
    return d[d["VERSAO"] == mx], recebidos


def soma(x: pd.DataFrame, mask) -> float | None:
    s = x.loc[mask, "v"].dropna()
    return float(s.sum()) if len(s) else None


def primeiro(x: pd.DataFrame, mask) -> float | None:
    s = x.loc[mask, "v"].dropna()
    return float(s.iloc[0]) if len(s) else None


def ler_dre(x: pd.DataFrame) -> dict:
    cd, ds = x["CD_CONTA"], x["ds"]
    nivel2 = cd.str.count(r"\.") == 1
    # alguns bancos repetem a linha da controladora zerada antes da verdadeira: vale a última que não é zero
    dono = x.loc[(x["v"] != 0) & ds.str.contains("atribuido a socios da empresa controladora|atribuido aos socios da empresa controladora|atribuido a socios da controladora", regex=True), ["CD_CONTA", "v"]].dropna().sort_values("CD_CONTA", kind="stable")
    lucro = float(dono["v"].iloc[-1]) if len(dono) else None
    total = primeiro(x, nivel2 & ds.str.contains(r"^lucro.*(?:consolidado|liquido).*periodo", regex=True))
    if total is None:
        total = primeiro(x, nivel2 & ds.str.contains(r"^(?:lucro|resultado).*do periodo", regex=True))
    if lucro is None or (lucro == 0 and total):
        lucro = total
    return {"receita": primeiro(x, cd == "3.01"), "bruto": primeiro(x, cd == "3.03"),
            "ebit": primeiro(x, nivel2 & ds.str.contains("antes do resultado financeiro")), "lucro": lucro}


def ler_dfc(x: pd.DataFrame) -> dict:
    cd, ds = x["CD_CONTA"], x["ds"]
    op, inv = cd.str.startswith("6.01.01"), cd.str.startswith("6.02.")
    da = soma(x, op & ds.str.contains("deprecia"))
    if da is None:
        da = soma(x, op & ds.str.contains("amortiza"))
    compra = inv & ds.str.contains("imobilizado|intangive|ativo de contrato|ativos de contrato|contratual") & ~ds.str.contains("venda|aliena|recebi|baixa") & (x["v"] < 0)
    return {"da": abs(da) if da is not None else None, "fco": primeiro(x, cd == "6.01"), "capex": soma(x, compra)}


def ler_balanco(a: pd.DataFrame, p: pd.DataFrame, financeira: bool) -> dict:
    out = {"ativo": primeiro(a, a["CD_CONTA"] == "1") if len(a) else None, "caixa": None, "divida": None, "pl": None}
    if len(p):
        cd, ds = p["CD_CONTA"], p["ds"]
        pl = primeiro(p, (cd.str.count(r"\.") == 1) & ds.str.startswith("patrimonio liquido"))
        minor = primeiro(p, ds.str.contains("nao controladores") & cd.str.startswith("2."))
        out["pl"] = pl - (minor or 0) if pl is not None else None
        if not financeira:
            d = [primeiro(p, cd == c) for c in ("2.01.04", "2.02.01")]
            if any(v is not None for v in d):
                out["divida"] = sum(v or 0 for v in d)
    if len(a) and not financeira:
        c = [primeiro(a, a["CD_CONTA"] == k) for k in ("1.01.01", "1.01.02")]
        out["caixa"] = sum(v or 0 for v in c)
    return out


def trimestral(por_periodo: dict[tuple[str, str], dict], campos: list[str]) -> dict[str, dict]:
    """Transforma períodos (3 meses e acumulados) em trimestres isolados, por diferença quando preciso."""
    out: dict[str, dict] = {}
    dias = lambda a, b: (dt.date.fromisoformat(b) - dt.date.fromisoformat(a)).days
    fins = sorted({f for _, f in por_periodo})
    for fim in fins:
        inis = sorted(i for i, f in por_periodo if f == fim)
        linha = {}
        for c in campos:
            curto = next((por_periodo[(i, fim)].get(c) for i in reversed(inis) if dias(i, fim) < 100), None)
            if curto is None:
                longo = inis[0]
                atual = por_periodo[(longo, fim)].get(c)
                ant = [f for i, f in por_periodo if i == longo and f < fim]
                if atual is not None and ant:
                    ult = max(ant)
                    prev = por_periodo[(longo, ult)].get(c)
                    if prev is not None and dias(ult, fim) < 100:
                        curto = atual - prev
            linha[c] = curto
        out[fim] = linha
    return out


def arred(d: dict) -> dict:
    return {k: (round(v, 2) if isinstance(v, float) else v) for k, v in d.items()}


def montar(t: str, c: str, x: pd.DataFrame, recebidos: dict) -> dict | None:
    """Trimestres, anos e últimos 12 meses de uma empresa, num só tipo de demonstração."""
    if not len(x[x["dem"] == "DRE"]):
        return None
    r301 = x.loc[(x["dem"] == "DRE") & (x["CD_CONTA"] == "3.01"), "ds"]
    desc = r301.iloc[-1] if len(r301) else ""
    fin = bool(re.search("intermediacao|seguro|premio", desc))
    dre, dfc = {}, {}
    for (ini, fim), g in x[x["dem"] == "DRE"].sort_values(["doc", "CD_CONTA"], kind="stable").groupby(["DT_INI_EXERC", "DT_FIM_EXERC"]):
        dre[(ini, fim)] = ler_dre(g[g["doc"] == g["doc"].iloc[0]])
    for (ini, fim), g in x[x["dem"] == "DFC"].sort_values(["doc", "CD_CONTA"], kind="stable").groupby(["DT_INI_EXERC", "DT_FIM_EXERC"]):
        dfc[(ini, fim)] = ler_dfc(g[g["doc"] == g["doc"].iloc[0]])
    qd = trimestral(dre, ["receita", "bruto", "ebit", "lucro"])
    qf = trimestral(dfc, ["da", "fco", "capex"])
    bal = {}
    for fim, g in x[x["dem"].isin(["BPA", "BPP"])].sort_values(["doc", "CD_CONTA"], kind="stable").groupby("DT_FIM_EXERC"):
        g = g[g["doc"] == g["doc"].iloc[0]]
        bal[fim] = ler_balanco(g[g["dem"] == "BPA"], g[g["dem"] == "BPP"], fin)
    tri = []
    for fim in sorted(qd):
        rec = recebidos.get((c, fim), (None, ""))
        l = {"fim": fim, "entregue": rec[0], "link": rec[1], **qd[fim], **qf.get(fim, {}), **bal.get(fim, {})}
        if (l.get("da") or 0) < 0:
            l["da"] = None
        l["ebitda"] = l["ebit"] + l["da"] if not fin and l.get("ebit") is not None and l.get("da") is not None else None
        if l["receita"] is not None or l["lucro"] is not None:
            tri.append(arred(l))
    tri = tri[-20:]
    if not tri:
        return None
    anos = []
    for (ini, fim), v in sorted(dre.items(), key=lambda k: k[0][1]):
        if (dt.date.fromisoformat(fim) - dt.date.fromisoformat(ini)).days > 350:
            f = dfc.get((ini, fim), {})
            l = {"fim": fim, **v, **f, **bal.get(fim, {})}
            l["ebitda"] = l["ebit"] + l["da"] if not fin and l.get("ebit") is not None and l.get("da") is not None else None
            anos.append(arred(l))
    ult = tri[-4:]
    ltm = {}
    if len(ult) == 4 and (dt.date.fromisoformat(ult[-1]["fim"]) - dt.date.fromisoformat(ult[0]["fim"])).days < 290:
        for k in ("receita", "bruto", "ebit", "lucro", "da", "fco", "capex", "ebitda"):
            vs = [q.get(k) for q in ult]
            ltm[k] = round(sum(vs), 2) if all(v is not None for v in vs) else None
        ant = tri[-8:-4]
        if len(ant) == 4:
            for k in ("receita", "lucro"):
                vs = [q.get(k) for q in ant]
                ltm[k + "_ant"] = round(sum(vs), 2) if all(v is not None for v in vs) else None
    for k in ("ativo", "caixa", "divida", "pl"):
        ltm[k] = tri[-1].get(k) if tri else None
    ltm["acoes"] = acoes.get(c, (None, None))[1]
    ltm["fim"] = tri[-1]["fim"] if tri else None
    ltm["entregue"] = tri[-1]["entregue"] if tri else None
    aviso = False
    if anos:
        q = [r["receita"] for r in tri if r["fim"][:4] == anos[-1]["fim"][:4]]
        aviso = len(q) == 4 and None not in q and bool(anos[-1]["receita"]) and abs(sum(q) / anos[-1]["receita"] - 1) > 0.1
    return {"ticker": t, "cnpj": c, "aviso": aviso, "tipo": "financeira" if fin else "empresa", "trimestres": tri, "anos": anos[-5:], "ltm": ltm}


def balancos() -> None:
    ts = universo()
    cnpj = mapa_cnpj(ts)
    d, recebidos = carregar(set(cnpj.values()))
    if d.empty:
        log.append("CVM não respondeu: balanços mantidos")
        return
    ltms, feitos = ler("balancos/_ltm", {}) or {}, {}
    for t, c in cnpj.items():
        try:
            if c in feitos:
                res = {**feitos[c], "ticker": t}
            else:
                x = d[d["CNPJ_CIA"] == c]
                # nunca mistura consolidado com individual: escolhe o que tem os 4 últimos trimestres completos
                opcoes = [o for o in (montar(t, c, x[x["tipo"] == k], recebidos) for k in ("con", "ind")) if o]
                if not opcoes:
                    log.append(f"{t}: sem demonstrações")
                    continue
                fim = max(o["trimestres"][-1]["fim"] for o in opcoes)
                res = next((o for o in opcoes if o["ltm"].get("lucro") is not None and o["trimestres"][-1]["fim"] == fim), opcoes[0])
                feitos[c] = res
            gravar(f"balancos/{t}", res, compacto=True)
            ltms[t] = {**res["ltm"], "tipo": res["tipo"]}
        except Exception as e:
            log.append(f"{t}: {type(e).__name__}: {e}")
    gravar("balancos/_ltm", {t: ltms[t] for t in ts if t in ltms})
    print("balanços:", len(feitos), "empresas,", len(ltms), "ativos")


# ---------------------------------------------------------------- fatos relevantes
def fatos() -> None:
    cnpj = ler("balancos/_cnpj") or mapa_cnpj(universo())
    por_cnpj: dict[str, list[str]] = {}
    for t, c in cnpj.items():
        por_cnpj.setdefault(c, []).append(t)
    corte = (hoje - dt.timedelta(days=120)).isoformat()
    linhas = []
    for ano in sorted({(hoje - dt.timedelta(days=120)).year, hoje.year}):
        z = zip_cvm("ipe", ano)
        if not z:
            continue
        d = csv(z, f"ipe_cia_aberta_{ano}.csv", set(por_cnpj), col="CNPJ_Companhia")
        for _, r in d.iterrows():
            cat, data = str(r.get("Categoria", "")), str(r.get("Data_Entrega", ""))[:10]
            if data < corte or sem_acento(cat) not in ("fato relevante", "comunicado ao mercado", "aviso aos acionistas"):
                continue
            assunto = next((str(r[k]).strip() for k in ("Assunto", "Especie", "Tipo") if k in r and pd.notna(r[k]) and str(r[k]).strip()), cat)
            linhas.append({"data": data, "ativos": ",".join(por_cnpj[r["CNPJ_Companhia"]]), "categoria": cat, "assunto": assunto[:220], "url": str(r.get("Link_Download", ""))})
    if not linhas:
        log.append("sem fatos novos da CVM")
        return
    vistos, unicos = set(), []
    for l in sorted(linhas, key=lambda x: (x["data"], x["categoria"]), reverse=True):
        k = (l["data"], l["ativos"], l["assunto"])
        if k not in vistos:
            vistos.add(k)
            unicos.append(l)
    gravar("fatos", unicos[:900], compacto=True)
    carimbar("fatos", "Fatos relevantes (CVM)", "Fatos relevantes, comunicados e avisos das empresas do Ibovespa nos últimos 120 dias, direto da CVM.", 96)
    print("fatos:", len(unicos), "| mais novo:", unicos[0]["data"])


if not SO_FATOS:
    balancos()
fatos()
for l in log:
    print("-", l)
