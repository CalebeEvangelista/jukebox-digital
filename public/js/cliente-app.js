// Tela do cliente (celular): entrar ou criar conta, pedir música, ver a fila, recarregar por Pix.
import { entrar, cadastrar, sair, ouvirEu, ouvirConfig, ouvirFila, ouvirMeusPagamentos, buscarPorNome, lerLink, pedirMusica, criarPix, CUSTO } from "./fb.js";
import { qrSvg, esc, reais, thumb, avisar } from "./base.js";
import { auth } from "./fb.js";
import { WHATSAPP_CODIGO_URL } from "./config.js";

const app = document.getElementById("app");
const ERROS = {
  "auth/invalid-credential": "E-mail ou senha errados.",
  "auth/wrong-password": "Senha errada.",
  "auth/user-not-found": "Não achei conta com esse e-mail.",
  "auth/invalid-email": "Esse e-mail não parece válido.",
  "auth/email-already-in-use": "Esse e-mail já tem conta. Use Entrar.",
  "auth/weak-password": "A senha precisa de pelo menos 6 caracteres.",
  "auth/too-many-requests": "Muitas tentativas. Espera uns minutos.",
  "auth/network-request-failed": "Sem internet. Confere o sinal.",
};
const msg = (e) => ERROS[e?.code] || e?.message || "Não deu certo agora. Tenta de novo.";

let eu = undefined;          // undefined = carregando; null = sem login
let config = {};
let fila = [];
let pagamentos = [];
let resultados = [];
let ultimoPix = null;
let aba = "entrar";
let uidTela = null;          // uid da tela montada (evita reconstruir a cada atualização de saldo)
let pararPagamentos = null;
let codigoEnviado = false;   // já mandamos um código nesta sessão

// ---------- telas ----------
function telaCarregando() {
  app.innerHTML = `<div class="carregamento" role="status"><img src="./assets/icone-amarelo.svg" width="54" height="54" alt=""><p>Preparando sua noite…</p></div>`;
}

function telaEntrar() {
  uidTela = null;
  app.innerHTML = `
  <section class="entrada">
    <img class="logo" src="./assets/logo-amarelo.svg" alt="EsquentaRadio" height="44">
    <h1>Sua música, sua noite</h1>
    <div class="abas" role="tablist">
      <button type="button" role="tab" data-aba="entrar" aria-selected="${aba === "entrar"}">Entrar</button>
      <button type="button" role="tab" data-aba="criar" aria-selected="${aba === "criar"}">Criar conta</button>
    </div>
    ${aba === "entrar" ? `
    <form id="f-entrar" class="form">
      <label>E-mail<input name="email" type="email" autocomplete="email" required></label>
      <label>Senha<input name="senha" type="password" autocomplete="current-password" required></label>
      <button class="botao" type="submit">Entrar</button>
    </form>` : `
    <form id="f-criar" class="form">
      <label>Apelido<input name="apelido" maxlength="20" required placeholder="aparece na fila"></label>
      <label>E-mail<input name="email" type="email" autocomplete="email" required></label>
      <label>Senha<input name="senha" type="password" minlength="6" autocomplete="new-password" required placeholder="mínimo 6 caracteres"></label>
      <label>WhatsApp<input name="whatsapp" type="tel" required placeholder="(83) 99999-8888"></label>
      <p class="ajuda">Você ganha <b>10 créditos</b> quando o caixa validar seu WhatsApp. Já pode pedir música enquanto isso.</p>
      <button class="botao" type="submit">Criar conta</button>
    </form>`}
  </section>`;
}

