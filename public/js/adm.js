// Tudo que fala com o servidor passa por base.js. Em ?demo=1 a fonte é fictícia e nenhuma chamada sai da página.
import { call, ouvir, ouvirConfig, ouvirEstado, ouvirFila, ouvirConexao, eu, sair as sairDaConta, qrSvg, urlDoApp, CONFIG_PADRAO } from '/js/base.js';
const DEMO = new URLSearchParams(location.search).get('demo') === '1';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ms = (v) => (v instanceof Date ? v.getTime() : Number(v) || 0);
const mmss = (s) => { s = Math.max(0, Math.round(Number(s) || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const reais = (n) => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dataHora = (v) => ms(v) ? new Date(ms(v)).toLocaleString('pt-BR', { timeZone: 'America/Fortaleza', dateStyle: 'short', timeStyle: 'short' }) : '—';
const apelido = (v) => `@${String(v || 'Balcão').replace(/^@/, '')}`;
const iniciais = (v) => String(v || 'ADM').trim().split(/\s+/).slice(0, 2).map((s) => s[0]).join('').toUpperCase();
const ordenar = (itens) => [...itens].sort((a, b) => b.prioridade - a.prioridade || a.ordem - b.ordem);
const METODOS = { pix: 'Pix', dinheiro: 'Dinheiro', cartao: 'Cartão' };
const metodo = (m) => METODOS[m] || '—';
// WhatsApp guardado como DDD + número (às vezes com 55): mostra (83) 99999-9999.
function zap(v) {
  let d = String(v || '').replace(/\D/g, '');
  if (d.length > 11 && d.startsWith('55')) d = d.slice(2);
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return d || '—';
}
function atras(v) {
  const m = Math.max(0, Math.round((Date.now() - ms(v)) / 60000));
  return m < 1 ? 'agora' : m < 60 ? `há ${m} min` : `há ${Math.floor(m / 60)} h ${m % 60} min`;
}
const TIPOS = {
  gratis: ['Grátis', 'gratis', 0], topo: ['Topo 1cr', 'topo', 1], agora: ['🛡️ 3cr', 'agora', 3],
  derrubar: ['⚔️ 5cr', 'derrubar', 5], casa: ['Da casa', 'casa', 0], adm: ['Balcão', 'casa', 0],
};
const selo = (tipo) => { const t = TIPOS[tipo] || TIPOS.adm; return `<span class="selo selo-${t[1]}">${t[0]}</span>`; };
const custo = (item) => Number(item?.custo ?? TIPOS[item?.tipo]?.[2] ?? 0);
let config = { ...CONFIG_PADRAO }, estado = null, fila = [], usuarios = [], pagamentos = [], playlists = [], admins = [];
let pedidosHoje = [], vendasHoje = [], transacoesHoje = [], pendentes = [], clientesAtivos = [];
let fonte, operador = null, selecionado = null, atualTab = 'fila', cancelarDetalhe = [], cancelar = [];
let pendentesVistos = null, audioCtx = null, possePerdida = false, servidorOnline = true, pararConexao = null;
let detalheTx = [], detalhePedidos = [], detalhePagtos = [];
let aberto = false, dono = false, player = null, pronto = false, carregadoId = null, volume = 62, mudo = false;
let inicioEnviado = new Set(), erroEnviado = new Set(), eventoFim = new Set(), ultimoBatimento = 0;
let reivindicando = false, encerrando = false, playerPausado = false, detalheVersao = 0;
const playerSessao = crypto.randomUUID();

function avisar(msg, tipo = 'info', duracao = 6000) {
  const div = document.createElement('div'); div.className = `toast toast-${tipo}`; div.textContent = msg;
  $('avisos').append(div); setTimeout(() => div.remove(), duracao);
}
// Bip curto para o caixa perceber um Pix novo. Só toca depois que o som foi aberto (gesto do operador).
function bip() {
  if (!audioCtx || audioCtx.state === 'closed') return;
  try {
    audioCtx.resume?.();
    const t = audioCtx.currentTime;
    [[880, 0], [1175, 0.16]].forEach(([freq, atraso]) => {
      const osc = audioCtx.createOscillator(), ganho = audioCtx.createGain();
      osc.type = 'sine'; osc.frequency.value = freq; osc.connect(ganho); ganho.connect(audioCtx.destination);
      ganho.gain.setValueAtTime(0.0001, t + atraso); ganho.gain.exponentialRampToValueAtTime(0.25, t + atraso + 0.02); ganho.gain.exponentialRampToValueAtTime(0.0001, t + atraso + 0.14);
      osc.start(t + atraso); osc.stop(t + atraso + 0.16);
    });
  } catch { /* Sem áudio: o aviso na tela continua. */ }
}
function liberarBip() {
  try { audioCtx ||= new (window.AudioContext || window.webkitAudioContext)(); audioCtx.resume?.(); } catch { audioCtx = null; }
}
function erro(e) { avisar(e?.message || 'Não foi possível concluir. Tente novamente.', 'erro'); }
function falhaDados(e) { $('dados-erro').textContent = `Não foi possível atualizar os dados: ${e.message || 'verifique a conexão.'}`; $('dados-erro').classList.remove('oculto'); }
async function executar(botao, tarefa) {
  if (botao?.disabled) return;
  if (botao) botao.disabled = true;
  try { return await tarefa(); } catch (e) { erro(e); } finally { if (botao?.isConnected) botao.disabled = false; }
}
function abrirModal(titulo, html) {
  $('modal-titulo').textContent = titulo; $('modal-conteudo').innerHTML = html;
  if (!$('modal').open) $('modal').showModal();
}
function fecharModal() { $('modal').close(); }
function confirmar(titulo, mensagem, acao, rotulo = 'Confirmar', perigo = true, rotuloNao = 'Cancelar') {
  abrirModal(titulo, `<p class="confirm-copy">${esc(mensagem)}</p><div class="actions confirm-actions"><button class="btn" id="confirmar-nao">${esc(rotuloNao)}</button><button class="btn ${perigo ? 'btn-perigo' : 'btn-primario'}" id="confirmar-sim">${esc(rotulo)}</button></div>`);
  $('confirmar-nao').onclick = fecharModal;
  $('confirmar-sim').onclick = () => executar($('confirmar-sim'), async () => { await acao(); fecharModal(); });
  $('confirmar-nao').focus();
}
function capa(item) {
  // Só URLs HTTP(S); nunca injeta metadados não confiáveis como HTML.
  let url = '';
  try { const u = new URL(item.thumbUrl); if (['https:', 'http:'].includes(u.protocol)) url = u.href; } catch { /* Sem capa: monograma da referência. */ }
  return `<span class="cover">${url ? `<img src="${esc(url)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : esc(iniciais(item.titulo))}</span>`;
}
document.addEventListener('error', (e) => { if (e.target instanceof HTMLImageElement && e.target.closest('.cover')) { const box = e.target.parentElement; box.textContent = '♫'; } }, true);

// Fonte real: base.js (SSE + chamadas). As listas já chegam filtradas pelo servidor (hoje, ativos, pendentes…).
function criarFonteReal() {
  const lista = (nome, params) => (cb) => ouvir(nome, params, (v) => cb(Array.isArray(v) ? v : []), falhaDados);
  const fonteReal = {
    call,
    sair: sairDaConta,
    ouvirEstado: (cb) => ouvirEstado(cb, falhaDados),
    ouvirConfig: (cb) => ouvirConfig(cb, falhaDados),
    ouvirFila: (cb) => ouvirFila((v) => cb(Array.isArray(v) ? v : []), falhaDados),
    ouvirDetalhe: (uid, txCb, pedidosCb, pagtosCb) => [lista('detalheTransacoes', { uid })(txCb), lista('detalhePedidos', { uid })(pedidosCb), lista('detalhePagamentos', { uid })(pagtosCb)],
    // Só um computador toca por vez: o servidor decide quem tem a posse e responde a cada batimento.
    assumir: async (forcar) => (await call('playerAssumir', { sessao: playerSessao, forcar: !!forcar })).assumiu === true,
    batimento: (campos) => call('playerBatimento', { sessao: playerSessao, ...campos }),
  };
  for (const [metodoOuvir, nome] of [['ouvirUsuarios', 'usuarios'], ['ouvirPagamentos', 'pagamentos'], ['ouvirPlaylists', 'playlists'], ['ouvirAdmins', 'admins'], ['ouvirPedidosHoje', 'pedidosHoje'], ['ouvirVendasHoje', 'vendasHoje'], ['ouvirTransacoesHoje', 'transacoesHoje'], ['ouvirPendentes', 'pendentes'], ['ouvirAtivos', 'ativos']]) fonteReal[metodoOuvir] = lista(nome, {});
  return fonteReal;
}

function criarFonteDemo() {
  const agora = Date.now(), listeners = new Map();
  const musicas = [
    ['Pense em Mim', 'Leandro & Leonardo', 'Bia', 'topo', 245], ['Ai Se Eu Te Pego', 'cover acústico', 'Dudu', 'topo', 185],
    ['Tempo Perdido', 'Legião Urbana', 'Carla', 'gratis', 220], ['Tá Escrito', 'Grupo Revelação', 'Calebe', 'gratis', 190],
    ['Envolver', 'Anitta', 'Mari', 'gratis', 193], ['Pagode medley ao vivo', 'roda de pagode', 'Thiago', 'gratis', 465],
  ].map(([titulo, canal, apelido, tipo, duracaoSeg], i) => ({ id: `demo-${i}`, videoId: `demo-video-${i}`, titulo, canal, apelido, uid: apelido.toLowerCase(), tipo, duracaoSeg, custo: tipo === 'topo' ? 1 : 0, prioridade: tipo === 'topo' ? 2 : 1, ordem: i, status: 'na_fila', criadoEm: agora - i * 60000 }));
  const atual = { titulo: 'Evidências', canal: 'Chitãozinho & Xororó (karaokê)', apelido: 'Rafa', uid: 'rafa', tipo: 'agora', protecao: 3, custo: 3, videoId: 'demo-evidencias', duracaoSeg: 278 };
  const demo = {
    Estado: { itemAtualId: 'demo-atual', item: atual, segundoAtual: 134, pausado: false, volume: 62, playerSessao, ultimoSinalEm: agora, atualizadoEm: agora },
    Config: { ...CONFIG_PADRAO, volumeMax: 80, pixHabilitado: true, pixChave: 'esquenta@exemplo.invalid', urlApp: 'http://192.168.0.22:8097' }, Fila: musicas,
    // Metade dos clientes ainda não validou o WhatsApp (bônus de cadastro pendente).
    Usuarios: ['Carla', 'Rafa', 'Bia', 'Dudu', 'Calebe', 'Mari', 'Thiago'].map((nome, i) => ({ id: nome.toLowerCase(), nome, apelido: nome, email: `${nome.toLowerCase()}@exemplo.invalid`, whatsapp: `8399${String(9000100 + i * 111).slice(0, 7)}`, whatsappVerificado: i % 2 === 0 || nome === 'Rafa', bonusPendente: i % 2 === 0 || nome === 'Rafa' ? 0 : 10, creditos: i === 0 ? 8 : 10 - i, bloqueado: false, ultimoAcessoEm: agora - i * 60000, ultimoGratisEm: agora - 108000, criadoEm: agora - 86400000, visitas: 3 + i })),
    Pagamentos: [
      { id: 'pix-demo-1', uid: 'carla', apelido: 'Carla', whatsapp: '83990001000', valor: 10, creditos: 10, metodo: 'pix', gateway: 'manual', txid: 'ERdemo1a2b3c4d5e6f7a', status: 'pendente', criadoEm: agora - 240000, expiraEm: agora + 1560000, pagoEm: null, confirmadoPor: null },
      { id: 'pix-demo-3', uid: 'bia', apelido: 'Bia', whatsapp: '83990002111', valor: 5, creditos: 5, metodo: 'pix', gateway: 'manual', txid: 'ERdemo9z8y7x6w5v4u3t', status: 'pendente', criadoEm: agora - 60000, expiraEm: agora + 1740000, pagoEm: null, confirmadoPor: null },
      { id: 'pix-demo-2', uid: 'rafa', apelido: 'Rafa', whatsapp: '83990001111', valor: 20, creditos: 20, metodo: 'pix', gateway: 'manual', txid: 'ERdemo0p1o2i3u4y5t6r', status: 'pago', criadoEm: agora - 3600000, expiraEm: agora - 1800000, pagoEm: agora - 3500000, confirmadoPor: 'demo-admin' },
      { id: 'balcao-demo-1', uid: 'mari', apelido: 'Mari', whatsapp: '83990000555', valor: 15, creditos: 15, metodo: 'dinheiro', gateway: 'balcao', txid: null, status: 'pago', criadoEm: agora - 5400000, expiraEm: null, pagoEm: agora - 5400000, confirmadoPor: 'demo-admin' },
      { id: 'pix-demo-4', uid: 'thiago', apelido: 'Thiago', whatsapp: '83990000666', valor: 10, creditos: 10, metodo: 'pix', gateway: 'manual', txid: 'ERdemoq1w2e3r4t5y6u7', status: 'expirado', criadoEm: agora - 7200000, expiraEm: agora - 5400000, pagoEm: null, confirmadoPor: null },
    ],
    Playlists: [{ id: 'auto_semana', tipo: 'auto_semana', nome: 'Mais tocadas da semana', itens: [atual, ...musicas] }, { id: 'auto_mes', tipo: 'auto_mes', nome: 'Mais tocadas do mês', itens: musicas }, { id: 'demo-manual', tipo: 'manual', nome: 'Sexta à noite', itens: musicas.slice(0, 3) }],
    Admins: [{ id: 'demo-admin', nome: 'Calebe', email: 'calebe@exemplo.invalid' }],
    PedidosHoje: [{ ...atual, id: 'demo-atual', criadoEm: agora, status: 'tocando' }, ...musicas],
    VendasHoje: [], TransacoesHoje: [{ id: 'tx-demo', uid: 'rafa', delta: -3, motivo: 'agora', saldoDepois: 7, criadoEm: agora }], Pendentes: [], Ativos: [],
  };
  demo.Ativos = demo.Usuarios;
  // Pagamentos pendentes e vendas de hoje saem da mesma lista, como o servidor faz.
  const derivar = () => {
    demo.Pagamentos.sort((a, b) => b.criadoEm - a.criadoEm);
    demo.Pendentes = demo.Pagamentos.filter((p) => p.status === 'pendente');
    demo.VendasHoje = demo.Pagamentos.filter((p) => p.status === 'pago');
  };
  derivar();
  const emitir = (nome) => listeners.get(nome)?.forEach((cb) => cb(structuredClone(demo[nome])));
  const emitirPagamentos = () => { derivar(); emitir('Pagamentos'); emitir('Pendentes'); emitir('VendasHoje'); };
  const escutar = (nome, cb) => { if (!listeners.has(nome)) listeners.set(nome, new Set()); listeners.get(nome).add(cb); cb(structuredClone(demo[nome])); return () => listeners.get(nome).delete(cb); };
  const usuario = (uid) => demo.Usuarios.find((u) => u.id === uid) || (() => { throw new Error('Usuário não encontrado.'); })();
  const lancar = (u, delta, motivo, obs) => { u.creditos += delta; demo.TransacoesHoje.unshift({ id: `tx-${Date.now()}-${Math.random()}`, uid: u.id, delta, obs, motivo, saldoDepois: u.creditos, criadoEm: Date.now() }); emitir('TransacoesHoje'); emitir('Usuarios'); };
  const novaSenha = (s) => { if (typeof s !== 'string' || s.length < 6) throw new Error('A senha precisa ter pelo menos 6 caracteres.'); };
  const source = { sair: async () => {}, assumir: async () => true, batimento: async () => ({ dono: true }), ouvirDetalhe: (uid, txCb, pedidoCb, pagtoCb) => [escutar('TransacoesHoje', (v) => txCb(v.filter((t) => t.uid === uid))), escutar('PedidosHoje', (v) => pedidoCb(v.filter((p) => p.uid === uid))), escutar('Pagamentos', (v) => pagtoCb(v.filter((p) => p.uid === uid)))] };
  for (const nome of Object.keys(demo)) source[`ouvir${nome}`] = (cb) => escutar(nome, cb);
  // Depois de um tempo chega um Pix novo, para conferir o aviso do caixa.
  setTimeout(() => { demo.Pagamentos.unshift({ id: `pix-demo-${Date.now()}`, uid: 'dudu', apelido: 'Dudu', whatsapp: '83990003222', valor: 20, creditos: 20, metodo: 'pix', gateway: 'manual', txid: 'ERdemoNOVO8k7j6h5g4f', status: 'pendente', criadoEm: Date.now(), expiraEm: Date.now() + 1800000, pagoEm: null, confirmadoPor: null }); emitirPagamentos(); }, 25000);
  source.call = async (nome, dados = {}) => {
    if (nome === 'admEntrar') return { admin: true, nome: 'Calebe' };
    if (nome === 'buscar' || nome === 'lerLink') {
      const resultados = [atual, ...musicas].filter((m) => nome === 'lerLink' || `${m.titulo} ${m.canal}`.toLowerCase().includes(dados.termo.toLowerCase())).map((m) => ({ ...m, permitido: true }));
      return nome === 'lerLink' ? { video: resultados[0] } : { resultados };
    }
    if (nome === 'admAdicionar') { novaSenha(dados.senha); const uid = `demo-admin-${Date.now()}`; demo.Admins.push({ id: uid, nome: dados.nome, email: dados.email }); emitir('Admins'); return { uid, criado: true }; }
    if (nome === 'admRemover') { demo.Admins = demo.Admins.filter((a) => a.id !== dados.uid); emitir('Admins'); return {}; }
    if (nome === 'playerEvento') return {};
    if (nome !== 'admAcao') return {};
    const item = demo.Fila.find((i) => i.id === dados.itemId);
    switch (dados.acao) {
      case 'mover': { const i = demo.Fila.indexOf(item), j = i + (dados.direcao === 'cima' ? -1 : 1); if (item && demo.Fila[j]) [demo.Fila[i], demo.Fila[j]] = [demo.Fila[j], demo.Fila[i]]; emitir('Fila'); break; }
      case 'vetar': demo.Fila = demo.Fila.filter((i) => i.id !== dados.itemId); emitir('Fila'); break;
      case 'pular': { const proxima = demo.Fila.shift(); demo.Estado = { ...demo.Estado, itemAtualId: proxima?.id || null, item: proxima || null, segundoAtual: 0 }; emitir('Estado'); emitir('Fila'); break; }
      case 'inserir': { const video = [atual, ...musicas].find((v) => v.videoId === dados.videoId); if (!video) throw new Error('Escolha um resultado.'); const novo = { ...video, id: `inserido-${Date.now()}`, tipo: 'adm', custo: 0, apelido: 'Balcão' }; if (dados.posicao === 'agora') { demo.Estado = { ...demo.Estado, item: novo, itemAtualId: novo.id, segundoAtual: 0 }; emitir('Estado'); } else { demo.Fila[dados.posicao === 'topo' ? 'unshift' : 'push'](novo); emitir('Fila'); } break; }
      case 'creditos': { const u = usuario(dados.uid); if (u.creditos + dados.delta < 0) throw new Error('O saldo não pode ficar negativo.'); lancar(u, dados.delta, 'ajuste_adm', dados.obs); break; }
      case 'bloquear': usuario(dados.uid).bloqueado = dados.bloqueado; emitir('Usuarios'); break;
      case 'confirmarPagamento': case 'cancelarPagamento': {
        const p = demo.Pagamentos.find((p) => p.id === dados.pagamentoId); if (!p) throw new Error('Pagamento não encontrado.');
        if (dados.acao === 'cancelarPagamento') { if (p.status === 'pago') throw new Error('Esse pagamento já foi confirmado.'); p.status = 'cancelado'; }
        else if (p.status !== 'pago') { p.status = 'pago'; p.pagoEm = Date.now(); p.confirmadoPor = 'demo-admin'; lancar(usuario(p.uid), p.creditos, p.metodo === 'dinheiro' ? 'compra_dinheiro' : 'compra_pix'); }
        emitirPagamentos(); break;
      }
      case 'vender': {
        const u = usuario(dados.uid), creditos = Number(dados.creditos);
        if (!Number.isSafeInteger(creditos) || creditos < 1) throw new Error('Informe quantos créditos o cliente comprou.');
        if (!METODOS[dados.metodo]) throw new Error('Escolha dinheiro, Pix ou cartão.');
        demo.Pagamentos.unshift({ id: `balcao-${Date.now()}`, uid: u.id, apelido: u.apelido, whatsapp: u.whatsapp, valor: creditos, creditos, metodo: dados.metodo, gateway: 'balcao', txid: null, status: 'pago', criadoEm: Date.now(), expiraEm: null, pagoEm: Date.now(), confirmadoPor: 'demo-admin' });
        lancar(u, creditos, dados.metodo === 'dinheiro' ? 'compra_dinheiro' : 'compra_pix', dados.obs); emitirPagamentos(); break;
      }
      case 'validarWhatsapp': { const u = usuario(dados.uid); if (!u.whatsappVerificado) { const bonus = Number(u.bonusPendente) || 0; u.whatsappVerificado = true; u.bonusPendente = 0; if (bonus) lancar(u, bonus, 'bonus_cadastro'); else emitir('Usuarios'); } break; }
      case 'senha': novaSenha(dados.senha); if (!demo.Admins.some((a) => a.id === dados.uid)) usuario(dados.uid); break;
      case 'config': Object.assign(demo.Config, dados.campos); emitir('Config'); break;
      case 'playlistAtiva': demo.Config.playlistAtiva = dados.id; emitir('Config'); break;
      case 'salvarPlaylist': { const p = { id: dados.id || `manual-${Date.now()}`, nome: dados.nome, itens: dados.itens, tipo: 'manual' }; demo.Playlists = [...demo.Playlists.filter((i) => i.id !== p.id), p]; emitir('Playlists'); break; }
      case 'excluirPlaylist': demo.Playlists = demo.Playlists.filter((p) => p.id !== dados.id); emitir('Playlists'); break;
      case 'recalcularPlaylists': avisar('Demo: playlists automáticas atualizadas.'); break;
      default: throw new Error('Ação indisponível na demo.');
    }
    return {};
  };
  return source;
}

function tempo() {
  if (!estado?.item) return 0;
  if (dono && pronto && !DEMO && carregadoId === estado.itemAtualId) return player.getCurrentTime() || 0;
  if (DEMO) return estado.segundoAtual || 0;
  const base = ms(estado.atualizadoEm) || ms(estado.ultimoSinalEm);
  const s = (estado.segundoAtual || 0) + (estado.pausado || !base ? 0 : Math.max(0, (Date.now() - base) / 1000));
  return Math.min(s, estado.item.duracaoSeg || Infinity);
}
// Outro computador assumiu o som: pelo estado do servidor ou porque o batimento voltou {dono:false}.
function outraSessao() {
  const trocada = !!(estado?.playerSessao && estado.playerSessao !== playerSessao);
  const outro = trocada && Date.now() - ms(estado.ultimoSinalEm) < 15000;
  if (possePerdida && trocada && !outro) possePerdida = false; // o outro computador parou de mandar sinal
  return possePerdida || outro;
}
function perdeuPosse() { possePerdida = true; atualizarSom(); }
function renderEstado() {
  const item = estado?.item;
  $('tocando-titulo').textContent = item?.titulo || 'Nenhuma música tocando';
  $('tocando-sub').innerHTML = item ? `${esc(item.canal)} · pedido por <b>${esc(apelido(item.apelido))}</b>` : 'A playlist da casa entra quando a fila acaba.';
  $('tocando-selo').innerHTML = item ? selo(item.tipo) : '';
  $('protecao').textContent = item?.tipo === 'agora' ? 'só ⚔️ 5cr corta' : item?.tipo === 'derrubar' ? 'protegida de outros pedidos' : '';
  if (DEMO) { $('demo-title').textContent = item?.titulo || 'Fila vazia'; $('demo-canal').textContent = item?.canal || 'Escolha uma música'; }
  atualizarTempo(); atualizarSom();
}
function atualizarTempo() {
  const s = tempo(), d = Number(estado?.item?.duracaoSeg) || (pronto && dono ? player.getDuration() : 0) || 0;
  $('tempo').textContent = mmss(s); $('duracao').textContent = d ? mmss(d) : '—';
  const pct = d ? Math.min(100, s / d * 100) : 0;
  $('progresso').style.width = `${pct}%`; document.querySelector('.progress').setAttribute('aria-valuenow', Math.round(pct));
}
function renderFila() {
  $('fila-count').textContent = `Fila ${fila.length}/${config.filaMax}`;
  const restante = estado?.item ? Math.max(0, (estado.item.duracaoSeg || 240) - tempo()) : 0;
  let espera = restante;
  $('fila-total').textContent = `≈ ${Math.ceil((restante + fila.reduce((s, i) => s + (i.duracaoSeg || 240), 0)) / 60)} min`;
  $('fila-body').innerHTML = fila.length ? fila.map((item, i) => {
    const txtEspera = espera < 60 ? 'agora' : `~${Math.round(espera / 60)} min`; espera += item.duracaoSeg || 240;
    return `<tr class="${i === 0 ? 'next' : ''}"><td>${i + 1}</td><td class="cover-cell">${capa(item)}</td><td><div class="song-title" title="${esc(item.titulo)}">${esc(item.titulo)}</div><div class="song-sub">${esc(item.canal)} · <b>${esc(apelido(item.apelido))}</b></div>${i === 0 ? '<span class="nexttag">PRÓXIMA</span>' : ''}</td><td>${selo(item.tipo)}</td><td class="tnum">${item.duracaoSeg ? mmss(item.duracaoSeg) : '—'}</td><td class="wait tnum">${txtEspera}</td><td><span class="ud"><button class="ib" data-mover="${esc(item.id)}" data-direcao="cima" ${i === 0 ? 'disabled' : ''} aria-label="Subir ${esc(item.titulo)}">⌃</button><button class="ib" data-mover="${esc(item.id)}" data-direcao="baixo" ${i === fila.length - 1 ? 'disabled' : ''} aria-label="Descer ${esc(item.titulo)}">⌄</button></span></td><td><button class="veto ${custo(item) ? 'paid' : ''}" data-vetar="${esc(item.id)}">⊘ Vetar<small>${custo(item) ? `devolve ${custo(item)}cr` : 'sem custo'}</small></button></td></tr>`;
  }).join('') : '<tr><td colspan="8" class="empty">A fila está livre. Insira uma música ou escolha a playlist da casa.</td></tr>';
}
// Vendas de hoje = pagamentos pagos de qualquer método (Pix e caixa: dinheiro/cartão).
function resumoVendas() {
  const pagos = vendasHoje.filter((p) => p.status === 'pago'), soma = (l, k) => l.reduce((s, p) => s + Number(p[k] || 0), 0);
  const pix = pagos.filter((p) => p.metodo === 'pix'), caixa = pagos.filter((p) => p.metodo !== 'pix');
  return { pagos, pix, caixa, creditos: soma(pagos, 'creditos'), total: soma(pagos, 'valor'), totalPix: soma(pix, 'valor'), totalCaixa: soma(caixa, 'valor') };
}
function renderIndicadores() {
  const v = resumoVendas(), pedidos = pedidosHoje.filter((p) => p.tipo !== 'casa');
  $('kpi-vendas').textContent = v.creditos;
  $('kpi-vendas-sub').textContent = `${reais(v.total)} · Pix ${reais(v.totalPix)} · caixa ${reais(v.totalCaixa)}`;
  $('kpi-pedidos').textContent = pedidos.length;
  $('kpi-pedidos-sub').textContent = `${pedidos.filter((p) => custo(p) > 0).length} pagos · ${pedidos.filter((p) => p.tipo === 'gratis').length} grátis`;
  $('kpi-clientes').textContent = clientesAtivos.filter((u) => Date.now() - ms(u.ultimoAcessoEm) < 15 * 60000).length;
  const pix = pendentes.filter((p) => p.status === 'pendente');
  $('kpi-pix').textContent = pix.length; $('kpi-pix-sub').textContent = pix.length ? `${reais(pix.reduce((s, p) => s + Number(p.valor || 0), 0))} aguardando o caixa` : 'Nada para confirmar';
  $('pix-badge').textContent = pix.length; $('pix-badge').classList.toggle('oculto', !pix.length);
  document.title = `${pix.length ? `(${pix.length}) ` : ''}EsquentaRadio · ADM Balcão`;
  renderEstatisticas();
}
// Avisa o caixa quando chega um pagamento pendente que ele ainda não tinha visto (a primeira carga não conta).
function avisarPendentesNovos() {
  const atuais = new Set(pendentes.filter((p) => p.status === 'pendente').map((p) => p.id));
  if (pendentesVistos) {
    const novos = pendentes.filter((p) => p.status === 'pendente' && !pendentesVistos.has(p.id));
    for (const p of novos) avisar(`Pix novo: ${apelido(p.apelido)} quer ${Number(p.creditos) || 0} créditos (${reais(p.valor)}). Confirme no caixa.`, 'aviso', 12000);
    if (novos.length) bip();
  }
  pendentesVistos = atuais;
}
function pendenteHTML(p) {
  const final = p.txid ? `…${esc(String(p.txid).slice(-6))}` : '—';
  return `<div class="pend-row"><div class="pend-quem"><strong>${esc(apelido(p.apelido))}</strong><small>WhatsApp ${esc(zap(p.whatsapp))}</small></div><div class="pend-valor"><strong>${reais(p.valor)}</strong><small>${Number(p.creditos) || 0} créditos</small></div><div class="pend-tempo"><b>${atras(p.criadoEm)}</b><small>${dataHora(p.criadoEm)}</small></div><div class="pend-tempo"><b>Final ${final}</b><small>${esc(metodo(p.metodo))} · txid</small></div><div class="pend-acoes"><button class="btn btn-primario" data-confirmar-pagto="${esc(p.id)}">Confirmar recebido</button><button class="btn btn-perigo" data-cancelar-pagto="${esc(p.id)}">Cancelar</button></div></div>`;
}
function renderPagamentos() {
  const pend = pendentes.filter((p) => p.status === 'pendente');
  $('pend-count').textContent = pend.length;
  $('pendentes-lista').innerHTML = pend.length ? pend.map(pendenteHTML).join('') : '<p class="pend-vazio">Nenhum Pix esperando confirmação agora.</p>';
  const quem = (id) => admins.find((a) => a.id === id)?.nome || (id ? 'ADM' : '—');
  $('pagamentos-body').innerHTML = pagamentos.length ? pagamentos.map((p) => `<tr><td>${dataHora(p.criadoEm)}</td><td>${esc(apelido(p.apelido || usuarios.find((u) => u.id === p.uid)?.apelido || p.uid))}</td><td>${esc(metodo(p.metodo))}</td><td>${reais(p.valor)}</td><td>${Number(p.creditos) || 0} cr</td><td><span class="status ${['pago', 'pendente', 'cancelado', 'expirado'].includes(p.status) ? p.status : ''}">${esc(p.status)}</span>${p.status === 'expirado' ? ` <button class="btn" data-confirmar-pagto="${esc(p.id)}">Confirmar mesmo assim</button>` : ''}</td><td>${p.status === 'pago' ? esc(quem(p.confirmadoPor)) : '—'}</td></tr>`).join('') : '<tr><td colspan="7" class="empty">Nenhum pagamento por aqui.</td></tr>';
}
function renderUsuarios() {
  const termo = $('usuario-busca').value.trim().toLocaleLowerCase('pt-BR'), digitos = termo.replace(/\D/g, '');
  const visiveis = usuarios.filter((u) => !termo || [u.apelido, u.nome, u.email].some((v) => String(v || '').toLocaleLowerCase('pt-BR').includes(termo)) || (digitos.length >= 3 && String(u.whatsapp || '').replace(/\D/g, '').includes(digitos)));
  $('usuarios-lista').innerHTML = visiveis.length ? visiveis.map((u) => `<button class="list-row ${selecionado === u.id ? 'selected' : ''}" data-usuario="${esc(u.id)}"><span class="avatar">${esc(iniciais(u.nome || u.apelido))}</span><span class="user-info"><strong>${esc(apelido(u.apelido || u.nome))}${u.bloqueado ? ' · Bloqueado' : ''}</strong><small>${esc(zap(u.whatsapp))} · ${esc(u.email)}${u.whatsappVerificado ? '' : ' · WhatsApp sem validar'}</small></span><span class="saldo">${Number(u.creditos) || 0} cr</span></button>`).join('') : '<p class="empty">Nenhum usuário encontrado.</p>';
}
const MOTIVOS = { ajuste_adm: 'Ajuste do balcão', compra_pix: 'Compra por Pix', compra_dinheiro: 'Compra no caixa', bonus_cadastro: 'Bônus de cadastro', topo: 'Pedido Topo', agora: 'Pedido Tocar agora', derrubar: 'Pedido Derrubar', reembolso: 'Reembolso' };
let detalheUid = null;
function listaTransacoes() {
  const el = $('usuario-transacoes'); if (!el) return;
  el.innerHTML = detalheTx.length ? detalheTx.map((t) => `<li><span>${esc(MOTIVOS[t.motivo] || t.motivo)}${t.obs ? ` · ${esc(t.obs)}` : ''}<small>${dataHora(t.criadoEm)} · saldo ${Number(t.saldoDepois) || 0} cr</small></span><b class="${t.delta > 0 ? 'amarelo' : ''}">${t.delta > 0 ? '+' : ''}${Number(t.delta) || 0} cr</b></li>`).join('') : '<li>Sem transações.</li>';
}
function listaPedidos() {
  const el = $('usuario-pedidos'); if (!el) return;
  el.innerHTML = detalhePedidos.length ? detalhePedidos.map((p) => `<li><span>${esc(p.titulo)}<small>${dataHora(p.criadoEm)} · ${esc(p.status)}</small></span>${selo(p.tipo)}</li>`).join('') : '<li>Sem pedidos.</li>';
}
function listaPagamentosCliente() {
  const el = $('usuario-pagamentos'); if (!el) return;
  el.innerHTML = detalhePagtos.length ? detalhePagtos.map((p) => `<li><span>${esc(metodo(p.metodo))} · ${reais(p.valor)}<small>${dataHora(p.criadoEm)} · ${Number(p.creditos) || 0} cr · ${esc(p.status)}</small></span><span class="status ${['pago', 'pendente', 'cancelado', 'expirado'].includes(p.status) ? p.status : ''}">${esc(p.status)}</span></li>`).join('') : '<li>Sem pagamentos.</li>';
}
// O topo (saldo, WhatsApp, botões) é refeito a cada mudança; os formulários só quando troca o cliente, para não apagar o que está sendo digitado.
function topoDetalhe(u) {
  const bonus = Number(u.bonusPendente) || 0;
  return `<div class="detail-head"><div><h3>${esc(apelido(u.apelido || u.nome))}</h3><p class="mudo">${esc(u.nome)}</p></div><strong class="saldo">${Number(u.creditos) || 0} cr</strong></div><dl><dt>E-mail</dt><dd>${esc(u.email || '—')}</dd><dt>WhatsApp</dt><dd><span class="zap-linha"><b>${esc(zap(u.whatsapp))}</b><span class="selo ${u.whatsappVerificado ? 'selo-validado' : 'selo-pendente'}">${u.whatsappVerificado ? 'WhatsApp validado' : 'WhatsApp não validado'}</span></span></dd>${u.whatsappVerificado ? '' : `<dt>Bônus</dt><dd>${bonus ? `${bonus} créditos pendentes até validar` : 'Sem bônus pendente'}</dd>`}<dt>Último acesso</dt><dd>${dataHora(u.ultimoAcessoEm)}</dd><dt>Próximo grátis</dt><dd>${mmss(Math.max(0, config.minutosEntreGratis * 60 - (Date.now() - ms(u.ultimoGratisEm)) / 1000))}</dd></dl><div class="actions" style="flex-wrap:wrap">${u.whatsappVerificado ? '' : `<button class="btn btn-primario" id="validar-zap">${bonus ? `Validar WhatsApp (+${bonus} créditos)` : 'Validar WhatsApp'}</button>`}<button class="btn ${u.bloqueado ? '' : 'btn-perigo'}" id="bloquear">${u.bloqueado ? 'Desbloquear usuário' : 'Bloquear usuário'}</button></div>`;
}
function renderUsuarioDetalhe() {
  const u = usuarios.find((u) => u.id === selecionado); if (!u) return;
  if (detalheUid !== u.id) {
    detalheUid = u.id;
    $('usuario-detalhe').innerHTML = `<div id="detalhe-topo"></div><div class="bloco"><h3>Vender créditos</h3><form id="venda-form" class="venda-form"><label>Créditos<input class="campo" name="creditos" type="number" step="1" min="1" max="10000" required placeholder="10"></label><label>Pagou em<select class="campo" name="metodo"><option value="dinheiro">Dinheiro</option><option value="pix">Pix</option><option value="cartao">Cartão</option></select></label><label class="wide">Observação (opcional)<input class="campo" name="obs" maxlength="300" placeholder="Ex.: pagou no balcão"></label><p class="mudo wide" id="venda-valor">1 crédito = R$ 1,00</p><button class="btn btn-primario">Registrar venda</button></form></div><div class="bloco"><h3>Definir senha nova</h3><form id="senha-form" class="senha-form"><label class="wide">Senha nova (mínimo 6 caracteres)<input class="campo" name="senha" type="text" minlength="6" maxlength="200" required autocomplete="off" placeholder="Passe para o cliente"></label><button class="btn">Definir senha</button></form></div><div class="bloco"><h3>Ajuste manual de créditos</h3><form id="creditos-form" class="credit-form"><label>Créditos (+/−)<input class="campo" name="delta" type="number" step="1" required placeholder="+5 ou −2"></label><label>Motivo<input class="campo" name="obs" required maxlength="300" placeholder="Descreva o ajuste"></label><button class="btn">Aplicar ajuste</button></form></div><h3>Pagamentos</h3><ul id="usuario-pagamentos" class="mini-history"><li>Carregando…</li></ul><h3>Últimas transações</h3><ul id="usuario-transacoes" class="mini-history"><li>Carregando…</li></ul><h3>Últimos pedidos</h3><ul id="usuario-pedidos" class="mini-history"><li>Carregando…</li></ul>`;
    const atual = () => usuarios.find((x) => x.id === detalheUid);
    $('venda-form').elements.creditos.oninput = (e) => { const n = Number(e.target.value); $('venda-valor').textContent = Number.isSafeInteger(n) && n > 0 ? `${n} créditos = ${reais(n)}` : '1 crédito = R$ 1,00'; };
    $('venda-form').onsubmit = (e) => {
      e.preventDefault(); const f = e.currentTarget, cli = atual(), creditos = Number(f.elements.creditos.value), met = f.elements.metodo.value, obs = f.elements.obs.value.trim();
      if (!cli || !Number.isSafeInteger(creditos) || creditos < 1) return avisar('Informe quantos créditos o cliente comprou (número inteiro).', 'aviso');
      confirmar('Registrar venda', `Vender ${creditos} créditos a ${apelido(cli.apelido)} por ${reais(creditos)} em ${metodo(met).toLowerCase()}? Os créditos entram na hora.`, async () => { await fonte.call('admAcao', { acao: 'vender', uid: cli.id, creditos, metodo: met, ...(obs ? { obs } : {}) }); f.reset(); $('venda-valor').textContent = '1 crédito = R$ 1,00'; avisar(`Venda registrada: ${creditos} créditos.`, 'ok'); }, 'Registrar venda', false);
    };
    $('senha-form').onsubmit = (e) => {
      e.preventDefault(); const f = e.currentTarget, cli = atual(), senha = f.elements.senha.value;
      if (!cli) return;
      if (senha.length < 6) return avisar('A senha precisa ter pelo menos 6 caracteres.', 'aviso');
      confirmar('Definir senha nova', `Trocar a senha de ${apelido(cli.apelido)}? A senha antiga deixa de valer.`, async () => { await fonte.call('admAcao', { acao: 'senha', uid: cli.id, senha }); f.reset(); avisar('Senha nova definida.', 'ok'); }, 'Definir senha', false);
    };
    $('creditos-form').onsubmit = (e) => {
      e.preventDefault(); const f = e.currentTarget, cli = atual(), delta = Number(f.elements.delta.value), obs = f.elements.obs.value.trim();
      if (!cli) return;
      if (!Number.isSafeInteger(delta) || delta === 0 || !obs) return avisar('Informe um número inteiro diferente de zero e o motivo.', 'aviso');
      if ((cli.creditos || 0) + delta < 0) return avisar('O saldo não pode ficar negativo.', 'aviso');
      confirmar('Ajustar créditos', `${delta > 0 ? 'Adicionar' : 'Retirar'} ${Math.abs(delta)} créditos de ${apelido(cli.apelido)}? Motivo: ${obs}`, async () => { await fonte.call('admAcao', { acao: 'creditos', uid: cli.id, delta, obs }); f.reset(); });
    };
    cancelarDetalhe.forEach((c) => c());
    detalheTx = []; detalhePedidos = []; detalhePagtos = [];
    const versao = ++detalheVersao;
    cancelarDetalhe = fonte.ouvirDetalhe(u.id, (v) => { if (versao === detalheVersao) { detalheTx = v; listaTransacoes(); } }, (v) => { if (versao === detalheVersao) { detalhePedidos = v; listaPedidos(); } }, (v) => { if (versao === detalheVersao) { detalhePagtos = v; listaPagamentosCliente(); } });
  }
  $('detalhe-topo').innerHTML = topoDetalhe(u);
}

function renderPlaylists() {
  $('playlist-ativa').innerHTML = playlists.map((p) => `<option value="${esc(p.id)}">${esc(p.nome)}</option>`).join('') || '<option value="">Nenhuma playlist cadastrada</option>';
  $('playlist-ativa').value = config.playlistAtiva;
  $('playlists-lista').innerHTML = playlists.length ? playlists.map((p) => `<article class="cartao playlist-card ${config.playlistAtiva === p.id ? 'active' : ''}"><span class="eyebrow">${p.tipo === 'manual' ? 'MANUAL' : 'AUTOMÁTICA'}${config.playlistAtiva === p.id ? ' · ATIVA' : ''}</span><h3>${esc(p.nome)}</h3><p class="mudo">${p.itens?.length || 0} músicas · ${p.atualizadaEm ? dataHora(p.atualizadaEm) : 'Playlist da casa'}</p><div class="actions"><button class="btn" data-ativar="${esc(p.id)}" ${config.playlistAtiva === p.id ? 'disabled' : ''}>Ativar</button>${p.tipo === 'manual' ? `<button class="btn" data-editar-playlist="${esc(p.id)}">Editar</button><button class="btn btn-perigo" data-excluir-playlist="${esc(p.id)}">Excluir</button>` : '<small>Gerada pelo histórico</small>'}</div></article>`).join('') : '<p class="empty">Cadastre uma playlist manual ou recalcule as automáticas.</p>';
  renderEstatisticas();
}
function renderEquipe() {
  $('equipe-lista').innerHTML = admins.length ? admins.map((a) => `<div class="list-row"><span class="avatar">${esc(iniciais(a.nome))}</span><div class="user-info"><strong>${esc(a.nome || 'ADM')}${a.id === operador?.uid ? ' · Você' : ''}</strong><small>${esc(a.email)}</small></div><div class="equipe-acoes"><button class="btn" data-senha-adm="${esc(a.id)}">Definir senha</button><button class="btn btn-perigo" data-remover-adm="${esc(a.id)}" ${a.id === operador?.uid ? 'disabled title="Você não pode remover a si mesmo"' : ''}>Remover</button></div></div>`).join('') : '<p class="empty">Nenhum administrador encontrado.</p>';
}
function abrirSenhaEquipe(a) {
  abrirModal(`Definir senha de ${a.nome || a.email}`, `<form id="senha-equipe-form"><p class="mudo">${esc(a.email)} passa a entrar com a senha nova. A antiga deixa de valer.</p><label>Senha nova (mínimo 6 caracteres)<input class="campo" name="senha" type="text" minlength="6" maxlength="200" required autocomplete="off"></label><button class="btn btn-primario">Definir senha</button></form>`);
  const f = $('senha-equipe-form'); f.elements.senha.focus();
  f.onsubmit = (e) => {
    e.preventDefault(); const senha = f.elements.senha.value;
    if (senha.length < 6) return avisar('A senha precisa ter pelo menos 6 caracteres.', 'aviso');
    executar(f.querySelector('button'), async () => { await fonte.call('admAcao', { acao: 'senha', uid: a.id, senha }); fecharModal(); avisar(`Senha nova definida para ${a.nome || a.email}.`, 'ok'); });
  };
}
const CAMPOS_CONFIG = [
  ['nomeCasa', 'Nome da casa', 'text', 'Nome exibido no aplicativo'],
  ['minutosEntreGratis', 'Intervalo entre grátis (min)', 'number', 'Tempo mínimo entre pedidos grátis', 1],
  ['maxGratisNaFilaPorPessoa', 'Grátis na fila por pessoa', 'number', '0 = sem limite', 0],
  ['maxPagasSeguidas', 'Máximo de protegidas seguidas', 'number', 'Após esse número, dá vez a um pedido normal', 1],
  ['duracaoMaxSeg', 'Duração máxima (segundos)', 'number', '480 segundos = 8 minutos', 1],
  ['janelaRepeticaoMin', 'Sem repetir por (min)', 'number', 'Janela de repetição de um mesmo vídeo', 0],
  ['filaMax', 'Limite da fila grátis', 'number', 'Ao atingir o limite, só entram pedidos pagos', 1],
  ['bonusCadastro', 'Bônus de cadastro (créditos)', 'number', 'Concedido pelo servidor no primeiro cadastro', 0],
  ['volumeMax', 'Volume máximo (%)', 'number', 'Teto do volume no balcão', 0, 100],
  ['pacotesPix', 'Pacotes Pix (créditos)', 'arrayNumber', 'Valores separados por vírgula; 1 crédito = R$ 1'],
  ['pixHabilitado', 'Habilitar Pix', 'boolean', 'Mostra a recarga por Pix no app do cliente'],
  ['pixChave', 'Chave Pix da loja', 'text', 'CPF, CNPJ, e-mail, telefone ou chave aleatória', 0, 0, 'maxlength="77" autocomplete="off"'],
  ['pixNome', 'Nome no Pix (até 25)', 'text', 'Nome que aparece para quem paga', 0, 0, 'required maxlength="25" autocomplete="off"'],
  ['pixCidade', 'Cidade no Pix (até 15)', 'text', 'Cidade do recebedor', 0, 0, 'required maxlength="15" autocomplete="off"'],
  ['pixMaximo', 'Valor máximo do Pix (R$)', 'number', 'Maior recarga que o cliente pode pedir', 1, 10000],
  ['playlistAtiva', 'Playlist da casa', 'playlist', 'Usada quando a fila está vazia'],
  ['urlApp', 'Endereço do aplicativo', 'url', 'Vazio usa o endereço deste site. Ex.: http://192.168.0.22:8097', 0, 0, 'placeholder="http://192.168.0.22:8097" maxlength="500" autocomplete="off"'],
  ['palavrasBloqueadas', 'Palavras bloqueadas', 'arrayText', 'Uma palavra ou expressão por linha'],
];
function renderConfig() {
  // Não recria o formulário enquanto o operador está preenchendo.
  if ($('config-form').contains(document.activeElement)) return;
  $('config-form').innerHTML = CAMPOS_CONFIG.map(([chave, titulo, tipo, dica, min, max, extra]) => {
    const v = config[chave]; let campo;
    if (tipo === 'boolean') campo = `<input name="${chave}" type="checkbox" ${v ? 'checked' : ''}>`;
    else if (tipo === 'arrayText') campo = `<textarea class="campo" name="${chave}">${esc((v || []).join('\n'))}</textarea>`;
    else if (tipo === 'playlist') campo = `<select class="campo" name="${chave}">${playlists.map((p) => `<option value="${esc(p.id)}" ${p.id === v ? 'selected' : ''}>${esc(p.nome)}</option>`).join('') || `<option value="${esc(v)}">${esc(v)}</option>`}</select>`;
    else campo = `<input class="campo" name="${chave}" type="${tipo === 'arrayNumber' ? 'text' : tipo}" value="${esc(tipo === 'arrayNumber' ? (v || []).join(', ') : v)}" ${tipo === 'number' ? `step="1" min="${min}" ${max !== undefined ? `max="${max}"` : ''} required` : ''} ${chave === 'nomeCasa' ? 'required maxlength="100"' : ''} ${extra || ''}>`;
    return `<label class="${tipo === 'boolean' ? 'check-label' : ''} ${tipo === 'arrayText' ? 'wide' : ''}">${titulo}${campo}<small>${dica}</small></label>`;
  }).join('') + '<div class="wide actions"><button class="btn btn-primario">Salvar configurações</button><span class="mudo">As regras entram em vigor ao salvar.</span></div>';
  renderQr();
}
// Prévia do QR do app; acompanha o campo do endereço enquanto digitam, sem salvar nada.
function enderecoDoQr() {
  const campo = $('config-form').elements?.urlApp, digitado = campo?.value.trim();
  return urlDoApp({ ...config, urlApp: digitado && /^https?:\/\/\S+$/i.test(digitado) ? digitado : config.urlApp });
}
function renderQr() {
  if (!$('qr-previa')) return;
  const url = enderecoDoQr();
  try { $('qr-previa').innerHTML = qrSvg(url); } catch { $('qr-previa').textContent = 'Endereço longo demais para o QR.'; }
  $('qr-url').textContent = url;
}
function imprimirQr() {
  const url = enderecoDoQr();
  let svg; try { svg = qrSvg(url); } catch { return avisar('Endereço longo demais para gerar o QR.', 'erro'); }
  $('qr-impressao').innerHTML = `<div class="qr-img">${svg}</div><strong>Peça sua música</strong><small>${esc(url)}</small>`;
  window.print();
}
function renderEstatisticas() {
  const top = playlists.find((p) => p.id === 'auto_semana')?.itens?.slice(0, 10) || [];
  $('top-semana').innerHTML = top.length ? top.map((p) => `<li><strong>${esc(p.titulo)}</strong><small>${esc(p.canal)}</small></li>`).join('') : '<li>Sem histórico suficiente na semana.</li>';
  $('pedidos-tipos').innerHTML = Object.entries(TIPOS).filter(([t]) => t !== 'casa').map(([tipo]) => `<div class="stat-row">${selo(tipo)}<strong>${pedidosHoje.filter((p) => p.tipo === tipo).length}</strong></div>`).join('');
  $('creditos-gastos').textContent = `${transacoesHoje.filter((t) => ['topo', 'agora', 'derrubar'].includes(t.motivo) && t.delta < 0).reduce((s, t) => s - t.delta, 0)} cr`;
  const v = resumoVendas(), linha = (nome, lista, total) => `<div class="stat-row"><span>${nome}</span><small>${lista.length} ${lista.length === 1 ? 'venda' : 'vendas'}</small><strong>${reais(total)}</strong></div>`;
  $('vendas-total').textContent = reais(v.total);
  $('vendas-metodos').innerHTML = linha('Pix', v.pix, v.totalPix) + linha('Dinheiro e cartão (caixa)', v.caixa, v.totalCaixa);
}

function buscaHTML() {
  return '<form id="musica-busca" class="search-form"><label>Buscar música ou colar link do YouTube<input id="musica-termo" class="campo" type="search" required placeholder="Nome, artista ou https://youtu.be/…" autocomplete="off"></label><button class="btn btn-primario">Buscar</button></form><div id="musica-resultados" class="results" aria-live="polite"><p class="mudo">A busca só acontece quando você apertar Buscar.</p></div>';
}
function conectarBusca(aoSelecionar) {
  let resultados = [];
  $('musica-busca').onsubmit = (e) => {
    e.preventDefault(); const termo = $('musica-termo').value.trim(); if (!termo) return;
    executar(e.currentTarget.querySelector('button'), async () => {
      $('musica-resultados').textContent = 'Buscando…';
      try {
        const link = /^(https?:\/\/|www\.)/i.test(termo);
        const r = await fonte.call(link ? 'lerLink' : 'buscar', link ? { url: termo } : { termo });
        resultados = link ? (r.video ? [r.video] : []) : r.resultados || [];
        if (!$('musica-resultados')) return;
        $('musica-resultados').innerHTML = resultados.length ? resultados.map((v, i) => `<div class="result-row">${capa(v)}<div class="result-info"><strong>${esc(v.titulo)}</strong><small>${esc(v.canal)} · ${v.duracaoSeg ? mmss(v.duracaoSeg) : 'duração a conferir'}${v.permitido === false ? ` · ${esc(v.motivo)}` : ''}</small></div><button class="btn" data-selecionar="${i}" ${v.permitido === false ? 'disabled' : ''}>Selecionar</button></div>`).join('') : '<p class="empty">Nenhuma música encontrada. Tente outro nome ou cole o link.</p>';
      } catch (e) { if ($('musica-resultados')) $('musica-resultados').textContent = e.message || 'Não foi possível buscar.'; throw e; }
    });
  };
  $('musica-resultados').onclick = (e) => {
    const b = e.target.closest('[data-selecionar]'); if (!b || b.disabled) return;
    aoSelecionar(resultados[Number(b.dataset.selecionar)], b);
  };
}
function abrirInserir() {
  abrirModal('Inserir música no balcão', `${buscaHTML()}<div id="inserir-escolha"></div>`);
  conectarBusca((video) => {
    $('inserir-escolha').innerHTML = `<form id="inserir-form"><h3>${esc(video.titulo)}</h3><label>Posição na fila<select class="campo" name="posicao"><option value="fim">Fim da fila</option><option value="topo">Topo da fila</option><option value="agora">Tocar agora (corta a atual)</option></select></label><p class="mudo">Se o ADM cortar uma música paga, o servidor devolve os créditos.</p><button class="btn btn-primario">Inserir música</button></form>`;
    $('inserir-form').onsubmit = (e) => {
      e.preventDefault(); const posicao = e.currentTarget.elements.posicao.value;
      const inserir = async () => { await fonte.call('admAcao', { acao: 'inserir', videoId: video.videoId, posicao }); fecharModal(); avisar('Música inserida.', 'ok'); };
      if (posicao === 'agora' && estado?.item) confirmar('Tocar agora', `Cortar “${estado.item.titulo}” e tocar “${video.titulo}”? ${custo(estado.item) ? `O pedido atual recebe reembolso de ${custo(estado.item)} créditos.` : 'O pedido atual é sem custo.'}`, inserir);
      else executar(e.currentTarget.querySelector('button'), inserir);
    };
  });
}
function editarPlaylist(id) {
  const original = playlists.find((p) => p.id === id), itens = structuredClone(original?.itens || []);
  abrirModal(original ? 'Editar playlist manual' : 'Nova playlist manual', `<label>Nome da playlist<input id="playlist-nome" class="campo" value="${esc(original?.nome || '')}" required maxlength="100"></label><ol id="editor-itens" class="editor-list"></ol>${buscaHTML()}<div class="actions confirm-actions"><button class="btn btn-primario" id="playlist-salvar">Salvar playlist</button></div>`);
  const desenhar = () => {
    $('editor-itens').innerHTML = itens.length ? itens.map((v, i) => `<li><span class="song-title">${i + 1}. ${esc(v.titulo)}</span><button class="ib" data-playlist-cima="${i}" ${!i ? 'disabled' : ''} aria-label="Subir ${esc(v.titulo)}">⌃</button><button class="ib" data-playlist-baixo="${i}" ${i === itens.length - 1 ? 'disabled' : ''} aria-label="Descer ${esc(v.titulo)}">⌄</button><button class="cbtn" data-playlist-remover="${i}" aria-label="Remover ${esc(v.titulo)}">✕</button></li>`).join('') : '<li class="mudo">Adicione músicas pela busca ou link abaixo.</li>';
  };
  desenhar();
  conectarBusca((v) => { if (itens.some((i) => i.videoId === v.videoId)) return avisar('Essa música já está na playlist.', 'aviso'); itens.push({ videoId: v.videoId, titulo: v.titulo, canal: v.canal || '', duracaoSeg: v.duracaoSeg ?? null, thumbUrl: v.thumbUrl || '' }); desenhar(); });
  $('editor-itens').onclick = (e) => {
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    if (b.dataset.playlistRemover !== undefined) itens.splice(Number(b.dataset.playlistRemover), 1);
    else { const i = Number(b.dataset.playlistCima ?? b.dataset.playlistBaixo), j = i + (b.dataset.playlistCima !== undefined ? -1 : 1); [itens[i], itens[j]] = [itens[j], itens[i]]; }
    desenhar();
  };
  $('playlist-salvar').onclick = () => executar($('playlist-salvar'), async () => {
    const nome = $('playlist-nome').value.trim(); if (!nome) { $('playlist-nome').focus(); throw new Error('Dê um nome à playlist.'); }
    await fonte.call('admAcao', { acao: 'salvarPlaylist', ...(id ? { id } : {}), nome, itens }); fecharModal(); avisar('Playlist salva.', 'ok');
  });
}

function atualizarSom() {
  const conflito = outraSessao();
  if (conflito) {
    if (dono && pronto && !DEMO) player.pauseVideo();
    dono = false; aberto = false; carregadoId = null;
  }
  const bloqueado = conflito || !aberto;
  $('som-overlay').classList.toggle('oculto', DEMO || !bloqueado);
  $('som-mensagem').textContent = conflito ? 'O som está tocando em outro computador' : 'O balcão está pronto.';
  $('som-overlay-btn').textContent = conflito ? 'Tocar aqui' : '◖)) Abrir o som';
  $('abrir-som').textContent = conflito ? 'Tocar aqui' : aberto ? '◖)) Som aberto' : '◖)) Abrir o som';
  $('abrir-som').disabled = aberto && dono;
  for (const id of ['reiniciar', 'pausar', 'volume', 'silencio']) $(id).disabled = !DEMO && (!dono || !pronto);
  $('reiniciar').disabled ||= !estado?.item; $('pausar').disabled ||= !estado?.item;
  $('pular').disabled = !estado?.item;
  const sinal = DEMO || Date.now() - Math.max(ms(estado?.ultimoSinalEm), ultimoBatimento) < 15000;
  $('player-status').className = `stat ${sinal ? 'ok' : 'off'}`;
  $('player-status').textContent = sinal ? '● Player online' : '◌ Player sem sinal';
}
function carregarAtual() {
  if (!dono || !aberto || !pronto || DEMO || outraSessao()) return;
  const item = estado?.item;
  if (!item || !estado.itemAtualId) { player.stopVideo(); carregadoId = null; return; }
  if (carregadoId === estado.itemAtualId) return;
  carregadoId = estado.itemAtualId; playerPausado = false;
  player.loadVideoById({ videoId: item.videoId, startSeconds: Number(estado.segundoAtual) || 0 });
  aplicarVolume(volume);
}
async function enviarEvento(tipo, extra = {}) {
  if (!dono || !aberto || outraSessao() || !navigator.onLine || encerrando) return;
  await fonte.call('playerEvento', { tipo, itemId: estado?.itemAtualId || null, ...extra });
}
function videoConfere() {
  return pronto && dono && aberto && carregadoId === estado?.itemAtualId && player.getVideoData?.().video_id === estado?.item?.videoId;
}
async function conferirDuracao() {
  if (!videoConfere()) return;
  if (player.getDuration() > config.duracaoMaxSeg && !erroEnviado.has(carregadoId)) {
    const id = carregadoId; erroEnviado.add(id);
    try { player.pauseVideo(); await enviarEvento('erro', { itemId: id, motivo: 'duracao' }); }
    catch (e) { erroEnviado.delete(id); erro(e); }
  }
}
function iniciarYouTube() {
  const construir = () => {
    if (!operador || player) return;
    player = new window.YT.Player('youtube-player', {
      width: '100%', height: '100%',
      playerVars: { autoplay: 1, controls: 0, rel: 0, modestbranding: 1, playsinline: 1, origin: location.origin },
      events: {
        onReady: () => { pronto = true; aplicarVolume(volume); carregarAtual(); atualizarSom(); },
        onStateChange: async (event) => {
          if (!videoConfere()) return;
          const id = carregadoId;
          playerPausado = event.data === 2 || event.data === 5;
          $('pausar').textContent = playerPausado ? '▶' : 'Ⅱ';
          if (event.data === 1) {
            await conferirDuracao();
            if (erroEnviado.has(id)) return;
            if (!inicioEnviado.has(id)) {
              inicioEnviado.add(id);
              try { await enviarEvento('inicio', { itemId: id, segundo: player.getCurrentTime() || 0 }); }
              catch (e) { inicioEnviado.delete(id); erro(e); }
            }
          }
          if (event.data === 0 && !eventoFim.has(id)) {
            eventoFim.add(id);
            try { await enviarEvento('fim', { itemId: id }); } catch (e) { eventoFim.delete(id); erro(e); }
          }
        },
        onError: async (event) => {
          if (!dono || carregadoId !== estado?.itemAtualId || ![2, 5, 100, 101, 150].includes(event.data) || erroEnviado.has(carregadoId)) return;
          const id = carregadoId; erroEnviado.add(id);
          try { await enviarEvento('erro', { itemId: id, motivo: `youtube_${event.data}` }); avisar('Vídeo indisponível. O servidor avança a fila e reembolsa os pedidos pagos.', 'aviso'); }
          catch (e) { erroEnviado.delete(id); erro(e); }
        },
        onAutoplayBlocked: () => { aberto = false; dono = false; atualizarSom(); avisar('Clique em Abrir o som para liberar o áudio.', 'aviso'); },
      },
    });
  };
  if (window.YT?.Player) construir();
  else {
    window.onYouTubeIframeAPIReady = construir;
    if (!document.querySelector('script[data-youtube-api]')) {
      const script = document.createElement('script'); script.src = 'https://www.youtube.com/iframe_api'; script.dataset.youtubeApi = 'true';
      script.onerror = () => avisar('Não foi possível carregar o YouTube. Verifique a internet e recarregue o painel.', 'erro'); document.head.append(script);
    }
  }
}
async function abrirSom(forcar = false) {
  if (reivindicando || !operador) return;
  liberarBip(); // o clique que abre o som também libera o aviso sonoro de Pix novo
  if (DEMO) { aberto = true; dono = true; atualizarSom(); avisar('Demo: controles simulados, sem reprodução de áudio. O aviso sonoro de Pix novo está ligado.'); return; }
  if (!navigator.onLine) return avisar('Sem internet. Reconecte para abrir o som.', 'aviso');
  if (!pronto) return avisar('O player do YouTube está carregando. Tente novamente em instantes.', 'aviso');
  reivindicando = true;
  // playVideo acontece dentro do gesto, antes de aguardar a transação de posse.
  // Só liberamos áudio depois que a transação confirma a sessão.
  player.mute(); player.playVideo();
  try {
    const assumiu = await fonte.assumir(forcar);
    if (!assumiu) { player.pauseVideo(); atualizarSom(); return; }
    dono = true; aberto = true; carregadoId = null; possePerdida = false;
    estado = { ...estado, playerSessao, ultimoSinalEm: Date.now() };
    carregarAtual(); if (!mudo) player.unMute();
    if (!estado?.itemAtualId) await enviarEvento('proxima');
    await batimento(); atualizarSom();
  } finally { reivindicando = false; }
}
function pedirAbrirSom() {
  if (outraSessao()) confirmar('Transferir o som para este computador', 'O som está tocando em outro computador. Tocar aqui interrompe o áudio de lá. Assumir o player?', () => abrirSom(true));
  else executar(null, () => abrirSom());
}
function aplicarVolume(v) {
  volume = Math.min(config.volumeMax, Math.max(0, Number(v) || 0));
  $('volume').value = volume; $('volume-valor').textContent = `${mudo ? 0 : volume}%`;
  if (dono && pronto && !DEMO) { player.setVolume(volume); if (mudo) player.mute(); else player.unMute(); }
}
async function batimento() {
  if (!dono || !aberto || outraSessao() || !pronto || DEMO || !navigator.onLine || encerrando) return;
  const r = await fonte.batimento({ segundoAtual: estado?.item ? player.getCurrentTime() || 0 : 0, pausado: estado?.item ? player.getPlayerState() !== 1 && player.getPlayerState() !== 3 : true, volume: mudo ? 0 : volume });
  if (r?.dono === false) { perdeuPosse(); return; } // outro computador assumiu o som
  ultimoBatimento = Date.now();
}
function pausar() {
  if (!DEMO && (!dono || !pronto)) return;
  if (!estado?.item) return;
  if (DEMO) estado.pausado = !estado.pausado;
  else if (player.getPlayerState() === 1 || player.getPlayerState() === 3) player.pauseVideo(); else player.playVideo();
  playerPausado = DEMO ? estado.pausado : player.getPlayerState() === 1;
  $('pausar').textContent = playerPausado ? '▶' : 'Ⅱ';
  executar(null, batimento);
}

function navegar(tab) {
  atualTab = tab;
  document.querySelectorAll('.tab').forEach((s) => s.classList.toggle('oculto', s.id !== `tab-${tab}`));
  document.querySelectorAll('[data-tab]').forEach((b) => { b.classList.toggle('on', b.dataset.tab === tab); if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  if (tab === 'config') renderConfig();
  if (tab === 'pagamentos') renderPagamentos();
}
function iniciarPainel(user, nome) {
  operador = user; encerrando = false; pendentesVistos = null;
  $('login').classList.add('oculto'); $('app').classList.remove('oculto'); $('operador').textContent = nome || user.email || 'Operador'; $('operador-iniciais').textContent = iniciais(nome || user.email);
  cancelar.forEach((c) => c());
  // O servidor já filtra "hoje", "ativos" e "pendentes"; a tela só desenha.
  cancelar = [
    fonte.ouvirConfig((v) => { config = v; $('volume').max = config.volumeMax; $('volume-limite').textContent = `Teto de volume: ${config.volumeMax}%`; aplicarVolume(volume); renderPlaylists(); renderFila(); renderQr(); if (atualTab === 'config') renderConfig(); conferirDuracao().catch(erro); }),
    fonte.ouvirEstado((v) => { estado = v; atualizarSom(); renderEstado(); renderFila(); carregarAtual(); }),
    fonte.ouvirFila((v) => { fila = v; renderFila(); }),
    fonte.ouvirUsuarios((v) => { usuarios = v; renderUsuarios(); renderPagamentos(); if (selecionado) renderUsuarioDetalhe(); }),
    fonte.ouvirPagamentos((v) => { pagamentos = v; renderPagamentos(); }),
    fonte.ouvirPlaylists((v) => { playlists = v; renderPlaylists(); if (atualTab === 'config') renderConfig(); }),
    fonte.ouvirAdmins((v) => { admins = v; renderEquipe(); renderPagamentos(); }),
    fonte.ouvirPendentes((v) => { pendentes = v; avisarPendentesNovos(); renderIndicadores(); renderPagamentos(); }),
    fonte.ouvirPedidosHoje((v) => { pedidosHoje = v; renderIndicadores(); }),
    fonte.ouvirVendasHoje((v) => { vendasHoje = v; renderIndicadores(); }),
    fonte.ouvirTransacoesHoje((v) => { transacoesHoje = v; renderIndicadores(); }),
    fonte.ouvirAtivos((v) => { clientesAtivos = v; renderIndicadores(); }),
  ];
  if (DEMO) { $('demo-tag').classList.remove('oculto'); $('demo-player').classList.remove('oculto'); }
  else { iniciarYouTube(); pararConexao?.(); pararConexao = ouvirConexao((ok) => { servidorOnline = ok; atualizarConexao(); }); }
  navegar('fila');
}
async function limparPainel() {
  encerrando = true;
  if (pronto && !DEMO) player.pauseVideo();
  if (dono && !DEMO && !outraSessao()) {
    try { await fonte.batimento({ segundoAtual: player?.getCurrentTime?.() || 0, pausado: true, volume: mudo ? 0 : volume }); } catch { /* Logout continua mesmo sem conexão. */ }
  }
  dono = false; aberto = false; operador = null; carregadoId = null; selecionado = null; detalheUid = null; possePerdida = false; pendentesVistos = null;
  pararConexao?.(); pararConexao = null;
  cancelar.forEach((c) => c()); cancelar = []; cancelarDetalhe.forEach((c) => c()); cancelarDetalhe = [];
  if (player) { player.destroy(); player = null; pronto = false; const box = document.createElement('div'); box.id = 'youtube-player'; document.querySelector('.player').prepend(box); }
  $('app').classList.add('oculto'); $('login').classList.remove('oculto'); $('dados-erro').classList.add('oculto');
  if ($('modal').open) fecharModal();
}

// Eventos de UI são registrados uma única vez; listeners de dados são cancelados no logout.
$('modal-fechar').onclick = fecharModal;
$('modal').addEventListener('click', (e) => { if (e.target === $('modal')) { const r = $('modal').getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) fecharModal(); } });
document.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => navegar(b.dataset.tab));
$('abrir-som').onclick = pedirAbrirSom; $('som-overlay-btn').onclick = pedirAbrirSom;
$('pausar').onclick = pausar;
$('reiniciar').onclick = () => { if (DEMO) { estado.segundoAtual = 0; atualizarTempo(); } else if (dono && pronto) { player.seekTo(0, true); executar(null, batimento); } };
$('volume').oninput = (e) => aplicarVolume(e.target.value);
$('volume').onchange = () => executar(null, batimento);
$('silencio').onclick = () => { mudo = !mudo; $('silencio').setAttribute('aria-pressed', String(mudo)); $('silencio').textContent = mudo ? 'Ativar som' : 'Silêncio'; aplicarVolume(volume); executar(null, batimento); };
$('pular').onclick = () => { if (estado?.item) confirmar('Pular música', `Pular “${estado.item.titulo}”? ${custo(estado.item) ? `O pedido pago recebe reembolso de ${custo(estado.item)} créditos.` : 'Esta música é sem custo; não há créditos a devolver.'}`, () => fonte.call('admAcao', { acao: 'pular' })); };
$('inserir').onclick = abrirInserir;
$('fila-body').onclick = (e) => {
  const b = e.target.closest('button'); if (!b || b.disabled) return;
  if (b.dataset.mover) executar(b, () => fonte.call('admAcao', { acao: 'mover', itemId: b.dataset.mover, direcao: b.dataset.direcao }));
  if (b.dataset.vetar) { const item = fila.find((i) => i.id === b.dataset.vetar); if (item) confirmar('Vetar música', `Vetar “${item.titulo}”, de ${apelido(item.apelido)}? ${custo(item) ? `Devolve ${custo(item)} créditos automaticamente.` : 'Pedido grátis: não há créditos a devolver.'}`, () => fonte.call('admAcao', { acao: 'vetar', itemId: item.id })); }
};
$('playlist-ativa').onchange = (e) => executar(e.currentTarget, async () => { try { await fonte.call('admAcao', { acao: 'playlistAtiva', id: e.target.value }); avisar('Playlist ativa atualizada.', 'ok'); } catch (err) { $('playlist-ativa').value = config.playlistAtiva; throw err; } });
$('usuario-busca').oninput = renderUsuarios;
$('usuarios-lista').onclick = (e) => { const b = e.target.closest('[data-usuario]'); if (b) { selecionado = b.dataset.usuario; renderUsuarios(); renderUsuarioDetalhe(); } };
$('nova-playlist').onclick = () => editarPlaylist();
$('recalcular').onclick = () => executar($('recalcular'), async () => { await fonte.call('admAcao', { acao: 'recalcularPlaylists' }); avisar('Playlists automáticas recalculadas.', 'ok'); });
$('playlists-lista').onclick = (e) => {
  const b = e.target.closest('button'); if (!b || b.disabled) return;
  if (b.dataset.ativar) executar(b, () => fonte.call('admAcao', { acao: 'playlistAtiva', id: b.dataset.ativar }));
  if (b.dataset.editarPlaylist) editarPlaylist(b.dataset.editarPlaylist);
  if (b.dataset.excluirPlaylist) { const p = playlists.find((p) => p.id === b.dataset.excluirPlaylist); confirmar('Excluir playlist', `Excluir “${p.nome}”? A playlist manual será removida.`, () => fonte.call('admAcao', { acao: 'excluirPlaylist', id: p.id })); }
};
$('equipe-form').onsubmit = (e) => {
  e.preventDefault(); const form = e.currentTarget, email = form.elements.email.value.trim(), nome = form.elements.nome.value.trim(), senha = form.elements.senha.value;
  if (!nome) return avisar('Informe o nome da pessoa.', 'aviso');
  if (senha && senha.length < 6) return avisar('A senha precisa ter pelo menos 6 caracteres.', 'aviso');
  executar(form.querySelector('button'), async () => {
    const r = await fonte.call('admAdicionar', { nome, email, ...(senha ? { senha } : {}) });
    avisar(r?.criado === false ? `${nome} agora é ADM e entra com o e-mail e a senha que já tinha no app.` : `${nome} foi adicionado. Entra com ${email} e a senha que você definiu.`, 'ok', 9000);
    form.reset();
  });
};
$('equipe-lista').onclick = (e) => {
  const s = e.target.closest('[data-senha-adm]');
  if (s) { const a = admins.find((a) => a.id === s.dataset.senhaAdm); if (a) abrirSenhaEquipe(a); return; }
  const b = e.target.closest('[data-remover-adm]'); if (!b || b.disabled || b.dataset.removerAdm === operador?.uid) return;
  const a = admins.find((a) => a.id === b.dataset.removerAdm);
  confirmar('Remover da equipe', `Remover o acesso ADM de ${a.nome || a.email}?`, () => fonte.call('admRemover', { uid: a.id }));
};
$('usuario-detalhe').onclick = (e) => {
  const u = usuarios.find((x) => x.id === selecionado); if (!u) return;
  if (e.target.closest('#bloquear')) confirmar(u.bloqueado ? 'Desbloquear usuário' : 'Bloquear usuário', `${u.bloqueado ? 'Liberar' : 'Bloquear'} os pedidos de ${apelido(u.apelido)}?`, () => fonte.call('admAcao', { acao: 'bloquear', uid: u.id, bloqueado: !u.bloqueado }), u.bloqueado ? 'Desbloquear' : 'Bloquear', !u.bloqueado);
  if (e.target.closest('#validar-zap')) {
    const bonus = Number(u.bonusPendente) || 0;
    confirmar('Validar WhatsApp', `Confirmar que o WhatsApp ${zap(u.whatsapp)} é de ${apelido(u.apelido)}?${bonus ? ` O bônus de ${bonus} créditos entra na hora.` : ''}`, async () => { await fonte.call('admAcao', { acao: 'validarWhatsapp', uid: u.id }); avisar('WhatsApp validado.', 'ok'); }, 'Validar', false);
  }
};
// Pagamentos pendentes: confirmar (credita) ou cancelar. Confirmar é o gesto do caixa; só o cancelamento pede confirmação.
$('tab-pagamentos').onclick = (e) => {
  const c = e.target.closest('[data-confirmar-pagto]'), x = e.target.closest('[data-cancelar-pagto]');
  if (c) {
    const p = [...pendentes, ...pagamentos].find((p) => p.id === c.dataset.confirmarPagto); if (!p || c.disabled) return;
    if (p.status === 'expirado') return confirmar('Confirmar pagamento vencido', `Este Pix de ${apelido(p.apelido)} (${reais(p.valor)}) já venceu. Só confirme se o dinheiro caiu na conta. Entram ${Number(p.creditos) || 0} créditos.`, async () => { await fonte.call('admAcao', { acao: 'confirmarPagamento', pagamentoId: p.id }); avisar('Pagamento confirmado.', 'ok'); }, 'Confirmar recebido', false);
    executar(c, async () => { await fonte.call('admAcao', { acao: 'confirmarPagamento', pagamentoId: p.id }); avisar(`Pix de ${apelido(p.apelido)} confirmado: +${Number(p.creditos) || 0} créditos.`, 'ok'); });
  }
  if (x) {
    const p = pendentes.find((p) => p.id === x.dataset.cancelarPagto); if (!p || x.disabled) return;
    confirmar('Cancelar pagamento', `Cancelar o Pix de ${apelido(p.apelido)} (${reais(p.valor)})? Nenhum crédito será dado.`, async () => { await fonte.call('admAcao', { acao: 'cancelarPagamento', pagamentoId: p.id }); avisar('Pagamento cancelado.', 'ok'); }, 'Cancelar pagamento', true, 'Voltar');
  }
};
$('qr-imprimir').onclick = imprimirQr;
$('config-form').addEventListener('input', (e) => { if (e.target.name === 'urlApp') renderQr(); });
$('config-form').onsubmit = (e) => {
  e.preventDefault(); const form = e.currentTarget, campos = {};
  for (const [chave, , tipo] of CAMPOS_CONFIG) {
    const input = form.elements[chave];
    if (tipo === 'boolean') campos[chave] = input.checked;
    else if (tipo === 'number') campos[chave] = Number(input.value);
    else if (tipo === 'arrayNumber') campos[chave] = input.value.split(',').map((v) => Number(v.trim()));
    else if (tipo === 'arrayText') campos[chave] = input.value.split('\n').map((s) => s.trim()).filter(Boolean);
    else campos[chave] = input.value.trim();
    if (tipo === 'number' && !Number.isSafeInteger(campos[chave])) return avisar('Use números inteiros nas configurações.', 'aviso');
  }
  if (campos.pacotesPix.some((v) => !Number.isSafeInteger(v) || v <= 0)) return avisar('Os pacotes Pix devem ser números inteiros maiores que zero.', 'aviso');
  if (campos.urlApp && !/^https?:\/\/\S+$/i.test(campos.urlApp)) return avisar('O endereço do app deve começar com http:// ou https://. Exemplo: http://192.168.0.22:8097', 'aviso');
  if (campos.pixHabilitado && !campos.pixChave) return avisar('Para habilitar o Pix, informe a chave Pix da loja.', 'aviso');
  executar(form.querySelector('button'), async () => { await fonte.call('admAcao', { acao: 'config', campos }); avisar('Configurações salvas.', 'ok'); });
};
$('sair').onclick = () => confirmar('Sair do balcão', 'Sair do painel e interromper o som neste computador?', async () => { await limparPainel(); try { await fonte.sair(); } finally { location.reload(); } });
document.addEventListener('keydown', (e) => {
  if (!operador || $('modal').open || e.target.closest('input,textarea,select,button,[contenteditable="true"]') || e.ctrlKey || e.altKey || e.metaKey) return;
  if (!DEMO && (!dono || !pronto)) return;
  if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) pausar(); }
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); aplicarVolume(volume + (e.key === 'ArrowUp' ? 5 : -5)); executar(null, batimento); }
});
// Mostra o pior caso: servidor da loja fora do ar, ou sem internet (o YouTube precisa dela).
function atualizarConexao() {
  const net = navigator.onLine, ok = net && servidorOnline;
  $('internet-status').textContent = !servidorOnline ? '◌ Sem servidor' : net ? '◉ Conectado' : '◌ Sem internet';
  $('internet-status').className = `stat ${ok ? 'ok' : 'off'}`;
}
window.addEventListener('online', () => { atualizarConexao(); if (dono && pronto) { carregarAtual(); executar(null, batimento); } });
window.addEventListener('offline', atualizarConexao);
function atualizarRelogio() {
  const n = new Date(), opts = { timeZone: 'America/Fortaleza' };
  $('clock').innerHTML = `<b>${n.toLocaleTimeString('pt-BR', { ...opts, hour: '2-digit', minute: '2-digit' })}</b><small>${n.toLocaleDateString('pt-BR', { ...opts, weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' })}</small>`;
}
setInterval(() => { atualizarRelogio(); if (operador) { atualizarTempo(); atualizarSom(); if (pronto && dono) conferirDuracao().catch(erro); } }, 1000);
let batendo = false;
setInterval(async () => {
  if (!operador || batendo) return;
  batendo = true;
  try { await batimento(); } catch (e) { erro(e); } finally { batendo = false; }
}, 5000);
setInterval(() => { if (operador) { renderFila(); if (atualTab === 'pagamentos') renderPagamentos(); if (dono && aberto && !estado?.itemAtualId) executar(null, () => enviarEvento('proxima')); } }, 20000);
// "Hoje" e "ativos" o servidor recalcula sozinho; aqui só redesenhamos os indicadores que dependem do relógio.
setInterval(() => { if (operador) renderIndicadores(); }, 60000);

