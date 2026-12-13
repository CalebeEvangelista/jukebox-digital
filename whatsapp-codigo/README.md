# Código do WhatsApp (EsquentaRadio)

Serviço que manda o código de 6 dígitos pelo WhatsApp da loja e libera o bônus de cadastro.
Roda no Morpheus (CasaOS), ao lado da ponte do WhatsApp.

## Variáveis
- `SEGREDO_CODIGO` (obrigatória): texto aleatório longo. Não muda depois, senão os códigos pendentes param de valer.
- `WHATSAPP_URL`: endereço da ponte que envia mensagens (`POST {numero, texto}`).
- `WHATSAPP_TOKEN` (opcional): token enviado como `Authorization: Bearer`.
- `FIREBASE_CHAVE` ou `FIREBASE_CHAVE_ARQUIVO`: conta de serviço do Firebase (JSON). Fica fora do repositório.
- `PORTA` (padrão 8098) e `ORIGENS` (padrão `https://calebeevangelista.github.io`).

## Rotas (POST, com `Authorization: Bearer <token do Firebase>`)
- `/codigo/enviar`: manda o código. 1 por minuto, 5 por dia.
- `/codigo/validar` com `{"codigo":"123456"}`: confere. Código vale 10 min, 5 tentativas.

## Regras
- O código é guardado só em hash. Não cabe no Firestore para o cliente ler.
- O bônus de 10 créditos só entra depois do código certo.