function telaPrincipal() {
  uidTela = eu.uid;
  app.innerHTML = `
  <header class="topo">
    <img src="./assets/logo-amarelo.svg" alt="EsquentaRadio" height="30">
    <span class="saldo" id="saldo"></span>
  </header>
  <main class="conteudo">
    <section class="card" id="card-whats"></section>
    <section class="card">
      <h2>Peça sua música</h2>
      <form id="f-busca" class="busca">
        <input name="q" maxlength="120" placeholder="Nome da música ou link do YouTube" aria-label="Nome da música ou link do YouTube">
        <button class="botao" type="submit">Buscar</button>
      </form>
      <div id="resultados"></div>
    </section>
    <section class="card"><h2>Na fila</h2><div id="fila"></div></section>
    <section class="card" id="card-pix"></section>
    <section class="card"><h2>Seus pagamentos</h2><div id="pagamentos"></div></section>
    <p class="rodape"><button type="button" class="link" data-acao="sair">Sair da conta</button></p>
  </main>`;
  renderSaldo(); renderWhats(); renderResultados(); renderFila(); renderPix(); renderPagamentos();
}

// ---------- partes que se atualizam sozinhas ----------
function renderSaldo() {
  const el = document.getElementById("saldo");
  if (el && eu?.uid) el.textContent = `${eu.creditos ?? 0} créditos`;
}

function renderWhats() {
  const el = document.getElementById("card-whats");
  if (!el) return;
  if (!eu || eu.whatsappVerificado) { el.hidden = true; el.innerHTML = ""; return; }
  el.hidden = false;
  const bonus = eu.bonusPendente ?? 10;
  if (!WHATSAPP_CODIGO_URL) {
    el.innerHTML = `<h2>Confirme seu WhatsApp e ganhe ${bonus} créditos</h2>
      <p class="ajuda">Passa no caixa com o celular: o atendente confirma e os créditos entram na hora.</p>`;
    return;
  }
  const final = String(eu.whatsapp || "").slice(-4);
  el.innerHTML = `<h2>Confirme seu WhatsApp e ganhe ${bonus} créditos</h2>
    <p class="ajuda">${codigoEnviado
      ? `Digita o código de 6 números que chegou no WhatsApp final ${esc(final)}.`
      : `Vamos mandar um código de 6 números para o WhatsApp final ${esc(final)}.`}</p>
    ${codigoEnviado ? `
      <form id="f-codigo" class="inline">
        <input name="codigo" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000" required style="max-width:170px;letter-spacing:.3em;font-size:1.3rem">
        <button class="botao" type="submit">Confirmar</button>
      </form>
      <button type="button" class="link" data-acao="enviarCodigo">Reenviar código</button>` : `
      <button type="button" class="botao" data-acao="enviarCodigo">Mandar código</button>`}`;
}

async function chamarCodigo(caminho, corpo = {}) {
  const token = await auth.currentUser.getIdToken();
  const r = await fetch(WHATSAPP_CODIGO_URL + caminho, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
    body: JSON.stringify(corpo),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.erro || "Não deu certo agora. Tenta de novo.");
  return j;
}

function renderResultados() {
  const el = document.getElementById("resultados");
  if (!el) return;
  if (!resultados.length) { el.innerHTML = ""; return; }
  el.innerHTML = resultados.map((v, i) => `
    <article class="resultado">
      <img src="${esc(v.thumbUrl || thumb(v.videoId))}" alt="" width="96" height="54">
      <div class="info"><strong>${esc(v.titulo)}</strong><small>${esc(v.canal)}</small></div>
      <div class="acoes">
        <button type="button" class="botao pequeno" data-acao="pedir" data-tipo="gratis" data-i="${i}">Grátis</button>
        <button type="button" class="botao pequeno secundario" data-acao="pedir" data-tipo="topo" data-i="${i}">Topo · 1</button>
        <button type="button" class="botao pequeno secundario" data-acao="pedir" data-tipo="tocarAgora" data-i="${i}">Tocar agora · 3</button>
        <button type="button" class="botao pequeno secundario" data-acao="pedir" data-tipo="derrubar" data-i="${i}">Derrubar · 5</button>
      </div>
    </article>`).join("");
}

const rotuloCusto = (custo) => (custo === 5 ? "derrubar" : custo === 3 ? "tocar agora" : custo > 0 ? "topo" : "grátis");

