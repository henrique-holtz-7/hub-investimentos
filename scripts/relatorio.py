"""Relatório mensal em PDF do Hub de investimentos (roda no GitHub Actions).

Quando um mês fecha, gera relatorios/AAAA-MM.pdf com o resumo da carteira (patrimônio, rentabilidade
do mês contra CDI e Ibovespa, posições, extrato desde o início e gráfico) e, se os segredos
EMAIL_USUARIO, EMAIL_SENHA_APP e EMAIL_PARA existirem, manda por e-mail (Gmail por padrão;
EMAIL_SMTP muda o servidor). Uso: python scripts/relatorio.py [--mes AAAA-MM] [--forcar]
"""

from __future__ import annotations

import datetime as dt
import json
import os
import smtplib
import sys
from email.message import EmailMessage
from pathlib import Path
from zoneinfo import ZoneInfo

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
from matplotlib.backends.backend_pdf import PdfPages  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
PASTA = ROOT / "relatorios"
TZ = ZoneInfo("America/Sao_Paulo")
agora = dt.datetime.now(TZ)
SITE = "https://henrique-holtz-7.github.io/hub-investimentos/"
MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"]

FUNDO, TINTA, SUAVE, LINHA, LARANJA, AZUL, VERDE, VERMELHO = "#ffffff", "#15181c", "#5f6872", "#dcd8ce", "#d97706", "#0e7fae", "#138a4c", "#c2321f"


def ler(nome: str, padrao=None):
    try:
        return json.loads((DATA / f"{nome}.json").read_text(encoding="utf-8"))
    except Exception:
        return padrao


def pct(v, casas=2):
    return "—" if v is None else f"{v * 100:+.{casas}f}%".replace(".", ",")


def brl(v):
    return "—" if v is None else "R$ " + f"{v:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")


def mes_alvo() -> str | None:
    if "--mes" in sys.argv:
        return sys.argv[sys.argv.index("--mes") + 1]
    ext = ler("extrato_mensal", [])
    fechados = [e["mes"] for e in ext if not e.get("parcial")]
    return fechados[-1] if fechados else None


