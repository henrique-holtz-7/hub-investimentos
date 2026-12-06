"""Registra no hub o que foi preenchido num formulário de issue do GitHub.

Formulários (pasta .github/ISSUE_TEMPLATE): compra ou venda, renda fixa, acompanhar ativo, nota no diário.
Roda no GitHub Actions quando o dono do repositório abre a issue; grava em data/ e escreve a resposta
em resposta.md (o workflow comenta na issue e a fecha).
"""

from __future__ import annotations

import csv
import datetime as dt
import json
import os
import re
import sys
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
TZ = ZoneInfo("America/Sao_Paulo")
hoje = dt.datetime.now(TZ).date()
RESPOSTA = ROOT / "resposta.md"


class Erro(Exception):
    pass


def ler(nome: str):
    return json.loads((DATA / f"{nome}.json").read_text(encoding="utf-8"))


def gravar(nome: str, dados) -> None:
    (DATA / f"{nome}.json").write_text(json.dumps(dados, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


def carimbar(*nomes: str) -> None:
    meta = ler("_datasets")
    at = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    for n in nomes:
        if n in meta:
            meta[n]["updated"] = {"at": at, "by": "Henrique (formulário no GitHub)"}
    gravar("_datasets", meta)


def campos(corpo: str) -> dict[str, str]:
    """Lê o corpo de um formulário de issue ('### Rótulo' seguido do valor)."""
    out = {}
    partes = re.split(r"^###\s+(.+?)\s*$", corpo or "", flags=re.M)
    for i in range(1, len(partes) - 1, 2):
        v = partes[i + 1].strip()
        out[partes[i].strip().lower()] = "" if v in ("_No response_", "None") else v
    return out


def achar(c: dict, inicio: str) -> str:
    for k, v in c.items():
        if k.startswith(inicio.lower()):
            return v
    return ""


def numero(txt: str, nome: str, obrigatorio=True) -> float | None:
    t = (txt or "").strip().replace("R$", "").replace(" ", "")
    if not t:
        if obrigatorio:
            raise Erro(f"Faltou {nome}.")
        return None
    if "," in t:
        t = t.replace(".", "").replace(",", ".")
    try:
        return float(t)
    except ValueError:
        raise Erro(f"Não entendi {nome}: \"{txt}\". Use números como 38,50.")


def data(txt: str, padrao: dt.date | None = None) -> str | None:
    t = (txt or "").strip()
    if not t:
        return padrao.isoformat() if padrao else None
    for fmt in ("%d/%m/%Y", "%d/%m/%y", "%Y-%m-%d", "%d-%m-%Y"):
        try:
            return dt.datetime.strptime(t, fmt).date().isoformat()
        except ValueError:
            pass
    raise Erro(f"Não entendi a data \"{txt}\". Use dd/mm/aaaa.")


def ticker(txt: str) -> str:
    t = re.sub(r"[^A-Za-z0-9]", "", (txt or "").upper()).removesuffix("SA")
    if not re.fullmatch(r"[A-Z]{4}\d{1,2}[A-Z]?", t):
        raise Erro(f"\"{txt}\" não parece um ticker da B3 (exemplo: ITUB4, BOVA11).")
    return t


def brl(v: float) -> str:
    return "R$ " + f"{v:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")


# ---------------------------------------------------------------- tipos de formulário
def operacao(c: dict) -> str:
    tipo = achar(c, "tipo")
    tk = ticker(achar(c, "ativo"))
    qtd = numero(achar(c, "quantidade"), "a quantidade")
    preco = numero(achar(c, "preço"), "o preço")
    custos = numero(achar(c, "custos"), "os custos", obrigatorio=False) or 0.0
    quando = data(achar(c, "data"), hoje)
    revisar = data(achar(c, "revisar"))
    motivo = achar(c, "por que")
    if qtd <= 0 or preco <= 0:
        raise Erro("Quantidade e preço precisam ser maiores que zero.")
    posicoes = ler("posicoes")
    p = next((x for x in posicoes if x["ativo"] == tk), None)
    if tipo.startswith("Compra"):
        if p:
            q0, pm0 = float(p["quantidade"]), float(p["preco_medio"])
            p["quantidade"] = q0 + qtd if (q0 + qtd) % 1 else int(q0 + qtd)
            p["preco_medio"] = round((q0 * pm0 + qtd * preco + custos) / (q0 + qtd), 4)
            msg = f"Compra registrada: {qtd:g} {tk} a {brl(preco)}. Agora você tem {p['quantidade']:g}, com preço médio de {brl(p['preco_medio'])}."
        else:
            classe = achar(c, "classe") or ("Exterior" if tk in ("SPXI11", "IVVB11") else "Ações BR")
            posicoes.append({"ativo": tk, "nome": tk, "classe": classe, "corretora": posicoes[0].get("corretora", "") if posicoes else "",
                             "quantidade": int(qtd) if qtd % 1 == 0 else qtd, "preco_medio": round((qtd * preco + custos) / qtd, 4),
                             "preco_atual": preco, "cotado_em": f"{quando}T18:00:00-03:00", "data_compra": quando,
                             "fonte_cotacao": "Preço da compra; a cotação entra na próxima atualização"})
            msg = (f"Ativo novo na carteira: {qtd:g} {tk} a {brl(preco)} ({classe}). A cotação, os candles e os indicadores entram na atualização que "
                   f"começa agora. Se quiser um alvo para ele na alocação, me peça (ou edite data/alocacao_alvo.json).")
        tipo_curto = "C"
    else:
        if not p:
            raise Erro(f"Você não tem {tk} na carteira para vender.")
        q0 = float(p["quantidade"])
        if qtd > q0 + 1e-9:
            raise Erro(f"Você tem {q0:g} {tk}; não dá para vender {qtd:g}.")
        resultado = (preco - float(p["preco_medio"])) * qtd - custos
        if abs(q0 - qtd) < 1e-9:
            posicoes = [x for x in posicoes if x["ativo"] != tk]
            msg = f"Venda registrada: {qtd:g} {tk} a {brl(preco)}. A posição foi zerada."
        else:
            p["quantidade"] = q0 - qtd if (q0 - qtd) % 1 else int(q0 - qtd)
            msg = f"Venda registrada: {qtd:g} {tk} a {brl(preco)}. Restam {p['quantidade']:g}, preço médio mantido em {brl(float(p['preco_medio']))}."
        msg += f" Resultado da venda: {'+' if resultado >= 0 else '−'}{brl(abs(resultado))} (entra no cálculo de IR da aba Ferramentas)."
        tipo_curto = "V"
    gravar("posicoes", posicoes)
    ops = ler("operacoes")
    ops.append({"data": quando, "ativo": tk, "tipo": tipo_curto, "quantidade": qtd if qtd % 1 else int(qtd), "preco": preco,
                "custos": custos, "motivo": motivo or "", "revisar_em": revisar})
    gravar("operacoes", ops)
    carimbar("posicoes", "operacoes")
    return msg


def renda_fixa(c: dict) -> str:
    arq = DATA / "renda_fixa.csv"
    with open(arq, encoding="utf-8") as f:
        leitor = csv.DictReader(f)
        cols = leitor.fieldnames or ["titulo", "categoria", "taxa_texto", "vencimento", "valor_aplicado", "valor_atual"]
        linhas = list(leitor)
    titulo = achar(c, "título").strip()
    if not titulo:
        raise Erro("Faltou o nome do título.")
    aplicado = numero(achar(c, "valor aplicado"), "o valor aplicado")
    atual = numero(achar(c, "valor atual"), "o valor atual", obrigatorio=False)
    atual = aplicado if atual is None else atual
    existente = next((l for l in linhas if l["titulo"].strip().lower() == titulo.lower()), None)
    if atual == 0:
        if not existente:
            raise Erro(f"Não achei \"{titulo}\" na renda fixa para remover.")
        linhas = [l for l in linhas if l is not existente]
        msg = f"{titulo} saiu da renda fixa (resgate total)."
    else:
        nova = {"titulo": titulo, "categoria": achar(c, "categoria"), "taxa_texto": achar(c, "taxa"),
                "vencimento": data(achar(c, "vencimento")) or "", "valor_aplicado": f"{aplicado:.2f}", "valor_atual": f"{atual:.2f}"}
        if existente:
            existente.update(nova)
            msg = f"{titulo} atualizado: aplicado {brl(aplicado)}, valor atual {brl(atual)}."
        else:
            linhas.append(nova)
            msg = f"{titulo} entrou na renda fixa: aplicado {brl(aplicado)}, valor atual {brl(atual)}."
    with open(arq, "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=cols)
        w.writeheader()
        w.writerows(linhas)
    carimbar("renda_fixa")
    return msg


def acompanhar(c: dict) -> str:
    tk = ticker(achar(c, "ativo"))
    lista = ler("watchlist")
    if achar(c, "o que fazer").startswith("Parar"):
        if not any(w["ativo"] == tk for w in lista):
            raise Erro(f"{tk} não estava na lista de acompanhamento.")
        gravar("watchlist", [w for w in lista if w["ativo"] != tk])
        return f"{tk} saiu da lista de acompanhamento."
    if any(w["ativo"] == tk for w in lista):
        return f"{tk} já estava na lista de acompanhamento."
    lista.append({"ativo": tk, "nome": achar(c, "nome") or tk, "nota": achar(c, "nota")})
    gravar("watchlist", lista)
    return f"{tk} entrou na lista de acompanhamento. Os candles aparecem na aba Ativo depois da atualização que começa agora."


def nota(c: dict) -> str:
    assunto = achar(c, "assunto").strip()
    texto = achar(c, "anotação").strip()
    if not assunto or not texto:
        raise Erro("Faltou o assunto ou a anotação.")
    ops = ler("operacoes")
    ops.append({"data": hoje.isoformat(), "ativo": assunto, "tipo": "Nota", "quantidade": 0, "preco": None, "custos": 0,
                "motivo": texto, "revisar_em": data(achar(c, "revisar"))})
    gravar("operacoes", ops)
    carimbar("operacoes")
    return f"Anotado no diário: {assunto}."


def main() -> int:
    evento = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text(encoding="utf-8"))
    issue = evento["issue"]
    rotulos = {l["name"] for l in issue.get("labels", [])}
    c = campos(issue.get("body") or "")
    try:
        if "operacao" in rotulos:
            msg = operacao(c)
        elif "renda-fixa" in rotulos:
            msg = renda_fixa(c)
        elif "acompanhar" in rotulos:
            msg = acompanhar(c)
        elif "nota" in rotulos:
            msg = nota(c)
        else:
            raise Erro("Formulário desconhecido.")
        RESPOSTA.write_text("✅ " + msg + "\n\nO site atualiza em 1 ou 2 minutos.\n", encoding="utf-8")
        return 0
    except Erro as e:
        RESPOSTA.write_text("❌ Não registrei nada: " + str(e) + "\n\nAbra um formulário novo com a correção.\n", encoding="utf-8")
        return 2


if __name__ == "__main__":
    sys.exit(main())
