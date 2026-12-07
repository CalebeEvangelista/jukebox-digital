const demo = new URLSearchParams(location.search).get("demo") === "1";
const $ = (id) => document.getElementById(id);
const apelido = (nome) => `@${String(nome || "EsquentaRadio").replace(/^@+/, "")}`;
const criar = (tag, classe, texto) => {
  const el = document.createElement(tag);
  if (classe) el.className = classe;
  if (texto !== undefined) el.textContent = texto;
  return el;
};

function ajustarPalco() {
  $("stage").style.setProperty("--stage-scale", Math.min(innerWidth / 1920, innerHeight / 1080));
}
ajustarPalco();
addEventListener("resize", ajustarPalco);

// Futuras peças usam { tipo: "imagem"|"video", url, fundo, cor, duracaoSeg, descricao }.
// Vídeos ficam sempre mudos; nenhum player de música roda no telão.
export const slides = [
  { tipo: "logo", url: "/assets/logo-principal-noite.svg", fundo: "#121110", cor: "#FFFFFF", duracaoSeg: 8, descricao: "Esquenta do Povo · Noite" },
  { tipo: "logo", url: "/assets/logo-amarelo.svg", fundo: "#FFC400", cor: "#121110", duracaoSeg: 8, descricao: "Esquenta do Povo · Amarelo" },
  { tipo: "logo", url: "/assets/logo-barril.svg", fundo: "#2B1A10", cor: "#FFFFFF", duracaoSeg: 8, descricao: "Esquenta do Povo · Barril" },
];

function iniciarAnuncios() {
  const elementos = slides.map((slide) => {
    const el = criar("div", `slide ${slide.tipo}`);
    el.style.background = slide.fundo;
    const media = criar(slide.tipo === "video" ? "video" : "img");
    if (slide.tipo === "video") {
      media.muted = true;
      media.defaultMuted = true;
      media.loop = true;
      media.playsInline = true;
      media.preload = "metadata";
      media.setAttribute("aria-label", slide.descricao || "Anúncio sem som");
    } else {
      media.alt = slide.descricao || "Anúncio";
      media.draggable = false;
    }
    media.src = slide.url;
    el.append(media);
    $("slides").append(el);
    $("dots").append(criar("span", "dot"));
    return { el, media };
  });
  let indice = 0;
  let inicio = performance.now();
  const mostrar = () => {
    elementos.forEach(({ el, media }, i) => {
      el.classList.toggle("active", i === indice);
      el.setAttribute("aria-hidden", String(i !== indice));
      $("dots").children[i].classList.toggle("active", i === indice);
      if (media.tagName === "VIDEO") {
        if (i === indice) { media.currentTime = 0; media.play().catch(() => {}); }
        else media.pause();
      }
    });
    $("advert").style.color = slides[indice].cor || "#FFFFFF";
    $("ad-count").textContent = `${String(indice + 1).padStart(2, "0")}/${String(slides.length).padStart(2, "0")}`;
  };
  mostrar();
  setInterval(() => {
    const agora = performance.now();
    const duracao = (slides[indice].duracaoSeg || 8) * 1000;
    if (agora - inicio >= duracao) {
      indice = (indice + 1) % slides.length;
      inicio = agora;
      mostrar();
    }
    const progresso = Math.min(1, (agora - inicio) / ((slides[indice].duracaoSeg || 8) * 1000));
    $("ad-progress").style.transform = `scaleX(${progresso})`;
    $("ad-timer").setAttribute("aria-valuenow", String(Math.round(progresso * 100)));
  }, 100);
}
iniciarAnuncios();

/** Desenho genérico, deliberadamente sem codificar destino. Substituir só esta função por um encoder de QR real. */
export function gerarQR(url) {
  void url;
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 29 29");
  svg.setAttribute("class", "qr");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "QR ilustrativo, sem destino configurado");
  svg.setAttribute("shape-rendering", "crispEdges");
  const rect = (x, y, w, h, fill) => {
    const r = document.createElementNS(ns, "rect");
    for (const [k, v] of Object.entries({ x, y, width: w, height: h, fill })) r.setAttribute(k, v);
    svg.append(r);
  };
  rect(0, 0, 29, 29, "#FFFFFF");
  for (const [x, y] of [[4, 4], [18, 4], [4, 18]]) {
    rect(x, y, 7, 7, "#121110"); rect(x + 1, y + 1, 5, 5, "#FFFFFF"); rect(x + 2, y + 2, 3, 3, "#121110");
  }
  for (let y = 4; y < 25; y++) for (let x = 4; x < 25; x++) {
    const reservado = (x < 12 && y < 12) || (x > 16 && y < 12) || (x < 12 && y > 16);
    if (!reservado && (x * 7 + y * 11 + x * y) % 5 < 2) rect(x, y, 1, 1, "#121110");
  }
  return svg;
}
$("qr").replaceChildren(gerarQR(""));

