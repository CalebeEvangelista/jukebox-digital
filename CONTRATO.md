# EsquentaRadio 1.0 — contrato técnico (fonte da verdade para todos os workers)

Produto: jukebox digital da conveniência **Esquenta do Povo** (Campina Grande/PB, fuso America/Fortaleza).
Regras de negócio completas: `referencia/ESPECIFICACAO-MVP.md` (seções 3 e 4). Visual aprovado: `referencia/*.html|png`
(celular, adm-pdv, tv-telao) — siga esse visual (cores e fontes da marca em `public/css/marca.css`).
Tudo em português do Brasil. Stack: HTML/CSS/JS puro (ES modules, sem build) + Firebase.

## Estrutura

```
firebase.json  .firebaserc  firestore.rules  firestore.indexes.json   (worker backend)
functions/     package.json, index.js, src/*.js, test/*.test.js        (worker backend)
public/js/firebase-config.js   (lead: placeholder; o dono preenche)
public/js/base.js              (lead: init Firebase, call(), helpers, TIPOS)  — NÃO editar; peça ao lead
public/css/marca.css           (lead: tokens, fontes, selos, botões)          — NÃO editar
public/assets/                 logos oficiais (logo-principal-noite.svg, logo-amarelo.svg, logo-barril.svg, icone-amarelo.svg)
public/index.html + public/js/cliente.js + public/css/cliente.css + public/privacidade.html   (worker cliente)
public/adm/index.html + public/js/adm.js + public/css/adm.css                               (worker adm)
public/tv/index.html + public/js/tv.js + public/css/tv.css                                  (worker tv)
```
Cada worker só cria/edita os próprios arquivos.

Firebase JS SDK **10.14.1** via `https://www.gstatic.com/firebasejs/10.14.1/firebase-*.js` (já importado em base.js;
páginas importam de `/js/base.js` e, se precisarem de mais funções do SDK, importam da mesma URL/versão).
Functions: região **southamerica-east1**, Node 22, firebase-functions v6+ API v2 (`onCall`, `onRequest`, `onSchedule`), firebase-admin v12+.

## Tipos de pedido (regras fechadas)

| tipo | custo | prioridade | protecao | efeito |
|---|---|---|---|---|
| gratis | 0 | 1 | 0 | fim da fila; 1 a cada `config.minutosEntreGratis` (5) min por pessoa |
| topo | 1 | 2 | 0 | entra antes de todas as grátis, depois dos outros "topo" (quem pagou primeiro) |
| agora | 3 | 3 | 3 | se a atual tem protecao < 3 → **corta a atual e toca já**; senão espera (prioridade 3) |
| derrubar | 5 | 4 | 5 | se a atual tem protecao < 5 → **corta (inclusive a de 3)**; se a atual é de 5 → espera (prioridade 4). 5 nunca corta 5 |
| casa | 0 | 0 | -1 | música da playlist da casa (fila vazia). **Qualquer pedido corta uma música da casa na hora** |
| adm | 0 | escolhida | 0 | inserida pelo ADM (topo/fim/agora) |

- Música cortada: status `cortada`, sai da fila, **sem reembolso**, guarda `cortadaPor {uid, apelido}`.
- **Não existe pulo pago.** O dono tira a própria música que está tocando de graça (`tirarMinha`).
- Proteção contra domínio: `config.maxPagasSeguidas` (3). `player/estado.pagasSeguidas` conta músicas de protecao ≥3 seguidas.
  Se `pagasSeguidas >= max` e existe item normal (prioridade ≤2) esperando: um novo agora/derrubar **não corta**, entra na fila,
  e `proximaDaFila` escolhe o melhor item normal antes. Ao tocar item com protecao ≥3: pagasSeguidas+1; senão volta a 0.
- Ordem de espera: prioridade desc, `ordem` asc (ordem = millis do pagamento/pedido).
- Limites: duração ≤ `config.duracaoMaxSeg` (480) quando conhecida; mesmo videoId não pode ser pedido se já foi pedido (status
  não vetada/erro) nos últimos `config.janelaRepeticaoMin` (60) min ou se está na fila/tocando; fila com `config.filaMax` (30) itens
  `na_fila` → só pedidos pagos; `config.palavrasBloqueadas` (case-insensitive no título) → recusa.
- Grátis: além do tempo, se `config.maxGratisNaFilaPorPessoa > 0`, limita grátis `na_fila` da pessoa.
- Reembolso automático (lança transacao `reembolso`): ADM veta item pago; vídeo dá erro; ADM pula/corta item pago (custo>0).

## Firestore

