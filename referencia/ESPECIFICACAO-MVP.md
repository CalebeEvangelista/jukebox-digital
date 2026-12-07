# EsquentaRadio — Especificação do MVP

(nome provisório; antes "Escolha sua Música")

Versão 0.3 · 07/12/2026 · status: regras fechadas com o Calebe

## 1. Objetivo

Acabar com a briga pelo som na área externa da conveniência e gerar receita no modelo jukebox de bar:
pedir é de graça, mas **quem paga ganha vantagem**. Ninguém é obrigado a pagar.

De quebra, o cadastro cria uma base de clientes (quem vem e fica na frente) para marketing.

**Fase 1 (teste real):** tudo funcionando de ponta a ponta, incluindo a **compra de créditos por Pix
de verdade**. A maioria dos créditos vem como bônus de cadastro, e o Calebe testa a compra com o próprio celular.
**Fase 2 (comercial):** quando parar de dar créditos grátis, revisar a fonte das músicas e as licenças (seção 10).

## 2. Telas

| Tela | Onde roda | Quem usa |
|---|---|---|
| **Cliente** | celular, aberta pelo QR code (pode ser instalada como app) | quem quer pedir música |
| **ADM / Balcão** | Chrome no PC do PDV, ligado às caixas, logado no YouTube Premium | funcionário e dono |
| **Telão** (opcional) | TV na área externa | todo mundo: mostra o que toca, a fila e o QR |

### 2.1 Cliente
- **Entrar/cadastrar** (seção 4).
- **Tocando agora:** capa, título, quem pediu, tempo restante e um selo quando está protegida (🛡️ 3 cr / ⚔️ 5 cr).
- **Fila:** próximas músicas, quem pediu, tipo de pedido e espera estimada ("sua música toca em ~12 min").
- **Buscar e pedir** (seção 5.1): digita o nome, cola um link ou compartilha direto do app do YouTube.
- **Botões ao escolher a música:**
  - `Pedir grátis`: vai para o fim da fila. Se ainda faltar tempo, mostra quanto.
  - `Topo da fila — 1 crédito`: passa na frente das grátis (sem garantia de ser a próxima).
  - `Tocar agora — 3 créditos`
  - `Derrubar e tocar — 5 créditos`
- **Meus créditos:** saldo, extrato e **Recarregar por Pix** (QR e copia-e-cola, crédito cai sozinho).
- **Minhas músicas / favoritas:** pede de novo com 1 toque (sem gastar busca).
- **Avisos:** "sua música começou", "sua música foi cortada por @fulano".

### 2.2 ADM / Balcão
- **Player do YouTube embutido na própria página** (IFrame Player API) tocando a fila automaticamente.
- **Controles:** play/pause, volume (slider e atalhos), pular e reiniciar a música.
- **Fila:** arrastar para reordenar, vetar com reembolso automático e inserir a música que quiser.
- **Usuários:** buscar, ver histórico, dar ou tirar créditos (com motivo) e bloquear/desbloquear.
- **Pagamentos:** lista de recargas Pix com o status de cada uma.
- **Configurações** (tudo editável, com padrões na seção 3): tempos, preços, limites, palavras bloqueadas e horários.
- **Playlists da casa** quando a fila esvazia: automáticas (**Mais tocadas da semana**, **Mais tocadas do mês**,
  montadas sozinhas a partir do histórico) e manuais por horário ("fim de tarde", "sexta à noite"...).
- **Modo silêncio/horário:** volume máximo por faixa de horário e pausa automática no horário de fechar.
- **Estatísticas:** músicas mais pedidas, clientes que mais vêm, horários de pico, créditos vendidos e gastos.
- Protegida por login de ADM (e-mail e senha do dono/funcionário). Só essa tela tem senha.

### 2.3 Telão (TV)
Tela dividida: **à esquerda, anúncios sem som** (imagens e vídeos mudos da conveniência: promoções,
combos, parceiros) girando sozinhos; **à direita, a música tocando** (capa, quem pediu, barra de tempo, selo
de proteção) e **a fila** com a espera. Embaixo, faixa com o QR code e "Peça sua música".
O ADM cadastra os anúncios (imagem/vídeo, duração, horário). Deixa a "briga" visível, o que vende créditos,
e vira espaço de mídia que pode ser vendido a parceiros.

