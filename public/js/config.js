// Configuração pública do site. Não é segredo: a segurança vem das regras do
// Firestore e da restrição da chave do YouTube (só o endereço do site).
export const firebaseConfig = {
  apiKey: "AIzaSyA9Er8QDy7lj_5ohScppQc8t0c8XL-aMNk",
  authDomain: "jukebox-digital-ded07.firebaseapp.com",
  projectId: "jukebox-digital-ded07",
  storageBucket: "jukebox-digital-ded07.firebasestorage.app",
};

// YouTube Data API v3 (busca por nome). Cota: 10.000 unidades por dia.
export const YOUTUBE_KEY = "AIzaSyDFQOnBI1MP-UhIIPfeeNmhOnBwUfcM6Ys";

// Endereço público do serviço do código do WhatsApp (whatsapp-codigo/). Vazio = validação só no caixa.
export const WHATSAPP_CODIGO_URL = "";
