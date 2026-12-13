// Balcão (administrador), no visual aprovado: entra com a conta da equipe, toca a fila no PC,
// confirma Pix e dinheiro, valida WhatsApp, vende créditos e ajusta configurações.
import { entrar, sair, ouvirEu, ouvirConfig, ouvirFila, ouvirTodosPagamentos, ouvirUsuarios, confirmarPagamento, cancelarPagamento, validarWhatsapp, ajustarCreditos, vetarItem, tocarProxima, salvarConfig } from "./fb.js";
import { esc, reais, thumb, avisar } from "./base.js";

const app = document.getElementById("app");
const ERROS = { "auth/invalid-credential": "E-mail ou senha errados.", "auth/too-many-requests": "Muitas tentativas. Espera uns minutos.", "permission-denied": "Sua conta não tem permissão para isso." };
const msg = (e) => ERROS[e?.code] || e?.message || "Não deu certo. Tenta de novo.";

let eu = undefined, config = {}, fila = [], pagamentos = [], usuarios = [];
let aba = "fila", buscaCliente = "", clienteAberto = null;
let ytPronto = false, yt = null, idCarregado = null, somLigado = false;
let pararTudo = [];
const CONTEUDO = () => document.getElementById("conteudo");

// ---------- entrada ----------
function telaEntrar() {
  app.innerHTML = `
  <section class="login-wrap">
    <form id="f-entrar" class="cartao login-card">
      <div class="brand"><img src="../assets/icone-amarelo.svg" alt=""><span>Esquenta<span>Radio</span></span></div>
      <p class="eyebrow">ADM · BALCÃO</p>
      <h1 class="titulo">O som da casa<br><span class="amarelo">começa aqui.</span></h1>
      <p class="mudo">Entre com a conta da equipe para abrir o painel.</p>
      <label>E-mail<input class="campo" name="email" type="email" autocomplete="username" required></label>
      <label>Senha<input class="campo" name="senha" type="password" autocomplete="current-password" required minlength="6"></label>
      <button class="btn btn-primario" type="submit">Entrar no balcão</button>
    </form>
  </section>`;
}

function telaNaoAdmin() {
  app.innerHTML = `<section class="login-wrap"><div class="cartao login-card">
    <p class="eyebrow">ACESSO</p>
    <h1 class="titulo">Essa conta não é do balcão</h1>
    <p class="mudo">Peça ao dono para cadastrar seu e-mail na equipe.</p>
    <button class="btn btn-fantasma" type="button" data-acao="sair">Sair</button></div></section>`;
}

// ---------- casca do painel ----------
const ABAS = [["fila", "≋", "Fila e player"], ["clientes", "♙", "Clientes"], ["pagamentos", "◇", "Pagamentos"], ["ajustes", "☷", "Ajustes"]];

function esqueleto() {
  app.innerHTML = `
  <header class="top">
    <div class="brand"><img src="../assets/icone-amarelo.svg" alt=""><span>Esquenta<span>Radio</span></span></div>
    <span class="tag-adm">ADM · Balcão</span>
    <div class="stat" id="player-status">◌ Aguardando som</div>
    <div class="spacer"></div>
    <div class="op"><div class="avatar" id="operador-iniciais">ADM</div><div><b id="quem">Operador</b><small>Equipe do balcão</small></div></div>
  </header>
  <nav class="side" aria-label="Seções do painel">
    ${ABAS.map(([k, ic, n]) => `<button class="nav" type="button" data-aba="${k}" aria-current="${aba === k ? "page" : "false"}"><span aria-hidden="true">${ic}</span>${n}${k === "pagamentos" ? ` <i id="pend-badge" class="bdg" hidden></i>` : ""}</button>`).join("")}
    <div class="spacer"></div>
    <button class="nav" type="button" data-acao="sair"><span aria-hidden="true">⇥</span>Sair</button>
  </nav>
  <main>
    <section id="bloco-player" class="tab" aria-label="Player da casa">
      <div class="cartao playcol">
        <div class="player">
          <div id="yt"></div>
          <div id="som-overlay" class="som-overlay" hidden><span>O balcão está pronto.</span><button class="btn btn-primario" type="button" data-acao="som">◖)) Abrir o som</button><small>Um clique para liberar o áudio neste computador</small></div>
        </div>
        <div class="np-top"><div class="np-info"><h1 id="tocando-titulo">Nenhuma música tocando</h1><p id="tocando-sub" class="mudo">A fila está livre.</p></div></div>
        <div class="controls" id="controles"></div>
      </div>
    </section>
    <div id="conteudo" class="tab"></div>
  </main>`;
  document.getElementById("quem").textContent = eu.apelido || eu.email || "";
  desenharAba();
}

