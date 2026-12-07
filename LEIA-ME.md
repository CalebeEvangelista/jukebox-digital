# EsquentaRadio 1.0

Jukebox digital do Esquenta do Povo: o cliente pede música pelo celular, o balcão controla e o telão mostra.

| Tela | Endereço | Para quem |
|---|---|---|
| Cliente | `/` | celular do cliente (QR code) |
| ADM | `/adm` | PC do PDV, ligado às caixas de som |
| TV | `/tv` | telão na área externa |

Qualquer tela abre com `?demo=1` para ver com dados fictícios, sem Firebase.

## O que precisa para colocar no ar

1. **Projeto Firebase no plano Blaze** (paga só o que passar da cota grátis; as Cloud Functions exigem esse plano).
2. No console do Firebase:
   - **Authentication**: ativar os provedores **Google** (clientes) e **E-mail/senha** (equipe do balcão).
   - **Firestore**: criar o banco na região `southamerica-east1`.
   - Criar um app **Web** e copiar a configuração para `public/js/firebase-config.js`.
3. **Primeiro ADM**: criar o usuário de e-mail/senha em Authentication, copiar o UID e colocar em `functions/.env`:
   `FIRST_ADMIN_UID=uid-aqui`. No primeiro login em `/adm` ele vira ADM; os outros ele adiciona pela tela Equipe.
4. **Chave do YouTube** (busca por nome): Google Cloud Console do mesmo projeto → ativar "YouTube Data API v3" →
   criar chave de API → `firebase functions:secrets:set YOUTUBE_API_KEY`. Sem a chave, o cliente ainda pede colando o link.
5. **Pix (Mercado Pago)**: `firebase functions:secrets:set MP_ACCESS_TOKEN` com o Access Token da conta
   (ou `desligado` enquanto não usar) e ligar `pixHabilitado` na tela Configurações.
6. `firebase deploy` na pasta do projeto.

Testar local: `firebase emulators:start` e abrir `http://localhost:5000` (as telas detectam o emulador sozinhas).

## Arquivos

- `CONTRATO.md`: regras técnicas, banco de dados e funções.
- `public/`: as 3 telas (HTML/CSS/JS puro).
- `functions/`: regras de fila, créditos, YouTube e Pix (Cloud Functions).
- `firestore.rules`: quem pode ler e escrever o quê.
