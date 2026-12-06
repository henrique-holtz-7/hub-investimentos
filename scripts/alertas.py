"""Alertas do Hub de investimentos no Telegram (roda no GitHub Actions depois das coletas).

Verifica, com os dados que já estão em data/:
- queda ou alta de 3% ou mais no dia num ativo da carteira
- ativo da carteira, do radar ou da lista de acompanhamento na máxima ou na mínima de 52 semanas
- ativo da carteira cruzando a média móvel de 200 pregões
- data-com de provento da carteira nos próximos 3 dias
- ativo 10% abaixo ou 15% acima do preço médio
- classe da carteira mais de 5 pontos fora da alocação-alvo

Cada alerta vai uma vez só (fica registrado em data/_alertas.json).
Envia pelo Telegram se as variáveis TELEGRAM_TOKEN e TELEGRAM_CHAT_ID existirem
(segredos do repositório); sem elas, só mostra no log.
Uso: python scripts/alertas.py [--dry-run] [--teste]
"""

from __future__ import annotations

import csv
import datetime as dt
import json
import os
import sys
import urllib.parse
import urllib.request
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
TZ = ZoneInfo("America/Sao_Paulo")
DRY = "--dry-run" in sys.argv
TESTE = "--teste" in sys.argv
agora = dt.datetime.now(TZ)
hoje = agora.date()
SITE = "https://henrique-holtz-7.github.io/hub-investimentos/"


def ler(nome: str, padrao=None):
    try:
        return json.loads((DATA / f"{nome}.json").read_text(encoding="utf-8"))
    except Exception:
        return padrao


def pct(v: float) -> str:
    return f"{v * 100:+.1f}%".replace(".", ",")


def brl(v: float) -> str:
    return "R$ " + f"{v:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")


posicoes = ler("posicoes", [])
carteira = [p["ativo"] for p in posicoes]
radar = [r["ticker"] for r in ler("radar", [])]
watch = [w["ativo"] for w in ler("watchlist", [])]
alertas: list[tuple[str, str]] = []  # (chave única, texto)


def add(chave: str, texto: str) -> None:
    alertas.append((chave, texto))


# --- variação do dia e distância do preço médio
for p in posicoes:
    v = p.get("variacao_dia")
    dia = str(p.get("cotado_em", ""))[:10]
    parcial = "Parcial" in str(p.get("fonte_cotacao", ""))
    if v is not None and abs(v) >= 0.03:
        add(f"dia:{p['ativo']}:{dia}:{'q' if v < 0 else 'a'}",
            f"{'🔻' if v < 0 else '🔺'} <b>{p['ativo']}</b> {'cai' if v < 0 else 'sobe'} {pct(v)} {'agora' if parcial else 'no dia'}, a {brl(p['preco_atual'])}.")
    pm, pa = float(p["preco_medio"]), float(p["preco_atual"])
    r = pa / pm - 1
    if r <= -0.10:
        add(f"pm:{p['ativo']}:-10", f"⚠️ <b>{p['ativo']}</b> está {pct(r)} abaixo do seu preço médio ({brl(pm)}).")
    if r <= -0.20:
        add(f"pm:{p['ativo']}:-20", f"⚠️ <b>{p['ativo']}</b> chegou a {pct(r)} do seu preço médio ({brl(pm)}).")
    if r >= 0.15:
        add(f"pm:{p['ativo']}:+15", f"✅ <b>{p['ativo']}</b> está {pct(r)} acima do seu preço médio ({brl(pm)}).")

# --- 52 semanas e média de 200
for tk in carteira + radar + watch:
    c = ler(f"precos/{tk}", [])
    if len(c) < 30:
        continue
    u = c[-1]
    janela = c[-253:-1]
    if janela and u["c"] >= max(x["h"] for x in janela):
        add(f"max52:{tk}:{u['d']}", f"📈 <b>{tk}</b> na máxima de 52 semanas: {brl(u['c'])}.")
    if janela and u["c"] <= min(x["l"] for x in janela):
        add(f"min52:{tk}:{u['d']}", f"📉 <b>{tk}</b> na mínima de 52 semanas: {brl(u['c'])}.")
    if tk in carteira and len(c) >= 201:
        mm = lambda i: sum(x["c"] for x in c[i - 199:i + 1]) / 200
        hoje_acima, ontem_acima = c[-1]["c"] > mm(len(c) - 1), c[-2]["c"] > mm(len(c) - 2)
        if hoje_acima != ontem_acima:
            add(f"mm200:{tk}:{u['d']}", f"〽️ <b>{tk}</b> cruzou a média de 200 dias para {'cima' if hoje_acima else 'baixo'} (média {brl(mm(len(c) - 1))}).")

