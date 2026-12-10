'use strict';

// Recarga de créditos sem gateway (por enquanto): o cliente gera um Pix "copia e cola" com o valor
// que escolheu, paga, mostra no caixa e o balcão confirma. Dinheiro entra pelo mesmo caminho.
// 1 crédito = R$ 1. Quando o AbacatePay entrar, ele só precisa chamar confirmar() pelo webhook.
const { db, ref, timestamp, novoId } = require('./banco');
const { cliente, lerConfig, inteiro, texto, documento } = require('./acesso');
const { falhar } = require('./regras');
const { lancar } = require('./fila');

const VALIDADE_MS = 30 * 60000;
const campo = (id, valor) => `${id}${String(valor.length).padStart(2, '0')}${valor}`;
const limpar = (s, max) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9 ]/g, '').toUpperCase().trim().slice(0, max);

function crc16(payload) {
  let crc = 0xffff;
  for (const byte of Buffer.from(payload, 'utf8')) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/** Pix estático com valor (padrão BR Code do Banco Central). */
function brCode({ chave, nome, cidade, valor, txid }) {
  const conta = campo('00', 'br.gov.bcb.pix') + campo('01', chave);
  const corpo = campo('00', '01') + campo('26', conta) + campo('52', '0000') + campo('53', '986')
    + campo('54', Number(valor).toFixed(2)) + campo('58', 'BR') + campo('59', limpar(nome, 25) || 'ESQUENTA')
    + campo('60', limpar(cidade, 15) || 'BRASIL') + campo('62', campo('05', txid)) + '6304';
  return corpo + crc16(corpo);
}

async function criarRecarga(request) {
  const usuario = await cliente(request);
  const uid = request.auth.uid;
  const config = await lerConfig();
  if (!config.pixHabilitado || !config.pixChave) falhar('failed-precondition', 'O Pix está desligado agora. Compre os créditos direto no caixa.');
  const creditos = inteiro(request.data?.creditos, 'Créditos', 1, Number(config.pixMaximo) || 200);
  // Reaproveita um Pix pendente do mesmo valor, para não acumular cobranças repetidas.
  const pendentes = db.collection('pagamentos').where('uid', '==', uid).where('status', '==', 'pendente').lerAgora();
  const igual = pendentes.find((p) => p.creditos === creditos && p.expiraEm > Date.now() + 5 * 60000);
  if (igual) return { pagamentoId: igual.id, qrCode: igual.qrCode, valor: igual.valor, creditos, expiraEm: igual.expiraEm };
  if (pendentes.length >= 3) falhar('resource-exhausted', 'Você já tem Pix esperando confirmação. Mostre no caixa ou espere vencer.');
  const id = novoId();
  const txid = `ER${id.slice(0, 20)}`.replace(/[^A-Za-z0-9]/g, '');
  const valor = creditos;
  const qrCode = brCode({ chave: config.pixChave, nome: config.pixNome, cidade: config.pixCidade, valor, txid });
  const expiraEm = Date.now() + VALIDADE_MS;
  await ref('pagamentos', id).create({
    uid, apelido: usuario.apelido, whatsapp: usuario.whatsapp, valor, creditos, metodo: 'pix', gateway: 'manual', txid,
    qrCode, status: 'pendente', criadoEm: timestamp(), expiraEm, pagoEm: null, confirmadoPor: null,
  });
  return { pagamentoId: id, qrCode, valor, creditos, expiraEm };
}

// Credita um pagamento uma vez só (lançamento com id fixo). Vale para Pix pendente ou vencido.
async function confirmar(pagamentoId, adminUid) {
  const id = documento(pagamentoId, 'Pagamento');
  return db.runTransaction(async (tx) => {
    const s = await tx.get(ref('pagamentos', id));
    if (!s.exists) falhar('not-found', 'Pagamento não encontrado.');
    const p = s.data();
    if (p.status === 'pago') return { ok: true, jaPago: true };
    if (!['pendente', 'expirado'].includes(p.status)) falhar('failed-precondition', 'Este pagamento foi cancelado. Gere outro.');
    const u = await tx.get(ref('usuarios', p.uid));
    if (!u.exists) falhar('not-found', 'Cliente do pagamento não encontrado.');
    const saldoDepois = u.data().creditos + p.creditos;
    const em = timestamp();
    tx.update(u.ref, { creditos: saldoDepois });
    tx.update(s.ref, { status: 'pago', pagoEm: em, confirmadoPor: adminUid || null });
    lancar(tx, { uid: p.uid, delta: p.creditos, saldoDepois, motivo: p.metodo === 'dinheiro' ? 'compra_dinheiro' : 'compra_pix', pagamentoId: id, ...(adminUid ? { adminUid } : {}) }, em, `pagamento_${id}`);
    return { ok: true, creditos: saldoDepois };
  });
}

async function cancelar(pagamentoId, adminUid) {
  const id = documento(pagamentoId, 'Pagamento');
  return db.runTransaction(async (tx) => {
    const s = await tx.get(ref('pagamentos', id));
    if (!s.exists) falhar('not-found', 'Pagamento não encontrado.');
    if (s.data().status === 'pago') falhar('failed-precondition', 'Este pagamento já foi creditado. Para desfazer, ajuste os créditos do cliente.');
    tx.update(s.ref, { status: 'cancelado', canceladoPor: adminUid || null, canceladoEm: timestamp() });
    return { ok: true };
  });
}

// Venda no balcão (dinheiro, cartão ou Pix conferido na hora): registra a venda e já credita.
async function venderNoBalcao(request) {
  const d = request.data || {};
  const uid = documento(d.uid, 'Cliente');
  const creditos = inteiro(d.creditos, 'Créditos', 1, 10000);
  const metodo = ['dinheiro', 'pix', 'cartao'].includes(d.metodo) ? d.metodo : falhar('invalid-argument', 'Escolha dinheiro, Pix ou cartão.');
  const u = ref('usuarios', uid).lerAgora();
  if (!u) falhar('not-found', 'Cliente não encontrado.');
  const id = novoId();
  await ref('pagamentos', id).create({
    uid, apelido: u.apelido, whatsapp: u.whatsapp, valor: creditos, creditos, metodo, gateway: 'balcao', txid: null, qrCode: null,
    status: 'pendente', criadoEm: timestamp(), expiraEm: null, pagoEm: null, confirmadoPor: null,
    obs: d.obs ? texto(d.obs, 'Observação', 1, 200) : null,
  });
  return confirmar(id, request.auth.uid);
}

async function expirarVencidos() {
  // Relê dentro da transação: um Pix confirmado no meio do caminho nunca volta para "expirado".
  return db.runTransaction(async (tx) => {
    const agora = Date.now();
    const pendentes = await tx.get(db.collection('pagamentos').where('status', '==', 'pendente'));
    const vencidos = pendentes.docs.filter((s) => s.data().expiraEm && s.data().expiraEm < agora);
    for (const s of vencidos) tx.update(s.ref, { status: 'expirado' });
    return vencidos.length;
  });
}

module.exports = { criarRecarga, confirmar, cancelar, venderNoBalcao, expirarVencidos, brCode, crc16 };