function desenharAba() {
  document.querySelectorAll(".side [data-aba]").forEach((b) => b.setAttribute("aria-current", b.dataset.aba === aba ? "page" : "false"));
  const bloco = document.getElementById("bloco-player");
  if (bloco) bloco.hidden = aba !== "fila";
  if (!CONTEUDO()) return;
  if (aba === "fila") return desenharFila();
  if (aba === "pagamentos") return desenharPagamentos();
  if (aba === "clientes") return desenharClientes();
  if (aba === "ajustes") return desenharAjustes();
}

// ---------- fila e player ----------
const emTocando = () => fila.find((i) => i.status === "tocando") || null;
const proximaNaFila = () => fila.find((i) => i.status === "na_fila") || null;
const rotuloCusto = (custo) => (custo === 5 ? "derrubar" : custo === 3 ? "tocar agora" : custo > 0 ? "topo" : "grátis");
const seloCusto = (custo) => custo === 5 ? `<span class="selo selo-derrubar">Derrubar</span>` : custo === 3 ? `<span class="selo selo-agora">Tocar agora</span>` : custo > 0 ? `<span class="selo selo-topo">Topo</span>` : `<span class="selo selo-gratis">Grátis</span>`;

function atualizarResumo() {
  const atual = emTocando(), prox = proximaNaFila();
  const t = document.getElementById("tocando-titulo"), s = document.getElementById("tocando-sub");
  if (t) t.textContent = atual ? atual.titulo : "Nenhuma música tocando";
  if (s) s.textContent = atual ? `pedido por ${atual.apelido || "—"} · ${rotuloCusto(atual.custo)}` : "A fila está livre.";
  const st = document.getElementById("player-status");
  if (st) st.textContent = atual ? "▶ Tocando" : somLigado ? "◌ Aguardando fila" : "◌ Aguardando som";
  const ov = document.getElementById("som-overlay"); if (ov) ov.hidden = somLigado;
  const c = document.getElementById("controles");
  if (c) c.innerHTML = [
    !atual && prox && somLigado ? `<button class="btn btn-primario" type="button" data-acao="proxima">Tocar próxima</button>` : "",
    atual ? `<button class="btn btn-fantasma" type="button" data-acao="pular">Pular ▷|</button>` : "",
  ].join("");
}

function desenharFila() {
  atualizarResumo();
  const c = CONTEUDO();
  c.innerHTML = `
  <section class="cartao queue">
    <div class="q-head"><h2>Fila</h2><span class="count tnum">${fila.length}</span></div>
    <p class="order">Ordem automática: <b>Derrubar</b> › <b>Tocar agora</b> › <b>Topo</b> › <b>Grátis</b> · dentro de cada tipo, quem pagou primeiro</p>
    ${fila.length ? fila.map((i, n) => `
      <div class="linha">
        <span class="posicao">${i.status === "tocando" ? "▶" : n + 1}</span>
        <div class="meio"><strong>${esc(i.titulo)}</strong><small>${esc(i.apelido || "")} · ${seloCusto(i.custo)}</small></div>
        ${i.custo > 0 ? `<button class="btn btn-perigo" type="button" data-acao="vetar" data-id="${i.id}" data-reembolso="1">Vetar e devolver</button>` : ""}
        <button class="btn btn-perigo" type="button" data-acao="vetar" data-id="${i.id}" data-reembolso="0">Vetar</button>
      </div>`).join("") : `<p class="mudo">Ninguém pediu ainda. Quando um cliente pedir, aparece aqui.</p>`}
    <p class="q-foot">Vetar um pedido pago devolve os créditos na hora.</p>
  </section>`;
  atualizarPlayer();
}

function carregarYT() {
  if (window.YT?.Player) return iniciarYT();
  const s = document.createElement("script");
  s.src = "https://www.youtube.com/iframe_api";
  document.head.appendChild(s);
  window.onYouTubeIframeAPIReady = iniciarYT;
}

function iniciarYT() {
  if (yt || !document.getElementById("yt")) return;
  yt = new YT.Player("yt", {
    height: "100%", width: "100%", playerVars: { playsinline: 1, rel: 0, modestbranding: 1 },
    events: {
      onReady: () => { ytPronto = true; atualizarPlayer(); },
      onStateChange: (ev) => { if (ev.data === 0) acabou(); },
      onError: () => { erroDeVideo(); },
    },
  });
}