```
usuarios/{uid}
  nome, email, fotoUrl, apelido (2-20 chars), whatsapp ("83999998888"), nascimento ("AAAA-MM-DD")
  perfilCompleto: bool
  consentimentoMarketing: { aceito: bool, em: Timestamp, versaoTexto: "v1" }
  creditos: int            (só functions)
  ultimoGratisEm: Timestamp|null, bloqueado: bool, criadoEm, ultimoAcessoEm, visitas: int
  favoritos: [ {videoId,titulo,canal,duracaoSeg,thumbUrl} ] (máx 30; o próprio usuário pode escrever só este campo e ultimoAcessoEm)

fila/{id}
  videoId, titulo, canal, duracaoSeg (int|null), thumbUrl
  uid (null p/ casa/adm), apelido ("EsquentaRadio" p/ casa, "Balcão" p/ adm)
  tipo: gratis|topo|agora|derrubar|casa|adm
  prioridade: int, protecao: int, custo: int, ordem: number (millis)
  status: na_fila|tocando|tocada|cortada|vetada|erro|tirada
  criadoEm, iniciouEm, terminouEm, cortadaPor: {uid, apelido}|null, motivoErro

player/estado          (doc único)
  itemAtualId: string|null
  item: {videoId,titulo,canal,duracaoSeg,thumbUrl,apelido,uid,tipo,protecao}|null   (cópia para exibir)
  iniciouEm: Timestamp|null, segundoAtual: number, pausado: bool, volume: 0-100
  pagasSeguidas: int, ultimoSinalEm: Timestamp|null, playerSessao: string|null, atualizadoEm
  ultimoCorte: { porApelido, cortadaApelido, tipo, titulo, em }|null   (para avisos/ticker)

config/geral
  minutosEntreGratis=5, maxGratisNaFilaPorPessoa=0, maxPagasSeguidas=3, duracaoMaxSeg=480,
  janelaRepeticaoMin=60, filaMax=30, bonusCadastro=10, palavrasBloqueadas=[],
  pacotesPix=[5,10,20,50], pixHabilitado=false, playlistAtiva="auto_semana",
  urlApp="" (vazio = usar origin do site), nomeCasa="Esquenta do Povo", volumeMax=100
  (functions e páginas usam esses padrões se o doc/campo não existir — `CONFIG_PADRAO` em base.js)

playlistsCasa/{id}   ids fixos "auto_semana", "auto_mes" + manuais
  nome, tipo: auto_semana|auto_mes|manual, itens: [{videoId,titulo,canal,duracaoSeg,thumbUrl}], atualizadaEm

transacoes/{id}   uid, delta, saldoDepois, motivo: bonus_cadastro|topo|agora|derrubar|reembolso|ajuste_adm|compra_pix,
                  itemId?, pagamentoId?, adminUid?, obs?, criadoEm
pagamentos/{id}   uid, valor, creditos, status: pendente|pago|expirado|erro, gateway:"mercadopago", gatewayId,
                  qrCode, qrCodeBase64, expiraEm, criadoEm, pagoEm
admins/{uid}      email, nome, adicionadoPor, criadoEm
buscasCache/{chave}  resultados, criadoEm   (só functions)
```

Regras (firestore.rules): `isAdmin()` = existe `admins/{auth.uid}`.
- usuarios: read se dono ou admin; update pelo dono só de `favoritos`, `ultimoAcessoEm`; create/delete negados.
- fila, player/estado, config/geral, playlistsCasa: read público (a TV não loga).
- player/estado: update por admin somente das chaves `segundoAtual, ultimoSinalEm, pausado, volume, playerSessao, atualizadoEm`.
- transacoes, pagamentos: read se `resource.data.uid == auth.uid` ou admin. admins: read se admin ou o próprio. Escritas: negadas (só functions).
- Índices: fila (status ASC, prioridade DESC, ordem ASC); fila (uid ASC, criadoEm DESC); transacoes (uid ASC, criadoEm DESC);
  pagamentos (uid ASC, criadoEm DESC); fila (status ASC, terminouEm DESC).

## Functions (callable, região southamerica-east1)

Chamadas pelas páginas via `call(nome, dados)` de base.js. Erros: `HttpsError` com `code` padrão e `message` em português
pronta para mostrar ao usuário (ex.: "Seu próximo grátis libera em 3:12").

Cliente (exige login; exceto completarPerfil, exige perfilCompleto e não bloqueado):
- `completarPerfil({apelido, whatsapp, nascimento, aceitaMarketing})` → cria/atualiza `usuarios/{uid}` (nome/email/foto do token).
  Na 1ª vez: `creditos = bonusCadastro` + transacao `bonus_cadastro`. → `{creditos}`
- `buscar({termo})` → `{resultados:[{videoId,titulo,canal,duracaoSeg,thumbUrl,permitido,motivo}]}` (YouTube Data API v3:
  search.list type=video, videoEmbeddable=true, maxResults=8, regionCode=BR, relevanceLanguage=pt + videos.list contentDetails/
  snippet para duração; cache 7 dias por termo normalizado). Sem chave configurada → `failed-precondition` "Busca indisponível, cole o link".
- `lerLink({url})` → `{video}` (aceita youtu.be, watch?v=, shorts/, music.youtube; videos.list; se a API falhar usa oEmbed
  `https://www.youtube.com/oembed?url=...&format=json` com duracaoSeg null).
- `pedir({videoId, tipo, titulo?, canal?, duracaoSeg?, thumbUrl?})` → valida e executa em **transação** →
  `{itemId, acao: "enfileirou"|"tocando", posicao, creditos}`. Metadados: busca no cache/lerLink no servidor; os enviados pelo
  cliente só servem de fallback quando a API não está configurada.