function renderFila() {
  const el = document.getElementById("fila");
  if (!el) return;
  if (!fila.length) { el.innerHTML = `<p class="ajuda">A fila está livre. Escolhe a próxima!</p>`; return; }
  el.innerHTML = `<ol class="fila">${fila.map((i) => `
    <li class="${i.status === "tocando" ? "tocando" : ""} ${i.uid === eu?.uid ? "minha" : ""}">
      <span class="tag">${i.status === "tocando" ? "tocando" : rotuloCusto(i.custo)}</span>
      <span class="titulo">${esc(i.titulo)}</span>
      <small>${esc(i.apelido || "")}</small>
    </li>`).join("")}</ol>`;
}

function renderPix() {
  const el = document.getElementById("card-pix");
  if (!el || !eu?.uid) return;
  if (!config.pixHabilitado || !config.pixChave) {
    el.innerHTML = `<h2>Comprar créditos</h2><p class="ajuda">1 crédito = R$ 1. Compre no caixa: dinheiro, cartão ou Pix direto com o atendente.</p>`;
    return;
  }
  const max = Number(config.pixMaximo) || 200;
  el.innerHTML = `
    <h2>Recarregar por Pix</h2>
    <p class="ajuda">1 crédito = R$ 1. Escolha quanto quer. Depois de pagar, mostre o comprovante no caixa: os créditos entram na hora.</p>
    <form id="f-pix" class="pix-form">
      <div class="chips">${[5, 10, 20, 50].map((v) => `<button type="button" class="chip" data-acao="valor" data-v="${v}">${v}</button>`).join("")}</div>
      <label>Créditos<input name="creditos" type="number" min="1" max="${max}" inputmode="numeric" required></label>
      <button class="botao" type="submit">Gerar Pix</button>
    </form>
    ${ultimoPix ? `
      <div class="pix-qr">
        <div class="qr">${qrSvg(ultimoPix.qrCode, { margem: 1 })}</div>
        <p><b>${reais(ultimoPix.valor)}</b> · ${ultimoPix.creditos} créditos</p>
        <p class="ajuda">Pague pelo app do banco (Pix Copia e Cola) e mostre no caixa.</p>
        <button type="button" class="botao secundario" data-acao="copiar">Copiar código Pix</button>
      </div>` : ""}`;
}

function renderPagamentos() {
  const el = document.getElementById("pagamentos");
  if (!el) return;
  if (!pagamentos.length) { el.innerHTML = `<p class="ajuda">Nenhum pagamento ainda.</p>`; return; }
  const rotulo = { pendente: "aguardando o caixa", pago: "pago", cancelado: "cancelado", expirado: "vencido" };
  el.innerHTML = `<ul class="pagamentos">${pagamentos.slice(0, 20).map((p) => `
    <li><span>${p.creditos} créditos · ${reais(p.valor)}</span><span class="status ${p.status}">${rotulo[p.status] || p.status}</span></li>`).join("")}</ul>`;
}

// ---------- dados ----------
function montarTela() {
  if (eu === undefined) return telaCarregando();
  if (!eu) return telaEntrar();
  if (eu.erro) { app.innerHTML = `<p class="estado">Não consegui carregar sua conta: ${esc(eu.erro)}</p>`; return; }
  if (eu.sem_perfil) {
    app.innerHTML = `<section class="entrada" style="max-width:380px;margin:40px auto;text-align:center">
      <h1>${eu.admin ? "Essa conta é do balcão" : "Seu perfil ainda não está pronto"}</h1>
      <p class="ajuda">${eu.admin ? "Ela não é de cliente, então não pede música. Saia e entre com uma conta de cliente (ou crie uma com outro e-mail)." : "Se a tela não mudar em alguns segundos, saia e entre de novo."}</p>
      <button class="botao" type="button" data-acao="sair">Sair da conta</button>
    </section>`;
    return;
  }
  if (uidTela !== eu.uid) telaPrincipal();
  else { renderSaldo(); renderWhats(); }
}

