'use strict';

// Este módulo não depende de Firebase, rede ou relógio global nas decisões.
const CONFIG_PADRAO = Object.freeze({
  minutosEntreGratis: 5, maxGratisNaFilaPorPessoa: 0, maxPagasSeguidas: 3,
  duracaoMaxSeg: 480, janelaRepeticaoMin: 60, filaMax: 30, bonusCadastro: 10,
  palavrasBloqueadas: [], pacotesPix: [5, 10, 20, 50], pixHabilitado: false,
  playlistAtiva: 'auto_semana', urlApp: '', nomeCasa: 'Esquenta do Povo', volumeMax: 100,
  pixChave: '', pixNome: 'ESQUENTA DO POVO', pixCidade: 'CAMPINA GRANDE', pixMaximo: 200,
});
const TIPOS = Object.freeze({
  gratis: { custo: 0, prioridade: 1, protecao: 0 },
  topo: { custo: 1, prioridade: 2, protecao: 0 },
  agora: { custo: 3, prioridade: 3, protecao: 3 },
  derrubar: { custo: 5, prioridade: 4, protecao: 5 },
});
class RegraErro extends Error {
  constructor(code, message) { super(message); this.name = 'RegraErro'; this.code = code; }
}
const falhar = (code, mensagem) => { throw new RegraErro(code, mensagem); };
const millis = (t) => t == null ? 0 : typeof t.toMillis === 'function' ? t.toMillis() : t instanceof Date ? t.getTime() : Number(t);
const configurar = (c = {}) => ({ ...CONFIG_PADRAO, ...c });
const ordenarFila = (fila) => [...fila].sort((a, b) => b.prioridade - a.prioridade || a.ordem - b.ordem || String(a.id || '').localeCompare(String(b.id || '')));

function extrairVideoId(entrada) {
  if (typeof entrada !== 'string') return null;
  const s = entrada.trim();
  if (/^[\w-]{11}$/.test(s)) return s;
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) return null;
    const host = u.hostname.toLowerCase();
    let id;
    if (host === 'youtu.be' || host === 'www.youtu.be') id = u.pathname.split('/')[1];
    else if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(host)) {
      id = u.pathname === '/watch' ? u.searchParams.get('v') : /^\/(shorts|embed|live)\//.test(u.pathname) ? u.pathname.split('/')[2] : null;
    }
    return /^[\w-]{11}$/.test(id || '') ? id : null;
  } catch { return null; }
}

function filtrarResultado(video, config = {}) {
  const c = configurar(config);
  let motivo = '';
  if (video.embeddable === false) motivo = 'Este vídeo não permite reprodução aqui.';
  else if (video.duracaoSeg != null && (!Number.isInteger(video.duracaoSeg) || video.duracaoSeg < 0)) motivo = 'Duração inválida.';
  else if (video.duracaoSeg != null && video.duracaoSeg > c.duracaoMaxSeg) motivo = `A música deve ter no máximo ${Math.floor(c.duracaoMaxSeg / 60)} min.`;
  else if (c.palavrasBloqueadas.some((p) => p && String(video.titulo || '').toLocaleLowerCase('pt-BR').includes(p.toLocaleLowerCase('pt-BR')))) motivo = 'Título bloqueado pela casa.';
  return { ...video, permitido: !motivo, motivo };
}