// Login: "primeiro acesso" (ninguém é ADM ainda) cria o dono; depois disso é e-mail e senha.
let primeiroAcesso = false;
function modoPrimeiroAcesso() {
  primeiroAcesso = true;
  $('login-eyebrow').textContent = 'PRIMEIRO ACESSO';
  $('login-titulo').innerHTML = 'Primeiro acesso: <span class="amarelo">crie o login do dono</span>';
  $('login-texto').textContent = 'Ainda não existe nenhum ADM. Cadastre o dono do balcão: com esse e-mail e essa senha ele entra no painel.';
  $('nome-wrap').classList.remove('oculto'); $('nome').required = true;
  $('senha').autocomplete = 'new-password'; $('entrar').textContent = 'Criar login do dono';
  $('login-ajuda').classList.add('oculto');
}
$('login-form').onsubmit = (e) => {
  e.preventDefault(); $('login-erro').textContent = '';
  executar($('entrar'), async () => {
    const email = $('email').value.trim(), senha = $('senha').value;
    try {
      if (primeiroAcesso) await call('primeiroAdmin', { nome: $('nome').value.trim(), email, senha });
      else await call('entrar', { email, senha });
    } catch (err) { $('login-erro').textContent = err.message || 'Não foi possível entrar. Tente de novo.'; return; }
    $('senha').value = ''; location.reload();
  });
};
async function iniciar() {
  atualizarRelogio(); atualizarConexao();
  if (DEMO) { fonte = criarFonteDemo(); iniciarPainel({ uid: 'demo-admin', email: 'calebe@exemplo.invalid' }, 'Calebe'); return; }
  fonte = criarFonteReal();
  let quem;
  try { quem = await eu(); }
  catch (e) { $('login-erro').textContent = e.message || 'Não foi possível falar com o servidor. Confira se ele está ligado e o Wi-Fi da loja.'; return; }
  if (!quem.uid) { if (!quem.haAdmins) modoPrimeiroAcesso(); return; }
  try {
    const r = await fonte.call('admEntrar');
    if (!r.admin) {
      $('login-erro').textContent = 'Essa conta não é de ADM. Entre com o login da equipe do balcão.';
      await fonte.sair(); return;
    }
    iniciarPainel({ uid: quem.uid, email: quem.email }, r.nome || quem.adminNome);
  } catch (e) {
    $('login-erro').textContent = e.message || 'Não foi possível verificar o acesso ADM.';
    try { await fonte.sair(); } catch { /* o login continua disponível */ }
  }
}
iniciar();