ouvirEu((u) => {
  eu = u;
  if (u?.uid && uidTela !== u.uid) {
    pararPagamentos?.();
    pararPagamentos = ouvirMeusPagamentos(u.uid, (lista) => { pagamentos = lista; renderPagamentos(); });
  }
  if (!u) { pararPagamentos?.(); pararPagamentos = null; pagamentos = []; uidTela = null; }
  montarTela();
});
ouvirConfig((c) => { config = c; if (eu?.uid) renderPix(); });
ouvirFila((f) => { fila = f; renderFila(); });

// ---------- ações ----------
app.addEventListener("click", async (ev) => {
  const t = ev.target.closest("[data-aba],[data-acao]");
  if (!t) return;
  if (t.dataset.aba) { aba = t.dataset.aba; telaEntrar(); return; }
  const acao = t.dataset.acao;
  if (acao === "sair") { await sair(); avisar("Até a próxima!"); return; }
  if (acao === "enviarCodigo") {
    t.disabled = true;
    try {
      const r = await chamarCodigo("/codigo/enviar");
      if (r.jaValidado) return;
      codigoEnviado = true;
      avisar("Código enviado no seu WhatsApp.");
      renderWhats();
    } catch (e) { avisar(e.message, "erro", 5000); }
    finally { t.disabled = false; }
    return;
  }
  if (acao === "valor") { const f = document.querySelector("#f-pix input[name=creditos]"); if (f) f.value = t.dataset.v; return; }
  if (acao === "copiar") {
    try { await navigator.clipboard.writeText(ultimoPix.qrCode); avisar("Código Pix copiado. Cola no app do banco."); }
    catch { avisar("Não consegui copiar. Seleciona o código e copia.", "erro"); }
    return;
  }
  if (acao === "pedir") {
    const v = resultados[Number(t.dataset.i)];
    if (!v) return;
    const tipo = t.dataset.tipo;
    const tocando = fila.find((i) => i.status === "tocando") || null;
    if (tipo === "derrubar" && tocando && tocando.custo > 3 && !confirm("A música que está tocando custou 5 créditos e não pode ser derrubada. Sua música entra logo depois dela. Continuar?")) return;
    t.disabled = true;
    try {
      const { cortou } = await pedirMusica(eu, v, tipo, tocando);
      avisar(cortou ? "Sua música entrou agora!" : tipo === "gratis" ? "Pedido no fim da fila!" : "Pedido na frente da fila!");
      resultados = []; renderResultados();
    } catch (e) { avisar(msg(e), "erro"); }
    finally { t.disabled = false; }
  }
});

app.addEventListener("submit", async (ev) => {
  const f = ev.target;
  ev.preventDefault();
  const d = Object.fromEntries(new FormData(f));
  const bot = f.querySelector("button[type=submit]");
  bot.disabled = true;
  try {
    if (f.id === "f-codigo") {
      const r = await chamarCodigo("/codigo/validar", { codigo: d.codigo });
      codigoEnviado = false;
      avisar(r.bonus ? `WhatsApp confirmado! ${r.bonus} créditos entraram.` : "WhatsApp confirmado!");
    }
    else if (f.id === "f-entrar") await entrar(d.email.trim(), d.senha);
    else if (f.id === "f-criar") { await cadastrar(d); avisar("Conta criada! Já pode pedir música."); }
    else if (f.id === "f-busca") {
      const q = d.q.trim();
      resultados = /youtu/.test(q) ? [await lerLink(q)] : await buscarPorNome(q);
      if (!resultados.length) avisar("Não achei nada com esse nome. Tenta o link do vídeo.", "erro");
      renderResultados();
    } else if (f.id === "f-pix") {
      ultimoPix = await criarPix({ usuario: eu, creditos: d.creditos, config });
      renderPix();
    }
  } catch (e) { avisar(msg(e), "erro"); }
  finally { bot.disabled = false; }
});

telaCarregando();