## 3. Regras da fila

### 3.1 Tabela de pedidos

| Pedido | Custo | O que acontece | Quem pode cortar essa música |
|---|---|---|---|
| **Grátis** | 0 | entra no **fim** da fila | Tocar agora (3) e Derrubar (5) |
| **Topo** | 1 | passa na frente das grátis; **sem garantia** de ser a próxima (3 e 5 passam na frente) | Tocar agora (3) e Derrubar (5) |
| **Tocar agora** 🛡️ | 3 | **corta a atual e toca na hora** | só Derrubar (5) |
| **Derrubar** ⚔️ | 5 | **corta a atual, mesmo se for uma de 3**, e toca na hora | ninguém (ver 3.4) |

O ADM pode cortar, pular ou vetar qualquer coisa a qualquer momento.

### 3.2 Grátis
- Cada pessoa pode pedir **1 música grátis a cada 5 minutos** (configurável). É só essa a regra.
- Opcional no ADM (padrão desligado): limitar quantos pedidos grátis a mesma pessoa pode ter
  esperando na fila ao mesmo tempo. Serve para quando a fila estiver longa: 5 min por pedido enche a
  fila mais rápido do que as músicas tocam, e uma pessoa pode acabar com 4 ou 5 músicas esperando.

### 3.3 Topo (1 crédito)
- Passa na frente de todas as grátis. **Não garante ser a próxima**: um pedido de 3 ou 5 que chegar depois toca antes.
- Se já tiver outros "Topo" esperando, entra **depois deles**: quem pagou primeiro toca primeiro.
- Não corta a música que está tocando.

### 3.4 Tocar agora (3) e Derrubar (5)
- **Tocar agora (3):** se a atual for grátis ou Topo, ela é cortada na hora e a de 3 começa.
  Se a atual for de 3 ou 5, a nova **não corta**: vira a primeira da fila e toca quando a atual acabar.
- **Derrubar (5):** corta a atual **até se for de 3**, e começa na hora.
  Se a atual for **outra de 5**, a nova espera ela terminar e toca logo em seguida.
  **5 nunca derruba 5** (decidido): evita uma guerra infinita onde ninguém ouve nada.
- Ordem de quem espera: Derrubar (5) > Tocar agora (3) > Topo (1) > Grátis, e dentro de cada tipo por ordem de pagamento.
- Proteção contra domínio (configurável, padrão ligado): no máximo **3 músicas pagas de 3/5 seguidas**,
  depois toca pelo menos 1 da fila normal.

### 3.5 Pular
- **Não existe pulo pago** (decidido). Para tirar a música atual, o cliente paga 3 ou 5 e põe a dele no lugar.
- O dono da música pode tirar a **própria** música de graça. O ADM pula qualquer uma.

### 3.6 Música cortada
- **Cortada é cortada:** sai da fila e não volta. Se o dono quiser, pede de novo (grátis no fim,
  respeitando os 5 min, ou pagando).
- **Não há reembolso** de música paga cortada. Isso aparece escrito no botão antes de pagar:
  "Topo pode ser cortado por quem pagar 3 ou 5".
- O dono recebe o aviso "sua música foi cortada por @fulano". A briga é parte do jogo.

### 3.7 Limites gerais (ADM configura)
- Duração máxima: **8 min**. Isso bloqueia compilações de 1 hora e "karaokê 50 músicas".
- Sem repetir o mesmo vídeo dentro de **60 min**.
- Fila cheia: no máximo **30 pedidos**. Com a fila cheia, só pedidos pagos entram.
- Palavras bloqueadas no título (lista do ADM) e opção de bloquear vídeos com restrição de idade.
- Só vídeos que podem tocar fora do YouTube (alguns são bloqueados pelo dono do vídeo).

### 3.8 Reembolso automático (só quando a culpa não é de outro cliente)
- O ADM vetou um pedido pago: devolve tudo.
- O vídeo não tocou (indisponível ou bloqueado): devolve tudo.
- O ADM pulou ou cortou uma música paga: devolve tudo.

### 3.9 Créditos
- 1 crédito = R$ 1,00.
- **Bônus de cadastro:** 10 créditos (configurável). Substitui a roleta e permite testar tudo.
- Recarga por Pix com pacotes (ex.: 5, 10, 20, 50). O valor mínimo depende do gateway.
- Os créditos não viram dinheiro de volta (fica nos termos de uso).
- Todo movimento vira um lançamento no extrato (seção 6) e o saldo nunca é editado direto.

