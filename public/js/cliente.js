/* Tela do cliente (celular). A interface só conversa com `fonte`: no modo real ela usa base.js
 * (servidor da loja); no demo (?demo=1) usa dados fictícios em memória, sem servidor. */
const DEMO = new URLSearchParams(location.search).get('demo') === '1';
const $ = (id) => document.getElementById(id);
const app = $('app');
const dialog = $('pedido-dialog');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const millis = (t) => t?.toMillis ? t.toMillis() : typeof t === 'object' && (t?.seconds ?? t?._seconds) != null ? (t.seconds ?? t._seconds) * 1000 : typeof t === 'string' ? Date.parse(t) || 0 : Number(t) || 0;
const mmss = (s) => { s = Math.max(0, Math.round(s || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const reais = (n) => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
// Valores apenas do adaptador demo. No modo real são substituídos por base.js.
let TIPOS = {
  gratis: { nome: 'Grátis', preco: 0, curto: 'Grátis', selo: 'selo selo-gratis' },
  topo: { nome: 'Topo', preco: 1, curto: 'Topo 1cr', selo: 'selo selo-topo' },
  agora: { nome: 'Tocar agora', preco: 3, curto: '🛡️ 3cr', selo: 'selo selo-agora' },
  derrubar: { nome: 'Derrubar', preco: 5, curto: '⚔️ 5cr', selo: 'selo selo-derrubar' },
  casa: { nome: 'Da casa', preco: 0, curto: 'Da casa', selo: 'selo selo-casa' },
  adm: { nome: 'Balcão', preco: 0, curto: 'Balcão', selo: 'selo selo-casa' },
};
let tempoAtual = (e) => !e?.item ? 0 : Math.min(e.item.duracaoSeg || Infinity, (e.segundoAtual || 0) + (e.pausado ? 0 : Math.max(0, (Date.now() - millis(e.atualizadoEm)) / 1000)));
let esperas = (e, fila) => { let soma = e?.item ? Math.max(0, (e.item.duracaoSeg || 240) - tempoAtual(e)) : 0; return fila.map((x) => { const s = soma; soma += x.duracaoSeg || 240; return s; }); };
let esperaTexto = (s) => s < 60 ? 'agora' : `~${Math.round(s / 60)} min`;
let fonte;
const estado = {
  user: null, perfil: null, config: {}, player: null, fila: [], semana: [], extrato: [],
  aba: 'inicio', tela: '', carregando: {}, erros: {}, resultados: [], origem: '', buscaId: 0,
  escolhido: null, tipo: '', pedindo: false, pagamento: null, valor: null, valorLivre: '', recarregando: false,
  entrada: 'entrar', sessao: {}, pagamentos: [], semServidor: false, sigValidacao: '', reenviando: false, erroValidacao: '', infoValidacao: '',
};
let cancelarUsuario = [];
let cancelarPublico = [];
let cancelarPagamento = null;
let ultimosStatus = new Map();
const statusPag = new Map();
let qr = (texto) => `<span class="mudo">${esc(texto)}</span>`;
let minhasProntas = false;
let perfilLido = false;
let acessoRegistrado = false;

function avisar(mensagem, tipo = 'info') {
  const t = document.createElement('div');
  t.className = `toast toast-${tipo}`;
  t.textContent = mensagem;
  while ($('avisos').children.length >= 2) $('avisos').firstElementChild.remove();
  $('avisos').append(t);
  setTimeout(() => t.remove(), 6500);
}
function erroTexto(e) {
  // Os erros do servidor já vêm em português (base.js); só tratamos o que sobra.
  if (e instanceof TypeError) return 'Não foi possível conectar. Confira o Wi-Fi da loja e tente novamente.';
  return e?.message || 'Não foi possível carregar. Tente novamente.';
}
function online() {
  if (!navigator.onLine && !DEMO) { avisar('Você está sem internet. Reconecte para continuar.', 'aviso'); return false; }
  return true;
}
function atualizarConexao() {
  const semRede = !navigator.onLine && !DEMO; const falha = estado.semServidor && !DEMO;
  $('conexao').hidden = !(semRede || falha);
  $('conexao').textContent = semRede ? 'Você está sem internet. Reconecte para pedir ou recarregar.' : 'Sem conexão com o servidor da loja. Confira o Wi-Fi; os dados voltam sozinhos.';
}
addEventListener('online', atualizarConexao);
addEventListener('offline', atualizarConexao);
atualizarConexao();
$('demo-aviso').hidden = !DEMO;

const icons = {
  inicio: '<path d="m3 10 9-7 9 7v10H3Z"/><path d="M9 20v-7h6v7"/>',
  creditos: '<rect x="3" y="5" width="18" height="15" rx="3"/><path d="M3 9h18M16 14h2"/>',
  perfil: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',
  busca: '<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/>',
};
function icon(nome) { return `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[nome]}</svg>`; }
function logo() { return `<a class="logo" href="${DEMO ? '/?demo=1' : '/'}" aria-label="EsquentaRadio — início"><img src="/assets/icone-amarelo.svg" width="27" height="27" alt=""><span><b>Esquenta</b>Radio</span></a>`; }
function selo(tipo) { const t = TIPOS[tipo] || TIPOS.casa; return `<span class="${esc(t.selo)}">${esc(t.curto)}</span>`; }
function capa(item) {
  const iniciais = String(item.titulo || '♫').split(/\s+/).slice(0, 2).map((x) => x[0]).join('').toUpperCase();
  // Só URLs de imagem https: passam ao DOM; o demo usa capas tipográficas da referência.
  let url = '';
  try { const u = new URL(item.thumbUrl); if (u.protocol === 'https:') url = u.href; } catch { /* Metadado sem capa. */ }
  return `<span class="capa" aria-hidden="true">${esc(iniciais)}${url ? `<img src="${esc(url)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}</span>`;
}
// Uma imagem indisponível mantém a capa com iniciais, sem quebrar o layout.
document.addEventListener('error', (e) => { if (e.target instanceof HTMLImageElement && e.target.closest('.capa')) e.target.parentElement.classList.add('capa-sem-imagem'); }, true);
function mensagemLocal(chave, vazio) {
  if (estado.erros[chave]) return `<p class="estado estado-erro">${esc(estado.erros[chave])}<br><button class="btn btn-fantasma" data-action="reconectar">Tentar novamente</button></p>`;
  if (estado.carregando[chave]) return '<p class="estado" role="status">Carregando…</p>';
  return `<p class="estado">${esc(vazio)}</p>`;
}

function render() {
  app.setAttribute('aria-busy', 'false');
  if (!estado.user) { renderBoasVindas(); return; }
  if (!perfilLido) {
    estado.tela = 'carregando';
    app.innerHTML = `${logo()}${mensagemLocal('perfil', 'Carregando seu perfil…')}`;
    return;
  }
  if (!estado.perfil) {
    if (estado.tela === 'sem-perfil') return;
    estado.tela = 'sem-perfil';
    app.innerHTML = `<header class="cabecalho">${logo()}</header><main><h1>Cadastro não encontrado</h1><p class="mudo">Não achamos os dados desta conta. Saia e entre de novo, ou fale com o balcão.</p><button class="btn btn-primario largura-total" data-action="sair">Sair</button></main>`;
    return;
  }
  if (estado.tela !== 'principal') {
    estado.tela = 'principal';
    app.innerHTML = `<header class="cabecalho">${logo()}<div class="carteira"><span class="moeda" aria-hidden="true">◉</span><span><b id="saldo-header">0</b> créditos</span><button class="recarregar" data-aba="creditos">Recarregar</button></div></header><main id="conteudo"></main><nav class="navegacao" aria-label="Navegação principal">${['inicio', 'creditos', 'perfil'].map((x) => `<button data-aba="${x}" aria-current="${estado.aba === x ? 'page' : 'false'}">${icon(x)}${{ inicio: 'Início', creditos: 'Créditos', perfil: 'Perfil' }[x]}</button>`).join('')}</nav>`;
    renderAba();
  }
  $('saldo-header').textContent = estado.perfil.creditos || 0;
  renderValidacao();
  if (estado.aba === 'inicio') { renderPlayer(); renderGratis(); renderFila(); }
  if (estado.aba === 'creditos') renderCreditos();
  if (estado.aba === 'perfil') renderPerfil();
  if (dialog.open) renderOpcoes();
}

function renderBoasVindas() {
  if (estado.tela === 'boas-vindas') return;
  estado.tela = 'boas-vindas';
  app.innerHTML = `<main class="boas-vindas"><img class="logo-oficial" src="/assets/logo-principal-noite.svg" alt="Esquenta do Povo"><div class="logo" style="justify-content:center"><b>Esquenta</b>Radio</div><h1>Sua música.<br>Sua noite.</h1><p class="introducao">A trilha do Esquenta é feita por você. Escolha, peça e acompanhe ao vivo.</p>${formsEntrada()}<h2>Como funciona</h2><div class="como-funciona">${[
    ['♫', 'Grátis · 0 crédito', 'Vai para o fim da fila. Um pedido a cada intervalo liberado.'],
    ['↑', 'Topo · 1 crédito', 'Passa na frente das grátis, depois dos outros Topo.'],
    ['🛡️', 'Tocar agora · 3 créditos', 'Corta se a atual não estiver protegida. Só Derrubar corta a sua.'],
    ['⚔️', 'Derrubar · 5 créditos', 'Corta até uma de 3. Se a atual for de 5, espera na fila.'],
  ].map(([i, t, d]) => `<div class="como-item"><span class="tipo-icone" aria-hidden="true">${i}</span><div><strong>${t}</strong><p>${d}</p></div></div>`).join('')}</div><p class="aviso-corte">Músicas cortadas saem da fila · sem reembolso. A proteção contra pedidos pagos seguidos também pode fazer um pedido esperar.</p><p class="rodape-privacidade">Conheça nossa <a href="/privacidade" target="_blank" rel="noopener">política de privacidade</a>.</p></main>`;
}
// Entrar e Criar conta ficam no mesmo HTML (um escondido), assim o que a pessoa digitou não some ao trocar de aba.
function formsEntrada() {
  const hoje = new Date().toLocaleDateString('en-CA'); const criar = estado.entrada === 'criar';
  return `<div class="abas-entrada" role="tablist" aria-label="Acesso"><button type="button" role="tab" id="aba-entrar" data-entrada="entrar" aria-selected="${!criar}" aria-controls="form-entrar">Entrar</button><button type="button" role="tab" id="aba-criar" data-entrada="criar" aria-selected="${criar}" aria-controls="form-criar">Criar conta</button></div>
<form id="form-entrar" class="form-perfil" role="tabpanel" aria-labelledby="aba-entrar" ${criar ? 'hidden' : ''} novalidate><label>E-mail<input class="campo" name="email" type="email" required autocomplete="email" inputmode="email" maxlength="120" placeholder="voce@email.com"></label><label>Senha<input class="campo" name="senha" type="password" required autocomplete="current-password" maxlength="100"></label><p class="erro-local" data-erro role="alert"></p><button class="btn btn-primario largura-total" type="submit">Entrar</button><p class="mudo ajuda-senha"><b>Esqueceu a senha?</b> Peça ao balcão uma senha nova. É só falar seu apelido ou WhatsApp.</p></form>
<form id="form-criar" class="form-perfil" role="tabpanel" aria-labelledby="aba-criar" ${criar ? '' : 'hidden'} novalidate><label>Apelido<input class="campo" name="apelido" required minlength="2" maxlength="20" autocomplete="nickname" placeholder="2 a 20 letras · aparece na fila"></label><label>E-mail<input class="campo" name="email" type="email" required autocomplete="email" inputmode="email" maxlength="120" placeholder="voce@email.com"></label><label>Senha<input class="campo" name="senha" type="password" required minlength="6" maxlength="100" autocomplete="new-password" placeholder="mínimo 6 caracteres"></label><label>WhatsApp com DDD<input class="campo" name="whatsapp" required type="tel" inputmode="tel" autocomplete="tel-national" maxlength="15" placeholder="(83) 99999-8888"></label><label>Data de nascimento <small class="mudo">(opcional)</small><input class="campo" type="date" name="nascimento" max="${hoje}" autocomplete="bday"></label><label class="consentimento"><input type="checkbox" name="marketing"><span>Aceito receber promoções do Esquenta por WhatsApp<br><a href="/privacidade" target="_blank" rel="noopener">Política de privacidade</a></span></label><p class="erro-local" data-erro role="alert"></p><button class="btn btn-primario largura-total" type="submit">Criar conta e ganhar bônus</button><p class="mudo ajuda-senha">Confirme seu WhatsApp para liberar os créditos de boas-vindas.</p></form>`;
}
function trocarEntrada(qual) {
  estado.entrada = qual;
  for (const [id, nome] of [['entrar', 'entrar'], ['criar', 'criar']]) {
    const aba = $(`aba-${id}`), form = $(`form-${id}`);
    if (aba) aba.setAttribute('aria-selected', String(nome === qual));
    if (form) form.hidden = nome !== qual;
  }
}
function mascararWhatsApp(valor) {
  const n = String(valor).replace(/\D/g, '').slice(0, 11);
  if (n.length < 3) return n ? `(${n}` : '';
  const d = n.slice(2); const corte = d.length > 8 ? 5 : 4;
  return `(${n.slice(0, 2)}) ${d.slice(0, corte)}${d.length > corte ? '-' + d.slice(corte) : ''}`;
}
function renderAba() {
  const c = $('conteudo');
  if (estado.aba === 'inicio') {
    c.innerHTML = '<div id="validacao"></div><section id="tocando" aria-label="Tocando agora"></section><div id="gratis-faixa" class="gratis-faixa"></div><form id="form-busca" class="busca" role="search">' + icon('busca') + '<label class="sr-only" for="termo-busca">Buscar música ou colar link do YouTube</label><input id="termo-busca" name="termo" type="search" required maxlength="300" placeholder="Buscar música ou colar link do YouTube" autocomplete="off"><button id="buscar-botao" type="submit" aria-label="Buscar música">→</button></form><div class="atalhos" aria-label="Descobrir músicas"><button data-action="favoritas" aria-pressed="false">♡ Suas favoritas</button><button data-action="semana" aria-pressed="false">↗ Mais tocadas da semana</button></div><section id="resultados" aria-label="Resultados da busca" aria-live="polite"></section><section aria-label="Fila ao vivo"><div id="fila-cabecalho" class="secao-cabecalho"></div><div id="fila" class="lista"></div></section>';
    renderResultados(); renderPlayer(); renderGratis(); renderFila();
  } else if (estado.aba === 'creditos') {
    c.innerHTML = '<h1>Seus créditos</h1><div id="validacao"></div><section id="creditos-conteudo"></section>';
    renderCreditos();
  } else {
    c.innerHTML = '<h1>Seu perfil</h1><div id="validacao"></div><section id="perfil-conteudo"></section>';
    renderPerfil();
  }
  estado.sigValidacao = ''; renderValidacao();
  document.querySelectorAll('.navegacao [data-aba]').forEach((b) => b.setAttribute('aria-current', b.dataset.aba === estado.aba ? 'page' : 'false'));
}
function mudarAba(aba) { if (estado.tela !== 'principal') return; estado.aba = aba; renderAba(); scrollTo({ top: 0, behavior: 'instant' }); }
function renderPlayer() {
  if (!$('tocando')) return;
  const e = estado.player; const i = e?.item;
  if (estado.erros.player || estado.carregando.player || !i) {
    $('tocando').innerHTML = `<div class="agora"><div class="rotulo">TOCANDO AGORA</div>${mensagemLocal('player', 'O som está entre músicas. Escolha a próxima!')}</div>`; return;
  }
  const protecao = i.protecao >= 5 ? 'protegida · outra de 5 espera' : i.protecao >= 3 ? 'só Derrubar ⚔️ 5cr corta esta' : i.tipo === 'casa' ? 'seu pedido pode tocar já' : 'Tocar agora ou Derrubar podem cortar';
  $('tocando').innerHTML = `<article class="agora"><div class="agora-topo"><div class="rotulo"><span class="equalizador" aria-hidden="true"><i></i><i></i><i></i><i></i></span>${e.pausado ? 'EM PAUSA' : 'TOCANDO AGORA'}</div>${selo(i.tipo)}</div><div class="agora-corpo">${capa(i)}<div class="texto-musica"><h2 class="nome-musica">${esc(i.titulo)}</h2><div class="canal">${esc(i.canal)}</div><div class="quem">pedido por <b>@${esc(i.apelido)}</b> · <em>${esc(TIPOS[i.tipo]?.nome || 'Da casa')}</em></div></div></div><div id="progresso" class="progresso" role="progressbar" aria-label="Progresso da música" aria-valuemin="0"><i id="barra-progresso"></i></div><div class="tempos"><span id="tempo-atual">0:00</span><span class="protecao">${esc(protecao)}</span><span>${i.duracaoSeg ? mmss(i.duracaoSeg) : '—:—'}</span></div>${i.uid === estado.user?.uid ? '<button class="btn btn-perigo tirar" data-action="tirar">Tirar minha música</button>' : ''}</article>`;
  atualizarProgresso();
}
function atualizarProgresso() {
  const e = estado.player; if (!$('tempo-atual') || !e?.item) return;
  const tempo = tempoAtual(e); const dur = e.item.duracaoSeg;
  $('tempo-atual').textContent = mmss(tempo);
  $('barra-progresso').style.width = `${dur ? Math.min(100, tempo / dur * 100) : 0}%`;
  $('progresso').setAttribute('aria-valuenow', Math.floor(tempo));
  if (dur) $('progresso').setAttribute('aria-valuemax', dur);
  $('progresso').setAttribute('aria-valuetext', `${mmss(tempo)} de ${dur ? mmss(dur) : 'duração desconhecida'}`);
}
function segundosGratis() { return Math.max(0, Math.ceil((millis(estado.perfil?.ultimoGratisEm) + (estado.config.minutosEntreGratis || 5) * 60000 - Date.now()) / 1000)); }
function bloqueioGratis() {
  if (estado.perfil?.bloqueado) return 'Seu acesso a pedidos está bloqueado. Fale com o balcão.';
  if (segundosGratis()) return `Libera em ${mmss(segundosGratis())}`;
  if (estado.fila.length >= (estado.config.filaMax || 30)) return 'Fila cheia para pedidos grátis';
  const max = estado.config.maxGratisNaFilaPorPessoa || 0;
  if (max && estado.fila.filter((x) => x.uid === estado.user?.uid && x.tipo === 'gratis').length >= max) return 'Aguarde sua música grátis na fila';
  return '';
}
function renderGratis() {
  if (!$('gratis-faixa')) return;
  const seg = segundosGratis(); const bloqueio = bloqueioGratis();
  $('gratis-faixa').innerHTML = `<span aria-hidden="true">◷</span><span>${seg ? `Seu próximo grátis em <b>${mmss(seg)}</b>` : bloqueio ? esc(bloqueio) : '<b>Grátis liberado</b>'}</span><span class="gratis-regra">1 a cada ${esc(estado.config.minutosEntreGratis || 5)} min</span>`;
}
function renderFila() {
  if (!$('fila')) return;
  const fila = estado.fila; const tempos = esperas(estado.player, fila); const minha = fila.findIndex((i) => i.uid === estado.user?.uid);
  $('fila-cabecalho').innerHTML = `<h3>Fila<span>${fila.length} ${fila.length === 1 ? 'música' : 'músicas'}</span></h3>${minha >= 0 ? `<span class="minha-espera">Sua toca em ${esc(esperaTexto(tempos[minha]))}</span>` : '<span class="mudo" style="font-size:11px">ao vivo</span>'}`;
  $('fila').innerHTML = estado.erros.fila || estado.carregando.fila || !fila.length ? mensagemLocal('fila', 'A fila está livre. Peça sua música!') : fila.map((i, n) => `<article class="fila-linha ${i.uid === estado.user?.uid ? 'minha' : ''}"><span class="posicao">${n + 1}</span>${capa(i)}<div class="texto-musica"><h4 class="nome-musica">${esc(i.titulo)}</h4><div class="canal">${esc(i.canal)} · @${esc(i.apelido)}${i.uid === estado.user?.uid ? '<span class="voce">você</span>' : ''}</div></div><div class="fila-direita">${selo(i.tipo)}<small>${esc(esperaTexto(tempos[n]))}</small></div></article>`).join('');
}
function renderResultados() {
  if (!$('resultados')) return;
  document.querySelectorAll('.atalhos button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.action === estado.origem ? 'true' : 'false'));
  if (!estado.origem) { $('resultados').innerHTML = ''; return; }
  const titulo = { favoritas: 'Suas favoritas', semana: 'Mais tocadas da semana', busca: 'Resultados' }[estado.origem];
  const lista = estado.origem === 'favoritas' ? estado.perfil.favoritos || [] : estado.origem === 'semana' ? estado.semana : estado.resultados;
  const erro = estado.erros.busca || (estado.origem === 'semana' && estado.erros.semana);
  $('resultados').innerHTML = `<div class="secao-cabecalho"><h3>${titulo}</h3><button class="btn btn-fantasma" data-action="fechar-resultados" aria-label="Fechar resultados">×</button></div>${estado.carregando.busca || (estado.origem === 'semana' && estado.carregando.semana) ? '<p class="estado" role="status">Buscando músicas…</p>' : erro ? `<p class="estado estado-erro" role="alert">${esc(erro)}</p>` : !lista.length ? `<p class="estado">${estado.origem === 'favoritas' ? 'Toque no coração de uma música para guardar aqui.' : 'Nenhuma música por aqui ainda.'}</p>` : lista.map((i, n) => {
    const favorita = (estado.perfil.favoritos || []).some((f) => f.videoId === i.videoId);
    return `<article class="resultado"><button class="resultado-escolher" data-resultado="${n}" ${i.permitido === false ? 'disabled' : ''} aria-label="Pedir ${esc(i.titulo)}">${capa(i)}<span class="texto-musica"><span class="nome-musica">${esc(i.titulo)}</span><span class="canal" style="display:block">${esc(i.canal)}</span><span class="duracao">${i.duracaoSeg ? mmss(i.duracaoSeg) : 'duração não informada'}</span>${i.permitido === false ? `<span class="erro-local"> ${esc(i.motivo || 'Indisponível')}</span>` : ''}</span></button><button class="coracao" aria-pressed="${favorita}" data-favorito="${n}" aria-label="${favorita ? 'Remover dos' : 'Adicionar aos'} favoritos: ${esc(i.titulo)}">${favorita ? '♥' : '♡'}</button></article>`;
  }).join('')}`;
}
function listaResultados() { return estado.origem === 'favoritas' ? estado.perfil.favoritos || [] : estado.origem === 'semana' ? estado.semana : estado.resultados; }

function abrirPedido(item) {
  estado.escolhido = item; estado.tipo = ''; estado.pedindo = false;
  dialog.innerHTML = `<div class="alca" aria-hidden="true"></div><div class="pedido-cabecalho"><h2 id="pedido-titulo">Como você quer pedir?</h2><button class="fechar" data-action="fechar-pedido" aria-label="Fechar pedido">×</button></div><div class="pedido-contexto"><strong>${esc(item.titulo)}</strong> · saldo <strong id="saldo-sheet">${estado.perfil.creditos || 0} cr</strong><div id="atual-sheet"></div></div><div id="opcoes" class="opcoes" role="group" aria-label="Tipo de pedido"></div><p class="aviso-corte">Músicas cortadas saem da fila · sem reembolso</p><p id="pedido-erro" class="pedido-erro" role="alert"></p><button id="confirmar-pedido" class="btn btn-primario confirmar-pedido" data-action="pedir" disabled>Escolha uma opção</button>`;
  renderOpcoes(); dialog.showModal();
}
function previsao(tipo) {
  const atual = estado.player?.item; const t = TIPOS[tipo];
  if (!atual || atual.tipo === 'casa' || atual.protecao === -1) return { corta: true, texto: atual ? 'Substitui a música da casa e toca agora' : 'Toca agora: o player está livre' };
  if (tipo === 'gratis') return { corta: false, texto: `Vai para o fim da fila · 1 a cada ${estado.config.minutosEntreGratis || 5} min` };
  if (tipo === 'topo') return { corta: false, texto: 'Passa na frente das grátis, depois dos outros Topo' };
  const dominio = estado.player.pagasSeguidas >= (estado.config.maxPagasSeguidas || 3) && estado.fila.some((x) => x.prioridade <= 2);
  if (dominio) return { corta: false, texto: 'Entra na fila: um pedido normal tem a vez pela proteção contra pagos seguidos' };
  if ((atual.protecao || 0) < t.preco) return { corta: true, texto: `Corta “${atual.titulo}” e toca agora` };
  const prioridade = tipo === 'agora' ? 3 : 4;
  const posicao = estado.fila.filter((x) => x.prioridade >= prioridade).length + 1;
  return { corta: false, texto: `Entra como ${posicao}ª da fila; a atual está protegida${posicao > 1 ? '. Há pedidos de prioridade igual ou maior na frente' : ''}` };
}
function motivoDesabilitado(tipo) {
  if (estado.perfil?.bloqueado) return 'Pedidos bloqueados. Fale com o balcão.';
  if (tipo === 'gratis') return bloqueioGratis();
  return (estado.perfil?.creditos || 0) < TIPOS[tipo].preco ? 'Saldo insuficiente' : '';
}
function renderOpcoes() {
  if (!$('opcoes')) return;
  const focoTipo = dialog.contains(document.activeElement) ? document.activeElement.dataset.tipo : null;
  if (estado.tipo && motivoDesabilitado(estado.tipo)) estado.tipo = '';
  $('saldo-sheet').textContent = `${estado.perfil.creditos || 0} cr`;
  const atual = estado.player?.item;
  $('atual-sheet').innerHTML = atual ? `<span class="mudo">Agora: ${esc(atual.titulo)} ${selo(atual.tipo)}</span>` : 'Nenhuma música tocando';
  $('opcoes').innerHTML = ['gratis', 'topo', 'agora', 'derrubar'].map((tipo) => {
    const t = TIPOS[tipo]; const motivo = motivoDesabilitado(tipo); const p = previsao(tipo);
    return `<button class="opcao ${estado.tipo === tipo ? 'selecionada' : ''}" data-tipo="${tipo}" aria-pressed="${estado.tipo === tipo}" ${motivo || estado.pedindo ? 'disabled' : ''}><span class="tipo-icone" aria-hidden="true">${{ gratis: '♫', topo: '↑', agora: '🛡️', derrubar: '⚔️' }[tipo]}</span><span class="opcao-texto"><strong>${esc(t.nome)}</strong><p>${esc(p.texto)}</p>${motivo ? `<small>${esc(motivo)}</small>` : tipo === 'agora' ? '<small>Só Derrubar pode cortar a sua</small>' : tipo === 'derrubar' ? '<small>Outra de 5 espera a sua terminar</small>' : ''}</span><span class="preco-opcao">${t.preco}<small>${t.preco === 1 ? 'crédito' : 'créditos'}</small></span></button>`;
  }).join('');
  const b = $('confirmar-pedido'); b.disabled = !estado.tipo || estado.pedindo;
  b.textContent = estado.pedindo ? 'Enviando pedido…' : estado.tipo ? `Confirmar ${TIPOS[estado.tipo].nome} · ${TIPOS[estado.tipo].preco ? TIPOS[estado.tipo].preco + ' cr' : 'grátis'}` : 'Escolha uma opção';
  if (focoTipo) dialog.querySelector(`[data-tipo="${focoTipo}"]:not(:disabled)`)?.focus({ preventScroll: true });
}

const motivosTransacao = { bonus_cadastro: 'Bônus de cadastro', topo: 'Topo da fila', agora: 'Tocar agora', derrubar: 'Derrubar', reembolso: 'Reembolso', ajuste_adm: 'Ajuste do balcão', compra_pix: 'Recarga Pix', compra_dinheiro: 'Compra no caixa' };
function renderCreditos() {
  if (!$('creditos-conteudo')) return;
  const saldo = estado.perfil.creditos || 0; const config = estado.config; const pagamento = estado.pagamento;
  const foco = $('creditos-conteudo').contains(document.activeElement) ? document.activeElement.id : '';
  $('creditos-conteudo').innerHTML = `<div class="saldo-card"><p>Seu saldo disponível</p><div class="saldo-valor">${saldo} <small>créditos</small></div><p>1 crédito = R$ 1,00</p></div>${estado.erros.config ? `<p class="erro-local">${esc(estado.erros.config)}</p>` : ''}${blocoRecarga(config, pagamento)}<div class="secao-cabecalho"><h3>Extrato</h3><span class="mudo" style="font-size:11px">últimos 20 movimentos</span></div><div class="lista">${estado.carregando.extrato || estado.erros.extrato || !estado.extrato.length ? mensagemLocal('extrato', 'Suas movimentações aparecem aqui.') : estado.extrato.map((x) => {
    const data = millis(x.criadoEm); const hora = data ? new Date(data).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'Agora';
    return `<article class="transacao"><span class="transacao-icone" aria-hidden="true">${x.delta >= 0 ? '+' : '−'}</span><div class="transacao-texto"><strong>${esc(motivosTransacao[x.motivo] || 'Movimentação')}</strong><time>${esc(hora)}</time></div><div class="transacao-valores"><div class="valor-transacao ${x.delta < 0 ? 'negativo' : ''}">${x.delta >= 0 ? '+' : '−'}${Math.abs(x.delta)}</div><small>saldo ${esc(x.saldoDepois)}</small></div></article>`;
  }).join('')}</div>`;
  if (foco) $(foco)?.focus({ preventScroll: true });
  atualizarExpiracao();
}
const caixaAviso = '<section class="cartao caixa-aviso" aria-label="Comprar no caixa"><strong>Compre créditos no caixa</strong><p>Dinheiro, cartão ou Pix direto no balcão. Fale seu apelido e os créditos entram na hora.</p></section>';
function valorEscolhido() {
  return estado.valorLivre !== '' ? Number(estado.valorLivre) : estado.valor;
}
function valorValido(v) { return Number.isInteger(v) && v >= 1 && v <= (Number(estado.config.pixMaximo) || 200); }
function blocoRecarga(config, pagamento) {
  if (!config.pixHabilitado && !pagamento) return `<h2>Recarregar</h2>${caixaAviso}${pendentesLista()}`;
  if (pagamento) return `<h2>Recarregar por Pix</h2>${renderPagamento(pagamento)}${caixaAviso}`;
  const max = Number(config.pixMaximo) || 200; const v = valorEscolhido();
  return `<h2>Recarregar por Pix</h2><p class="mudo" style="margin-top:-6px">1 crédito = R$ 1,00 · escolha o valor, gere o Pix e mostre no caixa.</p><div class="pacotes" aria-label="Valores de recarga">${(config.pacotesPix || []).map((n) => `<button class="pacote ${v === n && estado.valorLivre === '' ? 'selecionado' : ''}" data-pacote="${n}" ${estado.recarregando ? 'disabled' : ''} aria-pressed="${v === n && estado.valorLivre === ''}"><span class="valor-pacote">${n}</span><small>créditos</small><b>${reais(n)}</b></button>`).join('')}</div><label class="valor-livre">Outro valor (1 a ${max})<input class="campo" id="valor-livre" name="valor-livre" type="number" inputmode="numeric" min="1" max="${max}" step="1" placeholder="Ex.: 15" value="${esc(estado.valorLivre)}" ${estado.recarregando ? 'disabled' : ''}></label><button id="gerar-pix" class="btn btn-primario largura-total" data-action="recarga" ${!valorValido(v) || estado.recarregando ? 'disabled' : ''}>${estado.recarregando ? 'Gerando Pix…' : valorValido(v) ? `Gerar Pix · ${reais(v)}` : 'Escolha um valor'}</button><p id="recarga-erro" class="erro-local" role="alert">${esc(estado.erros.recarga || '')}</p>${pendentesLista()}${caixaAviso}`;
}
function pendentesLista() {
  const lista = estado.pagamentos.filter((p) => p.status === 'pendente' && millis(p.expiraEm) > Date.now() && p.id !== estado.pagamento?.id);
  if (!lista.length) return '';
  return `<div class="secao-cabecalho"><h3>Pix esperando o caixa</h3></div><div class="lista">${lista.map((p) => `<div class="pix-pendente"><span><b>${reais(p.valor)}</b> · ${esc(p.creditos)} créditos<small class="mudo" style="display:block">vence às ${esc(new Date(millis(p.expiraEm)).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }))}</small></span><button class="btn" data-abrir-pix="${esc(p.id)}">Abrir QR</button></div>`).join('')}</div>`;
}
function renderPagamento(p) {
  const pendente = p.status === 'pendente';
  const status = { pago: 'Pagamento confirmado! Os créditos entraram no seu saldo.', expirado: 'Este Pix venceu. Se você já pagou, mostre o comprovante no caixa. Senão, gere um novo.', cancelado: 'Este Pix foi cancelado. Gere um novo se ainda quiser recarregar.', pendente: 'Aguardando o caixa confirmar · seu saldo atualiza sozinho' }[p.status] || 'Conferindo pagamento…';
  const titulo = { pago: 'Créditos recebidos', expirado: 'Pix vencido', cancelado: 'Pix cancelado' }[p.status] || 'Seu Pix';
  const fim = pendente ? '' : `<button class="btn ${p.status === 'pago' ? 'btn-primario' : ''} largura-total" style="margin-top:12px" data-action="fechar-pagamento">${p.status === 'pago' ? 'Ok' : 'Escolher outro valor'}</button>`;
  return `<section class="cartao recarga" aria-label="Pagamento Pix"><div class="linha-entre"><h3>${titulo}</h3><span id="pix-expira" class="mudo" style="font-size:11px"></span></div>${pendente ? `<div class="pix-corpo"><div class="qr-pix" role="img" aria-label="QR code do Pix para pagar ${esc(reais(p.valor || p.creditos))}">${qr(p.qrCode)}</div><div class="pix-dados"><p>VALOR<b>${reais(p.valor || p.creditos)}</b></p><p>VOCÊ RECEBE<b>${esc(p.creditos)} créditos</b></p>${DEMO ? '<p>DADOS FICTÍCIOS</p>' : ''}</div></div><ol class="pix-passos"><li>Pague pelo app do seu banco (QR ou código).</li><li>Mostre esta tela no caixa.</li><li>Os créditos entram quando o caixa confirmar.</li></ol><button class="btn btn-primario largura-total" data-action="copiar-pix">Copiar código Pix</button><textarea class="campo codigo-pix" id="codigo-pix" aria-label="Código Pix copia e cola" readonly rows="3">${esc(p.qrCode || '')}</textarea>${DEMO ? '<button class="btn largura-total" style="margin-top:10px" data-action="simular-pix">Simular confirmação do caixa (demo)</button>' : ''}<button class="btn btn-fantasma largura-total" style="margin-top:8px" data-action="fechar-pagamento">Voltar (o Pix continua valendo)</button>` : ''}<p class="pix-status" role="status">${status}</p>${estado.erros.pagamento ? `<p class="erro-local" role="alert">${esc(estado.erros.pagamento)}</p>` : ''}${fim}</section>`;
}
// Cartão "Confirme seu WhatsApp": só é refeito quando algo muda, para não apagar o código que a pessoa está digitando.
function renderValidacao() {
  const c = $('validacao'); const p = estado.perfil; if (!c || !p) return;
  const mostrar = p.whatsappVerificado === false && Number(p.bonusPendente) > 0;
  const zapLigado = estado.sessao?.whatsappLigado;
  const sig = [mostrar, p.bonusPendente, zapLigado, estado.reenviando, estado.erroValidacao, estado.infoValidacao, estado.aba].join('|');
  if (sig === estado.sigValidacao) return;
  estado.sigValidacao = sig;
  if (!mostrar) { c.innerHTML = ''; return; }
  const digitado = $('codigo-zap')?.value || '';
  c.innerHTML = `<section class="cartao destaque-validar" aria-label="Confirmar WhatsApp"><h2>Confirme seu WhatsApp e ganhe ${esc(p.bonusPendente)} créditos</h2><p class="mudo">${zapLigado === false ? 'O envio automático do código está desligado. Peça ao balcão para validar o seu WhatsApp.' : `Enviamos um código de 6 números para o WhatsApp ${esc(mascararWhatsApp(p.whatsapp || ''))}.`}</p><form id="form-validar" class="form-validar" novalidate><input class="campo codigo-zap" id="codigo-zap" name="codigo" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" placeholder="000000" aria-label="Código de 6 dígitos" value="${esc(digitado)}"><button class="btn btn-primario" type="submit">Confirmar</button></form>${estado.erroValidacao ? `<p class="erro-local" role="alert">${esc(estado.erroValidacao)}</p>` : ''}${estado.infoValidacao ? `<p class="ok-local" role="status">${esc(estado.infoValidacao)}</p>` : ''}<button class="btn btn-fantasma largura-total" data-action="reenviar-codigo" ${estado.reenviando ? 'disabled' : ''}>${estado.reenviando ? 'Enviando…' : 'Reenviar código'}</button><p class="mudo" style="font-size:12px;margin:8px 0 0">Pode pedir música grátis mesmo sem confirmar. O bônus só entra depois.${DEMO ? ' <b>Demo: o código é 123456.</b>' : ''}</p></section>`;
}
function atualizarExpiracao() {
  const p = estado.pagamento; if (!p || p.status !== 'pendente') return;
  const restante = Math.max(0, Math.ceil((millis(p.expiraEm) - Date.now()) / 1000));
  if (!restante) { p.status = 'expirado'; if (estado.aba === 'creditos') renderCreditos(); return; }
  if ($('pix-expira')) $('pix-expira').textContent = `expira em ${mmss(restante)}`;
}
function renderPerfil() {
  if (!$('perfil-conteudo')) return;
  const p = estado.perfil;
  $('perfil-conteudo').innerHTML = `<div class="cartao perfil-card"><div class="avatar" aria-hidden="true">${esc((p.apelido || 'C').slice(0, 1).toUpperCase())}</div><h2>@${esc(p.apelido)}</h2><p>${esc(p.email || estado.sessao?.email || '')}${p.whatsapp ? `<br>WhatsApp ${esc(mascararWhatsApp(p.whatsapp))} · ${p.whatsappVerificado ? 'confirmado ✓' : 'ainda não confirmado'}` : ''}</p><p>${p.consentimentoMarketing?.aceito ? 'Você aceitou receber promoções.' : 'Você não está inscrito nas promoções.'} Para alterar essa escolha, fale com o balcão.</p>${p.bloqueado ? '<p class="erro-local">Seu acesso a pedidos está bloqueado. Fale com o balcão.</p>' : ''}<a href="/privacidade" target="_blank" rel="noopener">Privacidade e exclusão de dados</a><button class="btn btn-fantasma largura-total" style="margin-top:24px" data-action="sair">Sair da conta</button></div>`;
}

async function fazerBusca(form) {
  if (!online()) return;
  const termo = new FormData(form).get('termo').trim(); if (!termo) return;
  const id = ++estado.buscaId;
  estado.origem = 'busca'; estado.carregando.busca = true; estado.erros.busca = ''; renderResultados();
  $('buscar-botao').disabled = true;
  try {
    const link = /^(https?:\/\/|www\.)/i.test(termo) || /(?:youtu\.be|youtube\.com)\//i.test(termo);
    const r = await fonte.call(link ? 'lerLink' : 'buscar', link ? { url: termo } : { termo });
    if (id !== estado.buscaId) return;
    estado.resultados = link ? r.video ? [r.video] : [] : r.resultados || [];
  } catch (e) {
    if (id !== estado.buscaId) return;
    estado.resultados = [];
    estado.erros.busca = e.code === 'failed-precondition' ? 'A busca está indisponível agora. Cole o link do YouTube para pedir sua música.' : erroTexto(e);
  } finally {
    if (id === estado.buscaId) { estado.carregando.busca = false; if ($('buscar-botao')) $('buscar-botao').disabled = false; renderResultados(); }
  }
}
// Guarda um recado para depois do reload (entrar/cadastrar/sair recarregam a página).
const lembrar = (chave, valor) => { try { sessionStorage.setItem(chave, valor); } catch { /* sem armazenamento: só perde o recado */ } };
const recuperar = (chave) => { try { const v = sessionStorage.getItem(chave); sessionStorage.removeItem(chave); return v; } catch { return null; } };
// No servidor real a página recarrega (cookie novo); no demo só refazemos a sessão em memória.
function recarregarPagina() { if (DEMO) iniciarSessao(); else location.reload(); }
async function enviarEntrada(form) {
  if (!online() || !form.reportValidity()) return;
  const criar = form.id === 'form-criar'; const dados = new FormData(form);
  const botao = form.querySelector('button[type=submit]'); const rotulo = botao.textContent; const erro = form.querySelector('[data-erro]');
  botao.disabled = true; botao.textContent = criar ? 'Criando conta…' : 'Entrando…'; erro.textContent = '';
  try {
    if (criar) {
      const r = await fonte.call('cadastrar', {
        apelido: String(dados.get('apelido')).trim(), email: String(dados.get('email')).trim(), senha: String(dados.get('senha')),
        whatsapp: String(dados.get('whatsapp')).replace(/\D/g, ''), nascimento: dados.get('nascimento') || undefined, aceitaMarketing: dados.get('marketing') === 'on',
      });
      lembrar('esq_recado', r.codigoEnviado ? 'codigo' : 'conta');
    } else await fonte.call('entrar', { email: String(dados.get('email')).trim(), senha: String(dados.get('senha')) });
    recarregarPagina();
  } catch (e) { erro.textContent = erroTexto(e); botao.disabled = false; botao.textContent = rotulo; }
}
async function validarWhatsapp(form) {
  if (!online()) return;
  const codigo = String(new FormData(form).get('codigo') || '').replace(/\D/g, '');
  if (codigo.length !== 6) { estado.erroValidacao = 'Digite os 6 números do código.'; estado.infoValidacao = ''; renderValidacao(); $('codigo-zap')?.focus(); return; }
  const botao = form.querySelector('button[type=submit]'); botao.disabled = true;
  try {
    const r = await fonte.call('validarCodigo', { codigo });
    estado.erroValidacao = ''; estado.infoValidacao = '';
    avisar(r.bonus ? `WhatsApp confirmado! Você ganhou ${r.bonus} créditos.` : 'WhatsApp confirmado!', 'ok');
    if (estado.perfil) { estado.perfil = { ...estado.perfil, whatsappVerificado: true, bonusPendente: 0, creditos: r.creditos ?? estado.perfil.creditos }; render(); }
  } catch (e) { estado.erroValidacao = erroTexto(e); estado.infoValidacao = ''; renderValidacao(); $('codigo-zap')?.focus(); }
}
async function reenviarCodigo() {
  if (estado.reenviando || !online()) return;
  estado.reenviando = true; estado.erroValidacao = ''; estado.infoValidacao = ''; renderValidacao();
  try {
    const r = await fonte.call('enviarCodigo');
    estado.infoValidacao = r.jaValidado ? 'Seu WhatsApp já está confirmado.' : 'Código enviado! Confira seu WhatsApp.';
    // O servidor só libera outro código depois de 1 minuto: seguramos o botão até lá.
    setTimeout(() => { estado.reenviando = false; renderValidacao(); }, 60000);
  } catch (e) {
    // Sem zap ligado (failed-precondition) o erro já manda pedir ao balcão; qualquer erro mostra a mensagem do servidor.
    estado.erroValidacao = erroTexto(e); estado.reenviando = false;
  }
  renderValidacao();
}
async function favoritar(indice) {
  if (!online()) return;
  const item = listaResultados()[indice]; if (!item) return;
  let favoritos = [...(estado.perfil.favoritos || [])];
  const existe = favoritos.some((x) => x.videoId === item.videoId);
  if (existe) favoritos = favoritos.filter((x) => x.videoId !== item.videoId);
  else {
    if (favoritos.length >= 30) { avisar('Você pode guardar até 30 favoritas. Remova uma para adicionar outra.', 'aviso'); return; }
    favoritos.push({ videoId: item.videoId, titulo: item.titulo || '', canal: item.canal || '', duracaoSeg: item.duracaoSeg ?? null, thumbUrl: item.thumbUrl || '' });
  }
  document.querySelectorAll('[data-favorito]').forEach((b) => { b.disabled = true; });
  try { await fonte.favoritos(estado.user.uid, favoritos); avisar(existe ? 'Música removida das favoritas.' : 'Música guardada nas favoritas.', 'ok'); }
  catch (e) { avisar(erroTexto(e), 'erro'); }
  finally { document.querySelectorAll('[data-favorito]').forEach((b) => { b.disabled = false; }); }
}
async function pedir() {
  if (estado.pedindo || !estado.tipo || !online()) return;
  const tipo = estado.tipo; const bloqueio = motivoDesabilitado(tipo);
  if (bloqueio) { $('pedido-erro').textContent = bloqueio; return; }
  const item = estado.escolhido; estado.pedindo = true; renderOpcoes(); $('pedido-erro').textContent = '';
  try {
    const r = await fonte.call('pedir', { videoId: item.videoId, titulo: item.titulo, canal: item.canal || '', duracaoSeg: item.duracaoSeg ?? null, thumbUrl: item.thumbUrl || '', tipo });
    dialog.close();
    if (r.acao === 'tocando') avisar('Sua música está tocando agora!', 'ok');
    else {
      const idx = estado.fila.findIndex((x) => x.id === r.itemId);
      const espera = idx >= 0 ? esperas(estado.player, estado.fila)[idx] : estimarEspera(tipo);
      avisar(`Pedido confirmado! Posição ${r.posicao} · espera estimada ${esperaTexto(espera)}. A fila pode mudar.`, 'ok');
    }
  } catch (e) { if ($('pedido-erro')) $('pedido-erro').textContent = erroTexto(e); }
  finally { estado.pedindo = false; if (dialog.open) renderOpcoes(); }
}
function estimarEspera(tipo) {
  const prioridade = { gratis: 1, topo: 2, agora: 3, derrubar: 4 }[tipo];
  const antes = estado.fila.filter((x) => x.prioridade >= prioridade);
  return (estado.player?.item ? Math.max(0, (estado.player.item.duracaoSeg || 240) - tempoAtual(estado.player)) : 0) + antes.reduce((n, x) => n + (x.duracaoSeg || 240), 0);
}
async function criarRecarga() {
  const creditos = valorEscolhido();
  if (!online() || estado.recarregando || !estado.config.pixHabilitado || !valorValido(creditos)) return;
  estado.recarregando = true; estado.erros.recarga = ''; renderCreditos();
  try {
    const r = await fonte.call('criarRecarga', { creditos });
    abrirPagamento({ id: r.pagamentoId, qrCode: r.qrCode, valor: r.valor, creditos: r.creditos, expiraEm: r.expiraEm, status: 'pendente' });
  } catch (e) { estado.erros.recarga = erroTexto(e); }
  finally { estado.recarregando = false; if (estado.aba === 'creditos') renderCreditos(); }
}
// Abre o QR de um Pix (novo ou pendente) e acompanha o status dele em tempo real.
function abrirPagamento(p) {
  cancelarPagamento?.(); estado.erros.pagamento = '';
  estado.pagamento = p; statusPag.set(p.id, p.status);
  cancelarPagamento = fonte.ouvirPagamento(p.id, (v) => {
    if (!v || estado.pagamento?.id !== p.id) return;
    estado.pagamento = { ...estado.pagamento, ...v, id: p.id }; estado.erros.pagamento = '';
    notificarPagamento(estado.pagamento);
    if (estado.aba === 'creditos') renderCreditos();
  }, (e) => { estado.erros.pagamento = `Não foi possível acompanhar o Pix: ${erroTexto(e)}. Confira seu saldo daqui a pouco.`; if (estado.aba === 'creditos') renderCreditos(); });
  if (estado.aba === 'creditos') renderCreditos();
}
function fecharPagamento() { cancelarPagamento?.(); cancelarPagamento = null; estado.pagamento = null; estado.erros.pagamento = ''; if (estado.aba === 'creditos') renderCreditos(); }
// Avisa uma vez quando um Pix que estava pendente muda de status (vale para o aberto e para os da lista).
function notificarPagamento(p) {
  const anterior = statusPag.get(p.id);
  if (anterior && anterior !== 'pendente' && p.status === 'pendente') return; // dado atrasado: não volta atrás
  statusPag.set(p.id, p.status);
  if (anterior !== 'pendente' || p.status === 'pendente') return;
  if (p.status === 'pago') avisar(`Pix confirmado! ${p.creditos} créditos entraram no seu saldo.`, 'ok');
  else if (p.status === 'expirado') avisar('Seu Pix venceu. Se você já pagou, fale com o caixa.', 'aviso');
  else if (p.status === 'cancelado') avisar('Seu Pix foi cancelado.', 'aviso');
}
function atualizarBotaoRecarga() {
  const v = valorEscolhido(); const b = $('gerar-pix');
  if (b) { b.disabled = !valorValido(v) || estado.recarregando; b.textContent = valorValido(v) ? `Gerar Pix · ${reais(v)}` : 'Escolha um valor'; }
  document.querySelectorAll('.pacote').forEach((p) => { const sel = estado.valorLivre === '' && Number(p.dataset.pacote) === v; p.classList.toggle('selecionado', sel); p.setAttribute('aria-pressed', String(sel)); });
}
async function copiarPix() {
  if (!estado.pagamento?.qrCode || estado.pagamento.status !== 'pendente') return;
  try { await navigator.clipboard.writeText(estado.pagamento.qrCode); avisar('Código Pix copiado.', 'ok'); }
  catch { const c = $('codigo-pix'); if (c) { c.focus(); c.select(); } avisar('Selecione e copie o código Pix no campo abaixo.', 'aviso'); }
}

document.addEventListener('submit', (e) => {
  if (e.target.id === 'form-busca') { e.preventDefault(); fazerBusca(e.target); }
  if (e.target.id === 'form-entrar' || e.target.id === 'form-criar') { e.preventDefault(); enviarEntrada(e.target); }
  if (e.target.id === 'form-validar') { e.preventDefault(); validarWhatsapp(e.target); }
});
document.addEventListener('input', (e) => {
  if (e.target.name === 'whatsapp') e.target.value = mascararWhatsApp(e.target.value);
  if (e.target.id === 'codigo-zap') e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6);
  if (e.target.id === 'valor-livre') { estado.valorLivre = e.target.value.replace(/\D/g, '').slice(0, 4); estado.erros.recarga = ''; atualizarBotaoRecarga(); }
});
document.addEventListener('click', async (e) => {
  const b = e.target.closest('button'); if (!b || b.disabled) return;
  if (b.dataset.aba) { mudarAba(b.dataset.aba); return; }
  if (b.dataset.resultado != null) { abrirPedido(listaResultados()[Number(b.dataset.resultado)]); return; }
  if (b.dataset.favorito != null) { await favoritar(Number(b.dataset.favorito)); return; }
  if (b.dataset.tipo) { estado.tipo = b.dataset.tipo; renderOpcoes(); return; }
  if (b.dataset.pacote) { estado.valor = Number(b.dataset.pacote); estado.valorLivre = ''; estado.erros.recarga = ''; renderCreditos(); return; }
  if (b.dataset.abrirPix) { const p = estado.pagamentos.find((x) => x.id === b.dataset.abrirPix); if (p) abrirPagamento({ ...p }); return; }
  if (b.dataset.entrada) { trocarEntrada(b.dataset.entrada); return; }
  const acao = b.dataset.action;
  if (acao === 'sair') {
    b.disabled = true;
    try { await fonte.sair(); recarregarPagina(); } catch (err) { avisar(erroTexto(err), 'erro'); if (b.isConnected) b.disabled = false; }
  } else if (acao === 'reenviar-codigo') await reenviarCodigo();
  else if (acao === 'fechar-pagamento') fecharPagamento();
  else if (acao === 'favoritas' || acao === 'semana') {
    estado.origem = acao; estado.erros.busca = ''; renderResultados();
  } else if (acao === 'fechar-resultados') { estado.origem = ''; renderResultados(); }
  else if (acao === 'fechar-pedido') { if (!estado.pedindo) dialog.close(); }
  else if (acao === 'pedir') await pedir();
  else if (acao === 'tirar') {
    if (!online() || !confirm('Tirar sua música que está tocando? Ela sairá da fila, sem reembolso.')) return;
    b.disabled = true;
    try { await fonte.call('tirarMinha'); avisar('Sua música foi retirada.', 'ok'); }
    catch (err) { avisar(erroTexto(err), 'erro'); } finally { if (b.isConnected) b.disabled = false; }
  } else if (acao === 'recarga') await criarRecarga();
  else if (acao === 'copiar-pix') await copiarPix();
  else if (acao === 'simular-pix' && DEMO) fonte.pagarDemo();
  else if (acao === 'reconectar') iniciarEscutas();
});
dialog.addEventListener('cancel', (e) => { if (estado.pedindo) e.preventDefault(); });
dialog.addEventListener('click', (e) => { if (e.target === dialog && !estado.pedindo) { const r = dialog.getBoundingClientRect(); if (e.clientY < r.top || e.clientX < r.left || e.clientX > r.right) dialog.close(); } });

function receberDados(chave, campo, valor) {
  estado[campo] = valor; estado.carregando[chave] = false; delete estado.erros[chave];
  render();
  if (chave === 'semana' || chave === 'perfil') renderResultados();
}
function falhaEscuta(chave, e) {
  estado.carregando[chave] = false; estado.erros[chave] = erroTexto(e); render();
  if (chave === 'semana') renderResultados();
  if (chave === 'avisos') avisar(`Avisos de músicas indisponíveis: ${erroTexto(e)}`, 'aviso');
}
function ouvirMinhas(itens) {
  // O snapshot inicial estabelece a base: não repete avisos de visitas anteriores.
  for (const i of itens) {
    const anterior = ultimosStatus.get(i.id);
    if (minhasProntas && anterior !== i.status) {
      if (i.status === 'tocando') avisar('Sua música começou!', 'ok');
      if (i.status === 'cortada') avisar(`Sua música foi cortada por @${i.cortadaPor?.apelido || 'alguém'}`, 'aviso');
    }
  }
  ultimosStatus = new Map(itens.map((i) => [i.id, i.status]));
  minhasProntas = true;
}
function limparUsuario() {
  cancelarUsuario.forEach((c) => c()); cancelarUsuario = [];
  cancelarPagamento?.(); cancelarPagamento = null; ultimosStatus.clear(); minhasProntas = false;
  if (dialog.open) dialog.close();
  estado.perfil = null; estado.pagamento = null; estado.pagamentos = []; statusPag.clear(); estado.extrato = []; estado.resultados = []; estado.origem = '';
  estado.aba = 'inicio'; estado.tela = ''; estado.buscaId++; estado.carregando.busca = false; estado.sigValidacao = '';
  perfilLido = false; acessoRegistrado = false;
}
// Depois de criar a conta a página recarrega: aqui mostramos o recado e levamos o cliente ao cartão do código.
function recadoDeBoasVindas() {
  const recado = recuperar('esq_recado'); if (!recado) return;
  if (recado === 'codigo') avisar('Conta criada! Enviamos um código pelo WhatsApp.', 'ok');
  else avisar('Conta criada! Peça ao balcão para validar seu WhatsApp e liberar o bônus.', 'ok');
  setTimeout(() => { const c = $('codigo-zap'); const cartao = $('validacao'); if (c && recado === 'codigo') { cartao.scrollIntoView({ block: 'center' }); c.focus({ preventScroll: true }); } else cartao?.scrollIntoView({ block: 'center' }); }, 150);
}
function conectarUsuario(user) {
  limparUsuario(); estado.user = user;
  if (!user) { render(); return; }
  estado.carregando.perfil = true; delete estado.erros.perfil;
  estado.carregando.extrato = true; render();
  cancelarUsuario.push(fonte.ouvirPerfil(user.uid, (p) => {
    perfilLido = true;
    receberDados('perfil', 'perfil', p);
    if (p && !acessoRegistrado) {
      acessoRegistrado = true;
      recadoDeBoasVindas();
      fonte.ultimoAcesso(user.uid).catch((e) => avisar(`Não foi possível registrar sua visita: ${erroTexto(e)}`, 'aviso'));
    }
  }, (e) => falhaEscuta('perfil', e)));
  cancelarUsuario.push(fonte.ouvirMeusPagamentos((lista) => {
    estado.pagamentos = lista;
    lista.forEach(notificarPagamento);
    if (estado.pagamento) { const atual = lista.find((x) => x.id === estado.pagamento.id); if (atual && atual.status !== estado.pagamento.status) estado.pagamento = { ...estado.pagamento, ...atual }; }
    if (estado.aba === 'creditos' && estado.tela === 'principal') renderCreditos();
  }, (e) => falhaEscuta('pagamentos', e)));
  cancelarUsuario.push(fonte.ouvirMinhas(user.uid, ouvirMinhas, (e) => falhaEscuta('avisos', e)));
  cancelarUsuario.push(fonte.ouvirExtrato(user.uid, (itens) => receberDados('extrato', 'extrato', itens), (e) => falhaEscuta('extrato', e)));
}
function iniciarEscutas() {
  cancelarPublico.forEach((c) => c()); cancelarPublico = [];
  for (const chave of ['config', 'player', 'fila', 'semana']) { estado.carregando[chave] = true; delete estado.erros[chave]; }
  cancelarPublico.push(fonte.ouvirConfig((v) => receberDados('config', 'config', v), (e) => falhaEscuta('config', e)));
  cancelarPublico.push(fonte.ouvirEstado((v) => receberDados('player', 'player', v), (e) => falhaEscuta('player', e)));
  cancelarPublico.push(fonte.ouvirFila((v) => receberDados('fila', 'fila', v), (e) => falhaEscuta('fila', e)));
  cancelarPublico.push(fonte.ouvirSemana((v) => receberDados('semana', 'semana', v), (e) => falhaEscuta('semana', e)));
  if (estado.user) conectarUsuario(estado.user);
}

async function criarFonteReal() {
  const base = await import('./base.js');
  aplicarBase(base);
  estado.config = { ...base.CONFIG_PADRAO };
  return {
    call: base.call, eu: base.eu, sair: base.sair,
    ouvirConexao: base.ouvirConexao,
    ouvirConfig: base.ouvirConfig,
    ouvirEstado: base.ouvirEstado,
    ouvirFila: base.ouvirFila,
    ouvirSemana: (cb, err) => base.ouvir('playlist', { id: 'auto_semana' }, (v) => cb(Array.isArray(v) ? v : []), err),
    ouvirPerfil: (_uid, cb, err) => base.ouvir('perfil', {}, cb, err),
    ouvirMinhas: (_uid, cb, err) => base.ouvir('minhas', {}, cb, err),
    ouvirExtrato: (_uid, cb, err) => base.ouvir('extrato', {}, cb, err),
    ouvirMeusPagamentos: (cb, err) => base.ouvir('meusPagamentos', {}, cb, err),
    ouvirPagamento: (id, cb, err) => base.ouvir('pagamento', { id }, cb, err),
    favoritos: (_uid, favoritos) => base.call('favoritos', { favoritos }),
    ultimoAcesso: () => base.call('ultimoAcesso'),
  };
}
// Passa para a interface os helpers oficiais de base.js (tipos de pedido, tempos e QR real).
function aplicarBase(base) { TIPOS = base.TIPOS; tempoAtual = base.tempoAtual; esperas = base.esperas; esperaTexto = base.esperaTexto; qr = base.qrSvg; }

function criarFonteDemo() {
  const agora = Date.now();
  const video = (id, titulo, canal, duracaoSeg) => ({ videoId: `demo-${id}`, titulo, canal, duracaoSeg, thumbUrl: '' });
  const musicas = [
    video('evidencias', 'Evidências', 'Chitãozinho & Xororó · karaokê', 278),
    video('pense', 'Pense em Mim', 'Leandro & Leonardo', 220),
    video('ai', 'Ai Se Eu Te Pego', 'cover acústico', 180),
    video('tempo', 'Tempo Perdido', 'Legião Urbana', 300),
    video('escrito', 'Tá Escrito', 'Grupo Revelação', 255),
    video('envolver', 'Envolver', 'Anitta', 200),
    video('pagode', 'Pagode medley ao vivo', 'Roda de samba', 420),
    video('tempo-karaoke', 'Tempo Perdido · karaokê', 'Karaokê Brasil', 302),
  ];
  let user = { uid: 'demo-carla', displayName: 'Carla', email: 'carla@example.invalid' };
  let perfil = { apelido: 'Carla', email: 'carla@example.invalid', whatsapp: '83999998888', whatsappVerificado: true, bonusPendente: 0, creditos: 8, favoritos: [musicas[3], musicas[4]], ultimoGratisEm: agora - 108000, consentimentoMarketing: { aceito: false } };
  let player = { itemAtualId: 'demo-atual', item: { ...musicas[0], uid: 'demo-rafa', apelido: 'Rafa', tipo: 'agora', protecao: 3 }, segundoAtual: 134, atualizadoEm: agora, pausado: false, pagasSeguidas: 1 };
  let fila = musicas.slice(1, 7).map((m, i) => ({ ...m, id: `demo-fila-${i}`, uid: i === 2 ? user.uid : `demo-pessoa-${i}`, apelido: ['Bia', 'Dudu', 'Carla', 'Calebe', 'Mari', 'Thiago'][i], tipo: i < 2 ? 'topo' : 'gratis', prioridade: i < 2 ? 2 : 1, protecao: 0, custo: i < 2 ? 1 : 0, status: 'na_fila', ordem: i, criadoEm: agora - 60000 * (8 - i) }));
  let extrato = [{ id: 'demo-tx-1', motivo: 'topo', delta: -1, saldoDepois: 8, criadoEm: agora - 120000 }, { id: 'demo-tx-2', motivo: 'topo', delta: -1, saldoDepois: 9, criadoEm: agora - 600000 }, { id: 'demo-tx-3', motivo: 'bonus_cadastro', delta: 10, saldoDepois: 10, criadoEm: agora - 3600000 }];
  let pagamentos = [];
  // Etapas opcionais para revisar as telas sem servidor: entrar (abas), criar (aba Criar conta) e validar (cartão do WhatsApp).
  const etapa = new URLSearchParams(location.search).get('etapa');
  if (etapa === 'entrar' || etapa === 'criar') user = null;
  if (etapa === 'criar') estado.entrada = 'criar';
  if (etapa === 'validar') perfil = { ...perfil, creditos: 0, whatsappVerificado: false, bonusPendente: 10 };
  const assinantes = new Map();
  const CODIGO_DEMO = '123456';
  // As escutas são assíncronas como no servidor real, e sempre podem ser canceladas.
  const valor = (chave, id) => ({ perfil, player, fila, extrato, minhas: fila.filter((x) => x.uid === user?.uid), meusPagamentos: pagamentos, pagamento: pagamentos.find((x) => x.id === id) || null, semana: musicas.slice(1), config: { minutosEntreGratis: 5, maxGratisNaFilaPorPessoa: 0, maxPagasSeguidas: 3, filaMax: 30, pacotesPix: [5, 10, 20, 50], pixHabilitado: true, pixMaximo: 200, bonusCadastro: 10 } })[chave];
  const ouvir = (chave, cb, id) => { const e = { cb, id }; if (!assinantes.has(chave)) assinantes.set(chave, new Set()); assinantes.get(chave).add(e); queueMicrotask(() => { if (assinantes.get(chave)?.has(e)) cb(structuredClone(valor(chave, id))); }); return () => assinantes.get(chave)?.delete(e); };
  const emitir = (...chaves) => chaves.forEach((chave) => assinantes.get(chave)?.forEach((e) => e.cb(structuredClone(valor(chave, e.id)))));
  function transacao(delta, motivo) { perfil.creditos += delta; extrato.unshift({ id: `demo-tx-${Date.now()}`, delta, motivo, saldoDepois: perfil.creditos, criadoEm: Date.now() }); emitir('perfil', 'extrato'); }
  return {
    eu: async () => ({ uid: user?.uid || null, admin: false, cliente: Boolean(user), email: user?.email || null, haAdmins: true, whatsappLigado: true }),
    ouvirConexao: () => () => {},
    ouvirConfig: (cb) => ouvir('config', cb), ouvirEstado: (cb) => ouvir('player', cb), ouvirFila: (cb) => ouvir('fila', cb), ouvirSemana: (cb) => ouvir('semana', cb),
    ouvirPerfil: (_uid, cb) => ouvir('perfil', cb), ouvirMinhas: (_uid, cb) => ouvir('minhas', cb), ouvirExtrato: (_uid, cb) => ouvir('extrato', cb),
    ouvirMeusPagamentos: (cb) => ouvir('meusPagamentos', cb), ouvirPagamento: (id, cb) => ouvir('pagamento', cb, id),
    sair: async () => { user = null; },
    ultimoAcesso: async () => {},
    favoritos: async (_uid, favoritos) => { perfil.favoritos = favoritos; emitir('perfil'); },
    pagarDemo: () => { const p = pagamentos.find((x) => x.id === estado.pagamento?.id); if (p?.status !== 'pendente') return; p.status = 'pago'; transacao(p.creditos, 'compra_pix'); emitir('pagamento', 'meusPagamentos'); },
    call: async (nome, dados = {}) => {
      if (nome === 'buscar') return { resultados: musicas.filter((x) => x.titulo.toLocaleLowerCase('pt-BR').includes(dados.termo.toLocaleLowerCase('pt-BR'))) };
      if (nome === 'lerLink') return { video: musicas[7] };
      if (nome === 'entrar') {
        if (!dados.email || !dados.senha) throw new Error('E-mail ou senha não conferem.');
        user = { uid: 'demo-carla', email: dados.email }; perfil = { ...perfil, email: dados.email }; return { uid: user.uid };
      }
      if (nome === 'cadastrar') {
        user = { uid: 'demo-novo', email: dados.email };
        perfil = { apelido: dados.apelido, email: dados.email, whatsapp: dados.whatsapp, nascimento: dados.nascimento || null, whatsappVerificado: false, bonusPendente: 10, creditos: 0, favoritos: [], ultimoGratisEm: null, consentimentoMarketing: { aceito: dados.aceitaMarketing } };
        extrato = []; pagamentos = []; return { uid: user.uid, codigoEnviado: true };
      }
      if (nome === 'enviarCodigo') return { enviado: true };
      if (nome === 'validarCodigo') {
        if (String(dados.codigo) !== CODIGO_DEMO) throw new Error(`Código não confere. (no demo, use ${CODIGO_DEMO})`);
        if (!perfil.whatsappVerificado) { const bonus = perfil.bonusPendente; perfil.whatsappVerificado = true; perfil.bonusPendente = 0; transacao(bonus, 'bonus_cadastro'); return { creditos: perfil.creditos, bonus }; }
        return { creditos: perfil.creditos, bonus: 0 };
      }
      if (nome === 'pedir') {
        const motivo = motivoDesabilitado(dados.tipo); if (motivo) throw new Error(motivo);
        const custo = TIPOS[dados.tipo].preco; const p = previsao(dados.tipo);
        const item = { ...dados, id: `demo-pedido-${Date.now()}`, uid: user.uid, apelido: perfil.apelido, prioridade: { gratis: 1, topo: 2, agora: 3, derrubar: 4 }[dados.tipo], protecao: custo >= 3 ? custo : 0, custo, ordem: Date.now(), criadoEm: Date.now(), status: p.corta ? 'tocando' : 'na_fila' };
        if (dados.tipo === 'gratis') perfil.ultimoGratisEm = Date.now();
        if (custo) transacao(-custo, dados.tipo);
        if (p.corta) { player = { itemAtualId: item.id, item, segundoAtual: 0, atualizadoEm: Date.now(), pausado: false, pagasSeguidas: item.protecao >= 3 ? player.pagasSeguidas + 1 : 0 }; }
        else { fila.push(item); fila.sort((a, b) => b.prioridade - a.prioridade || a.ordem - b.ordem); }
        emitir('perfil', 'player', 'fila', 'minhas');
        return { itemId: item.id, acao: p.corta ? 'tocando' : 'enfileirou', posicao: p.corta ? 0 : fila.findIndex((x) => x.id === item.id) + 1, creditos: perfil.creditos };
      }
      if (nome === 'tirarMinha') { if (player.item?.uid !== user.uid) throw new Error('A música atual não é sua.'); const proxima = fila.shift(); player = { ...player, itemAtualId: proxima?.id || null, item: proxima || null, segundoAtual: 0, atualizadoEm: Date.now() }; emitir('player', 'fila', 'minhas'); return {}; }
      if (nome === 'criarRecarga') {
        const creditos = Number(dados.creditos);
        if (!Number.isInteger(creditos) || creditos < 1 || creditos > 200) throw new Error('Créditos deve estar entre 1 e 200.');
        const id = `demo-pix-${Date.now()}`;
        // Texto de exemplo (não é um Pix válido): só serve para mostrar um QR de verdade na demonstração.
        const p = { id, uid: user.uid, creditos, valor: creditos, metodo: 'pix', gateway: 'manual', qrCode: `DEMONSTRACAO-ESQUENTARADIO-SEM-VALOR-${creditos}-${id}`, status: 'pendente', criadoEm: Date.now(), expiraEm: Date.now() + 1800000 };
        pagamentos.unshift(p); emitir('meusPagamentos');
        return { pagamentoId: id, qrCode: p.qrCode, valor: p.valor, creditos, expiraEm: p.expiraEm };
      }
      throw new Error('Ação indisponível na demonstração.');
    },
  };
}

let escutasIniciadas = false; let temporizadorConexao = 0;
// Pergunta ao servidor quem está logado (cookie) e liga as escutas certas; evita piscar a tela de entrada.
async function iniciarSessao() {
  try {
    const s = await fonte.eu();
    estado.sessao = s || {};
    const user = s?.uid ? { uid: s.uid, email: s.email } : null;
    if (!escutasIniciadas) { escutasIniciadas = true; estado.user = user; iniciarEscutas(); if (!user) render(); } else conectarUsuario(user);
  } catch (e) { falhaInicial(e); }
}
async function iniciar() {
  try {
    if (DEMO) {
      // O demo não precisa de servidor: só importamos o QR real (base.js só conecta ao chamar ouvir/call).
      try { const base = await import('./base.js'); qr = base.qrSvg; } catch { /* sem o módulo: o QR vira texto */ }
      fonte = criarFonteDemo();
    } else fonte = await criarFonteReal();
    // Aviso discreto quando a conexão em tempo real com o servidor da loja cai (só depois de alguns segundos).
    fonte.ouvirConexao((ok) => {
      clearTimeout(temporizadorConexao);
      if (ok) { estado.semServidor = false; atualizarConexao(); }
      else temporizadorConexao = setTimeout(() => { estado.semServidor = true; atualizarConexao(); }, 3000);
    });
    await iniciarSessao();
  } catch (e) { falhaInicial(e); }
}
function falhaInicial(e) {
  app.setAttribute('aria-busy', 'false');
  app.innerHTML = `<div class="boas-vindas">${logo()}<h1 style="margin-top:40px">Não conseguimos conectar</h1><p class="estado estado-erro" role="alert">${esc(erroTexto(e))}</p><button class="btn btn-primario largura-total" id="tentar-iniciar">Tentar novamente</button></div>`;
  $('tentar-iniciar').addEventListener('click', () => location.reload());
}
setInterval(() => {
  if (estado.tela !== 'principal') return;
  atualizarProgresso(); renderGratis();
  // A fila só precisa mudar o texto de espera, preservando os elementos e o foco.
  if (estado.aba === 'inicio') {
    const tempos = esperas(estado.player, estado.fila);
    document.querySelectorAll('.fila-direita small').forEach((el, n) => { el.textContent = esperaTexto(tempos[n]); });
    const idx = estado.fila.findIndex((x) => x.uid === estado.user?.uid);
    const el = document.querySelector('.minha-espera'); if (el && idx >= 0) el.textContent = `Sua toca em ${esperaTexto(tempos[idx])}`;
  }
  if (dialog.open && !estado.pedindo) {
    // Atualiza a contagem sem recriar os botões focados a cada segundo.
    const gratis = dialog.querySelector('[data-tipo=gratis]');
    const motivo = motivoDesabilitado('gratis');
    if (gratis) { if (gratis.disabled !== Boolean(motivo)) renderOpcoes(); else if (motivo && gratis.querySelector('.opcao-texto small')) gratis.querySelector('.opcao-texto small').textContent = motivo; }
  }
  atualizarExpiracao();
}, 1000);
iniciar();