def gerar(mes: str) -> Path:
    ext = ler("extrato_mensal", [])
    linha = next(e for e in ext if e["mes"] == mes)
    ate = [e for e in ext if e["mes"] <= mes]
    acum = lambda k: (lambda p: p - 1)(__import__("math").prod(1 + (e[k] or 0) for e in ate))
    pos = ler("posicoes", [])
    hist = [h for h in ler("historico_patrimonio", []) if h["data"][:7] <= mes]
    ano, m = map(int, mes.split("-"))
    titulo = f"Relatório de {MESES[m - 1]} de {ano}"

    plt.rcParams.update({"font.family": "DejaVu Sans", "font.size": 9, "text.color": TINTA, "axes.edgecolor": LINHA,
                         "axes.labelcolor": SUAVE, "xtick.color": SUAVE, "ytick.color": SUAVE})
    PASTA.mkdir(exist_ok=True)
    arq = PASTA / f"{mes}.pdf"
    with PdfPages(arq) as pdf:
        fig = plt.figure(figsize=(8.27, 11.69), facecolor=FUNDO)  # A4
        fig.text(0.07, 0.955, "HUB DE INVESTIMENTOS", color=LARANJA, fontsize=10, fontweight="bold")
        fig.text(0.07, 0.925, titulo, fontsize=18)
        fig.text(0.07, 0.905, f"Gerado em {agora:%d/%m/%Y %H:%M} · dados até {dt.date.fromisoformat(linha['ate']):%d/%m/%Y}", color=SUAVE, fontsize=8)

        kpis = [("Patrimônio em ações e ETF", brl(linha["patrimonio"]), None),
                ("Carteira no mês", pct(linha["carteira"]), linha["carteira"]),
                ("CDI no mês", pct(linha["cdi"]), None),
                ("Ibovespa no mês", pct(linha["ibov"]), linha["ibov"])]
        for i, (rot, val, v) in enumerate(kpis):
            x = 0.07 + i * 0.22
            fig.text(x, 0.855, rot.upper(), color=SUAVE, fontsize=7)
            fig.text(x, 0.83, val, fontsize=14, color=(VERDE if v and v > 0 else VERMELHO if v and v < 0 else TINTA))
        fig.text(0.07, 0.795, f"Desde a primeira compra: carteira {pct(acum('carteira'))}, CDI {pct(acum('cdi'))}, Ibovespa {pct(acum('ibov'))}.", fontsize=9)

        # gráfico do patrimônio
        ax = fig.add_axes([0.08, 0.53, 0.86, 0.22])
        if hist:
            xs = [dt.date.fromisoformat(h["data"]) for h in hist]
            ax.plot(xs, [h["patrimonio"] for h in hist], color=LARANJA, lw=2, label="Patrimônio")
            ax.plot(xs, [h["aplicado"] for h in hist], color=SUAVE, lw=1, ls="--", label="Aplicado")
            ax.legend(frameon=False, loc="upper left")
        ax.set_title("Patrimônio e valor aplicado", loc="left", fontsize=10, color=TINTA)
        ax.grid(axis="y", color=LINHA, lw=0.6)
        for lado in ("top", "right"):
            ax.spines[lado].set_visible(False)
        fig.autofmt_xdate()

        # posições
        fig.text(0.07, 0.46, "Posições (na data do relatório)", fontsize=11)
        total = sum(float(p["quantidade"]) * float(p["preco_atual"]) for p in pos) or 1
        cab = ["Ativo", "Qtd.", "Preço médio", "Preço", "Posição", "Resultado", "Peso"]
        linhas = [[p["ativo"], f"{float(p['quantidade']):g}", brl(float(p["preco_medio"])), brl(float(p["preco_atual"])),
                   brl(float(p["quantidade"]) * float(p["preco_atual"])), pct(float(p["preco_atual"]) / float(p["preco_medio"]) - 1, 1),
                   f"{float(p['quantidade']) * float(p['preco_atual']) / total * 100:.1f}%".replace(".", ",")] for p in pos]
        tab = fig.add_axes([0.07, 0.27, 0.86, 0.18]); tab.axis("off")
        t = tab.table(cellText=linhas, colLabels=cab, loc="upper left", cellLoc="right", colLoc="right")
        t.auto_set_font_size(False); t.set_fontsize(8); t.scale(1, 1.35)
        for (r_, c_), cel in t.get_celld().items():
            cel.set_edgecolor(LINHA)
            if r_ == 0:
                cel.set_text_props(color=SUAVE)
            if c_ == 0:
                cel._loc = "left"

        # extrato
        fig.text(0.07, 0.22, "Extrato mensal", fontsize=11)
        ext_l = [[e["mes"][5:] + "/" + e["mes"][:4], pct(e["carteira"]), pct(e["cdi"]), pct(e["ibov"]), brl(e["patrimonio"]),
                  brl(e["aportes"]) if e["aportes"] else "—"] for e in ate[-12:]]
        tab2 = fig.add_axes([0.07, 0.05, 0.86, 0.16]); tab2.axis("off")
        t2 = tab2.table(cellText=ext_l, colLabels=["Mês", "Carteira", "CDI", "Ibovespa", "Patrimônio", "Aportes"], loc="upper left", cellLoc="right", colLoc="right")
        t2.auto_set_font_size(False); t2.set_fontsize(8); t2.scale(1, 1.3)
        for (_, _), cel in t2.get_celld().items():
            cel.set_edgecolor(LINHA)
        fig.text(0.07, 0.025, f"Rentabilidade por cota: aportes não contam como ganho. Proventos não incluídos. Mais em {SITE}", color=SUAVE, fontsize=7)
        pdf.savefig(fig)
        plt.close(fig)

    idx = ler("relatorios", []) or []
    idx = [x for x in idx if x["mes"] != mes] + [{"mes": mes, "titulo": titulo, "arquivo": f"relatorios/{mes}.pdf",
                                                  "carteira": linha["carteira"], "cdi": linha["cdi"], "ibov": linha["ibov"]}]
    (DATA / "relatorios.json").write_text(json.dumps(sorted(idx, key=lambda x: x["mes"], reverse=True), ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    meta = ler("_datasets", {})
    meta.setdefault("relatorios", {"title": "Relatórios mensais", "description": "PDF de cada mês fechado.", "file": "relatorios.json"})
    meta["relatorios"]["updated"] = {"at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "by": "GitHub Actions (relatório mensal)"}
    (DATA / "_datasets.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    return arq


def enviar(arq: Path, mes: str) -> None:
    usuario, senha, para = os.environ.get("EMAIL_USUARIO"), os.environ.get("EMAIL_SENHA_APP"), os.environ.get("EMAIL_PARA")
    if not (usuario and senha and para):
        print("E-mail não configurado (segredos EMAIL_USUARIO, EMAIL_SENHA_APP e EMAIL_PARA); o PDF fica só no site.")
        return
    linha = next(e for e in ler("extrato_mensal", []) if e["mes"] == mes)
    ano, m = map(int, mes.split("-"))
    msg = EmailMessage()
    msg["Subject"] = f"Hub de investimentos: relatório de {MESES[m - 1]} de {ano}"
    msg["From"], msg["To"] = usuario, para
    msg.set_content(f"Carteira no mês: {pct(linha['carteira'])} (CDI {pct(linha['cdi'])}, Ibovespa {pct(linha['ibov'])}).\n"
                    f"Patrimônio em ações e ETF: {brl(linha['patrimonio'])}.\n\nO PDF está em anexo. Hub: {SITE}\n")
    msg.add_attachment(arq.read_bytes(), maintype="application", subtype="pdf", filename=f"hub-{mes}.pdf")
    host = os.environ.get("EMAIL_SMTP") or "smtp.gmail.com"
    with smtplib.SMTP_SSL(host, 465, timeout=60) as s:
        s.login(usuario, senha)
        s.send_message(msg)
    print("E-mail enviado para", para)


def main() -> None:
    mes = mes_alvo()
    if not mes:
        print("Nenhum mês fechado ainda.")
        return
    arq = PASTA / f"{mes}.pdf"
    if arq.exists() and "--forcar" not in sys.argv:
        print(f"Relatório de {mes} já existe.")
        return
    arq = gerar(mes)
    print("Gerado", arq.relative_to(ROOT))
    try:
        enviar(arq, mes)
    except Exception as e:
        print("E-mail: erro", type(e).__name__, e)


if __name__ == "__main__":
    main()