## 4. Cadastro (sem senha)

**Decidido:** entrar com o **Google** em 1 toque. Na primeira vez, o cliente preenche **WhatsApp e
data de nascimento** (2 campos obrigatórios). A sessão fica salva no celular e ele não loga de novo.

- Quem não tem Google pode usar um formulário simples (nome, WhatsApp, aniversário), sem bônus de cadastro, para não incentivar várias contas.
- Fase 2: verificar o WhatsApp com código uma vez, na primeira compra.

**LGPD (obrigatório desde o teste):**
- Caixa **não marcada** "Aceito receber promoções da conveniência por WhatsApp/e-mail", gravada com data e versão do texto.
- Página de privacidade simples: o que é coletado, para quê e como pedir a exclusão.
- Os dados de uso (dias, horários, frequência e músicas) também viram informação de marketing e ficam descritos na política.

## 5. Arquitetura

Segue a stack que você já usa no MestreMaro: **HTML/JS puro + Firebase**.

```
Celular (Cliente) ──┐                          ┌── Chrome no PDV (ADM + Player YouTube) ── caixas
                    ├── Firebase Hosting ──────┤
TV (Telão) ─────────┘                          │
                Firestore (tempo real: fila, estado do player, saldo)
                Cloud Functions (regras: pedir, cortar, créditos, busca YouTube, Pix)
                Firebase Auth (Google para clientes; e-mail/senha para ADM)
                Gateway Pix ── webhook "pago" ──> Function credita o saldo
```

Regras de segurança:
- **Toda regra de dinheiro e de fila roda no servidor** (Cloud Function com transação do Firestore).
  O celular só pede e o servidor decide. Sem isso, qualquer um mexe no próprio saldo.
- As regras do Firestore deixam o cliente **ler** a fila, o estado do player e o próprio perfil, e não **escrever** nada disso.
- A chave da API do YouTube e as credenciais do gateway ficam só nas Functions, nunca no site.
- O crédito do Pix só entra pelo **webhook do gateway**, conferido de novo na API dele, e cada pagamento credita uma única vez.
- **Um único player:** só a tela ADM toca. Se a tela abrir em dois PCs, a segunda vira controle remoto, sem tocar.
- **Projeto Firebase separado** do MestreMaro: dados de clientes, cotas e regras isolados.

### 5.1 Como o cliente escolhe a música (3 jeitos)

1. **Digitar o nome** (o jeito principal). O cliente escreve "Evidências karaokê" e aperta Buscar.
   O servidor pergunta ao YouTube e mostra uns 8 resultados com capa, título, canal e duração.
   O cliente toca em um e escolhe o tipo de pedido. Ele **nunca precisa sair do nosso app**.
2. **Colar um link** do YouTube, para quem já achou o vídeo lá. Não gasta busca.
3. **Compartilhar direto do app do YouTube**: no Android, com o nosso site instalado como app, o
   "EsquentaRadio" aparece na lista do botão Compartilhar do YouTube e o pedido abre pronto.
   No iPhone isso não funciona; lá o cliente usa o 1 ou o 2.

Atalhos que economizam busca (a ideia dos bots de Discord de "favoritos" e "filas salvas"):
- **Mais pedidas da casa** e **tocadas hoje** aparecem antes de qualquer busca.
- **Minhas músicas / favoritas:** pedir de novo com 1 toque.

**Limite da busca:** a YouTube Data API tem uma cota diária grátis. A cota padrão é 10.000 unidades e
cada busca custa 100, o que dá **~100 buscas por dia** (confira no Google Cloud Console). Ler os
detalhes de um vídeo custa só 1 unidade, então colar o link e os atalhos quase não gastam. Para segurar a cota:
- buscar só ao apertar "Buscar", nunca a cada letra;
- guardar buscas repetidas por 7 dias (`buscasCache`);
- se o teste der certo, pedir aumento de cota ao Google (é gratuito, mas passa por análise).

### 5.2 Como toca (player)
- O player é o **player oficial do YouTube embutido dentro da página ADM**. O PC do balcão fica com
  essa aba aberta e o som sai pelas caixas.
