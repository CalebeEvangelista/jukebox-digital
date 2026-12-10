# EsquentaMídia — anúncios no telão (para retomar depois)

Rascunho de 07/12/2026. Ainda não entra na versão 1.0 do EsquentaRadio.
Na 1.0 o telão só gira 3 slides com o logo do Esquenta.

## O que já existe

Sistema de mídia indoor feito em 30/10/2026: `D:\SISTEMA MELHOR\signage`
(sessão "TV propaganda com servidor e app web").

- Node + Express + multer, porta 3000, abre pelo `iniciar.bat`.
- `/admin`: sobe vídeos e imagens, define a ordem, liga e desliga cada um.
- `/player`: aberto na TV Samsung, toca tudo em loop **mudo** e puxa a lista nova sozinho.
- Dados em `data/db.json` e arquivos em `uploads/`. Hoje tem 5 vídeos da casa: Copão, Intro,
  Kit Montila, Mansão Maromba e Cervejas Geladas.

O ponto forte é que os vídeos tocam do PC, sem depender da internet.

## Como encaixar no EsquentaRadio

O telão passa a ser servido pelo próprio servidor de anúncios, numa página nova `/telao`:

- **Esquerda:** o player de anúncios atual, tocando os arquivos locais. Se a internet cair, os anúncios continuam.
- **Direita e faixa de baixo:** música tocando, fila e "Como pedir", lidos em tempo real do Firebase do EsquentaRadio.

Nada é jogado fora e não precisa mandar vídeo pesado para a nuvem.

Alternativa (se um dia quiser gerenciar de fora da loja): levar os anúncios para o Firebase
(Storage + coleção `anuncios`). Custa banda e armazenamento.

## O que falta para vender espaço a outros comércios

Hoje o servidor só sabe "lista de vídeos em loop". Para vender ele precisa de:

1. **Anunciantes e campanhas:** cliente, contato, peças, início e fim. A campanha sai do ar sozinha quando vence.
2. **Frequência garantida:** cada campanha tem uma cota, por exemplo "4 vezes por hora". O sistema
   monta o loop: as peças da casa ocupam X espaços e os parceiros o resto.
3. **Horários por campanha:** a lavanderia só de dia, o lava-jato só no fim de semana.
4. **Exclusividade por ramo:** um lava-jato por vez. É argumento de venda e permite cobrar mais.
5. **Registro de cada exibição** e relatório mensal para o anunciante ("seu anúncio passou 1.240 vezes em novembro").
6. **QR code no anúncio com contagem:** o QR leva para um link nosso (ex.: `/r/lavanderia`) que conta o
   acesso e manda para o WhatsApp do anunciante. Prova resultado em escaneamentos, não só em exibições.

## Juntar anúncio com o sistema de música

- **Créditos patrocinados:** o parceiro paga e o cliente ganha créditos para pedir música
  ("Ganhe 3 créditos: oferta do Lava-Jato X"). O parceiro banca os créditos grátis que hoje saem do bolso da casa.
- **"Música presenteada por…":** a cada X blindadas aparece "essa foi um presente da Lavanderia Y" no telão e no celular.
- **Audiência para mostrar aos anunciantes:** quantas pessoas usam por noite, horários de pico e faixa de idade.
  São números agregados e anônimos, sem passar dado de cliente para o parceiro (LGPD).

## Regras da casa para anúncios de terceiros

- Nada de concorrente (outras adegas e conveniências).
- Nenhuma peça com som: a música é o produto.
- Anúncio de bebida, mesmo de parceiro, leva "Proibida a venda para menores de 18 anos. Beba com moderação."
- Peças seguem um padrão de tamanho (1920×1080 ou o recorte do telão) e passam pela aprovação do ADM.

## Preço

Não definido. Montar pacotes mensais por inserções por hora depois que o telão estiver no ar e
houver números de audiência para mostrar.

## Ordem sugerida

1. Encaixar o `/telao` no servidor de anúncios (só peças da casa).
2. Anunciantes, campanhas, cota por hora e agenda.
3. Registro de exibição, relatório mensal e QR com contagem.
4. Créditos patrocinados e "música presenteada por".
