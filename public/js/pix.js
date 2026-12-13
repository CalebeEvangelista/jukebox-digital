// Pix estático com valor (BR Code do Banco Central). Mesma regra do servidor antigo (servidor/src/pix.js).
const campo = (id, valor) => `${id}${String(valor.length).padStart(2, "0")}${valor}`;
const limpar = (s, max) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9 ]/g, "").toUpperCase().trim().slice(0, max);

export function crc16(payload) {
  let crc = 0xffff;
  for (const byte of new TextEncoder().encode(payload)) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

export function brCode({ chave, nome, cidade, valor, txid }) {
  const conta = campo("00", "br.gov.bcb.pix") + campo("01", chave);
  const corpo = campo("00", "01") + campo("26", conta) + campo("52", "0000") + campo("53", "986")
    + campo("54", Number(valor).toFixed(2)) + campo("58", "BR") + campo("59", limpar(nome, 25) || "ESQUENTA")
    + campo("60", limpar(cidade, 15) || "BRASIL") + campo("62", campo("05", txid)) + "6304";
  return corpo + crc16(corpo);
}