- `tirarMinha()` → se a música tocando é do usuário: status `tirada`, avança a fila.
- `criarRecarga({creditos})` → valor = creditos (R$1 cada), deve estar em `pacotesPix`; exige `pixHabilitado` e segredo
  MP_ACCESS_TOKEN válido; cria `pagamentos/{id}` e cobrança Pix no Mercado Pago (POST https://api.mercadopago.com/v1/payments,
  payment_method_id "pix", external_reference = pagamentoId, notification_url = URL do webhookPix, expira em 15 min,
  header X-Idempotency-Key = pagamentoId, payer.email = e-mail do usuário) → `{pagamentoId, qrCode, qrCodeBase64, expiraEm}`.

Webhook (onRequest) `webhookPix`: lê o id do pagamento (body.data.id ou query data.id/id), consulta GET /v1/payments/{id} no MP, e se
`approved` credita **uma única vez** (transação: só se pagamentos.status != "pago") + transacao `compra_pix`. Sempre responde 200.

ADM (exige `admins/{uid}`; exceção: `admEntrar`):
- `admEntrar()` → se o uid já é admin → `{admin:true, nome}`. Se a coleção admins está vazia **e** uid == param
  `FIRST_ADMIN_UID` (defineString) → cria admins/{uid} → `{admin:true}`. Senão `{admin:false}`.
- `playerEvento({tipo: "inicio"|"fim"|"erro"|"proxima", itemId, segundo?, motivo?})`
  - inicio: só se itemId == itemAtualId → iniciouEm=agora, segundoAtual=segundo||0.
  - fim: só se itemId == itemAtualId → item `tocada` (terminouEm) → `proximaDaFila`.
  - erro: só se itemId == itemAtualId → item `erro` (motivoErro), reembolso se custo>0 → `proximaDaFila`.
  - proxima: se itemAtualId é null ou `ultimoSinalEm` > 30 s atrás → `proximaDaFila` (para acordar o player).
  Idempotente: evento de item que não é o atual não faz nada e retorna o estado.
- `admAcao({acao, ...})`:
  - `vetar {itemId}` (na_fila → vetada + reembolso)
  - `mover {itemId, direcao:"cima"|"baixo"}` (troca prioridade+ordem com o vizinho na ordem da fila)
  - `inserir {videoId|url, posicao:"agora"|"topo"|"fim"}` (tipo adm; "agora" corta qualquer atual)
  - `pular {}` (atual → tirada; reembolso se pago) → proximaDaFila
  - `creditos {uid, delta, obs}` (ajuste_adm; saldo nunca negativo)
  - `bloquear {uid, bloqueado}`
  - `config {campos}` (só chaves conhecidas, com validação de tipo/limites)
  - `playlistAtiva {id}`, `salvarPlaylist {id?, nome, itens}`, `excluirPlaylist {id}` (não as auto), `recalcularPlaylists {}`
- `admAdicionar({email, nome})` → se o e-mail não existe no Auth, cria usuário com senha aleatória; grava admins/{uid}
  → `{uid, criado}`. A página do ADM então chama `sendPasswordResetEmail(auth, email)` para a pessoa definir a senha.
- `admRemover({uid})` → não pode remover a si mesmo nem o último admin.

Agendada: `atualizarPlaylistsAuto` (todo dia 05:00 America/Fortaleza): `auto_semana` e `auto_mes` = top 50 videoIds mais
tocados (status tocada, tipo ≠ casa) nos últimos 7/30 dias, com metadados.

`proximaDaFila` (dentro de transação): escolhe pelo critério acima; se a fila está vazia, pega da playlist ativa
(`config.playlistAtiva`, fallback auto_semana → auto_mes → nada) uma música não tocada nas últimas 2 h (aleatória entre as
elegíveis), cria item tipo `casa` status tocando. Atualiza `player/estado` (itemAtualId, item, iniciouEm=null, segundoAtual 0,
pagasSeguidas, atualizadoEm). Se não há nada, itemAtualId=null e item=null.

Segredos/params: `YOUTUBE_API_KEY` (secret), `MP_ACCESS_TOKEN` (secret; valor "desligado" = Pix desligado), `FIRST_ADMIN_UID` (string).
Lógica pura (decidir pedido, escolher próxima, validar limites, extrair videoId de link) em `functions/src/regras.js`,
**sem Firebase**, com testes `node --test` cobrindo os cenários da seção 8 da especificação.

## Páginas

Rotas (firebase.json, cleanUrls): `/` cliente · `/adm` ADM · `/tv` TV · `/privacidade` · `/api/webhookPix` → function.
Emuladores: auth 9099, firestore 8080, functions 5001, hosting 5000 (base.js conecta sozinho em localhost/127.0.0.1).

Tempo da música tocando nas telas: `tempoAtual(estado)` em base.js.
Espera estimada de cada item: `esperas(estado, filaOrdenada)` em base.js (desconhecida = 240 s).