// Helpers locais só para a fonte demo: importar base.js aqui inicializaria o Firebase.
const millisDemo = (t) => t?.toMillis ? t.toMillis() : Number(t) || 0;
const tempoDemo = (estado, agora = Date.now()) => {
  if (!estado?.item) return 0;
  const base = millisDemo(estado.atualizadoEm) || millisDemo(estado.ultimoSinalEm);
  const s = (Number(estado.segundoAtual) || 0) + (!estado.pausado && base ? Math.max(0, (agora - base) / 1000) : 0);
  return estado.item.duracaoSeg ? Math.min(s, estado.item.duracaoSeg) : s;
};
let helpers = {
  millis: millisDemo,
  tempoAtual: tempoDemo,
  ordenarFila: (fila) => [...fila].sort((a, b) => (b.prioridade - a.prioridade) || (a.ordem - b.ordem)),
  esperas: (estado, fila) => {
    let espera = estado?.item ? Math.max(0, (estado.item.duracaoSeg || 240) - tempoDemo(estado)) : 0;
    return fila.map((item) => { const valor = espera; espera += item.duracaoSeg || 240; return valor; });
  },
  mmss: (s) => { s = Math.max(0, Math.round(s || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; },
  esperaTexto: (s) => s < 60 ? "agora" : `~${Math.round(s / 60)} min`,
  TIPOS: {
    gratis: { selo: "selo selo-gratis", curto: "Grátis" }, topo: { selo: "selo selo-topo", curto: "Topo 1cr" },
    agora: { selo: "selo selo-agora", curto: "🛡️ 3cr" }, derrubar: { selo: "selo selo-derrubar", curto: "⚔️ 5cr" },
    casa: { selo: "selo selo-casa", curto: "Da casa" }, adm: { selo: "selo selo-casa", curto: "Balcão" },
  },
};

function fonteDemo() {
  const agora = Date.now();
  const item = { videoId: "evidencias-demo", titulo: "Evidências", canal: "Chitãozinho & Xororó · karaokê", duracaoSeg: 278, apelido: "Rafa", tipo: "agora", protecao: 3, thumbUrl: "/assets/icone-amarelo.svg" };
  const fila = [
    ["Pense em Mim", "Leandro & Leonardo", "Bia", "topo", 208],
    ["Ai Se Eu Te Pego", "Michel Teló", "Dudu", "topo", 166],
    ["Tempo Perdido", "Legião Urbana", "Carla", "gratis", 302],
    ["Tá Escrito", "Grupo Revelação", "Calebe", "gratis", 218],
    ["Envolver", "Anitta", "Mari", "gratis", 193],
    ["Pagode medley ao vivo", "Pagode ao vivo", "Thiago", "gratis", 420],
  ].map(([titulo, canal, apelido, tipo, duracaoSeg], i) => ({ id: `demo-${i}`, titulo, canal, apelido, tipo, duracaoSeg, status: "na_fila", prioridade: tipo === "topo" ? 2 : 1, ordem: agora + i }));
  const emitir = (valor) => (cb) => { cb(valor); return () => {}; };
  return {
    ouvirEstado: emitir({ itemAtualId: "demo-atual", item, segundoAtual: 134, pausado: false, atualizadoEm: agora, ultimoCorte: null }),
    ouvirFila: emitir(fila),
    ouvirConfig: emitir({ bonusCadastro: 10, minutosEntreGratis: 5 }),
    // Contexto fictício compartilhado com o briefing; dados pessoais não aparecem no telão público.
    usuario: { apelido: "Carla", creditos: 8, proximoGratisEm: agora + 192000 },
  };
}

const conexoes = new Map();
function conectarStatus(nome, conectado) {
  conexoes.set(nome, conectado);
  $("connection").hidden = demo || (navigator.onLine && [...conexoes.values()].every(Boolean));
  $("equalizer").hidden = !estado?.item || !$("connection").hidden;
}

async function fonteReal() {
  const base = await import("/js/base.js");
  const { onSnapshot, doc, collection, query, where } = await import("https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js");
  helpers = base;
  // includeMetadataChanges detecta a volta do servidor mesmo sem mudança de conteúdo.
  // Erros terminais recriam o listener; snapshots locais vazios não apagam o último estado.
  const ouvir = (nome, ref, transformar) => (cb) => {
    let cancelar = () => {};
    let timer;
    let encerrado = false;
    let atraso = 2000;
    conectarStatus(nome, false);
    const iniciar = () => {
      cancelar = onSnapshot(ref, { includeMetadataChanges: true }, (snap) => {
        conectarStatus(nome, !snap.metadata.fromCache);
        atraso = 2000;
        const vazio = typeof snap.exists === "function" ? !snap.exists() : snap.empty;
        if (snap.metadata.fromCache && vazio) return;
        cb(transformar(snap));
      }, () => {
        conectarStatus(nome, false);
        if (!encerrado) timer = setTimeout(iniciar, atraso);
        atraso = Math.min(atraso * 2, 30000);
      });
    };
    iniciar();
    return () => { encerrado = true; clearTimeout(timer); cancelar(); };
  };
  return {
    ouvirEstado: ouvir("estado", doc(base.db, "player", "estado"), (s) => s.exists() ? s.data() : null),
    ouvirFila: ouvir("fila", query(collection(base.db, "fila"), where("status", "==", "na_fila")), (s) => s.docs.map((d) => ({ ...d.data(), id: d.id }))),
    ouvirConfig: ouvir("config", doc(base.db, "config", "geral"), (s) => ({ ...base.CONFIG_PADRAO, ...(s.exists() ? s.data() : {}) })),
  };
}

let estado = null;
let fila = [];
let avisoTimer;
let ultimoCorte = "";
const badge = (tipo) => {
  const t = helpers.TIPOS[tipo] || helpers.TIPOS.gratis;
  return criar("span", t.selo, t.curto);
};

function mostrarCorte(corte) {
  if (!corte) return;
  const em = helpers.millis(corte.em);
  const chave = JSON.stringify([em, corte.porApelido, corte.cortadaApelido, corte.tipo]);
  if (chave === ultimoCorte) return;
  ultimoCorte = chave;
  const idade = Date.now() - em;
  if (!em || idade < 0 || idade >= 60000) return;
  const derrubou = corte.tipo === "derrubar";
  $("cut-banner").textContent = `${apelido(corte.porApelido)} ${derrubou ? "derrubou" : "cortou"} a música de ${apelido(corte.cortadaApelido)} ${derrubou ? "⚔️" : "🛡️"}`;
  $("cut-banner").hidden = false;
  clearTimeout(avisoTimer);
  avisoTimer = setTimeout(() => { $("cut-banner").hidden = true; }, 8000);
}

function renderizarAtual() {
  const item = estado?.item;
  $("equalizer").hidden = !item || !$("connection").hidden;
  $("equalizer").classList.toggle("paused", Boolean(estado?.pausado));
  if (!item) {
    $("now-content").replaceChildren(criar("p", "empty-now", "A FILA TÁ VAZIA · PEDE A TUA!"));
    return;
  }
  const song = criar("div", "song");
  const cover = criar("div", "cover");
  const image = criar("img");
  image.alt = `Capa de ${item.titulo || "música"}`;
  image.referrerPolicy = "no-referrer";
  image.addEventListener("error", () => {
    image.classList.add("fallback");
    image.src = "/assets/icone-amarelo.svg";
  }, { once: true });
  image.src = item.thumbUrl || `https://i.ytimg.com/vi/${encodeURIComponent(item.videoId)}/hqdefault.jpg`;
  if (demo) image.classList.add("fallback");
  cover.append(image);
  const info = criar("div", "song-info");
  const requested = criar("p", "requested", "Pedido por ");
  requested.append(criar("strong", "", apelido(item.apelido)));
  info.append(criar("h3", "", item.titulo || "Música sem título"), criar("p", "artist", item.canal || "EsquentaRadio"), requested);
  song.append(cover, info);
  const bottom = criar("div", "now-bottom");
  const progress = criar("div", "progress");
  const times = criar("div", "times");
  const current = criar("span"); current.id = "current-time";
  times.append(current, criar("span", "", item.duracaoSeg ? helpers.mmss(item.duracaoSeg) : "ao vivo"));
  const track = criar("div", "track"); track.id = "music-track";
  track.setAttribute("role", "progressbar"); track.setAttribute("aria-label", `Progresso de ${item.titulo}`); track.setAttribute("aria-valuemin", "0");
  if (item.duracaoSeg) track.setAttribute("aria-valuemax", item.duracaoSeg);
  const bar = criar("span"); bar.id = "music-progress"; track.append(bar);
  progress.append(times, track);
  bottom.append(badge(item.tipo), progress);
  $("now-content").replaceChildren(song, bottom);
}

function renderizarFila() {
  fila = helpers.ordenarFila(fila.filter((it) => it.status === "na_fila"));
  $("queue-count").textContent = `${fila.length} na fila`;
  const linhas = fila.slice(0, 5).map((item, i) => {
    const li = criar("li");
    const info = criar("div");
    const meta = criar("p", "queue-meta");
    meta.append(criar("span", "", apelido(item.apelido)), badge(item.tipo));
    info.append(criar("h3", "queue-title", item.titulo || "Música sem título"), meta);
    li.append(criar("span", "position", String(i + 1).padStart(2, "0")), info, criar("span", "wait"));
    return li;
  });
  $("queue").replaceChildren(...(linhas.length ? linhas : [criar("li", "empty-queue", "Teu pedido pode ser o próximo.")]));
}

function atualizarTempos() {
  if (estado?.item && $("current-time")) {
    const atual = helpers.tempoAtual(estado);
    $("current-time").textContent = helpers.mmss(atual);
    $("music-track").setAttribute("aria-valuenow", Math.round(atual));
    $("music-progress").style.transform = `scaleX(${estado.item.duracaoSeg ? Math.min(1, Math.max(0, atual / estado.item.duracaoSeg)) : 0})`;
  }
  const esperas = helpers.esperas(estado, fila);
  document.querySelectorAll(".wait").forEach((el, i) => { el.textContent = helpers.esperaTexto(esperas[i]); });
}

let tentativas = 0;
async function iniciarDados() {
  try {
    const fonte = demo ? fonteDemo() : await fonteReal();
    conectarStatus("inicializacao", true);
    fonte.ouvirEstado((valor) => { estado = valor; renderizarAtual(); mostrarCorte(estado?.ultimoCorte); atualizarTempos(); });
    fonte.ouvirFila((valor) => { fila = valor; renderizarFila(); atualizarTempos(); });
    fonte.ouvirConfig((config) => {
      const bonus = Number.isFinite(Number(config.bonusCadastro)) ? Number(config.bonusCadastro) : 10;
      $("bonus").textContent = `1 crédito = R$ 1 · ganha ${bonus} créditos no cadastro`;
      $("free-effect").textContent = `Vai pro fim da fila · 1 a cada ${Number(config.minutosEntreGratis) || 5} min`;
    });
  } catch {
    conectarStatus("inicializacao", false);
    setTimeout(iniciarDados, Math.min(30000, 2000 * 2 ** Math.min(tentativas++, 4)));
  }
}
addEventListener("offline", () => { conectarStatus("rede", false); });
addEventListener("online", () => { conectarStatus("rede", true); });
iniciarDados();
setInterval(atualizarTempos, 500);

// O navegador pode negar wake lock; o telão continua funcionando e tenta de novo ao voltar à aba.
let wakeLock;
async function manterTelaAcesa() {
  if (!navigator.wakeLock || document.visibilityState !== "visible" || wakeLock) return;
  try {
    wakeLock = await navigator.wakeLock.request("screen");
    wakeLock.addEventListener("release", () => { wakeLock = null; });
  } catch { /* Recurso opcional, depende do dispositivo e de contexto seguro. */ }
}
manterTelaAcesa();
document.addEventListener("visibilitychange", manterTelaAcesa);
