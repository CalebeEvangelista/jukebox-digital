# Backend EsquentaRadio

Node 22, Firebase Functions v2, região `southamerica-east1`. Não há chaves reais no repositório.

1. Preencha o projeto em `../.firebaserc` (hoje `PREENCHER`). Habilite Auth Google/e-mail e senha, Firestore e o plano **Blaze**.
2. Em `functions`, rode `npm install`, `npm test` e `node -e "require('./index.js')"`. Os testes de serviço usam Firestore simulado; não substituem o emulador.
3. Na raiz, rode `firebase functions:secrets:set YOUTUBE_API_KEY` e `firebase functions:secrets:set MP_ACCESS_TOKEN`. O valor `desligado` permite manter o segredo configurado sem ativar o serviço. Mantenha `config/geral.pixHabilitado=false` até configurar e testar o Pix.
4. Crie `functions/.env` com `FIRST_ADMIN_UID=UID_DO_DONO`, copiado do Auth. Só esse UID pode inicializar a coleção vazia de administradores, via `admEntrar`. Não coloque segredos no `.env`. No emulador, use `functions/.secret.local` para os dois segredos; não versione esses arquivos.
5. Da raiz: `firebase emulators:start --project demo-esquentaradio` inicia Auth 9099, Firestore 8080, Functions 5001, Hosting 5000 e UI. As páginas conectam automaticamente em localhost. Não use o token MP real no emulador: o webhook público não alcança a máquina local.
6. Deploy: `firebase deploy --only firestore,functions,hosting --project SEU_ID`. Configure o acesso aos segredos e as APIs necessárias, incluindo Cloud Scheduler para o job diário de 05:00 America/Fortaleza.

O Pix usa a URL HTTPS pública da function `webhookPix`, expira em 15 minutos e envia chave de idempotência. O webhook consulta o MP e confere ID, referência, moeda, método e valor antes do crédito único em transação. A rewrite `/api/webhookPix` também está disponível no Hosting.

Sem chave YouTube utilizável, a busca informa “Busca indisponível, cole o link”. Links usam API e fallback oEmbed (duração desconhecida). Metadados do cliente só são fallback quando não há chave configurada. A playlist da casa usa ativa, semana e mês, e pode ficar sem música se todas tocaram nas últimas duas horas.

As regras puras cobrem as partes aplicáveis dos aceites 2–9, 11 e 13, além de repetição, fila cheia, links e corte da casa. Os demais aceites dependem de integração real. Antes de produção, valide os 14 cenários da especificação no emulador/PDV, principalmente concorrência real, regras Firestore, dois players, reembolso e uma recarga real com webhook repetido. O job monta as duas playlists a partir do histórico de tocadas, excluindo a casa.

Falhas de consulta no webhook são registradas e respondem 200 conforme contrato; reconcilie/reenvie notificações pelo painel MP quando necessário. Não há rotina adicional de reconciliação financeira neste MVP. Dependências não puderam ser instaladas neste ambiente restrito (EACCES no registry npm); execute instalação e smoke de carregamento antes do deploy. A validação local disponível foi executada em Node 24; o runtime declarado para deploy é Node 22.

O emulador Firestore instalado também foi tentado, mas não conseguiu abrir o loopback local (Java: Unable to establish loopback connection). As regras foram implementadas, porém não puderam ser validadas no emulador neste host.
