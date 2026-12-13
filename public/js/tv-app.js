// Telão: anúncios sem som, o que está tocando, a fila e o QR para o cliente entrar. Só leitura.
import { ouvirFila } from "./fb.js";
import { qrSvg, esc, thumb } from "./base.js";

// Endereço público do app (o QR aponta para ele).
const URL_APP = "https://calebeevangelista.github.io/jukebox-digital/";
const $ = (id) => document.getElementById(id);
let fila = [];

// Anúncios: só imagem, sem som (vídeo entra aqui depois, sempre mudo).
const slides = [
  { url: "../assets/logo-principal-noite.svg", fundo: "#121110", cor: "#FFFFFF", duracaoSeg: 8, descricao: "Esquenta do Povo · Noite" },
  { url: "../assets/logo-amarelo.svg", fundo: "#FFC400", cor: "#121110", duracaoSeg: 8, descricao: "Esquenta do Povo · Amarelo" },
  { url: "../assets/logo-barril.svg", fundo: "#2B1A10", cor: "#FFFFFF", duracaoSeg: 8, descricao: "Esquenta do Povo · Barril" },
];

function iniciarAnuncios() {
  const els = slides.map((s) => {
    const el = document.createElement("div");
    el.className = "slide logo";
    el.style.background = s.fundo;
    const img = document.createElement("img");
    img.src = s.url; img.alt = s.descricao; img.draggable = false;
    el.append(img);
    $("slides").append(el);
    const dot = document.createElement("span"); dot.className = "dot"; $("dots").append(dot);
    return el;
  });
  let i = 0;
  let inicio = performance.now();
  const mostrar = () => {
    els.forEach((el, n) => { el.classList.toggle("active", n === i); el.setAttribute("aria-hidden", String(n !== i)); $("dots").children[n].classList.toggle("active", n === i); });
    $("advert").style.color = slides[i].cor;
    $("ad-count").textContent = `${String(i + 1).padStart(2, "0")}/${String(slides.length).padStart(2, "0")}`;
    inicio = performance.now();
  };
  const passo = (t) => {
    const progresso = Math.min((t - inicio) / (slides[i].duracaoSeg * 1000), 1);
    $("ad-progress").style.transform = `scaleX(${progresso})`;
    if (progresso >= 1) { i = (i + 1) % slides.length; mostrar(); }
    requestAnimationFrame(passo);
  };
  mostrar();
  requestAnimationFrame(passo);
}

function ajustarPalco() {
  $("stage").style.setProperty("--stage-scale", Math.min(innerWidth / 1920, innerHeight / 1080));
}

function desenhar() {
  const atual = fila.find((x) => x.status === "tocando");
  const espera = fila.filter((x) => x.status === "na_fila");
  $("now-content").innerHTML = atual ? `
    <div class="song">
      <div class="cover"><img src="${esc(atual.thumbUrl || thumb(atual.videoId))}" alt="" onerror="this.remove()"></div>
      <div class="song-info">
        <h3>${esc(atual.titulo)}</h3>
        <div class="artist">${esc(atual.canal || "")}</div>
        <div class="requested">pedido por <strong>${esc(atual.apelido || "Cliente")}</strong></div>
      </div>
    </div>` : `<p class="empty-now">A FILA TÁ VAZIA · PEDE A TUA!</p>`;
  $("queue-count").textContent = `${espera.length} na fila`;
  $("queue").innerHTML = espera.length
    ? espera.slice(0, 5).map((x, n) => `
      <li>
        <span class="position">${n + 1}</span>
        <span class="queue-title">${esc(x.titulo)}</span>
        <span class="queue-meta"><span>${esc(x.apelido || "")}</span>${x.custo > 0 ? '<span class="selo selo-topo">Topo</span>' : ""}</span>
      </li>`).join("")
    : `<li class="empty-queue">Teu pedido pode ser o próximo.</li>`;
}

ajustarPalco();
addEventListener("resize", ajustarPalco);
$("qr").innerHTML = qrSvg(URL_APP, { margem: 1 });
iniciarAnuncios();
ouvirFila((f) => { fila = f; desenhar(); });
desenhar();
