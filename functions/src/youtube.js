'use strict';

const { falhar, extrairVideoId, filtrarResultado, configurar, millis } = require('./regras');
const { db, ref, timestamp, YOUTUBE_API_KEY } = require('./firebase');
const { createHash } = require('node:crypto');
const SEMANA = 7 * 86400000;
const chaveCache = (s) => createHash('sha256').update(s).digest('hex');
function chaveYoutube() { const key = YOUTUBE_API_KEY.value()?.trim() || ''; return key.toLowerCase() === 'desligado' ? '' : key; }

async function jsonUrl(url, options = {}) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}
function duracaoISO(iso = '') {
  const m = iso.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/);
  return m ? Math.round((+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0)) : null;
}
function normalizarVideo(v) {
  return {
    videoId: v.id, titulo: v.snippet.title, canal: v.snippet.channelTitle,
    duracaoSeg: duracaoISO(v.contentDetails?.duration),
    thumbUrl: `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`,
    embeddable: v.status?.embeddable !== false,
  };
}
async function youtube(recurso, params) {
  const url = new URL(`https://www.googleapis.com/youtube/v3/${recurso}`);
  for (const [k, v] of Object.entries({ ...params, key: chaveYoutube() })) url.searchParams.set(k, v);
  return jsonUrl(url);
}
async function detalhes(ids) {
  const r = await youtube('videos', { id: ids.join(','), part: 'contentDetails,snippet,status' });
  return (r.items || []).map(normalizarVideo);
}
async function guardarVideo(video) {
  await ref('buscasCache', `video_${video.videoId}`).set({ resultados: [video], criadoEm: timestamp() });
  return video;
}
async function cacheVideo(id) {
  const s = await ref('buscasCache', `video_${id}`).get();
  return s.exists && millis(s.data().criadoEm) > Date.now() - SEMANA ? s.data().resultados?.[0] : null;
}
async function lerVideo(id, fallback = {}) {
  if (!/^[\w-]{11}$/.test(id || '')) falhar('invalid-argument', 'Informe um vídeo válido do YouTube.');
  const salvo = await cacheVideo(id);
  if (salvo) return salvo;
  if (chaveYoutube()) {
    try {
      const videos = await detalhes([id]);
      if (!videos.length) falhar('not-found', 'Vídeo indisponível no YouTube.');
      return guardarVideo(videos[0]);
    } catch (e) {
      if (e.code === 'not-found') throw e;
      // oEmbed continua sendo metadado do servidor quando a API está fora do ar.
    }
  }
  try {
    const url = new URL('https://www.youtube.com/oembed');
    url.searchParams.set('url', `https://www.youtube.com/watch?v=${id}`);
    url.searchParams.set('format', 'json');
    const r = await jsonUrl(url);
    return guardarVideo({ videoId: id, titulo: String(r.title).slice(0, 300), canal: String(r.author_name || '').slice(0, 200), duracaoSeg: null, thumbUrl: `https://i.ytimg.com/vi/${id}/mqdefault.jpg` });
  } catch {
    // Só aceitamos o metadado do cliente se a chave estiver ausente.
    if (!chaveYoutube() && typeof fallback.titulo === 'string' && fallback.titulo.trim()) {
      return { videoId: id, titulo: fallback.titulo.trim().slice(0, 300), canal: String(fallback.canal || '').slice(0, 200), duracaoSeg: Number.isInteger(fallback.duracaoSeg) && fallback.duracaoSeg >= 0 ? fallback.duracaoSeg : null, thumbUrl: `https://i.ytimg.com/vi/${id}/mqdefault.jpg` };
    }
    falhar('unavailable', 'Não foi possível ler o vídeo. Tente novamente.');
  }
}
async function buscarVideos(termo, config) {
  if (typeof termo !== 'string' || !termo.trim() || termo.length > 160) falhar('invalid-argument', 'Digite uma busca com até 160 caracteres.');
  if (!chaveYoutube()) falhar('failed-precondition', 'Busca indisponível, cole o link');
  const normalizado = termo.trim().toLocaleLowerCase('pt-BR').replace(/\s+/g, ' ');
  const doc = ref('buscasCache', chaveCache(normalizado));
  const cache = await doc.get();
  let videos;
  if (cache.exists && millis(cache.data().criadoEm) > Date.now() - SEMANA) videos = cache.data().resultados;
  else {
    try {
      const r = await youtube('search', { q: normalizado, part: 'snippet', type: 'video', videoEmbeddable: 'true', maxResults: 8, regionCode: 'BR', relevanceLanguage: 'pt' });
      const ids = (r.items || []).map((x) => x.id.videoId).filter(Boolean);
      videos = ids.length ? await detalhes(ids) : [];
      const batch = db.batch();
      batch.set(doc, { resultados: videos, criadoEm: timestamp() });
      for (const video of videos) batch.set(ref('buscasCache', `video_${video.videoId}`), { resultados: [video], criadoEm: timestamp() });
      await batch.commit();
    } catch { falhar('unavailable', 'A busca está indisponível agora. Cole o link ou tente depois.'); }
  }
  return { resultados: videos.map((v) => filtrarResultado(v, configurar(config))) };
}
async function videoDoLink(url) {
  const id = extrairVideoId(url);
  if (!id) falhar('invalid-argument', 'Cole um link válido do YouTube.');
  return lerVideo(id);
}
module.exports = { jsonUrl, duracaoISO, lerVideo, videoDoLink, buscarVideos };