function validarPedido({ video, tipo, usuario, uid, fila = [], historico = [], config = {}, agora }) {
  const c = configurar(config);
  const regra = Object.hasOwn(TIPOS, tipo) ? TIPOS[tipo] : null;
  if (!regra) falhar('invalid-argument', 'Tipo de pedido inválido.');
  if (!usuario?.perfilCompleto) falhar('failed-precondition', 'Complete seu perfil antes de pedir.');
  if (usuario.bloqueado) falhar('permission-denied', 'Seu acesso está bloqueado. Fale com o balcão.');
  if (!video || !/^[\w-]{11}$/.test(video.videoId || '')) falhar('invalid-argument', 'Informe um vídeo válido do YouTube.');
  const resultado = filtrarResultado(video, c);
  if (!resultado.permitido) falhar('failed-precondition', resultado.motivo);
  const pendentes = fila.filter((x) => x.status === 'na_fila');
  const repetida = [...fila, ...historico].some((x) => x.videoId === video.videoId && (
    ['na_fila', 'tocando'].includes(x.status) ||
    (!['vetada', 'erro'].includes(x.status) && millis(x.criadoEm) > agora - c.janelaRepeticaoMin * 60000)
  ));
  if (repetida) falhar('already-exists', 'Essa música já está na fila ou foi pedida recentemente.');
  if (!Number.isSafeInteger(usuario.creditos) || usuario.creditos < regra.custo) falhar('failed-precondition', 'Você não tem créditos suficientes.');
  if (tipo === 'gratis') {
    const libera = usuario.ultimoGratisEm == null ? 0 : millis(usuario.ultimoGratisEm) + c.minutosEntreGratis * 60000;
    if (agora < libera) {
      const segundos = Math.ceil((libera - agora) / 1000);
      falhar('resource-exhausted', `Seu próximo grátis libera em ${Math.floor(segundos / 60)}:${String(segundos % 60).padStart(2, '0')}`);
    }
    if (pendentes.length >= c.filaMax) falhar('resource-exhausted', 'A fila está cheia. Agora só entram pedidos pagos.');
    if (c.maxGratisNaFilaPorPessoa > 0 && pendentes.filter((x) => x.uid === uid && x.tipo === 'gratis').length >= c.maxGratisNaFilaPorPessoa) {
      falhar('resource-exhausted', 'Você já tem o limite de músicas grátis esperando.');
    }
  }
  return regra;
}

function decidirPedido({ tipo, estado = {}, atual = null, fila = [], config = {}, agora }) {
  const c = configurar(config);
  const regra = Object.hasOwn(TIPOS, tipo) ? TIPOS[tipo] : null;
  if (!regra) falhar('invalid-argument', 'Tipo de pedido inválido.');
  const base = { ...regra, ordem: agora };
  // Ausência de atual e playlist da casa têm precedência sobre a proteção contra domínio.
  if (!estado.itemAtualId) return { ...base, acao: 'tocar' };
  const item = atual || estado.item;
  if (item?.tipo === 'casa') return { ...base, acao: 'cortar' };
  const deveNormal = c.maxPagasSeguidas > 0 && (estado.pagasSeguidas || 0) >= c.maxPagasSeguidas && fila.some((x) => x.status === 'na_fila' && x.prioridade <= 2);
  if (regra.protecao >= 3 && item && item.protecao < regra.protecao && !deveNormal) return { ...base, acao: 'cortar' };
  return { ...base, acao: 'enfileirar' };
}

function escolherProxima(fila, estado = {}, config = {}) {
  const c = configurar(config);
  const ordenada = ordenarFila(fila.filter((x) => x.status === 'na_fila'));
  if (c.maxPagasSeguidas > 0 && (estado.pagasSeguidas || 0) >= c.maxPagasSeguidas) {
    const normal = ordenada.find((x) => x.prioridade <= 2);
    if (normal) return normal;
  }
  return ordenada[0] || null;
}

function escolherDaCasa(playlists, historico, config = {}, agora, sorteio = Math.random()) {
  const c = configurar(config);
  const recentes = new Set(historico.filter((x) => {
    if (['vetada', 'erro', 'na_fila'].includes(x.status)) return false;
    return Math.max(millis(x.iniciouEm), millis(x.terminouEm), millis(x.criadoEm)) > agora - 2 * 3600000;
  }).map((x) => x.videoId));
  for (const id of new Set([c.playlistAtiva, 'auto_semana', 'auto_mes'])) {
    const elegiveis = (playlists[id]?.itens || []).filter((x) => !recentes.has(x.videoId) && filtrarResultado(x, c).permitido);
    if (elegiveis.length) return elegiveis[Math.min(elegiveis.length - 1, Math.max(0, Math.floor(sorteio * elegiveis.length)))];
  }
  return null;
}

module.exports = { CONFIG_PADRAO, TIPOS, RegraErro, falhar, millis, configurar, ordenarFila, extrairVideoId, filtrarResultado, validarPedido, decidirPedido, escolherProxima, escolherDaCasa };
