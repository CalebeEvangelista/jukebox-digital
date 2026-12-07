// A fonte real só é importada fora da demo: ?demo=1 não inicializa nem consulta Firebase.
const DEMO = new URLSearchParams(location.search).get('demo') === '1';
const SDK = 'https://www.gstatic.com/firebasejs/10.14.1';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ms = (v) => v?.toMillis?.() ?? (v instanceof Date ? v.getTime() : Number(v) || 0);
const mmss = (s) => { s = Math.max(0, Math.round(Number(s) || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const reais = (n) => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dataHora = (v) => ms(v) ? new Date(ms(v)).toLocaleString('pt-BR', { timeZone: 'America/Fortaleza', dateStyle: 'short', timeStyle: 'short' }) : '—';
const apelido = (v) => `@${String(v || 'Balcão').replace(/^@/, '')}`;
const iniciais = (v) => String(v || 'ADM').trim().split(/\s+/).slice(0, 2).map((s) => s[0]).join('').toUpperCase();
const inicioHoje = () => new Date(`${new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Fortaleza', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())}T00:00:00-03:00`).getTime();
const ordenar = (itens) => [...itens].sort((a, b) => b.prioridade - a.prioridade || a.ordem - b.ordem);
const TIPOS = {
  gratis: ['Grátis', 'gratis', 0], topo: ['Topo 1cr', 'topo', 1], agora: ['🛡️ 3cr', 'agora', 3],
  derrubar: ['⚔️ 5cr', 'derrubar', 5], casa: ['Da casa', 'casa', 0], adm: ['Balcão', 'casa', 0],
};
const selo = (tipo) => { const t = TIPOS[tipo] || TIPOS.adm; return `<span class="selo selo-${t[1]}">${t[0]}</span>`; };
const custo = (item) => Number(item?.custo ?? TIPOS[item?.tipo]?.[2] ?? 0);
// Mesmos padrões do contrato, necessários para a demo sem importar a base inicializadora.
const PADRAO_DEMO = { minutosEntreGratis: 5, maxGratisNaFilaPorPessoa: 0, maxPagasSeguidas: 3, duracaoMaxSeg: 480, janelaRepeticaoMin: 60, filaMax: 30, bonusCadastro: 10, palavrasBloqueadas: [], pacotesPix: [5, 10, 20, 50], pixHabilitado: false, playlistAtiva: 'auto_semana', urlApp: '', nomeCasa: 'Esquenta do Povo', volumeMax: 100 };
let config = { ...PADRAO_DEMO }, estado = null, fila = [], usuarios = [], pagamentos = [], playlists = [], admins = [];
let pedidosHoje = [], vendasHoje = [], transacoesHoje = [], pendentes = [], clientesAtivos = [];
let fonte, operador = null, selecionado = null, atualTab = 'fila', cancelarDetalhe = [], cancelar = [];
let aberto = false, dono = false, player = null, pronto = false, carregadoId = null, volume = 62, mudo = false;
let inicioEnviado = new Set(), erroEnviado = new Set(), eventoFim = new Set(), ultimoBatimento = 0;
let reivindicando = false, encerrando = false, playerPausado = false, detalheVersao = 0;
const playerSessao = crypto.randomUUID();

function avisar(msg, tipo = 'info') {
  const div = document.createElement('div'); div.className = `toast toast-${tipo}`; div.textContent = msg;
  $('avisos').append(div); setTimeout(() => div.remove(), 6000);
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
function confirmar(titulo, mensagem, acao) {
  abrirModal(titulo, `<p class="confirm-copy">${esc(mensagem)}</p><div class="actions confirm-actions"><button class="btn" id="confirmar-nao">Cancelar</button><button class="btn btn-perigo" id="confirmar-sim">Confirmar</button></div>`);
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

async function criarFonteReal() {
  const [base, fs, authSDK] = await Promise.all([import('/js/base.js'), import(`${SDK}/firebase-firestore.js`), import(`${SDK}/firebase-auth.js`)]);
  config = { ...base.CONFIG_PADRAO };
  const { db, auth, call } = base;
  const documento = (colecao, id, cb) => fs.onSnapshot(fs.doc(db, colecao, id), (s) => cb(s.exists() ? { ...s.data(), id: s.id } : null), falhaDados);
  const lista = (nome, filtros, cb) => fs.onSnapshot(fs.query(fs.collection(db, nome), ...filtros), (s) => cb(s.docs.map((d) => ({ ...d.data(), id: d.id }))), falhaDados);
  return {
    call,
    auth: (cb) => authSDK.onAuthStateChanged(auth, cb),
    entrar: (email, senha) => authSDK.signInWithEmailAndPassword(auth, email, senha),
    sair: () => authSDK.signOut(auth),
    reset: (email) => authSDK.sendPasswordResetEmail(auth, email),
    ouvirEstado: (cb) => documento('player', 'estado', cb),
    ouvirConfig: (cb) => documento('config', 'geral', (v) => cb({ ...base.CONFIG_PADRAO, ...v })),
    ouvirFila: (cb) => lista('fila', [fs.where('status', '==', 'na_fila'), fs.orderBy('prioridade', 'desc'), fs.orderBy('ordem', 'asc')], cb),
    ouvirUsuarios: (cb) => lista('usuarios', [fs.orderBy('ultimoAcessoEm', 'desc'), fs.limit(200)], cb),
    ouvirPagamentos: (cb) => lista('pagamentos', [fs.orderBy('criadoEm', 'desc'), fs.limit(50)], cb),
    ouvirPlaylists: (cb) => lista('playlistsCasa', [], cb),
    ouvirAdmins: (cb) => lista('admins', [], cb),
    ouvirPedidosHoje: (cb) => lista('fila', [fs.where('criadoEm', '>=', fs.Timestamp.fromMillis(inicioHoje()))], cb),
    ouvirVendasHoje: (cb) => lista('pagamentos', [fs.where('pagoEm', '>=', fs.Timestamp.fromMillis(inicioHoje()))], cb),
    ouvirTransacoesHoje: (cb) => lista('transacoes', [fs.where('criadoEm', '>=', fs.Timestamp.fromMillis(inicioHoje()))], cb),
    ouvirPendentes: (cb) => lista('pagamentos', [fs.where('status', '==', 'pendente')], cb),
    ouvirAtivos: (cb) => lista('usuarios', [fs.where('ultimoAcessoEm', '>=', fs.Timestamp.fromMillis(Date.now() - 15 * 60000))], cb),
    ouvirDetalhe: (uid, transacoesCb, pedidosCb) => [
      lista('transacoes', [fs.where('uid', '==', uid), fs.orderBy('criadoEm', 'desc'), fs.limit(15)], transacoesCb),
      lista('fila', [fs.where('uid', '==', uid), fs.orderBy('criadoEm', 'desc'), fs.limit(15)], pedidosCb),
    ],
    // A tomada é atômica; apenas o dono local escreve batimentos. Outra aba para ao receber a sessão nova.
    assumir: (forcar) => fs.runTransaction(db, async (tx) => {
      const ref = fs.doc(db, 'player', 'estado'), s = await tx.get(ref), v = s.data();
      if (!s.exists()) throw new Error('O player ainda não foi preparado no servidor. Insira uma música e tente novamente.');
      if (!forcar && v.playerSessao && v.playerSessao !== playerSessao && Date.now() - ms(v.ultimoSinalEm) < 15000) return false;
      tx.update(ref, { playerSessao, ultimoSinalEm: fs.serverTimestamp(), atualizadoEm: fs.serverTimestamp() });
      return true;
    }),
    batimento: (campos) => fs.updateDoc(fs.doc(db, 'player', 'estado'), { ...campos, playerSessao, ultimoSinalEm: fs.serverTimestamp(), atualizadoEm: fs.serverTimestamp() }),
  };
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
    Config: { ...PADRAO_DEMO, volumeMax: 80 }, Fila: musicas,
    Usuarios: ['Carla', 'Rafa', 'Bia', 'Dudu', 'Calebe', 'Mari', 'Thiago'].map((nome, i) => ({ id: nome.toLowerCase(), nome, apelido: nome, email: `${nome.toLowerCase()}@exemplo.invalid`, whatsapp: '', creditos: i === 0 ? 8 : 10 - i, bloqueado: false, ultimoAcessoEm: agora - i * 60000, ultimoGratisEm: agora - 108000, criadoEm: agora - 86400000 })),
    Pagamentos: [{ id: 'pix-demo-1', uid: 'carla', valor: 10, creditos: 10, status: 'pendente', criadoEm: agora - 240000, expiraEm: agora + 660000 }, { id: 'pix-demo-2', uid: 'rafa', valor: 20, creditos: 20, status: 'pago', criadoEm: agora - 3600000, pagoEm: agora - 3500000 }],
    Playlists: [{ id: 'auto_semana', tipo: 'auto_semana', nome: 'Mais tocadas da semana', itens: [atual, ...musicas] }, { id: 'auto_mes', tipo: 'auto_mes', nome: 'Mais tocadas do mês', itens: musicas }, { id: 'demo-manual', tipo: 'manual', nome: 'Sexta à noite', itens: musicas.slice(0, 3) }],
    Admins: [{ id: 'demo-admin', nome: 'Calebe', email: 'calebe@exemplo.invalid' }],
    PedidosHoje: [{ ...atual, id: 'demo-atual', criadoEm: agora, status: 'tocando' }, ...musicas],
    VendasHoje: [], TransacoesHoje: [{ id: 'tx-demo', uid: 'rafa', delta: -3, motivo: 'agora', saldoDepois: 7, criadoEm: agora }], Pendentes: [], Ativos: [],
  };
  demo.VendasHoje = demo.Pagamentos.filter((p) => p.status === 'pago'); demo.Pendentes = demo.Pagamentos.filter((p) => p.status === 'pendente'); demo.Ativos = demo.Usuarios;
  const emitir = (nome) => listeners.get(nome)?.forEach((cb) => cb(structuredClone(demo[nome])));
  const ouvir = (nome, cb) => { if (!listeners.has(nome)) listeners.set(nome, new Set()); listeners.get(nome).add(cb); cb(structuredClone(demo[nome])); return () => listeners.get(nome).delete(cb); };
  const source = { entrar: async () => {}, sair: async () => {}, reset: async () => avisar('Demo: nenhum e-mail foi enviado.'), assumir: async () => true, batimento: async () => {}, ouvirDetalhe: (uid, txCb, pedidoCb) => [ouvir('TransacoesHoje', (v) => txCb(v.filter((t) => t.uid === uid))), ouvir('PedidosHoje', (v) => pedidoCb(v.filter((p) => p.uid === uid)))] };
  for (const nome of Object.keys(demo)) source[`ouvir${nome}`] = (cb) => ouvir(nome, cb);
  source.call = async (nome, dados = {}) => {
    if (nome === 'admEntrar') return { admin: true, nome: 'Calebe' };
    if (nome === 'buscar' || nome === 'lerLink') {
      const resultados = [atual, ...musicas].filter((m) => nome === 'lerLink' || `${m.titulo} ${m.canal}`.toLowerCase().includes(dados.termo.toLowerCase())).map((m) => ({ ...m, permitido: true }));
      return nome === 'lerLink' ? { video: resultados[0] } : { resultados };
    }
    if (nome === 'admAdicionar') { const uid = `demo-admin-${Date.now()}`; demo.Admins.push({ id: uid, ...dados }); emitir('Admins'); return { uid, criado: true }; }
    if (nome === 'admRemover') { demo.Admins = demo.Admins.filter((a) => a.id !== dados.uid); emitir('Admins'); return {}; }
    if (nome === 'playerEvento') return {};
    if (nome !== 'admAcao') return {};
    const item = demo.Fila.find((i) => i.id === dados.itemId);
    switch (dados.acao) {
      case 'mover': { const i = demo.Fila.indexOf(item), j = i + (dados.direcao === 'cima' ? -1 : 1); if (item && demo.Fila[j]) [demo.Fila[i], demo.Fila[j]] = [demo.Fila[j], demo.Fila[i]]; emitir('Fila'); break; }
      case 'vetar': demo.Fila = demo.Fila.filter((i) => i.id !== dados.itemId); emitir('Fila'); break;
      case 'pular': { const proxima = demo.Fila.shift(); demo.Estado = { ...demo.Estado, itemAtualId: proxima?.id || null, item: proxima || null, segundoAtual: 0 }; emitir('Estado'); emitir('Fila'); break; }
      case 'inserir': { const video = [atual, ...musicas].find((v) => v.videoId === dados.videoId); if (!video) throw new Error('Escolha um resultado.'); const novo = { ...video, id: `inserido-${Date.now()}`, tipo: 'adm', custo: 0, apelido: 'Balcão' }; if (dados.posicao === 'agora') { demo.Estado = { ...demo.Estado, item: novo, itemAtualId: novo.id, segundoAtual: 0 }; emitir('Estado'); } else { demo.Fila[dados.posicao === 'topo' ? 'unshift' : 'push'](novo); emitir('Fila'); } break; }
      case 'creditos': { const u = demo.Usuarios.find((u) => u.id === dados.uid); if (u.creditos + dados.delta < 0) throw new Error('O saldo não pode ficar negativo.'); u.creditos += dados.delta; demo.TransacoesHoje.unshift({ uid: u.id, delta: dados.delta, obs: dados.obs, motivo: 'ajuste_adm', saldoDepois: u.creditos, criadoEm: Date.now() }); emitir('Usuarios'); emitir('TransacoesHoje'); break; }
      case 'bloquear': demo.Usuarios.find((u) => u.id === dados.uid).bloqueado = dados.bloqueado; emitir('Usuarios'); break;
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
function outraSessao() { return !!(estado?.playerSessao && estado.playerSessao !== playerSessao && Date.now() - ms(estado.ultimoSinalEm) < 15000); }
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
function renderIndicadores() {
  const pagos = vendasHoje.filter((p) => p.status === 'pago'), pedidos = pedidosHoje.filter((p) => p.tipo !== 'casa');
  $('kpi-vendas').textContent = pagos.reduce((s, p) => s + Number(p.creditos || 0), 0);
  $('kpi-vendas-sub').textContent = `${reais(pagos.reduce((s, p) => s + Number(p.valor || 0), 0))} em recargas`;
  $('kpi-pedidos').textContent = pedidos.length;
  $('kpi-pedidos-sub').textContent = `${pedidos.filter((p) => custo(p) > 0).length} pagos · ${pedidos.filter((p) => p.tipo === 'gratis').length} grátis`;
  $('kpi-clientes').textContent = clientesAtivos.filter((u) => Date.now() - ms(u.ultimoAcessoEm) < 15 * 60000).length;
  const pix = pendentes.filter((p) => p.status === 'pendente');
  $('kpi-pix').textContent = pix.length; $('kpi-pix-sub').textContent = `${reais(pix.reduce((s, p) => s + Number(p.valor || 0), 0))} aguardando`;
  $('pix-badge').textContent = pix.length; $('pix-badge').classList.toggle('oculto', !pix.length);
  renderEstatisticas();
}
function renderPagamentos() {
  $('pagamentos-body').innerHTML = pagamentos.length ? pagamentos.map((p) => `<tr><td>${dataHora(p.criadoEm)}</td><td>${esc(usuarios.find((u) => u.id === p.uid)?.apelido || p.uid)}</td><td>${reais(p.valor)}</td><td>${Number(p.creditos) || 0} cr</td><td><span class="status ${['pago', 'pendente', 'erro', 'expirado'].includes(p.status) ? p.status : ''}">${esc(p.status)}</span></td></tr>`).join('') : '<tr><td colspan="5" class="empty">Nenhum pagamento por aqui.</td></tr>';
}
function renderUsuarios() {
  const termo = $('usuario-busca').value.trim().toLocaleLowerCase('pt-BR');
  const visiveis = usuarios.filter((u) => [u.apelido, u.nome, u.email, u.whatsapp].some((v) => String(v || '').toLocaleLowerCase('pt-BR').includes(termo)));
  $('usuarios-lista').innerHTML = visiveis.length ? visiveis.map((u) => `<button class="list-row ${selecionado === u.id ? 'selected' : ''}" data-usuario="${esc(u.id)}"><span class="avatar">${esc(iniciais(u.nome || u.apelido))}</span><span class="user-info"><strong>${esc(apelido(u.apelido || u.nome))}${u.bloqueado ? ' · Bloqueado' : ''}</strong><small>${esc(u.nome)} · ${esc(u.email)}</small></span><span class="saldo">${Number(u.creditos) || 0} cr</span></button>`).join('') : '<p class="empty">Nenhum usuário encontrado.</p>';
}
function renderUsuarioDetalhe() {
  const u = usuarios.find((u) => u.id === selecionado); if (!u) return;
  $('usuario-detalhe').innerHTML = `<div class="detail-head"><div><h3>${esc(apelido(u.apelido || u.nome))}</h3><p class="mudo">${esc(u.nome)}</p></div><strong class="saldo">${Number(u.creditos) || 0} cr</strong></div><dl><dt>E-mail</dt><dd>${esc(u.email || '—')}</dd><dt>WhatsApp</dt><dd>${esc(u.whatsapp || '—')}</dd><dt>Último acesso</dt><dd>${dataHora(u.ultimoAcessoEm)}</dd><dt>Próximo grátis</dt><dd>${mmss(Math.max(0, config.minutosEntreGratis * 60 - (Date.now() - ms(u.ultimoGratisEm)) / 1000))}</dd></dl><button class="btn ${u.bloqueado ? '' : 'btn-perigo'}" id="bloquear">${u.bloqueado ? 'Desbloquear usuário' : 'Bloquear usuário'}</button><h3>Ajustar créditos</h3><form id="creditos-form" class="credit-form"><label>Créditos (+/−)<input class="campo" name="delta" type="number" step="1" required placeholder="+5 ou −2"></label><label>Motivo<input class="campo" name="obs" required maxlength="300" placeholder="Descreva o ajuste"></label><button class="btn btn-primario">Aplicar ajuste</button></form><h3>Últimas transações</h3><ul id="usuario-transacoes" class="mini-history"><li>Carregando…</li></ul><h3>Últimos pedidos</h3><ul id="usuario-pedidos" class="mini-history"><li>Carregando…</li></ul>`;
  $('bloquear').onclick = () => confirmar(u.bloqueado ? 'Desbloquear usuário' : 'Bloquear usuário', `${u.bloqueado ? 'Liberar' : 'Bloquear'} os pedidos de ${apelido(u.apelido)}?`, () => fonte.call('admAcao', { acao: 'bloquear', uid: u.id, bloqueado: !u.bloqueado }));
  $('creditos-form').onsubmit = (e) => {
    e.preventDefault(); const f = e.currentTarget, delta = Number(f.elements.delta.value), obs = f.elements.obs.value.trim();
    if (!Number.isSafeInteger(delta) || delta === 0 || !obs) return avisar('Informe um número inteiro diferente de zero e o motivo.', 'aviso');
    if ((u.creditos || 0) + delta < 0) return avisar('O saldo não pode ficar negativo.', 'aviso');
    confirmar('Ajustar créditos', `${delta > 0 ? 'Adicionar' : 'Retirar'} ${Math.abs(delta)} créditos de ${apelido(u.apelido)}? Motivo: ${obs}`, () => fonte.call('admAcao', { acao: 'creditos', uid: u.id, delta, obs }));
  };
  cancelarDetalhe.forEach((c) => c());
  const versao = ++detalheVersao;
  cancelarDetalhe = fonte.ouvirDetalhe(u.id, (ts) => {
    if (versao !== detalheVersao) return;
    $('usuario-transacoes').innerHTML = ts.length ? ts.map((t) => `<li><span>${esc(t.motivo)}${t.obs ? ` · ${esc(t.obs)}` : ''}<small>${dataHora(t.criadoEm)} · saldo ${Number(t.saldoDepois) || 0} cr</small></span><b class="${t.delta > 0 ? 'amarelo' : ''}">${t.delta > 0 ? '+' : ''}${Number(t.delta) || 0} cr</b></li>`).join('') : '<li>Sem transações.</li>';
  }, (ps) => {
    if (versao !== detalheVersao) return;
    $('usuario-pedidos').innerHTML = ps.length ? ps.map((p) => `<li><span>${esc(p.titulo)}<small>${dataHora(p.criadoEm)} · ${esc(p.status)}</small></span>${selo(p.tipo)}</li>`).join('') : '<li>Sem pedidos.</li>';
  });
}

function renderPlaylists() {
  $('playlist-ativa').innerHTML = playlists.map((p) => `<option value="${esc(p.id)}">${esc(p.nome)}</option>`).join('') || '<option value="">Nenhuma playlist cadastrada</option>';
  $('playlist-ativa').value = config.playlistAtiva;
  $('playlists-lista').innerHTML = playlists.length ? playlists.map((p) => `<article class="cartao playlist-card ${config.playlistAtiva === p.id ? 'active' : ''}"><span class="eyebrow">${p.tipo === 'manual' ? 'MANUAL' : 'AUTOMÁTICA'}${config.playlistAtiva === p.id ? ' · ATIVA' : ''}</span><h3>${esc(p.nome)}</h3><p class="mudo">${p.itens?.length || 0} músicas · ${p.atualizadaEm ? dataHora(p.atualizadaEm) : 'Playlist da casa'}</p><div class="actions"><button class="btn" data-ativar="${esc(p.id)}" ${config.playlistAtiva === p.id ? 'disabled' : ''}>Ativar</button>${p.tipo === 'manual' ? `<button class="btn" data-editar-playlist="${esc(p.id)}">Editar</button><button class="btn btn-perigo" data-excluir-playlist="${esc(p.id)}">Excluir</button>` : '<small>Gerada pelo histórico</small>'}</div></article>`).join('') : '<p class="empty">Cadastre uma playlist manual ou recalcule as automáticas.</p>';
  renderEstatisticas();
}
function renderEquipe() {
  $('equipe-lista').innerHTML = admins.length ? admins.map((a) => `<div class="list-row"><span class="avatar">${esc(iniciais(a.nome))}</span><div class="user-info"><strong>${esc(a.nome || 'ADM')}${a.id === operador?.uid ? ' · Você' : ''}</strong><small>${esc(a.email)}</small></div><button class="btn btn-perigo" data-remover-adm="${esc(a.id)}" ${a.id === operador?.uid ? 'disabled title="Você não pode remover a si mesmo"' : ''}>Remover</button></div>`).join('') : '<p class="empty">Nenhum administrador encontrado.</p>';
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
  ['pixHabilitado', 'Habilitar Pix', 'boolean', 'Requer a credencial do gateway no servidor'],
  ['playlistAtiva', 'Playlist da casa', 'playlist', 'Usada quando a fila está vazia'],
  ['urlApp', 'URL do aplicativo', 'url', 'Vazio usa o endereço deste site'],
  ['palavrasBloqueadas', 'Palavras bloqueadas', 'arrayText', 'Uma palavra ou expressão por linha'],
];
function renderConfig() {
  // Não recria o formulário enquanto o operador está preenchendo.
  if ($('config-form').contains(document.activeElement)) return;
  $('config-form').innerHTML = CAMPOS_CONFIG.map(([chave, titulo, tipo, dica, min, max]) => {
    const v = config[chave]; let campo;
    if (tipo === 'boolean') campo = `<input name="${chave}" type="checkbox" ${v ? 'checked' : ''}>`;
    else if (tipo === 'arrayText') campo = `<textarea class="campo" name="${chave}">${esc((v || []).join('\n'))}</textarea>`;
    else if (tipo === 'playlist') campo = `<select class="campo" name="${chave}">${playlists.map((p) => `<option value="${esc(p.id)}" ${p.id === v ? 'selected' : ''}>${esc(p.nome)}</option>`).join('') || `<option value="${esc(v)}">${esc(v)}</option>`}</select>`;
    else campo = `<input class="campo" name="${chave}" type="${tipo === 'arrayNumber' ? 'text' : tipo}" value="${esc(tipo === 'arrayNumber' ? (v || []).join(', ') : v)}" ${tipo === 'number' ? `step="1" min="${min}" ${max !== undefined ? `max="${max}"` : ''} required` : ''} ${chave === 'nomeCasa' ? 'required maxlength="100"' : ''}>`;
    return `<label class="${tipo === 'boolean' ? 'check-label' : ''} ${tipo === 'arrayText' ? 'wide' : ''}">${titulo}${campo}<small>${dica}</small></label>`;
  }).join('') + '<div class="wide actions"><button class="btn btn-primario">Salvar configurações</button><span class="mudo">As regras entram em vigor ao salvar.</span></div>';
}
function renderEstatisticas() {
  const top = playlists.find((p) => p.id === 'auto_semana')?.itens?.slice(0, 10) || [];
  $('top-semana').innerHTML = top.length ? top.map((p) => `<li><strong>${esc(p.titulo)}</strong><small>${esc(p.canal)}</small></li>`).join('') : '<li>Sem histórico suficiente na semana.</li>';
  $('pedidos-tipos').innerHTML = Object.entries(TIPOS).filter(([t]) => t !== 'casa').map(([tipo]) => `<div class="stat-row">${selo(tipo)}<strong>${pedidosHoje.filter((p) => p.tipo === tipo).length}</strong></div>`).join('');
  $('creditos-gastos').textContent = `${transacoesHoje.filter((t) => ['topo', 'agora', 'derrubar'].includes(t.motivo) && t.delta < 0).reduce((s, t) => s - t.delta, 0)} cr`;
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
  if (DEMO) { aberto = true; dono = true; atualizarSom(); avisar('Demo: controles simulados, sem reprodução de áudio.'); return; }
  if (!navigator.onLine) return avisar('Sem internet. Reconecte para abrir o som.', 'aviso');
  if (!pronto) return avisar('O player do YouTube está carregando. Tente novamente em instantes.', 'aviso');
  reivindicando = true;
  // playVideo acontece dentro do gesto, antes de aguardar a transação de posse.
  // Só liberamos áudio depois que a transação confirma a sessão.
  player.mute(); player.playVideo();
  try {
    const assumiu = await fonte.assumir(forcar);
    if (!assumiu) { player.pauseVideo(); atualizarSom(); return; }
    dono = true; aberto = true; carregadoId = null;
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
  await fonte.batimento({ segundoAtual: estado?.item ? player.getCurrentTime() || 0 : 0, pausado: estado?.item ? player.getPlayerState() !== 1 && player.getPlayerState() !== 3 : true, volume: mudo ? 0 : volume });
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
}
let pararHoje = [], pararAtivos = null, diaEscutado = 0;
function escutarHoje() {
  pararHoje.forEach((c) => c()); diaEscutado = inicioHoje();
  pararHoje = [fonte.ouvirPedidosHoje((v) => { pedidosHoje = v; renderIndicadores(); }), fonte.ouvirVendasHoje((v) => { vendasHoje = v; renderIndicadores(); }), fonte.ouvirTransacoesHoje((v) => { transacoesHoje = v; renderIndicadores(); })];
}
function escutarAtivos() { pararAtivos?.(); pararAtivos = fonte.ouvirAtivos((v) => { clientesAtivos = v; renderIndicadores(); }); }
function iniciarPainel(user, nome) {
  operador = user; encerrando = false;
  $('login').classList.add('oculto'); $('app').classList.remove('oculto'); $('operador').textContent = nome || user.email || 'Operador'; $('operador-iniciais').textContent = iniciais(nome || user.email);
  cancelar.forEach((c) => c());
  cancelar = [
    fonte.ouvirConfig((v) => { config = v; $('volume').max = config.volumeMax; $('volume-limite').textContent = `Teto de volume: ${config.volumeMax}%`; aplicarVolume(volume); renderPlaylists(); renderFila(); if (atualTab === 'config') renderConfig(); conferirDuracao().catch(erro); }),
    fonte.ouvirEstado((v) => { estado = v; atualizarSom(); renderEstado(); renderFila(); carregarAtual(); }),
    fonte.ouvirFila((v) => { fila = v; renderFila(); }),
    fonte.ouvirUsuarios((v) => { usuarios = v; renderUsuarios(); renderPagamentos(); if (selecionado) renderUsuarioDetalhe(); }),
    fonte.ouvirPagamentos((v) => { pagamentos = v; renderPagamentos(); }),
    fonte.ouvirPlaylists((v) => { playlists = v; renderPlaylists(); if (atualTab === 'config') renderConfig(); }),
    fonte.ouvirAdmins((v) => { admins = v; renderEquipe(); }),
    fonte.ouvirPendentes((v) => { pendentes = v; renderIndicadores(); }),
  ];
  escutarHoje(); escutarAtivos();
  if (DEMO) { $('demo-tag').classList.remove('oculto'); $('demo-player').classList.remove('oculto'); }
  else iniciarYouTube();
  navegar('fila');
}
async function limparPainel() {
  encerrando = true;
  if (pronto && !DEMO) player.pauseVideo();
  if (dono && !DEMO && !outraSessao()) {
    try { await fonte.batimento({ segundoAtual: player?.getCurrentTime?.() || 0, pausado: true, volume: mudo ? 0 : volume }); } catch { /* Logout continua mesmo sem conexão. */ }
  }
  dono = false; aberto = false; operador = null; carregadoId = null; selecionado = null;
  cancelar.forEach((c) => c()); cancelar = []; cancelarDetalhe.forEach((c) => c()); cancelarDetalhe = []; pararHoje.forEach((c) => c()); pararHoje = []; pararAtivos?.(); pararAtivos = null;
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
  e.preventDefault(); const form = e.currentTarget, email = form.elements.email.value.trim(), nome = form.elements.nome.value.trim();
  if (!nome) return avisar('Informe o nome da pessoa.', 'aviso');
  executar(form.querySelector('button'), async () => {
    await fonte.call('admAdicionar', { email, nome });
    try { await fonte.reset(email); avisar(DEMO ? `Demo: ${nome} adicionado; nenhum e-mail enviado.` : `Enviamos um e-mail para ${nome} criar a senha`, 'ok'); form.reset(); }
    catch (e) { throw new Error(`${nome} foi adicionado à equipe, mas o e-mail não foi enviado. Use “Esqueci minha senha” com ${email}. ${e.message || ''}`); }
  });
};
$('equipe-lista').onclick = (e) => {
  const b = e.target.closest('[data-remover-adm]'); if (!b || b.disabled || b.dataset.removerAdm === operador?.uid) return;
  const a = admins.find((a) => a.id === b.dataset.removerAdm);
  confirmar('Remover da equipe', `Remover o acesso ADM de ${a.nome || a.email}?`, () => fonte.call('admRemover', { uid: a.id }));
};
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
  executar(form.querySelector('button'), async () => { await fonte.call('admAcao', { acao: 'config', campos }); avisar('Configurações salvas.', 'ok'); });
};
$('sair').onclick = () => confirmar('Sair do balcão', 'Sair do painel e interromper o som neste computador?', async () => { await limparPainel(); await fonte.sair(); if (DEMO) location.reload(); });
document.addEventListener('keydown', (e) => {
  if (!operador || $('modal').open || e.target.closest('input,textarea,select,button,[contenteditable="true"]') || e.ctrlKey || e.altKey || e.metaKey) return;
  if (!DEMO && (!dono || !pronto)) return;
  if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) pausar(); }
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); aplicarVolume(volume + (e.key === 'ArrowUp' ? 5 : -5)); executar(null, batimento); }
});
function atualizarConexao() { const ok = navigator.onLine; $('internet-status').textContent = ok ? '◉ Internet ok' : '◌ Sem internet'; $('internet-status').className = `stat ${ok ? 'ok' : 'off'}`; }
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
setInterval(() => { if (operador) { renderFila(); if (dono && aberto && !estado?.itemAtualId) executar(null, () => enviarEvento('proxima')); } }, 20000);
setInterval(() => { if (operador) { escutarAtivos(); if (inicioHoje() !== diaEscutado) escutarHoje(); renderIndicadores(); } }, 60000);

$('login-form').onsubmit = (e) => {
  e.preventDefault(); $('login-erro').textContent = '';
  executar($('entrar'), async () => {
    if (!fonte) throw new Error('Firebase indisponível. Verifique a configuração e recarregue.');
    try { await fonte.entrar($('email').value.trim(), $('senha').value); $('senha').value = ''; }
    catch (e) { $('login-erro').textContent = ['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found'].includes(e.code) ? 'E-mail ou senha inválidos.' : e.code === 'auth/too-many-requests' ? 'Muitas tentativas. Aguarde e tente novamente.' : 'Não foi possível entrar. Verifique a conexão e os dados da conta.'; }
  });
};
$('esqueci').onclick = () => executar($('esqueci'), async () => {
  const email = $('email'); if (!email.value.trim() || !email.checkValidity()) { email.focus(); return avisar('Preencha um e-mail válido para recuperar a senha.', 'aviso'); }
  if (!fonte) throw new Error('Firebase indisponível. Verifique a configuração e recarregue.');
  await fonte.reset(email.value.trim()); avisar('Se o e-mail estiver cadastrado, você receberá as instruções para criar uma nova senha.', 'ok');
});
async function iniciar() {
  atualizarRelogio(); atualizarConexao();
  if (DEMO) { fonte = criarFonteDemo(); iniciarPainel({ uid: 'demo-admin', email: 'calebe@exemplo.invalid' }, 'Calebe'); return; }
  try {
    fonte = await criarFonteReal();
    fonte.auth(async (user) => {
      if (!user) { if (operador) await limparPainel(); return; }
      try {
        const r = await fonte.call('admEntrar');
        if (!r.admin) { $('login-erro').textContent = 'Sua conta não é ADM'; await fonte.sair(); return; }
        iniciarPainel(user, r.nome);
      } catch (e) { $('login-erro').textContent = e.message || 'Não foi possível verificar o acesso ADM.'; await fonte.sair(); }
    });
  } catch { $('login-erro').textContent = 'Não foi possível carregar o Firebase. Verifique a configuração e a conexão, ou abra ?demo=1 para conferir o painel.'; }
}
iniciar();