function atualizarPlayer() {
  atualizarResumo();
  const atual = emTocando();
  if (!atual) { if (ytPronto && idCarregado) { yt.stopVideo(); idCarregado = null; } return; }
  if (!somLigado || !ytPronto) return;
  if (idCarregado !== atual.id) { idCarregado = atual.id; yt.loadVideoById(atual.videoId); }
}

async function acabou() {
  const atual = emTocando();
  if (!atual) return;
  await tocarProxima(atual, proximaNaFila()).catch((e) => avisar(msg(e), "erro"));
}

async function erroDeVideo() {
  const atual = emTocando();
  if (!atual) return;
  avisar(`Vídeo não tocou: ${atual.titulo}. Devolvendo o crédito e seguindo.`, "erro", 5000);
  try { await vetarItem(atual, eu.uid, true); } catch (e) { avisar(msg(e), "erro"); }
}

// ---------- pagamentos ----------
function desenharPagamentos() {
  const pend = pagamentos.filter((p) => p.status === "pendente" || p.status === "expirado");
  atualizarBadge(pend.length);
  CONTEUDO().innerHTML = `
  <section class="cartao pend-box">
    <div class="pend-head"><h3>Pix para confirmar</h3><span class="count tnum">${pend.length}</span></div>
    <p class="mudo">Confira o valor no app do banco antes de confirmar. Só então os créditos entram.</p>
    ${pend.length ? pend.map((p) => `
      <div class="pend-row">
        <div class="pend-quem"><strong>${esc(p.apelido || "—")}</strong><small>WhatsApp ${esc(p.whatsapp || "—")}</small></div>
        <div class="pend-valor"><b>${reais(p.valor)}</b><small>${p.creditos} créditos · ${p.metodo === "pix" ? "Pix" : esc(p.metodo)}${p.status === "expirado" ? " · vencido" : ""}</small></div>
        <div class="pend-acoes"><button class="btn btn-primario" type="button" data-acao="confirmar" data-id="${p.id}">Confirmar recebido</button><button class="btn btn-perigo" type="button" data-acao="cancelar" data-id="${p.id}">Cancelar</button></div>
      </div>`).join("") : `<p class="mudo">Nenhum pagamento esperando. Quando o cliente gerar um Pix, ele aparece aqui.</p>`}
  </section>
  <h3 class="hist-titulo">Histórico</h3>
  <div class="cartao table-wrap"><table><thead><tr><th>Cliente</th><th>Créditos</th><th>Valor</th><th>Status</th></tr></thead><tbody>${pagamentos.slice(0, 60).map((p) => `
    <tr><td>${esc(p.apelido || "—")}</td><td>${p.creditos} cr</td><td>${reais(p.valor)}</td><td><span class="badge">${esc(p.status)}</span></td></tr>`).join("")}</tbody></table></div>`;
}

function atualizarBadge(n) {
  const b = document.getElementById("pend-badge");
  if (!b) return;
  b.hidden = !n;
  b.textContent = String(n);
  document.title = n ? `(${n}) EsquentaRadio · Balcão` : "EsquentaRadio · Balcão";
}

// ---------- clientes ----------
function desenharClientes() {
  const q = buscaCliente.trim().toLowerCase();
  const lista = usuarios.filter((u) => !q || `${u.apelido} ${u.email} ${u.whatsapp}`.toLowerCase().includes(q)).slice(0, 80);
  CONTEUDO().innerHTML = `
  <section class="section-head"><div><p class="eyebrow">QUEM PEDE O SOM</p><h2>Clientes</h2></div>
    <input id="busca-cliente" class="campo busca" type="search" placeholder="Apelido, e-mail ou WhatsApp" aria-label="Buscar cliente" value="${esc(buscaCliente)}"></section>
  <p class="mudo">${usuarios.length} clientes cadastrados.</p>
  <section class="cartao list">
    ${lista.map((u) => `
      <div class="list-row" data-acao="abrir" data-uid="${u.uid}">
        <div class="meio"><strong>${esc(u.apelido || "—")}</strong><small>${esc(u.email || "")} · ${esc(u.whatsapp || "sem WhatsApp")}</small></div>
        <span class="badge ${u.whatsappVerificado ? "ok" : "nao"}">${u.whatsappVerificado ? "WhatsApp ok" : "WhatsApp pendente"}</span>
        <strong>${u.creditos ?? 0} cr</strong>
      </div>
      ${clienteAberto === u.uid ? painelCliente(u) : ""}`).join("") || `<p class="mudo">Ninguém encontrado.</p>`}
  </section>`;
}

