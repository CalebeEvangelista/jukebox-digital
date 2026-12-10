'use strict';

// Escutas em tempo real (substituem o onSnapshot do Firebase). Cada escuta tem um nome, um nível
// de acesso, as coleções de que depende e um cálculo síncrono sobre o banco em memória.
const { db, ref } = require('./banco');

const MIN = 60000;
// Dia comercial em Campina Grande (UTC-3, sem horário de verão).
function inicioHoje(agora = Date.now()) {
  const d = new Date(agora - 3 * 3600000);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) + 3 * 3600000;
}
const fila = () => db.collection('fila');
const tx = () => db.collection('transacoes');
const pags = () => db.collection('pagamentos');
const usuarioPublico = (u) => u && Object.fromEntries(Object.entries(u).filter(([k]) => !['validadoPor'].includes(k)));

const ESCUTAS = {
  // públicas (cliente sem login, TV e ADM)
  config: { acesso: 'publico', colecoes: ['config'], calc: () => ref('config', 'geral').lerAgora() || {} },
  estado: { acesso: 'publico', colecoes: ['player'], calc: () => ref('player', 'estado').lerAgora() },
  fila: { acesso: 'publico', colecoes: ['fila'], calc: () => fila().where('status', '==', 'na_fila').orderBy('prioridade', 'desc').orderBy('ordem', 'asc').lerAgora() },
  playlist: { acesso: 'publico', colecoes: ['playlistsCasa'], calc: (_uid, p) => ref('playlistsCasa', String(p?.id || 'auto_semana')).lerAgora()?.itens || [] },
  // do próprio cliente
  perfil: { acesso: 'login', colecoes: ['usuarios'], calc: (uid) => usuarioPublico(ref('usuarios', uid).lerAgora()) },
  minhas: { acesso: 'login', colecoes: ['fila'], calc: (uid) => fila().where('uid', '==', uid).orderBy('criadoEm', 'desc').limit(15).lerAgora() },
  extrato: { acesso: 'login', colecoes: ['transacoes'], calc: (uid) => tx().where('uid', '==', uid).orderBy('criadoEm', 'desc').limit(20).lerAgora() },
  meusPagamentos: { acesso: 'login', colecoes: ['pagamentos'], calc: (uid) => pags().where('uid', '==', uid).orderBy('criadoEm', 'desc').limit(10).lerAgora() },
  pagamento: { acesso: 'login', colecoes: ['pagamentos'], calc: (uid, p) => { const v = ref('pagamentos', String(p?.id || '-')).lerAgora(); return v && v.uid === uid ? v : null; } },
  // do balcão
  usuarios: { acesso: 'admin', colecoes: ['usuarios'], calc: () => db.collection('usuarios').orderBy('ultimoAcessoEm', 'desc').limit(300).lerAgora() },
  pagamentos: { acesso: 'admin', colecoes: ['pagamentos'], calc: () => pags().orderBy('criadoEm', 'desc').limit(80).lerAgora() },
  pendentes: { acesso: 'admin', colecoes: ['pagamentos'], calc: () => pags().where('status', '==', 'pendente').orderBy('criadoEm', 'desc').lerAgora() },
  playlists: { acesso: 'admin', colecoes: ['playlistsCasa'], calc: () => db.collection('playlistsCasa').lerAgora() },
  admins: { acesso: 'admin', colecoes: ['admins'], calc: () => db.collection('admins').lerAgora() },
  pedidosHoje: { acesso: 'admin', colecoes: ['fila'], relogio: true, calc: () => fila().where('criadoEm', '>=', inicioHoje()).lerAgora() },
  vendasHoje: { acesso: 'admin', colecoes: ['pagamentos'], relogio: true, calc: () => pags().where('pagoEm', '>=', inicioHoje()).lerAgora() },
  transacoesHoje: { acesso: 'admin', colecoes: ['transacoes'], relogio: true, calc: () => tx().where('criadoEm', '>=', inicioHoje()).lerAgora() },
  ativos: { acesso: 'admin', colecoes: ['usuarios'], relogio: true, calc: () => db.collection('usuarios').where('ultimoAcessoEm', '>=', Date.now() - 15 * MIN).lerAgora() },
  detalheTransacoes: { acesso: 'admin', colecoes: ['transacoes'], calc: (_uid, p) => tx().where('uid', '==', String(p?.uid || '-')).orderBy('criadoEm', 'desc').limit(15).lerAgora() },
  detalhePedidos: { acesso: 'admin', colecoes: ['fila'], calc: (_uid, p) => fila().where('uid', '==', String(p?.uid || '-')).orderBy('criadoEm', 'desc').limit(15).lerAgora() },
  detalhePagamentos: { acesso: 'admin', colecoes: ['pagamentos'], calc: (_uid, p) => pags().where('uid', '==', String(p?.uid || '-')).orderBy('criadoEm', 'desc').limit(10).lerAgora() },
};

function permitido(escuta, uid) {
  if (escuta.acesso === 'publico') return true;
  if (!uid) return false;
  if (escuta.acesso === 'login') return true;
  return Boolean(ref('admins', uid).lerAgora());
}
module.exports = { ESCUTAS, permitido, inicioHoje };
