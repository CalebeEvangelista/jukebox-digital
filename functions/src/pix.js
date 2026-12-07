'use strict';

const { db, ref, timestamp, MP_ACCESS_TOKEN } = require('./firebase');
const { login, cliente, lerConfig, inteiro } = require('./acesso');
const { falhar } = require('./regras');
const { jsonUrl } = require('./youtube');
const { lancar } = require('./fila');
const { logger } = require('firebase-functions');
function tokenMP() {
  const token = MP_ACCESS_TOKEN.value()?.trim();
  if (!token || token.toLowerCase() === 'desligado') falhar('failed-precondition', 'Recarga Pix indisponível no momento.');
  return token;
}
async function mercadoPago(path, options = {}) {
  return jsonUrl(`https://api.mercadopago.com/v1/payments${path}`, { ...options, headers: { Authorization: `Bearer ${tokenMP()}`, 'Content-Type': 'application/json', ...options.headers } });
}
async function criarRecarga(request) {
  const uid = login(request);
  const usuario = await cliente(request);
  const config = await lerConfig();
  const creditos = inteiro(request.data?.creditos, 'Créditos', 1, 10000);
  if (!config.pixHabilitado || !config.pacotesPix.includes(creditos)) falhar('failed-precondition', 'Escolha um pacote Pix habilitado pelo balcão.');
  tokenMP();
  const email = usuario.email || request.auth.token.email;
  if (!email) falhar('failed-precondition', 'Sua conta precisa de um e-mail para recarregar.');
  const pagamento = db.collection('pagamentos').doc();
  const expiraEm = new Date(Date.now() + 15 * 60000);
  const projeto = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || db.projectId;
  const notificationUrl = `https://southamerica-east1-${projeto}.cloudfunctions.net/webhookPix`;
  await pagamento.create({ uid, valor: creditos, creditos, status: 'pendente', gateway: 'mercadopago', gatewayId: null, qrCode: null, qrCodeBase64: null, expiraEm: timestamp(expiraEm.getTime()), criadoEm: timestamp(), pagoEm: null });
  try {
    const r = await mercadoPago('', { method: 'POST', headers: { 'X-Idempotency-Key': pagamento.id }, body: JSON.stringify({ transaction_amount: creditos, description: `${creditos} créditos EsquentaRadio`, payment_method_id: 'pix', external_reference: pagamento.id, notification_url: notificationUrl, date_of_expiration: expiraEm.toISOString(), payer: { email } }) });
    const pix = r.point_of_interaction?.transaction_data;
    if (!r.id || !pix?.qr_code || !pix?.qr_code_base64) throw new Error('Resposta Pix incompleta');
    // O webhook pode chegar antes desta resposta; nunca sobrescrevemos seu status pago.
    await db.runTransaction(async (tx) => {
      const s = await tx.get(pagamento);
      tx.update(pagamento, { gatewayId: String(r.id), qrCode: pix.qr_code, qrCodeBase64: pix.qr_code_base64, ...(s.data().status === 'pago' ? {} : { status: 'pendente' }) });
    });
    return { pagamentoId: pagamento.id, qrCode: pix.qr_code, qrCodeBase64: pix.qr_code_base64, expiraEm: expiraEm.toISOString() };
  } catch {
    await db.runTransaction(async (tx) => {
      const s = await tx.get(pagamento);
      if (s.data().status !== 'pago') tx.update(pagamento, { status: 'erro' });
    });
    falhar('unavailable', 'Não foi possível gerar o Pix. Tente novamente.');
  }
}
async function processarPagamento(gatewayId) {
  const r = await mercadoPago(`/${encodeURIComponent(gatewayId)}`);
  const id = r.external_reference;
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id || '') || String(r.id) !== String(gatewayId)) return;
  return db.runTransaction(async (tx) => {
    const s = await tx.get(ref('pagamentos', id));
    if (!s.exists || s.data().status === 'pago') return;
    const p = s.data();
    // Não confiamos em status, usuário ou valores enviados no corpo do webhook.
    if (p.gateway !== 'mercadopago' || (p.gatewayId && p.gatewayId !== String(r.id)) || r.payment_method_id !== 'pix' || r.currency_id !== 'BRL' || Number(r.transaction_amount) !== p.valor || p.valor !== p.creditos || !Number.isSafeInteger(p.creditos) || p.creditos <= 0) return;
    if (r.status !== 'approved') {
      if (['cancelled', 'rejected'].includes(r.status)) tx.update(s.ref, { status: r.status === 'cancelled' ? 'expirado' : 'erro', gatewayId: String(r.id) });
      return;
    }
    const u = await tx.get(ref('usuarios', p.uid));
    if (!u.exists) throw new Error('Usuário do pagamento não encontrado');
    const saldoDepois = u.data().creditos + p.creditos;
    if (!Number.isSafeInteger(saldoDepois) || saldoDepois < 0) throw new Error('Saldo inválido para crédito Pix');
    const em = timestamp();
    tx.update(u.ref, { creditos: saldoDepois });
    tx.update(s.ref, { status: 'pago', pagoEm: em, gatewayId: String(r.id) });
    lancar(tx, { uid: p.uid, delta: p.creditos, saldoDepois, motivo: 'compra_pix', pagamentoId: id }, em, `pix_${id}`);
  });
}
async function webhookPix(req, res) {
  try {
    const id = req.body?.data?.id ?? req.query?.['data.id'] ?? req.query?.id;
    if (id != null && /^\d{1,32}$/.test(String(id))) await processarPagamento(String(id));
  } catch (e) {
    logger.error('Falha ao conferir notificação Pix', { mensagem: e.code || e.name });
  }
  res.status(200).send('ok');
}
module.exports = { criarRecarga, webhookPix, processarPagamento };