function painelCliente(u) {
  return `<div class="painel-cliente">
    ${!u.whatsappVerificado ? `<div class="pend-row"><span>Confere o WhatsApp com o cliente antes de validar.</span><button class="btn btn-primario" type="button" data-acao="validar" data-uid="${u.uid}">Validar WhatsApp (+${u.bonusPendente ?? 0} cr)</button></div>` : ""}
    <div class="venda-form">
      <strong>Vender créditos</strong>
      <input class="campo" type="number" min="1" id="venda-qtd" placeholder="créditos" inputmode="numeric">
      <select class="campo" id="venda-metodo"><option value="dinheiro">dinheiro</option><option value="pix">pix</option><option value="cartao">cartão</option></select>
      <button class="btn btn-primario" type="button" data-acao="vender" data-uid="${u.uid}">Registrar venda</button>
    </div>
    <div class="venda-form">
      <strong>Ajuste manual</strong>
      <input class="campo" type="number" id="ajuste-qtd" placeholder="ex: 5 ou -2" inputmode="numeric">
      <input class="campo" id="ajuste-obs" placeholder="motivo" maxlength="80">
      <button class="btn btn-fantasma" type="button" data-acao="ajustar" data-uid="${u.uid}">Aplicar</button>
    </div>
  </div>`;
}

// ---------- ajustes ----------
function desenharAjustes() {
  CONTEUDO().innerHTML = `
  <section class="cartao" style="max-width:560px">
    <h2>Pix e preços</h2>
    <form id="f-config" class="form-perfil">
      <label class="consentimento"><input type="checkbox" name="pixHabilitado" ${config.pixHabilitado ? "checked" : ""}> Pix manual ligado</label>
      <label>Chave Pix (CPF, e-mail ou celular)<input class="campo" name="pixChave" value="${esc(config.pixChave || "")}" maxlength="77"></label>
      <label>Nome do recebedor (até 25)<input class="campo" name="pixNome" maxlength="25" value="${esc(config.pixNome || "")}"></label>
      <label>Cidade (até 15)<input class="campo" name="pixCidade" maxlength="15" value="${esc(config.pixCidade || "")}"></label>
      <label>Máximo de créditos por Pix<input class="campo" name="pixMaximo" type="number" min="1" max="1000" value="${Number(config.pixMaximo) || 200}"></label>
      <button class="btn btn-primario" type="submit">Salvar</button>
    </form>
    <p class="mudo">Preços fixos: grátis (1 a cada 5 min), topo 1 crédito, tocar agora 3, derrubar 5.</p>
  </section>`;
}

// ---------- dados ----------
async function iniciar() {
  pararTudo.forEach((f) => f?.()); pararTudo = [];
  pararTudo.push(ouvirConfig((c) => { config = c; if (aba === "ajustes") desenharAba(); }));
  pararTudo.push(ouvirFila((f) => {
    fila = f;
    if (aba === "fila") desenharFila(); else atualizarPlayer();
    // Com o som ligado, o PC emenda a próxima sozinho (ex.: depois de um corte).
    if (somLigado && !emTocando() && proximaNaFila()) tocarProxima(null, proximaNaFila()).catch(() => {});
  }));
  pararTudo.push(ouvirTodosPagamentos((p) => { pagamentos = p; if (aba === "pagamentos") desenharPagamentos(); else atualizarBadge(p.filter((x) => x.status === "pendente" || x.status === "expirado").length); }));
  pararTudo.push(ouvirUsuarios((u) => { usuarios = u; if (aba === "clientes") desenharClientes(); }));
}

ouvirEu((u) => {
  eu = u;
  if (!u) { pararTudo.forEach((f) => f?.()); pararTudo = []; telaEntrar(); return; }
  if (u.erro) { app.innerHTML = `<p class="estado">Não consegui carregar: ${esc(u.erro)}</p>`; return; }
  if (!u.admin) return telaNaoAdmin();
  if (!CONTEUDO()) { esqueleto(); iniciar(); carregarYT(); }
  desenharAba();
});

// ---------- ações ----------
app.addEventListener("submit", async (ev) => {
  const f = ev.target;
  ev.preventDefault();
  const d = Object.fromEntries(new FormData(f));
  const bot = f.querySelector("button[type=submit]");
  if (bot) bot.disabled = true;
  try {
    if (f.id === "f-entrar") await entrar(d.email.trim(), d.senha);
    else if (f.id === "f-config") {
      await salvarConfig({ pixHabilitado: !!f.pixHabilitado.checked, pixChave: d.pixChave.trim(), pixNome: d.pixNome.trim(), pixCidade: d.pixCidade.trim(), pixMaximo: Math.min(1000, Math.max(1, Number(d.pixMaximo) || 200)) });
      avisar("Configurações salvas.");
    }
  } catch (e) { avisar(msg(e), "erro"); }
  finally { if (bot) bot.disabled = false; }
});

