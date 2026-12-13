// Tela do cliente (celular), no visual aprovado: entrar ou criar conta, pedir música, ver a fila, créditos por Pix e WhatsApp.
import { entrar, cadastrar, sair, ouvirEu, ouvirConfig, ouvirFila, ouvirMeusPagamentos, buscarPorNome, lerLink, pedirMusica, criarPix, auth } from "./fb.js";
import { qrSvg, esc, reais, thumb, avisar } from "./base.js";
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

const ICONE = {
  inicio: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>',
  creditos: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v10M9 9.5h4.5a1.5 1.5 0 0 1 0 3H10.5a1.5 1.5 0 0 0 0 3H15"/></svg>',
  perfil: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>',
};
const ABAS = [["inicio", "Início"], ["creditos", "Créditos"], ["perfil", "Perfil"]];
const logo = () => `<a class="logo" href="./" aria-label="EsquentaRadio — início"><img src="./assets/icone-amarelo.svg" width="27" height="27" alt=""><span><b>Esquenta</b>Radio</span></a>`;
const selo = (custo) => custo === 5 ? `<span class="selo selo-derrubar">Derrubar</span>`
  : custo === 3 ? `<span class="selo selo-agora">Tocar agora</span>`
  : custo > 0 ? `<span class="selo selo-topo">Topo</span>` : `<span class="selo selo-gratis">Grátis</span>`;
const capaDe = (v) => `<span class="capa"><img src="${esc(v.thumbUrl || thumb(v.videoId))}" alt="" onerror="this.remove()">${esc(String(v.titulo || "♫").trim().charAt(0).toUpperCase())}</span>`;

let eu = undefined;          // undefined = carregando; null = sem login
let config = {};
let fila = [];
let pagamentos = [];
let resultados = [];
let ultimoPix = null;
let entradaAba = "entrar";   // aba da tela de entrada
let aba = "inicio";          // aba principal logada
let uidTela = null;          // uid da casca montada
let pararPagamentos = null;
let codigoEnviado = false;   // já mandamos um código nesta sessão

// ---------- entrada ----------
function telaCarregando() {
  app.innerHTML = `<div class="carregamento" role="status"><img src="./assets/icone-amarelo.svg" width="54" height="54" alt=""><p>Preparando sua noite…</p></div>`;
}

function telaEntrar() {
  uidTela = null;
  app.innerHTML = `
  <section class="boas-vindas">
    <img class="logo-oficial" src="./assets/logo-amarelo.svg" alt="EsquentaRadio">
    <h1>Sua música, sua noite</h1>
    <p class="introducao">Escolha a trilha da noite no Esquenta do Povo. Peça sua música e acompanhe a fila.</p>
    <div class="abas-entrada" role="tablist">
      <button type="button" role="tab" data-entrada="entrar" aria-selected="${entradaAba === "entrar"}">Entrar</button>
      <button type="button" role="tab" data-entrada="criar" aria-selected="${entradaAba === "criar"}">Criar conta</button>
    </div>
    ${entradaAba === "entrar" ? `
    <form id="f-entrar" class="form-perfil">
      <label>E-mail<input class="campo" name="email" type="email" autocomplete="email" required></label>
      <label>Senha<input class="campo" name="senha" type="password" autocomplete="current-password" required></label>
      <button class="btn btn-primario largura-total" type="submit">Entrar</button>
    </form>` : `
    <form id="f-criar" class="form-perfil">
      <label>Apelido<input class="campo" name="apelido" maxlength="20" required placeholder="aparece na fila"></label>
      <label>E-mail<input class="campo" name="email" type="email" autocomplete="email" required></label>
      <label>Senha<input class="campo" name="senha" type="password" minlength="6" autocomplete="new-password" required placeholder="mínimo 6 caracteres"></label>
      <label>WhatsApp<input class="campo" name="whatsapp" type="tel" required placeholder="(83) 99999-8888"></label>
      <p class="ajuda-senha">Você ganha <b>10 créditos</b> quando confirmar seu WhatsApp. Já pode pedir música enquanto isso.</p>
      <button class="btn btn-primario largura-total" type="submit">Criar conta</button>
    </form>`}
    <p class="rodape-privacidade">Ao entrar, você concorda com o uso da sua conta para pedir músicas.</p>
  </section>`;
}

