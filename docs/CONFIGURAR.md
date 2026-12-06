# Configurações opcionais

Tudo aqui é opcional e grátis. Os segredos ficam em **Settings → Secrets and variables → Actions →
New repository secret**; ninguém (nem quem vê o repositório) consegue ler o valor depois de salvo.

## Alertas no Telegram

1. No Telegram, abra o **@BotFather**, mande `/newbot`, escolha um nome e um usuário (terminando em `bot`).
   Ele responde com um **token** (algo como `123456:ABC...`).
2. Abra a conversa com o seu bot novo e mande qualquer mensagem (por exemplo, `oi`).
3. No navegador, abra `https://api.telegram.org/bot<TOKEN>/getUpdates` (troque `<TOKEN>`).
   Procure `"chat":{"id":` e copie o número: é o **chat id**.
4. Crie dois segredos no repositório: `TELEGRAM_TOKEN` (o token) e `TELEGRAM_CHAT_ID` (o número).
5. Para testar: aba **Actions → Atualizar dados → Run workflow**. Os próximos alertas novos chegam no Telegram.

## Relatório mensal por e-mail (Gmail)

1. Ative a verificação em duas etapas na sua Conta Google.
2. Em https://myaccount.google.com/apppasswords crie uma **senha de app** (nome: "Hub").
3. Crie três segredos: `EMAIL_USUARIO` (seu Gmail), `EMAIL_SENHA_APP` (a senha de 16 letras, sem espaços)
   e `EMAIL_PARA` (para onde mandar; pode ser o mesmo Gmail).
4. O PDF de cada mês é gerado no primeiro dia útil do mês seguinte, fica em `relatorios/` e no site
   (aba Carteira → Extrato mensal), e vai por e-mail se os segredos existirem.

Outro provedor: crie também `EMAIL_SMTP` com o servidor (porta 465, SSL).

## Site com senha (privado)

Hoje o site e o repositório são públicos. Para fechar os dois:

1. Crie uma conta grátis em https://dash.cloudflare.com.
2. **Workers & Pages → Create → Pages → Connect to Git**, autorize o GitHub e escolha `hub-investimentos`.
   Build command: deixe vazio. Build output directory: `/`. Salve: o site fica em `hub-investimentos.pages.dev`
   e se atualiza a cada commit (inclusive os automáticos).
3. **Zero Trust → Access → Applications → Add an application → Self-hosted**: domínio
   `hub-investimentos.pages.dev`, política **Allow** com o seu e-mail. Para entrar, o Cloudflare manda um
   código para o seu e-mail.
4. Teste o link novo numa janela anônima. Funcionando, no GitHub: **Settings → General → Change visibility →
   Private**. O GitHub Pages para de funcionar (no plano grátis só funciona em repositório público) e o link
   antigo sai do ar; use o do Cloudflare.

Com o repositório privado, o GitHub Actions tem 2.000 minutos grátis por mês; o hub usa uns 300.
Os formulários de registro continuam funcionando.
