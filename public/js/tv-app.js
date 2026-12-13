// Telão: mostra o que está tocando, a fila e o QR para o cliente entrar. Só leitura.
import { ouvirFila, ouvirConfig } from "./fb.js";
import { qrSvg, esc } from "./base.js";

// Endereço público do app (o QR aponta para ele).
const URL_APP = "https://calebeevangelista.github.io/jukebox-digital/";
const tv = document.getElementById("tv");
let fila = [];
let config = {};

function desenhar() {
  const atual = fila.find((i) => i.status === "tocando");
  const proximas = fila.filter((i) => i.status === "na_fila").slice(0, 6);
  tv.innerHTML = `
    <section class="agora">
      <h1>Tocando agora</h1>
      ${atual ? `
        <img src="${esc(atual.thumbUrl || `https://i.ytimg.com/vi/${atual.videoId}/mqdefault.jpg`)}" alt="">
        <div class="titulo">${esc(atual.titulo)}</div>
        <div class="pedido">pedido por ${esc(atual.apelido || "Cliente")}</div>` : `
        <div class="titulo">Escolhe a próxima!</div>
        <div class="pedido">Pelo QR ao lado, na sua mão.</div>`}
    </section>
    <aside class="lado">
      <div class="qr">${qrSvg(URL_APP, { margem: 1 })}
        <div>
          <h2>Peça sua música</h2>
          <div class="precos">Grátis: 1 a cada 5 min (fim da fila)<br>
          Topo da fila: <b>1 crédito</b><br>
          1 crédito = R$ 1</div>
        </div>
      </div>
      <section>
        <h2>Próximas · ${fila.filter((i) => i.status === "na_fila").length}</h2>
        ${proximas.length ? `<ol class="fila">${proximas.map((i) => `<li><span class="t">${esc(i.titulo)}</span><span class="tag">${i.custo > 0 ? "topo" : ""}</span></li>`).join("")}</ol>` : `<p class="estado">A fila está livre.</p>`}
      </section>
    </aside>`;
}

ouvirFila((f) => { fila = f; desenhar(); });
ouvirConfig((c) => { config = c; desenhar(); });
desenhar();