function telaEntradaErro(titulo, texto) {
  app.innerHTML = `<section class="boas-vindas"><h1>${esc(titulo)}</h1><p class="introducao">${esc(texto)}</p><button class="btn btn-primario largura-total" type="button" data-acao="sair">Sair da conta</button></section>`;
}

// ---------- casca logada ----------
function telaPrincipal() {
  uidTela = eu.uid;
  app.innerHTML = `
  <header class="cabecalho">${logo()}<div class="carteira"><span class="moeda" aria-hidden="true">◉</span><span><b id="saldo-header">0</b> créditos</span><button class="recarregar" type="button" data-aba="creditos">Recarregar</button></div></header>
  <main id="conteudo"></main>
  <nav class="navegacao" aria-label="Navegação principal">${ABAS.map(([k, n]) => `<button type="button" data-aba="${k}" aria-current="${aba === k ? "page" : "false"}">${ICONE[k]}${n}</button>`).join("")}</nav>`;
  renderConteudo();
  renderSaldo();
}

function renderConteudo() {
  const c = document.getElementById("conteudo");
  if (!c) return;
  document.querySelectorAll(".navegacao [data-aba]").forEach((b) => b.setAttribute("aria-current", b.dataset.aba === aba ? "page" : "false"));
  if (aba === "inicio") {
    c.innerHTML = `
      <div id="validacao"></div>
      <section id="agora" aria-label="Tocando agora"></section>
      <div class="gratis-faixa"><b>1 música grátis</b> a cada 5 minutos. Ela vai para o fim da fila.</div>
      <form id="f-busca" class="busca" role="search">
        <label class="sr-only" for="termo-busca">Buscar música ou colar link do YouTube</label>
        <input id="termo-busca" name="q" type="search" required maxlength="300" placeholder="Buscar música ou colar link do YouTube" autocomplete="off">
        <button type="submit" aria-label="Buscar música">→</button>
      </form>
      <section id="resultados" aria-label="Resultados da busca" aria-live="polite"></section>
      <div class="secao-cabecalho"><h3>Fila ao vivo <span id="fila-total"></span></h3></div>
      <div id="fila" class="lista"></div>`;
    renderWhats(); renderAgora(); renderResultados(); renderFila();
  } else if (aba === "creditos") {
    c.innerHTML = `
      <section class="saldo-card"><p>Seu saldo</p><div class="saldo-valor" id="saldo-grande">0 <small>créditos</small></div><p>1 crédito = R$ 1. Um crédito de Topo ou um pulo custa menos que um lanche.</p></section>
      <div id="pix-bloco"></div>
      <div class="secao-cabecalho"><h3>Seus pagamentos</h3></div>
      <div id="pagamentos" class="lista"></div>`;
    renderPix(); renderPagamentos(); renderSaldo();
  } else if (aba === "perfil") {
    c.innerHTML = `
      <section class="perfil-card">
        <div class="avatar">${esc(String(eu.apelido || "?").charAt(0).toUpperCase())}</div>
        <h2>${esc(eu.apelido || "Você")}</h2>
        <p>${esc(eu.email || "")}</p>
        <p>WhatsApp final ${esc(String(eu.whatsapp || "").slice(-4))} · ${eu.whatsappVerificado ? "confirmado" : "pendente"}</p>
      </section>
      <div id="validacao"></div>
      <button class="btn btn-perigo largura-total" type="button" data-acao="sair">Sair da conta</button>`;
    renderWhats();
  }
}

// ---------- partes que se atualizam sozinhas ----------
function renderSaldo() {
  const n = eu?.uid ? (eu.creditos ?? 0) : 0;
  const h = document.getElementById("saldo-header"); if (h) h.textContent = n;
  const g = document.getElementById("saldo-grande"); if (g) g.innerHTML = `${n} <small>créditos</small>`;
}