- A página controla tudo pelo código: começa a próxima música quando a atual acaba, corta na hora
  quando chega um pedido de 3/5, muda o volume e detecta vídeo com erro (pula e reembolsa sozinha).
- Ela avisa o servidor a cada poucos segundos ("estou vivo, tocando X no segundo Y"). Assim, celulares
  e telão mostram o tempo certo, e se a aba fechar o ADM vê "player offline".
- **Autoplay:** o Chrome só toca som depois de um clique. A tela ADM tem um botão "Abrir o som" uma vez
  por dia, ou o atalho do Chrome do PDV abre com a política de autoplay liberada.
- **Anúncios:** o Chrome do balcão fica logado numa conta **YouTube Premium**. Testar se os vídeos
  embutidos ficam mesmo sem anúncio (HIPÓTESE até testar).
- **Fila vazia:** toca as playlists da casa: **Mais tocadas da semana**, **Mais tocadas do mês** (geradas do
  histórico de `fila` com status `tocada`, sem as vetadas) e as manuais do horário. O ADM escolhe qual está ativa.
  O YouTube não oferece mais a busca de vídeos "relacionados", então não dá para fazer o rádio
  automático "parecido com a última" que os bots de Discord fazem.
- **Internet caiu:** o player avisa no ADM e a fila fica salva no Firestore. Ao voltar, retoma.

### 5.3 Pix
- Gateway com API de Pix e webhook (comparar Mercado Pago, Asaas, Efí e outros pela taxa por Pix e
  por ter ambiente de teste). A escolha fica para quando a fila estiver pronta.
- Fluxo: o cliente escolhe o pacote, a Function cria a cobrança e devolve o QR e o copia-e-cola.
  O cliente paga, o webhook chega, a Function confere e credita, e o celular vê o saldo subir sozinho.
- Cobrança expira em 15 min e cada pagamento credita uma única vez.

## 6. Dados (Firestore)

```
usuarios/{uid}
  nome, email, fotoUrl, whatsapp, nascimento, whatsappVerificado
  consentimentoMarketing { aceito, em, versaoTexto }
  creditos            (só o servidor altera)
  ultimoGratisEm, bloqueado, criadoEm, ultimoAcessoEm, visitas
  favoritos[] (videoIds)

fila/{itemId}
  videoId, titulo, canal, duracaoSeg, thumbUrl
  uid, nomeExibicao
  tipo: gratis | topo | agora | derrubar
  status: na_fila | tocando | tocada | pulada | cortada | vetada | erro
  prioridade (derrubar=4, agora=3, topo=2, gratis=1), pagoEm, criadoEm, iniciouEm
  cortadaPor (uid), puladaPor (uid), custoPago

player/estado          (documento único)
  itemAtualId, iniciouEm, segundoAtual, pausado, volume, pagasSeguidas, online, ultimoSinalEm

transacoes/{id}        (extrato: só cresce, nunca edita)
  uid, delta (+/-), saldoDepois, motivo:
    bonus_cadastro | topo | agora | derrubar | reembolso | ajuste_adm | compra_pix
  itemId, pagamentoId, adminUid, criadoEm

pagamentos/{id}
  uid, valor, creditos, status: pendente | pago | expirado
  gatewayId, criadoEm, pagoEm

config/geral
  minutosEntreGratis=5, maxGratisNaFilaPorPessoa=0 (0 = sem limite)
  precoTopo=1, precoAgora=3, precoDerrubar=5
  maxPagasSeguidas=3, duracaoMaxSeg=480, janelaRepeticaoMin=60, filaMax=30
  bonusCadastro=10, pacotesPix[], palavrasBloqueadas[], horarios[], playlistsCasa[], playlistAtiva

anuncios/{id}          (telão)
  tipo: imagem | video, url, duracaoSeg, ativo, inicio, fim, horarios[]

playlistsCasa/{id}     nome, tipo: auto_semana | auto_mes | manual, videoIds[], atualizadaEm

buscasCache/{termoNormalizado}  resultados[], criadoEm
```

## 7. Funções do servidor (Cloud Functions)

