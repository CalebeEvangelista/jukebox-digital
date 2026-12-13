// Balcão (administrador): entra com a conta de admin, toca a fila no PC, confirma Pix e dinheiro,
// valida WhatsApp, vende créditos e ajusta configurações.
import { entrar, sair, ouvirEu, ouvirConfig, ouvirFila, ouvirTodosPagamentos, ouvirUsuarios, confirmarPagamento, cancelarPagamento, validarWhatsapp, ajustarCreditos, vetarItem, tocarProxima, salvarConfig } from "./fb.js";
import { esc, reais, thumb, avisar } from "./base.js";

const app = document.getElementById("app");
const ERROS = { "auth/invalid-credential": "E-mail ou senha errados.", "auth/too-many-requests": "Muitas tentativas. Espera uns minutos.", "permission-denied": "Sua conta não tem permissão para isso." };
const msg = (e) => ERROS[e?.code] || e?.message || "Não deu certo. Tenta de novo.";

let eu = undefined, config = {}, fila = [], pagamentos = [], usuarios = [];
let aba = "fila", buscaCliente = "", clienteAberto = null;
let ytPronto = false, yt = null, idCarregado = null, somLigado = false;
let pararTudo = [];
const PERTO = () => document.getElementById("conteudo");

// ---------- tela de entrada ----------
function telaEntrar() {
  app.innerHTML = `
  <section class="entrada" style="max-width:380px;margin:40px auto">
    <img class="logo" src="../assets/logo-amarelo.svg" alt="EsquentaRadio" height="40">
    <h1>Balcão</h1>
    <p class="ajuda" style="text-align:center">Entre com a conta da equipe.</p>
    <form id="f-entrar" class="form">
      <label>E-mail<input name="email" type="email" autocomplete="username" required></label>
      <label>Senha<input name="senha" type="password" autocomplete="current-password" required></label>
      <button class="botao" type="submit">Entrar</button>
    </form>
  </section>`;
}

function telaNaoAdmin() {
  app.innerHTML = `<section class="entrada" style="max-width:420px;margin:40px auto;text-align:center">
    <h1>Essa conta não é do balcão</h1>
    <p class="ajuda">Peça ao dono para cadastrar seu e-mail na equipe.</p>
    <button class="botao secundario" data-acao="sair">Sair</button></section>`;
}

function esqueleto() {
  app.innerHTML = `
  <header class="adm-top">
    <div style="display:flex;align-items:center;gap:12px"><img src="../assets/logo-amarelo.svg" alt="EsquentaRadio" height="30"><strong>Balcão</strong><span class="badge" id="pend-badge" hidden></span></div>
    <div class="inline"><span class="pequeno-txt" id="quem"></span><button class="link" data-acao="sair">Sair</button></div>
  </header>
  <nav class="abas-adm" role="tablist">
    <button data-aba="fila" aria-selected="${aba==="fila"}">Fila e player</button>
    <button data-aba="pagamentos" aria-selected="${aba==="pagamentos"}">Pagamentos</button>
    <button data-aba="clientes" aria-selected="${aba==="clientes"}">Clientes</button>
    <button data-aba="ajustes" aria-selected="${aba==="ajustes"}">Ajustes</button>
  </nav>
  <section id="bloco-player" class="card" style="margin-top:14px">
    <div class="grade" style="grid-template-columns:1.2fr 1fr">
      <div><div class="player"><div id="yt"></div></div></div>
      <div id="resumo-player"></div>
    </div>
  </section>
  <div id="conteudo" style="margin-top:14px"></div>`;
  document.getElementById("quem").textContent = eu.apelido || eu.email || "";
  desenharAba();
}

