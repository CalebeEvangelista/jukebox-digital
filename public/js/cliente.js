/* O demo nunca importa base.js: aquele módulo inicializa o Firebase ao ser importado.
 * A interface só conversa com fonte; o adaptador real usa os helpers oficiais de base.js. */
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
  escolhido: null, tipo: '', pedindo: false, pagamento: null, pacote: null, recarregando: false,
};
let cancelarUsuario = [];
let cancelarPublico = [];
let cancelarPagamento = null;
let ultimosStatus = new Map();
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
  const mensagens = {
    'auth/popup-closed-by-user': 'A janela de login foi fechada. Toque em Entrar com Google para tentar novamente.',
    'auth/cancelled-popup-request': 'Há outra janela de login aberta. Conclua o login por ela.',
    'auth/unauthorized-domain': 'O login ainda não está liberado neste endereço. Avise a equipe do Esquenta.',
    'auth/network-request-failed': 'Não conseguimos conectar ao Google. Confira sua internet e tente novamente.',
    'auth/operation-not-allowed': 'O login com Google ainda não está disponível. Avise a equipe do Esquenta.',
    'auth/invalid-api-key': 'O EsquentaRadio ainda está sendo configurado. Tente novamente mais tarde.',
    'permission-denied': 'Não foi possível acessar estes dados. Entre novamente ou fale com o balcão.',
    'failed-precondition': 'Estes dados ainda não estão disponíveis. Tente novamente em instantes.',
    'unavailable': 'A conexão com o Esquenta está indisponível. Tente novamente.',
  };
  // Erros das callables já vêm em português; preserve sua explicação de negócio.
  if (mensagens[e?.code] && (e?.name === 'FirebaseError' || e.code.startsWith('auth/'))) return mensagens[e.code];
  if (e?.code?.startsWith('auth/')) return 'Não foi possível entrar com Google. Tente novamente ou fale com o balcão.';
  if (e instanceof TypeError) return 'Não foi possível conectar. Confira sua internet e tente novamente.';
  return e?.message || 'Não foi possível carregar. Tente novamente.';
}
function online() {
  if (!navigator.onLine && !DEMO) { avisar('Você está offline. Reconecte para continuar.', 'aviso'); return false; }
  return true;
}
function atualizarConexao() { $('conexao').hidden = navigator.onLine || DEMO; }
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
  if (!estado.perfil?.perfilCompleto) { renderCadastro(); return; }
  if (estado.tela !== 'principal') {
    estado.tela = 'principal';
    app.innerHTML = `<header class="cabecalho">${logo()}<div class="carteira"><span class="moeda" aria-hidden="true">◉</span><span><b id="saldo-header">0</b> créditos</span><button class="recarregar" data-aba="creditos">Recarregar</button></div></header><main id="conteudo"></main><nav class="navegacao" aria-label="Navegação principal">${['inicio', 'creditos', 'perfil'].map((x) => `<button data-aba="${x}" aria-current="${estado.aba === x ? 'page' : 'false'}">${icon(x)}${{ inicio: 'Início', creditos: 'Créditos', perfil: 'Perfil' }[x]}</button>`).join('')}</nav>`;
    renderAba();
  }
  $('saldo-header').textContent = estado.perfil.creditos || 0;
  if (estado.aba === 'inicio') { renderPlayer(); renderGratis(); renderFila(); }
  if (estado.aba === 'creditos') renderCreditos();
  if (estado.aba === 'perfil') renderPerfil();
  if (dialog.open) renderOpcoes();
}