function renderWhats() {
  const el = document.getElementById("validacao");
  if (!el) return;
  if (!eu || eu.whatsappVerificado) { el.innerHTML = ""; return; }
  const bonus = eu.bonusPendente ?? 10;
  const final = String(eu.whatsapp || "").slice(-4);
  const cabeca = `<div class="rotulo">WHATSAPP</div><h2>Confirme e ganhe ${bonus} créditos</h2>`;
  if (!WHATSAPP_CODIGO_URL) {
    el.innerHTML = `<section class="cartao destaque-validar">${cabeca}<p>Passa no caixa com o celular: o atendente confirma e os créditos entram na hora.</p></section>`;
    return;
  }
  el.innerHTML = `<section class="cartao destaque-validar">${cabeca}
    <p>${codigoEnviado ? `Digita o código de 6 números que chegou no WhatsApp final ${esc(final)}.` : `Vamos mandar um código de 6 números para o WhatsApp final ${esc(final)}.`}</p>
    ${codigoEnviado ? `
      <form id="f-codigo" class="form-validar">
        <input class="campo codigo-zap" name="codigo" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000" required>
        <button class="btn btn-primario" type="submit">Confirmar</button>
      </form>
      <button type="button" class="btn btn-fantasma" data-acao="enviarCodigo">Reenviar código</button>` : `
      <button type="button" class="btn btn-primario largura-total" data-acao="enviarCodigo">Mandar código</button>`}
  </section>`;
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

function renderAgora() {
  const el = document.getElementById("agora");
  if (!el) return;
  const tocando = fila.find((i) => i.status === "tocando");
  if (!tocando) {
    el.innerHTML = `<div class="agora"><div class="rotulo">TOCANDO AGORA</div><p class="estado">O som está entre músicas. Escolha a próxima!</p></div>`;
    return;
  }
  el.innerHTML = `<article class="agora">
    <div class="agora-topo"><div class="rotulo"><span class="equalizador" aria-hidden="true"><i></i><i></i><i></i><i></i></span>TOCANDO AGORA</div>${selo(tocando.custo)}</div>
    <div class="agora-corpo">${capaDe(tocando)}<div class="texto-musica"><h2 class="nome-musica">${esc(tocando.titulo)}</h2><div class="canal">${esc(tocando.canal || "")}</div><div class="quem">pedido por <b>@${esc(tocando.apelido || "")}</b></div></div></div>
  </article>`;
}

function renderResultados() {
  const el = document.getElementById("resultados");
  if (!el) return;
  if (!resultados.length) { el.innerHTML = ""; return; }
  el.innerHTML = resultados.map((v, i) => `
    <article class="resultado">
      ${capaDe(v)}
      <div class="texto-musica"><strong class="nome-musica">${esc(v.titulo)}</strong><div class="canal">${esc(v.canal || "")}</div></div>
      <div class="acoes-pedido">
        <button type="button" class="btn" data-acao="pedir" data-tipo="gratis" data-i="${i}">Grátis</button>
        <button type="button" class="btn btn-fantasma" data-acao="pedir" data-tipo="topo" data-i="${i}">Topo · 1</button>
        <button type="button" class="btn btn-fantasma" data-acao="pedir" data-tipo="tocarAgora" data-i="${i}">Agora · 3</button>
        <button type="button" class="btn btn-fantasma" data-acao="pedir" data-tipo="derrubar" data-i="${i}">Derrubar · 5</button>
      </div>
    </article>`).join("");
}

function renderFila() {
  renderAgora();
  const el = document.getElementById("fila");
  if (!el) return;
  const na = fila.filter((i) => i.status !== "tocando");
  const total = document.getElementById("fila-total"); if (total) total.textContent = na.length ? `· ${na.length} na espera` : "";
  if (!na.length) { el.innerHTML = `<p class="estado">A fila está livre. Escolhe a próxima!</p>`; return; }
  el.innerHTML = na.map((i, n) => `
    <div class="fila-linha ${i.uid === eu?.uid ? "minha" : ""}">
      <span class="posicao">${n + 1}</span>
      ${capaDe(i)}
      <div class="texto-musica"><div class="nome-musica">${esc(i.titulo)}</div><div class="canal">${esc(i.canal || "")}${i.uid === eu?.uid ? ' <span class="voce">você</span>' : ""}</div></div>
      <div class="fila-direita">${selo(i.custo)}<small>${esc(i.apelido || "")}</small></div>
    </div>`).join("");
}

function renderPix() {
  const el = document.getElementById("pix-bloco");
  if (!el) return;
  if (!config.pixHabilitado || !config.pixChave) {
    el.innerHTML = `<section class="recarga cartao"><h3>Comprar créditos</h3><p class="pix-aviso">Compre no caixa: dinheiro, cartão ou Pix direto com o atendente.</p></section>`;
    return;
  }
  const max = Number(config.pixMaximo) || 200;
  el.innerHTML = `
    <section class="recarga cartao">
      <h3>Recarregar por Pix</h3>
      <div class="pacotes">${[5, 10, 20, 50].map((v) => `<button type="button" class="pacote" data-acao="valor" data-v="${v}"><span class="valor-pacote">${v}</span><small>créditos</small><b>${reais(v)}</b></button>`).join("")}</div>
      <form id="f-pix" class="form-perfil">
        <label class="valor-livre">Quantos créditos?<input class="campo" name="creditos" type="number" min="1" max="${max}" inputmode="numeric" required></label>
        <button class="btn btn-primario largura-total" type="submit">Gerar Pix</button>
      </form>
      ${ultimoPix ? `
        <div class="pix-corpo">
          <div class="qr-pix">${qrSvg(ultimoPix.qrCode, { margem: 1 })}</div>
          <div class="pix-dados"><div><p>Valor</p><b>${reais(ultimoPix.valor)}</b></div><div><p>Créditos</p><b>${ultimoPix.creditos}</b></div></div>
          <ol class="pix-passos"><li>Pague pelo app do banco (Pix Copia e Cola).</li><li>Mostre o comprovante no caixa: os créditos entram na hora.</li></ol>
          <button type="button" class="btn btn-fantasma largura-total" data-acao="copiar">Copiar código Pix</button>
        </div>` : ""}
    </section>`;
}

function renderPagamentos() {
  const el = document.getElementById("pagamentos");
  if (!el) return;
  if (!pagamentos.length) { el.innerHTML = `<p class="estado">Nenhum pagamento ainda.</p>`; return; }
  const rotulo = { pendente: "aguardando o caixa", pago: "pago", cancelado: "cancelado", expirado: "vencido" };
  el.innerHTML = pagamentos.slice(0, 20).map((p) => `
    <div class="${p.status === "pendente" ? "pix-pendente" : "transacao"}">
      <span class="transacao-icone" aria-hidden="true">◉</span>
      <div class="transacao-texto">${p.creditos} créditos · ${reais(p.valor)}<time>${esc(rotulo[p.status] || p.status)}</time></div>
    </div>`).join("");
}

// ---------- dados ----------
function montarTela() {
  if (eu === undefined) return telaCarregando();
  if (!eu) return telaEntrar();
  if (eu.erro) return telaEntradaErro("Não consegui carregar sua conta", eu.erro);
  if (eu.sem_perfil) {
    return telaEntradaErro(
      eu.admin ? "Essa conta é do balcão" : "Seu perfil ainda não está pronto",
      eu.admin ? "Ela não é de cliente, então não pede música. Saia e entre com uma conta de cliente." : "Se a tela não mudar em alguns segundos, saia e entre de novo.");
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
  if (!u) { pararPagamentos?.(); pararPagamentos = null; pagamentos = []; uidTela = null; aba = "inicio"; }
  montarTela();
});
ouvirConfig((c) => { config = c; if (eu?.uid) renderPix(); });
ouvirFila((f) => { fila = f; renderFila(); });

// ---------- ações ----------
app.addEventListener("click", async (ev) => {
  const t = ev.target.closest("[data-aba],[data-acao],[data-entrada]");
  if (!t) return;
  if (t.dataset.entrada) { entradaAba = t.dataset.entrada; telaEntrar(); return; }
  if (t.dataset.aba) { aba = t.dataset.aba; renderConteudo(); return; }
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