function desenharAba() {
  document.querySelectorAll(".abas-adm button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.aba === aba)));
  const bloco = document.getElementById("bloco-player");
  if (bloco) bloco.hidden = aba !== "fila";
  const c = PERTO();
  if (!c) return;
  if (aba === "fila") return desenharFila();
  if (aba === "pagamentos") return desenharPagamentos();
  if (aba === "clientes") return desenharClientes();
  if (aba === "ajustes") return desenharAjustes();
}

// ---------- fila e player ----------
const emTocando = () => fila.find((i) => i.status === "tocando") || null;
const proximaNaFila = () => fila.find((i) => i.status === "na_fila") || null;

const rotuloCusto = (custo) => (custo === 5 ? "derrubar" : custo === 3 ? "tocar agora" : custo > 0 ? "topo" : "grátis");

function desenharFila() {
  const atual = emTocando();
  const prox = proximaNaFila();
  const resumo = document.getElementById("resumo-player");
  if (resumo) resumo.innerHTML = `
      <h2>Tocando agora</h2>
      <p class="agora">${atual ? esc(atual.titulo) : "Nada tocando"}</p>
      <p class="pequeno-txt">${atual ? `pedido por ${esc(atual.apelido || "—")}` : "A fila está livre."}</p>
      <div class="inline" style="margin-top:10px">
        ${!somLigado ? `<button class="botao" data-acao="som">Ligar o som deste PC</button>` : ""}
        ${!atual && prox ? `<button class="botao secundario" data-acao="proxima">Tocar próxima</button>` : ""}
        ${atual ? `<button class="botao secundario" data-acao="pular">Pular</button>` : ""}
      </div>`;
  PERTO().innerHTML = `
  <div class="grade">
    <section class="card">
      <h2>Fila · ${fila.length}</h2>
      ${fila.length ? fila.map((i, n) => `
        <div class="linha">
          <span class="badge">${i.status === "tocando" ? "tocando" : n + 1}</span>
          <div class="meio"><strong>${esc(i.titulo)}</strong><small>${esc(i.apelido || "")} · ${rotuloCusto(i.custo)}${i.custo ? ` (${i.custo} cr)` : ""}</small></div>
          ${i.custo > 0 ? `<button class="perigo" data-acao="vetar" data-id="${i.id}" data-reembolso="1">Vetar e devolver</button>` : ""}
          <button class="perigo" data-acao="vetar" data-id="${i.id}" data-reembolso="0">Vetar</button>
        </div>`).join("") : `<p class="ajuda">Ninguém pediu ainda.</p>`}
    </section>
  </div>`;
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
  PERTO().innerHTML = `
  <div class="grade">
    <section class="card">
      <h2>Aguardando o caixa · ${pend.length}</h2>
      ${pend.length ? pend.map((p) => `
        <div class="linha">
          <div class="meio"><strong>${esc(p.apelido || "—")}</strong><small>${p.creditos} créditos · ${reais(p.valor)} · ${p.metodo === "pix" ? "Pix" : esc(p.metodo)} ${p.status === "expirado" ? "· vencido" : ""}</small><small>WhatsApp ${esc(p.whatsapp || "—")}</small></div>
          <button class="botao pequeno" data-acao="confirmar" data-id="${p.id}">Confirmar recebido</button>
          <button class="perigo" data-acao="cancelar" data-id="${p.id}">Cancelar</button>
        </div>`).join("") : `<p class="ajuda">Nenhum pagamento esperando. Quando o cliente gerar um Pix, ele aparece aqui.</p>`}
    </section>
    <section class="card">
      <h2>Histórico</h2>
      <table class="tabela"><tbody>${pagamentos.slice(0, 60).map((p) => `
        <tr><td>${esc(p.apelido || "—")}</td><td>${p.creditos} cr</td><td>${reais(p.valor)}</td><td><span class="badge">${esc(p.status)}</span></td></tr>`).join("")}</tbody></table>
    </section>
  </div>`;
}

function atualizarBadge(n) {
  const b = document.getElementById("pend-badge");
  if (!b) return;
  b.hidden = !n;
  b.textContent = `${n} esperando`;
  document.title = n ? `(${n}) EsquentaRadio · Balcão` : "EsquentaRadio · Balcão";
}

// ---------- clientes ----------
function desenharClientes() {
  const q = buscaCliente.trim().toLowerCase();
  const lista = usuarios.filter((u) => !q || `${u.apelido} ${u.email} ${u.whatsapp}`.toLowerCase().includes(q)).slice(0, 80);
  PERTO().innerHTML = `
  <section class="card">
    <div class="inline" style="margin-bottom:10px">
      <input id="busca-cliente" placeholder="Buscar por apelido, e-mail ou WhatsApp" value="${esc(buscaCliente)}" style="flex:1;min-width:220px">
      <span class="pequeno-txt">${usuarios.length} clientes</span>
    </div>
    ${lista.map((u) => `
      <div class="linha" style="cursor:pointer" data-acao="abrir" data-uid="${u.uid}">
        <div class="meio"><strong>${esc(u.apelido || "—")}</strong><small>${esc(u.email || "")} · ${esc(u.whatsapp || "sem WhatsApp")}</small></div>
        <span class="badge ${u.whatsappVerificado ? "ok" : "nao"}">${u.whatsappVerificado ? "WhatsApp ok" : "WhatsApp pendente"}</span>
        <strong>${u.creditos ?? 0} cr</strong>
      </div>
      ${clienteAberto === u.uid ? painelCliente(u) : ""}`).join("") || `<p class="ajuda">Ninguém encontrado.</p>`}
  </section>`;
}

function painelCliente(u) {
  return `<div class="painel-cliente">
    ${!u.whatsappVerificado ? `<div class="inline"><span>Confere o WhatsApp com o cliente antes de validar.</span><button class="botao pequeno" data-acao="validar" data-uid="${u.uid}">Validar WhatsApp (+${u.bonusPendente ?? 0} cr)</button></div>` : ""}
    <div class="inline">
      <strong>Vender créditos</strong>
      <input type="number" min="1" id="venda-qtd" placeholder="créditos" inputmode="numeric">
      <select id="venda-metodo"><option value="dinheiro">dinheiro</option><option value="pix">pix</option><option value="cartao">cartão</option></select>
      <button class="botao pequeno" data-acao="vender" data-uid="${u.uid}">Registrar venda</button>
    </div>
    <div class="inline">
      <strong>Ajuste manual</strong>
      <input type="number" id="ajuste-qtd" placeholder="ex: 5 ou -2" inputmode="numeric">
      <input id="ajuste-obs" placeholder="motivo" maxlength="80">
      <button class="botao pequeno secundario" data-acao="ajustar" data-uid="${u.uid}">Aplicar</button>
    </div>
  </div>`;
}

// ---------- ajustes ----------
function desenharAjustes() {
  PERTO().innerHTML = `
  <section class="card" style="max-width:560px">
    <h2>Pix e preços</h2>
    <form id="f-config" class="form">
      <label class="check"><input type="checkbox" name="pixHabilitado" ${config.pixHabilitado ? "checked" : ""}> Pix manual ligado</label>
      <label>Chave Pix (CPF, e-mail ou celular)<input name="pixChave" value="${esc(config.pixChave || "")}" maxlength="77"></label>
      <label>Nome do recebedor (até 25)<input name="pixNome" maxlength="25" value="${esc(config.pixNome || "")}"></label>
      <label>Cidade (até 15)<input name="pixCidade" maxlength="15" value="${esc(config.pixCidade || "")}"></label>
      <label>Máximo de créditos por Pix<input name="pixMaximo" type="number" min="1" max="1000" value="${Number(config.pixMaximo) || 200}"></label>
      <button class="botao" type="submit">Salvar</button>
    </form>
    <p class="ajuda">Preços fixos: grátis (1 a cada 5 min), topo 1 crédito, tocar agora 3, derrubar 5. Os preços ficam nas regras do Firestore.</p>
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
  if (!document.getElementById("conteudo")) { esqueleto(); iniciar(); carregarYT(); }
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
    if (acao === "som") { somLigado = true; desenharFila(); atualizarPlayer(); return; }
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