function renderBoasVindas() {
  if (estado.tela === 'boas-vindas') return;
  estado.tela = 'boas-vindas';
  app.innerHTML = `<main class="boas-vindas"><img class="logo-oficial" src="/assets/logo-principal-noite.svg" alt="Esquenta do Povo"><div class="logo" style="justify-content:center"><b>Esquenta</b>Radio</div><h1>Sua música.<br>Sua noite.</h1><p class="introducao">A trilha do Esquenta é feita por você. Escolha, peça e acompanhe ao vivo.</p><h2>Como funciona</h2><div class="como-funciona">${[
    ['♫', 'Grátis · 0 crédito', 'Vai para o fim da fila. Um pedido a cada intervalo liberado.'],
    ['↑', 'Topo · 1 crédito', 'Passa na frente das grátis, depois dos outros Topo.'],
    ['🛡️', 'Tocar agora · 3 créditos', 'Corta se a atual não estiver protegida. Só Derrubar corta a sua.'],
    ['⚔️', 'Derrubar · 5 créditos', 'Corta até uma de 3. Se a atual for de 5, espera na fila.'],
  ].map(([i, t, d]) => `<div class="como-item"><span class="tipo-icone" aria-hidden="true">${i}</span><div><strong>${t}</strong><p>${d}</p></div></div>`).join('')}</div><p class="aviso-corte">Músicas cortadas saem da fila · sem reembolso. A proteção contra pedidos pagos seguidos também pode fazer um pedido esperar.</p><button id="google-login" class="btn btn-primario largura-total" data-action="login">Entrar com Google</button><p id="login-erro" class="erro-local" role="alert"></p><p class="rodape-privacidade">Ao entrar, conheça nossa <a href="/privacidade" target="_blank" rel="noopener">política de privacidade</a>.</p></main>`;
}
function renderCadastro() {
  if (estado.tela === 'cadastro') return;
  estado.tela = 'cadastro';
  const p = estado.perfil || {};
  app.innerHTML = `<header class="cabecalho">${logo()}<button class="btn btn-fantasma" data-action="sair">Sair</button></header><main><h1>Quase lá!</h1><p class="mudo">Escolha como você aparece na fila e complete seus dados para começar.</p><form id="form-perfil" class="form-perfil"><label>Apelido<input class="campo" name="apelido" value="${esc(p.apelido || '')}" required minlength="2" maxlength="20" autocomplete="nickname" placeholder="Como quer aparecer na fila?"></label><label>WhatsApp<input class="campo" name="whatsapp" value="${esc(mascararWhatsApp(p.whatsapp || ''))}" required type="tel" inputmode="tel" autocomplete="tel-national" maxlength="15" pattern="[(][0-9]{2}[)] [0-9]{4,5}-[0-9]{4}" placeholder="(83) 99999-8888"></label><label>Data de nascimento<input class="campo" type="date" name="nascimento" value="${esc(p.nascimento || '')}" max="${new Date().toLocaleDateString('en-CA')}" required autocomplete="bday"></label><label class="consentimento"><input type="checkbox" name="marketing"><span>Aceito receber promoções do Esquenta por WhatsApp/e-mail<br><a href="/privacidade" target="_blank" rel="noopener">Política de privacidade</a></span></label><p id="perfil-erro" class="erro-local" role="alert"></p><button class="btn btn-primario largura-total" type="submit">Concluir cadastro</button></form></main>`;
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
    c.innerHTML = '<section id="tocando" aria-label="Tocando agora"></section><div id="gratis-faixa" class="gratis-faixa"></div><form id="form-busca" class="busca" role="search">' + icon('busca') + '<label class="sr-only" for="termo-busca">Buscar música ou colar link do YouTube</label><input id="termo-busca" name="termo" type="search" required maxlength="300" placeholder="Buscar música ou colar link do YouTube" autocomplete="off"><button id="buscar-botao" type="submit" aria-label="Buscar música">→</button></form><div class="atalhos" aria-label="Descobrir músicas"><button data-action="favoritas" aria-pressed="false">♡ Suas favoritas</button><button data-action="semana" aria-pressed="false">↗ Mais tocadas da semana</button></div><section id="resultados" aria-label="Resultados da busca" aria-live="polite"></section><section aria-label="Fila ao vivo"><div id="fila-cabecalho" class="secao-cabecalho"></div><div id="fila" class="lista"></div></section>';
    renderResultados(); renderPlayer(); renderGratis(); renderFila();
  } else if (estado.aba === 'creditos') {
    c.innerHTML = '<h1>Seus créditos</h1><section id="creditos-conteudo"></section>';
    renderCreditos();
  } else {
    c.innerHTML = '<h1>Seu perfil</h1><section id="perfil-conteudo"></section>';
    renderPerfil();
  }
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