app.addEventListener("input", (ev) => { if (ev.target.id === "busca-cliente") { buscaCliente = ev.target.value; desenharClientes(); document.getElementById("busca-cliente")?.focus(); } });

app.addEventListener("click", async (ev) => {
  const t = ev.target.closest("[data-aba],[data-acao]");
  if (!t) return;
  if (t.dataset.aba) { aba = t.dataset.aba; desenharAba(); return; }
  const acao = t.dataset.acao;
  try {
    if (acao === "sair") { await sair(); return; }
    if (acao === "som") { somLigado = true; atualizarPlayer(); desenharFila(); return; }
    if (acao === "proxima") { await tocarProxima(null, proximaNaFila()); return; }
    if (acao === "pular") { await tocarProxima(emTocando(), proximaNaFila()); return; }
    if (acao === "vetar") {
      const item = fila.find((i) => i.id === t.dataset.id);
      if (!item) return;
      const reembolso = t.dataset.reembolso === "1";
      if (!confirm(`Tirar "${item.titulo}" da fila?${reembolso ? ` Devolve ${item.custo} crédito(s) para ${item.apelido}.` : ""}`)) return;
      await vetarItem(item, eu.uid, reembolso);
      if (item.status === "tocando") await tocarProxima(null, proximaNaFila());
      return;
    }
    if (acao === "confirmar") {
      const p = pagamentos.find((x) => x.id === t.dataset.id);
      if (!p) return;
      if (!confirm(`Confirmar que recebeu ${reais(p.valor)} de ${p.apelido}? Credita ${p.creditos} créditos.`)) return;
      await confirmarPagamento(p, eu.uid);
      avisar(`${p.creditos} créditos entraram na conta de ${p.apelido}.`);
      return;
    }
    if (acao === "cancelar") {
      const p = pagamentos.find((x) => x.id === t.dataset.id);
      if (!p || !confirm(`Cancelar o pagamento de ${p.apelido}?`)) return;
      await cancelarPagamento(p, eu.uid);
      return;
    }
    if (acao === "abrir") { const uid = t.dataset.uid; clienteAberto = clienteAberto === uid ? null : uid; desenharClientes(); return; }
    if (acao === "validar") {
      const u = usuarios.find((x) => x.uid === t.dataset.uid);
      if (!u || !confirm(`Confirmar que o WhatsApp ${u.whatsapp} é de ${u.apelido}? Libera ${u.bonusPendente ?? 0} créditos.`)) return;
      await validarWhatsapp(u, eu.uid);
      avisar("WhatsApp validado e bônus liberado.");
      return;
    }
    if (acao === "vender") {
      const u = usuarios.find((x) => x.uid === t.dataset.uid);
      const qtd = Math.trunc(Number(document.getElementById("venda-qtd").value));
      const metodo = document.getElementById("venda-metodo").value;
      if (!u || !(qtd >= 1 && qtd <= 10000)) return avisar("Informe quantos créditos (1 a 10.000).", "erro");
      if (!confirm(`Registrar venda de ${qtd} créditos (${metodo}) para ${u.apelido}? Recebeu R$ ${qtd},00?`)) return;
      await ajustarCreditos(u.uid, qtd, "compra_" + metodo, eu.uid);
      avisar(`${qtd} créditos para ${u.apelido}.`);
      return;
    }
    if (acao === "ajustar") {
      const u = usuarios.find((x) => x.uid === t.dataset.uid);
      const n = Math.trunc(Number(document.getElementById("ajuste-qtd").value));
      const obs = document.getElementById("ajuste-obs").value.trim();
      if (!u || !n) return avisar("Informe um valor diferente de zero.", "erro");
      if ((u.creditos || 0) + n < 0) return avisar("O saldo não pode ficar negativo.", "erro");
      if (!obs) return avisar("Escreve o motivo do ajuste.", "erro");
      if (!confirm(`Aplicar ${n > 0 ? "+" : ""}${n} créditos para ${u.apelido}? Motivo: ${obs}`)) return;
      await ajustarCreditos(u.uid, n, "ajuste", eu.uid, obs);
      avisar("Ajuste feito.");
      return;
    }
  } catch (e) { avisar(msg(e), "erro"); }
});