# --- data-com nos próximos 3 dias
for pr in ler("proventos", []):
    try:
        dc = dt.date.fromisoformat(str(pr["data_com"])[:10])
    except Exception:
        continue
    if pr.get("ativo") in carteira and 0 <= (dc - hoje).days <= 3:
        qtd = next((float(p["quantidade"]) for p in posicoes if p["ativo"] == pr["ativo"]), 0)
        add(f"datacom:{pr['ativo']}:{dc}", f"💰 Data-com de <b>{pr['ativo']}</b> em {dc:%d/%m}: {pr.get('tipo', 'provento')} de "
                                            f"{brl(float(pr['valor_bruto_acao']))} por ação (≈ {brl(qtd * float(pr['valor_bruto_acao']))} para você).")

# --- bandas da alocação-alvo
alvo = ler("alocacao_alvo", [])
if alvo and posicoes:
    classe_de = {p["ativo"]: p["classe"] for p in posicoes}
    valores: dict[str, float] = {}
    for p in posicoes:
        valores[p["classe"]] = valores.get(p["classe"], 0) + float(p["quantidade"]) * float(p["preco_atual"])
    try:
        with open(DATA / "renda_fixa.csv", encoding="utf-8") as f:
            for row in csv.DictReader(f):
                valores["Renda fixa"] = valores.get("Renda fixa", 0) + float(row.get("valor_atual") or 0)
    except Exception:
        pass
    total = sum(valores.values())
    alvo_classe: dict[str, float] = {}
    for a in alvo:
        alvo_classe[a["classe"]] = alvo_classe.get(a["classe"], 0) + float(a["alvo"])
    semana = hoje.isocalendar()
    for classe, meta in alvo_classe.items():
        atual = valores.get(classe, 0) / total if total else 0
        if abs(atual - meta) > 0.05:
            add(f"banda:{classe}:{semana[0]}-{semana[1]}",
                f"⚖️ {classe} em {atual * 100:.0f}% da carteira, alvo de {meta * 100:.0f}% (fora da banda de 5 pontos). Veja o rebalanceamento.")

# ---------------------------------------------------------------- envio
enviados = ler("_alertas", {}) or {}
novos = [(k, t) for k, t in alertas if k not in enviados]
if TESTE:
    novos = [("teste", "✅ Teste do Hub de investimentos: os alertas estão chegando.")]
print(f"{len(alertas)} alertas ativos, {len(novos)} novos")
for _, t in novos:
    print("-", t)

token, chat = os.environ.get("TELEGRAM_TOKEN"), os.environ.get("TELEGRAM_CHAT_ID")
if novos and token and chat and not DRY:
    texto = "<b>Hub de investimentos</b>\n\n" + "\n".join(t for _, t in novos[:20]) + f"\n\n<a href=\"{SITE}\">Abrir o hub</a>"
    dados = urllib.parse.urlencode({"chat_id": chat, "text": texto, "parse_mode": "HTML", "disable_web_page_preview": "true"}).encode()
    try:
        with urllib.request.urlopen(f"https://api.telegram.org/bot{token}/sendMessage", dados, timeout=30) as r:
            ok = json.load(r).get("ok")
        print("Telegram:", "enviado" if ok else "recusado")
    except Exception as e:
        print("Telegram: erro", e)
        ok = False
    if ok and not TESTE:
        for k, _ in novos:
            enviados[k] = agora.isoformat(timespec="minutes")
elif novos and not (token and chat):
    print("Telegram não configurado (segredos TELEGRAM_TOKEN e TELEGRAM_CHAT_ID); alertas só no log.")
    if not DRY and not TESTE:
        for k, _ in novos:
            enviados[k] = agora.isoformat(timespec="minutes")

# guarda só os últimos 120 dias
limite = (agora - dt.timedelta(days=120)).isoformat()
enviados = {k: v for k, v in enviados.items() if v >= limite}
if not DRY:
    novo = json.dumps(enviados, ensure_ascii=False, indent=1, sort_keys=True) + "\n"
    arq = DATA / "_alertas.json"
    if not arq.exists() or arq.read_text(encoding="utf-8") != novo:
        arq.write_text(novo, encoding="utf-8")