const motivosTransacao = { bonus_cadastro: 'Bônus de cadastro', topo: 'Topo da fila', agora: 'Tocar agora', derrubar: 'Derrubar', reembolso: 'Reembolso', ajuste_adm: 'Ajuste do balcão', compra_pix: 'Recarga Pix' };
function renderCreditos() {
  if (!$('creditos-conteudo')) return;
  const saldo = estado.perfil.creditos || 0; const config = estado.config; const pagamento = estado.pagamento;
  $('creditos-conteudo').innerHTML = `<div class="saldo-card"><p>Seu saldo disponível</p><div class="saldo-valor">${saldo} <small>créditos</small></div><p>1 crédito = R$ 1,00</p></div><h2>Recarregar por Pix</h2>${estado.erros.config ? `<p class="erro-local">${esc(estado.erros.config)}</p>` : ''}<div class="pacotes" aria-label="Pacotes de créditos">${(config.pacotesPix || []).map((n) => `<button class="pacote ${estado.pacote === n ? 'selecionado' : ''}" data-pacote="${n}" ${!config.pixHabilitado || estado.recarregando ? 'disabled' : ''} aria-pressed="${estado.pacote === n}"><span class="valor-pacote">${n}</span><small>créditos</small><b>${reais(n)}</b></button>`).join('')}</div>${!config.pixHabilitado ? '<p class="estado">Recarga por Pix em breve</p>' : `<button id="gerar-pix" class="btn btn-primario largura-total" data-action="recarga" ${!estado.pacote || estado.recarregando || pagamento?.status === 'pendente' ? 'disabled' : ''}>${estado.recarregando ? 'Gerando Pix…' : 'Gerar Pix'}</button>`}<p id="recarga-erro" class="erro-local" role="alert">${esc(estado.erros.recarga || '')}</p>${pagamento ? renderPagamento(pagamento) : ''}<div class="secao-cabecalho"><h3>Extrato</h3><span class="mudo" style="font-size:11px">últimos 20 movimentos</span></div><div class="lista">${estado.carregando.extrato || estado.erros.extrato || !estado.extrato.length ? mensagemLocal('extrato', 'Suas movimentações aparecem aqui.') : estado.extrato.map((x) => {
    const data = millis(x.criadoEm); const hora = data ? new Date(data).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'Agora';
    return `<article class="transacao"><span class="transacao-icone" aria-hidden="true">${x.delta >= 0 ? '+' : '−'}</span><div class="transacao-texto"><strong>${esc(motivosTransacao[x.motivo] || 'Movimentação')}</strong><time>${esc(hora)}</time></div><div class="transacao-valores"><div class="valor-transacao ${x.delta < 0 ? 'negativo' : ''}">${x.delta >= 0 ? '+' : '−'}${Math.abs(x.delta)}</div><small>saldo ${esc(x.saldoDepois)}</small></div></article>`;
  }).join('')}</div>`;
  atualizarExpiracao();
}
function renderPagamento(p) {
  const pendente = p.status === 'pendente'; const status = { pago: 'Pagamento confirmado! Os créditos foram adicionados.', expirado: 'Este Pix expirou. Gere um novo código.', erro: 'Não foi possível concluir este Pix. Gere outro código.', pendente: 'Aguardando pagamento · o saldo atualiza sozinho' }[p.status] || 'Conferindo pagamento…';
  return `<section class="cartao recarga" aria-label="Pagamento Pix"><div class="linha-entre"><h3>${p.status === 'pago' ? 'Pix confirmado' : 'Seu Pix'}</h3><span id="pix-expira" class="mudo" style="font-size:11px"></span></div>${pendente ? `<div class="pix-corpo">${DEMO ? '<div class="qr-pix pix-demo">PIX DEMO<br>sem cobrança</div>' : p.qrCodeBase64 && /^[A-Za-z0-9+/=\s]+$/.test(p.qrCodeBase64) ? `<img class="qr-pix" src="data:image/png;base64,${p.qrCodeBase64.replace(/\s/g, '')}" alt="QR code para pagar a recarga por Pix">` : '<p class="mudo">Use o código Pix abaixo.</p>'}<div class="pix-dados"><p>VOCÊ RECEBE<b>${p.creditos} créditos</b></p><p>VALOR<b>${reais(p.valor || p.creditos)}</b></p><p>${DEMO ? 'DADOS FICTÍCIOS' : 'PAGAMENTO POR PIX'}</p></div></div><button class="btn btn-primario largura-total" data-action="copiar-pix">Copiar código Pix</button><textarea class="campo codigo-pix" id="codigo-pix" aria-label="Código Pix copia e cola" readonly rows="2">${esc(p.qrCode || '')}</textarea>${DEMO ? '<button class="btn largura-total" style="margin-top:10px" data-action="simular-pix">Simular pagamento no demo</button>' : ''}` : ''}<p class="pix-status" role="status">${status}</p>${estado.erros.pagamento ? `<p class="erro-local" role="alert">${esc(estado.erros.pagamento)}</p>` : ''}</section>`;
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
  $('perfil-conteudo').innerHTML = `<div class="cartao perfil-card"><div class="avatar" aria-hidden="true">${esc((p.apelido || 'C').slice(0, 1).toUpperCase())}</div><h2>@${esc(p.apelido)}</h2><p>${esc(p.email || estado.user.email || '')}</p><p>${p.consentimentoMarketing?.aceito ? 'Você aceitou receber promoções.' : 'Você não está inscrito nas promoções.'} Para alterar essa escolha, fale com o balcão.</p>${p.bloqueado ? '<p class="erro-local">Seu acesso a pedidos está bloqueado. Fale com o balcão.</p>' : ''}<a href="/privacidade" target="_blank" rel="noopener">Privacidade e exclusão de dados</a><button class="btn btn-fantasma largura-total" style="margin-top:24px" data-action="sair">Sair da conta</button></div>`;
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
async function salvarPerfil(form) {
  if (!online() || !form.reportValidity()) return;
  const dados = new FormData(form); const botao = form.querySelector('button[type=submit]');
  botao.disabled = true; botao.textContent = 'Salvando…'; $('perfil-erro').textContent = '';
  try {
    const r = await fonte.call('completarPerfil', { apelido: dados.get('apelido').trim(), whatsapp: dados.get('whatsapp').replace(/\D/g, ''), nascimento: dados.get('nascimento'), aceitaMarketing: dados.get('marketing') === 'on' });
    avisar(`Cadastro concluído! Você ganhou ${r.creditos} créditos de bônus.`, 'ok');
  } catch (e) { if ($('perfil-erro')) $('perfil-erro').textContent = erroTexto(e); }
  finally { if (botao.isConnected) { botao.disabled = false; botao.textContent = 'Concluir cadastro'; } }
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
  if (!online() || !estado.pacote || estado.recarregando || !estado.config.pixHabilitado || estado.pagamento?.status === 'pendente') return;
  const creditos = estado.pacote; estado.recarregando = true; estado.erros.recarga = ''; renderCreditos();
  try {
    const r = await fonte.call('criarRecarga', { creditos });
    estado.pagamento = { ...r, id: r.pagamentoId, creditos, valor: creditos, status: 'pendente' };
    cancelarPagamento?.(); estado.erros.pagamento = '';
    cancelarPagamento = fonte.ouvirPagamento(r.pagamentoId, (p) => {
      if (!p) return;
      const anterior = estado.pagamento?.status;
      estado.pagamento = { ...estado.pagamento, ...p };
      estado.erros.pagamento = '';
      if (p.status === 'pago' && anterior !== 'pago') avisar('Pix pago! Seus créditos chegaram.', 'ok');
      if (estado.aba === 'creditos') renderCreditos();
    }, (e) => { estado.erros.pagamento = `Não foi possível acompanhar o Pix: ${erroTexto(e)}. Reabra a página para conferir seu saldo.`; if (estado.aba === 'creditos') renderCreditos(); });
  } catch (e) { estado.erros.recarga = erroTexto(e); }
  finally { estado.recarregando = false; if (estado.aba === 'creditos') renderCreditos(); }
}
async function copiarPix() {
  if (!estado.pagamento?.qrCode || estado.pagamento.status !== 'pendente') return;
  try { await navigator.clipboard.writeText(estado.pagamento.qrCode); avisar('Código Pix copiado.', 'ok'); }
  catch { const c = $('codigo-pix'); if (c) { c.focus(); c.select(); } avisar('Selecione e copie o código Pix no campo abaixo.', 'aviso'); }
}

document.addEventListener('submit', (e) => {
  if (e.target.id === 'form-busca') { e.preventDefault(); fazerBusca(e.target); }
  if (e.target.id === 'form-perfil') { e.preventDefault(); salvarPerfil(e.target); }
});
document.addEventListener('input', (e) => { if (e.target.name === 'whatsapp') e.target.value = mascararWhatsApp(e.target.value); });
document.addEventListener('click', async (e) => {
  const b = e.target.closest('button'); if (!b || b.disabled) return;
  if (b.dataset.aba) { mudarAba(b.dataset.aba); return; }
  if (b.dataset.resultado != null) { abrirPedido(listaResultados()[Number(b.dataset.resultado)]); return; }
  if (b.dataset.favorito != null) { await favoritar(Number(b.dataset.favorito)); return; }
  if (b.dataset.tipo) { estado.tipo = b.dataset.tipo; renderOpcoes(); return; }
  if (b.dataset.pacote) { estado.pacote = Number(b.dataset.pacote); renderCreditos(); return; }
  const acao = b.dataset.action;
  if (acao === 'login') {
    if (!online()) return;
    b.disabled = true; b.textContent = 'Entrando…'; $('login-erro').textContent = '';
    try { await fonte.login(); } catch (err) { if ($('login-erro')) $('login-erro').textContent = erroTexto(err); }
    finally { if (b.isConnected) { b.disabled = false; b.textContent = 'Entrar com Google'; } }
  } else if (acao === 'sair') {
    b.disabled = true;
    try { await fonte.sair(); } catch (err) { avisar(erroTexto(err), 'erro'); if (b.isConnected) b.disabled = false; }
  } else if (acao === 'favoritas' || acao === 'semana') {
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
  estado.perfil = null; estado.pagamento = null; estado.extrato = []; estado.resultados = []; estado.origem = '';
  estado.aba = 'inicio'; estado.tela = ''; estado.buscaId++; estado.carregando.busca = false;
  perfilLido = false; acessoRegistrado = false;
}
function conectarUsuario(user) {
  limparUsuario(); estado.user = user;
  if (!user) { render(); return; }
  estado.carregando.perfil = true; delete estado.erros.perfil;
  estado.carregando.extrato = true; render();
  cancelarUsuario.push(fonte.ouvirPerfil(user.uid, (p) => {
    perfilLido = true;
    receberDados('perfil', 'perfil', p);
    // O documento só pode ser criado por completarPerfil, nunca pelo navegador.
    if (p && !acessoRegistrado) {
      acessoRegistrado = true;
      fonte.ultimoAcesso(user.uid).catch((e) => avisar(`Não foi possível registrar sua visita: ${erroTexto(e)}`, 'aviso'));
    }
  }, (e) => falhaEscuta('perfil', e)));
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
  const [fs, au] = await Promise.all([import(`${base.SDK}/firebase-firestore.js`), import(`${base.SDK}/firebase-auth.js`)]);
  TIPOS = base.TIPOS; tempoAtual = base.tempoAtual; esperas = base.esperas; esperaTexto = base.esperaTexto;
  estado.config = { ...base.CONFIG_PADRAO };
  const { doc, collection, query, where, orderBy, limit, onSnapshot, updateDoc, serverTimestamp } = fs;
  const ouvirDoc = (colecao, id, cb, err) => onSnapshot(doc(base.db, colecao, id), (s) => cb(s.exists() ? { ...s.data(), id: s.id } : null), err);
  const ouvirQuery = (q, cb, err) => onSnapshot(q, (s) => cb(s.docs.map((d) => ({ ...d.data(), id: d.id }))), err);
  return {
    call: base.call,
    ouvirAuth: (cb, err) => au.onAuthStateChanged(base.auth, cb, err),
    login: async () => {
      const provider = new au.GoogleAuthProvider();
      try { await au.signInWithPopup(base.auth, provider); }
      catch (e) { if (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment') await au.signInWithRedirect(base.auth, provider); else throw e; }
    },
    resultadoRedirect: () => au.getRedirectResult(base.auth),
    sair: () => au.signOut(base.auth),
    ouvirConfig: (cb, err) => ouvirDoc('config', 'geral', (v) => cb({ ...base.CONFIG_PADRAO, ...v }), err),
    ouvirEstado: (cb, err) => ouvirDoc('player', 'estado', cb, err),
    ouvirFila: (cb, err) => ouvirQuery(query(collection(base.db, 'fila'), where('status', '==', 'na_fila'), orderBy('prioridade', 'desc'), orderBy('ordem', 'asc')), cb, err),
    ouvirSemana: (cb, err) => ouvirDoc('playlistsCasa', 'auto_semana', (v) => cb(v?.itens || []), err),
    ouvirPerfil: (uid, cb, err) => ouvirDoc('usuarios', uid, cb, err),
    ouvirMinhas: (uid, cb, err) => ouvirQuery(query(collection(base.db, 'fila'), where('uid', '==', uid), orderBy('criadoEm', 'desc'), limit(15)), cb, err),
    ouvirExtrato: (uid, cb, err) => ouvirQuery(query(collection(base.db, 'transacoes'), where('uid', '==', uid), orderBy('criadoEm', 'desc'), limit(20)), cb, err),
    ouvirPagamento: (id, cb, err) => ouvirDoc('pagamentos', id, cb, err),
    favoritos: (uid, favoritos) => updateDoc(doc(base.db, 'usuarios', uid), { favoritos }),
    ultimoAcesso: (uid) => updateDoc(doc(base.db, 'usuarios', uid), { ultimoAcessoEm: serverTimestamp() }),
  };
}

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
  let perfil = { apelido: 'Carla', creditos: 8, perfilCompleto: true, favoritos: [musicas[3], musicas[4]], ultimoGratisEm: agora - 108000, consentimentoMarketing: { aceito: false } };
  let player = { itemAtualId: 'demo-atual', item: { ...musicas[0], uid: 'demo-rafa', apelido: 'Rafa', tipo: 'agora', protecao: 3 }, segundoAtual: 134, atualizadoEm: agora, pausado: false, pagasSeguidas: 1 };
  let fila = musicas.slice(1, 7).map((m, i) => ({ ...m, id: `demo-fila-${i}`, uid: i === 2 ? user.uid : `demo-pessoa-${i}`, apelido: ['Bia', 'Dudu', 'Carla', 'Calebe', 'Mari', 'Thiago'][i], tipo: i < 2 ? 'topo' : 'gratis', prioridade: i < 2 ? 2 : 1, protecao: 0, custo: i < 2 ? 1 : 0, status: 'na_fila', ordem: i, criadoEm: agora - 60000 * (8 - i) }));
  let extrato = [{ id: 'demo-tx-1', motivo: 'topo', delta: -1, saldoDepois: 8, criadoEm: agora - 120000 }, { id: 'demo-tx-2', motivo: 'topo', delta: -1, saldoDepois: 9, criadoEm: agora - 600000 }, { id: 'demo-tx-3', motivo: 'bonus_cadastro', delta: 10, saldoDepois: 10, criadoEm: agora - 3600000 }];
  let pagamento = null;
  // Etapas opcionais ajudam a revisar login e cadastro sem credenciais nem Firebase.
  const etapa = new URLSearchParams(location.search).get('etapa');
  if (etapa === 'entrar') user = null;
  if (etapa === 'cadastro') perfil.perfilCompleto = false;
  const assinantes = new Map();
  // As escutas são assíncronas como no Firebase, e sempre podem ser canceladas.
  const valor = (chave) => ({ auth: user, perfil, player, fila, extrato, minhas: fila.filter((x) => x.uid === user?.uid), pagamento, semana: musicas.slice(1), config: { minutosEntreGratis: 5, maxGratisNaFilaPorPessoa: 0, maxPagasSeguidas: 3, filaMax: 30, pacotesPix: [5, 10, 20, 50], pixHabilitado: true, bonusCadastro: 10 } })[chave];
  const ouvir = (chave, cb) => { if (!assinantes.has(chave)) assinantes.set(chave, new Set()); assinantes.get(chave).add(cb); queueMicrotask(() => { if (assinantes.get(chave)?.has(cb)) cb(structuredClone(valor(chave))); }); return () => assinantes.get(chave)?.delete(cb); };
  const emitir = (...chaves) => chaves.forEach((chave) => assinantes.get(chave)?.forEach((cb) => cb(structuredClone(valor(chave)))));
  function transacao(delta, motivo) { perfil.creditos += delta; extrato.unshift({ id: `demo-tx-${Date.now()}`, delta, motivo, saldoDepois: perfil.creditos, criadoEm: Date.now() }); emitir('perfil', 'extrato'); }
  return {
    ouvirAuth: (cb) => ouvir('auth', cb), ouvirConfig: (cb) => ouvir('config', cb), ouvirEstado: (cb) => ouvir('player', cb), ouvirFila: (cb) => ouvir('fila', cb), ouvirSemana: (cb) => ouvir('semana', cb),
    ouvirPerfil: (_uid, cb) => ouvir('perfil', cb), ouvirMinhas: (_uid, cb) => ouvir('minhas', cb), ouvirExtrato: (_uid, cb) => ouvir('extrato', cb), ouvirPagamento: (_id, cb) => ouvir('pagamento', cb),
    resultadoRedirect: async () => null,
    login: async () => { user = { uid: 'demo-carla', displayName: 'Carla', email: 'carla@example.invalid' }; emitir('auth'); },
    sair: async () => { user = null; emitir('auth'); },
    ultimoAcesso: async () => {},
    favoritos: async (_uid, favoritos) => { perfil.favoritos = favoritos; emitir('perfil'); },
    pagarDemo: () => { if (pagamento?.status !== 'pendente') return; pagamento.status = 'pago'; transacao(pagamento.creditos, 'compra_pix'); emitir('pagamento'); },
    call: async (nome, dados = {}) => {
      if (nome === 'buscar') return { resultados: musicas.filter((x) => x.titulo.toLocaleLowerCase('pt-BR').includes(dados.termo.toLocaleLowerCase('pt-BR'))) };
      if (nome === 'lerLink') return { video: musicas[7] };
      if (nome === 'completarPerfil') { perfil = { ...perfil, ...dados, creditos: 10, perfilCompleto: true, consentimentoMarketing: { aceito: dados.aceitaMarketing } }; emitir('perfil'); return { creditos: 10 }; }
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
      if (nome === 'criarRecarga') { pagamento = { id: `demo-pix-${Date.now()}`, pagamentoId: `demo-pix-${Date.now()}`, qrCode: 'DEMONSTRAÇÃO — SEM VALOR PARA PAGAMENTO', qrCodeBase64: '', creditos: dados.creditos, valor: dados.creditos, expiraEm: Date.now() + 900000, status: 'pendente' }; return structuredClone(pagamento); }
      throw new Error('Ação indisponível na demonstração.');
    },
  };
}

async function iniciar() {
  try {
    fonte = DEMO ? criarFonteDemo() : await criarFonteReal();
    // Só iniciamos leituras após o primeiro estado de autenticação, evitando piscar o login.
    let iniciou = false;
    fonte.ouvirAuth((user) => { conectarUsuario(user); if (!iniciou) { iniciou = true; iniciarEscutas(); } }, (e) => falhaInicial(e));
    fonte.resultadoRedirect().catch((e) => avisar(erroTexto(e), 'erro'));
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