| Função | Quem chama | O que faz |
|---|---|---|
| `buscar(termo)` | cliente | consulta o cache ou o YouTube e filtra pela duração, palavras e incorporação |
| `lerLink(url)` | cliente | extrai o videoId do link e lê título e duração (custa 1 unidade) |
| `pedir(videoId, tipo)` | cliente | valida as regras da seção 3, debita, põe na fila ou corta a atual e lança no extrato |
| `tirarMinha()` | cliente | o dono tira a própria música que está tocando, de graça |
| `completarPerfil(dados)` | cliente | salva perfil e consentimento e dá o bônus uma única vez |
| `criarRecarga(pacote)` | cliente | cria a cobrança Pix e devolve o QR |
| `webhookPix` | gateway | confere o pagamento e credita uma única vez |
| `playerEvento(tipo, itemId, segundo)` | ADM | início, fim, erro ou "estou vivo": avança a fila e reembolsa em caso de erro |
| `admAcao(acao, ...)` | ADM | vetar, reordenar, inserir, pular, ajustar créditos, bloquear e configurar |

A escolha da **próxima música** fica numa função só (`proximaDaFila`), que segue a ordem da regra 3.4 e,
com a fila vazia, toca a playlist da casa do horário.

## 8. Cenários de teste (aceite da fase 1)

1. Cadastro com Google, preenchimento do perfil, saldo de 10 créditos e 1 lançamento `bonus_cadastro`.
2. Pedido grátis entra no fim; outro grátis antes de 5 min é recusado e mostra o tempo restante.
3. Topo (1) entra na frente das grátis; dois "Topo" tocam na ordem em que foram pagos; um 3 pedido depois toca antes deles.
4. Tocar agora (3) com uma grátis tocando: a grátis é cortada, sai da fila e o dono recebe o aviso.
5. Tocar agora (3) com outra de 3 tocando: não corta, vira a primeira da fila.
6. Derrubar (5) com uma de 3 tocando: corta. Derrubar com outra de 5 tocando: espera.
7. Não existe botão de pular pago; o dono tira a própria música de graça.
8. Depois de 3 pagas de 3/5 seguidas, toca 1 da fila normal.
9. Vídeo de 20 min é recusado; vídeo bloqueado para incorporar é reembolsado sozinho.
10. ADM veta um pedido pago e o crédito volta com o lançamento `reembolso`.
11. Dois celulares pedem "Tocar agora" ao mesmo tempo: só 1 corta, o outro vira o primeiro da fila, e os dois são cobrados uma vez só.
12. Pix de verdade com o celular do Calebe: o saldo sobe sozinho; o mesmo webhook repetido não credita duas vezes.
13. A internet do PDV cai e volta: a fila continua de onde estava.
14. Editar o próprio saldo pelo console do navegador falha (regras do Firestore).

## 9. Ordem de construção

1. Projeto Firebase, Auth (Google e ADM) e regras do Firestore.
2. Tela ADM com o player tocando uma fila montada à mão (prova que o som e o Premium funcionam no PDV).
3. Busca (nome e link), `pedir` grátis e tela Cliente com a fila em tempo real.
4. Créditos: bônus, Topo, Tocar agora, Derrubar, tirar a própria, extrato e reembolsos.
5. Pix com gateway (primeiro no ambiente de teste do gateway, depois um Pix real de R$ 1).
6. Controles completos do ADM, playlists da casa, configurações e estatísticas.
7. Telão, termos, política de privacidade e o teste com amigos usando a seção 8.

## 10. Fase 2 (comercial), registrado para não esquecer

- **Fonte das músicas e licenças:** quando parar de dar créditos grátis e cobrar de clientes, revisar
  os termos do YouTube para uso comercial e a licença do ECAD para execução pública. O sistema já
  nasce com a **fonte isolada numa camada** (busca e player), então trocar ou somar outra fonte não mexe no resto.
- **Presença:** o QR muda todo dia (ou aparece no telão), ou é checada a localização, para impedir pedido de casa.
- **Roleta/sorteio:** só com consulta sobre as regras de promoção comercial.
- **Marketing:** exportar contatos com consentimento, aniversariantes do mês e frequência de visitas.
- **Integração com o PDV:** crédito de bônus por compra na loja.
- **Extras inspirados nos bots de Discord:** quiz musical no telão valendo créditos e letra na tela para karaokê.

## 11. Decisões

Todas as regras de pedido estão fechadas. Mockups das telas em `mockups/`.
