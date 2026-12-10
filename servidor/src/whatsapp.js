'use strict';

// Envio do código de validação pelo WhatsApp. Fica desligado até WHATSAPP_URL apontar para uma
// ponte que aceite POST {numero, texto} (ex.: a ponte do Amaro). Sem a ponte, o balcão valida.
function ligado() { return Boolean(process.env.WHATSAPP_URL); }

async function enviar(numero, texto) {
  const url = process.env.WHATSAPP_URL;
  if (!url) throw new Error('WhatsApp desligado');
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(process.env.WHATSAPP_TOKEN ? { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}` } : {}) },
    body: JSON.stringify({ numero: `55${numero}`, texto }),
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw new Error(`Ponte do WhatsApp respondeu ${r.status}`);
  return true;
}
module.exports = { ligado, enviar };
