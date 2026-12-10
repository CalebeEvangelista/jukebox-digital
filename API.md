# EsquentaRadio 2.0 — contrato entre as telas e o servidor (Morpheus)

Sem Firebase. Tudo passa pelo servidor Node em `servidor/` (mesmo endereço das telas).
As telas usam **só** `public/js/base.js` para falar com o servidor.

## base.js (exports)
- `call(nome, dados)` → `Promise<resultado>`; erro vira `Error` com `.message` (português, pronto para mostrar) e `.code`
  (`invalid-argument`, `failed-precondition`, `unauthenticated`, `permission-denied`, `not-found`, `already-exists`, `resource-exhausted`, `unavailable`, `internal`).
- `ouvir(nome, params, cb, err)` → função de cancelar. Tempo real (SSE). `cb(valor)` a cada mudança.
- `ouvirConfig(cb, err)` (já mesclado com `CONFIG_PADRAO`), `ouvirEstado(cb, err)`, `ouvirFila(cb, err)`.
- `ouvirConexao(cb)` → `cb(true|false)` quando a conexão em tempo real cai/volta.
- `eu()` → `{ uid|null, admin, adminNome, cliente, email, haAdmins, whatsappLigado }`.
- `sair()` → encerra a sessão (cookie). Depois de entrar/cadastrar/sair, a tela faz `location.reload()`.
- `qrSvg(texto)` → string `<svg>` de um QR real. `urlDoApp(config)` → endereço do app nesta rede.
- Helpers mantidos: `CONFIG_PADRAO, TIPOS, millis, tempoAtual, esperas, ordenarFila, mmss, esperaTexto, reais, esc, thumb, videoIdDoLink, avisar`.
- Datas chegam como **número em milissegundos** (não há mais Timestamp). `millis()` continua funcionando.

## Escutas (`ouvir(nome, params, ...)`)
| nome | acesso | valor |
|---|---|---|
| `config` | público | doc config/geral (use `ouvirConfig`) |
| `estado` | público | player/estado ou null |
| `fila` | público | itens `na_fila` ordenados |
| `playlist` `{id}` | público | `itens` da playlist (ex.: `{id:'auto_semana'}`) |
| `perfil` | logado | usuarios/{eu} (ver campos abaixo) ou null |
| `minhas` | logado | 15 pedidos meus mais recentes |
| `extrato` | logado | 20 transações minhas |
| `meusPagamentos` | logado | 10 pagamentos meus |
| `pagamento` `{id}` | logado | um pagamento meu |
| `usuarios`, `pagamentos`, `pendentes`, `playlists`, `admins`, `pedidosHoje`, `vendasHoje`, `transacoesHoje`, `ativos` | ADM | listas |
| `detalheTransacoes` `{uid}`, `detalhePedidos` `{uid}`, `detalhePagamentos` `{uid}` | ADM | listas do cliente |

Perfil (`usuarios`): `apelido, nome, email, whatsapp (DDD+número), nascimento|null, creditos, bonusPendente, whatsappVerificado, bloqueado, favoritos[], ultimoGratisEm, ultimoAcessoEm, visitas, criadoEm, consentimentoMarketing{aceito}`.

Pagamento: `uid, apelido, whatsapp, valor (R$), creditos, metodo ('pix'|'dinheiro'|'cartao'), gateway ('manual'|'balcao'), txid, qrCode (Pix copia e cola), status ('pendente'|'pago'|'expirado'|'cancelado'), criadoEm, expiraEm, pagoEm, confirmadoPor`.

## Operações (`call(nome, dados)`)
Públicas: `eu`, `entrar {email, senha}`, `cadastrar {apelido, email, senha, whatsapp, nascimento?('AAAA-MM-DD'), aceitaMarketing:boolean}` → `{uid, codigoEnviado}`,
`primeiroAdmin {nome, email, senha}` (só funciona enquanto não existe nenhum ADM), `sair`.

Logado: `enviarCodigo` → `{enviado}` (erro `failed-precondition` se o envio pelo zap estiver desligado: mostrar "peça ao balcão para validar"),
`validarCodigo {codigo:'123456'}` → `{creditos, bonus}`, `trocarSenha {atual, nova}`, `favoritos {favoritos:[video]}`, `ultimoAcesso`.

Cliente: `buscar {termo}`, `lerLink {url}`, `pedir {videoId, titulo, canal, duracaoSeg, thumbUrl, tipo}`, `tirarMinha`,
`criarRecarga {creditos}` → `{pagamentoId, qrCode, valor, creditos, expiraEm}` (1 crédito = R$1; valor livre de 1 até `config.pixMaximo`; erro se `pixHabilitado` for false).

ADM: `admEntrar` → `{admin, nome}`, `playerAssumir {sessao, forcar}` → `{assumiu}`, `playerBatimento {sessao, segundoAtual, pausado, volume}` → `{dono}`,
`playerEvento {tipo:'inicio'|'fim'|'erro'|'proxima', itemId, segundo?, motivo?}`,
`admAdicionar {nome, email, senha}` (senha obrigatória se o e-mail ainda não tem conta; ≥ 6 caracteres) → `{uid, criado}`, `admRemover {uid}`,
`admAcao {acao, ...}`: `inserir {videoId|url, posicao:'agora'|'topo'|'fim'}`, `vetar {itemId}`, `mover {itemId, direcao}`, `pular`,
`creditos {uid, delta, obs}` (ajuste manual), `bloquear {uid, bloqueado}`, `config {campos}`, `playlistAtiva {id}`, `salvarPlaylist {id?, nome, itens}`,
`excluirPlaylist {id}`, `recalcularPlaylists`,
**novas:** `confirmarPagamento {pagamentoId}` (credita; pode repetir sem duplicar), `cancelarPagamento {pagamentoId}`,
`vender {uid, creditos, metodo:'dinheiro'|'pix'|'cartao', obs?}` (venda no caixa: registra e já credita),
`validarWhatsapp {uid}` (libera o bônus de cadastro), `senha {uid, senha}` (define senha nova de cliente ou funcionário).

Config nova (campos de `config {campos}`): `pixChave, pixNome (≤25), pixCidade (≤15), pixMaximo, pixHabilitado, urlApp (http:// ou https://)`.

## Regras de negócio novas
- Cadastro: e-mail + senha + WhatsApp (+ nascimento opcional + consentimento LGPD desmarcado por padrão). Sem Google.
- Bônus de cadastro (`config.bonusCadastro`, padrão 10) fica em `bonusPendente` até validar o WhatsApp: código de 6 dígitos no zap, ou o balcão valida.
  Pedir música grátis não exige validação.
- Pix: o cliente escolhe o valor, a tela mostra o QR (`qrSvg(qrCode)`) + botão "copiar código"; ele paga e mostra no caixa; o balcão confirma.
  Pagamento fica `pendente` por 30 min e vira `expirado` (o balcão ainda pode confirmar um expirado).
- Dinheiro/cartão: o balcão vende direto pela ação `vender`.
