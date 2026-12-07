// Teste de ponta a ponta contra o emulador: node scripts/e2e-emulador.mjs
const P = "demo-esquenta", R = "southamerica-east1";
const AUTH = "http://127.0.0.1:9099", FS = `http://127.0.0.1:8080/v1/projects/${P}/databases/(default)/documents`;
const FN = `http://127.0.0.1:5001/${P}/${R}`;
let falhas = 0; const ok = (c, m) => { console.log(`${c ? "OK  " : "FALHA"} ${m}`); if (!c) falhas++; };
async function j(url, opt = {}) { const r = await fetch(url, opt); const t = await r.text(); try { return { s: r.status, b: JSON.parse(t) }; } catch { return { s: r.status, b: t }; } }
async function conta(email) {
  const r = await j(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=x`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: "senha123", returnSecureToken: true }) });
  return { uid: r.b.localId, token: r.b.idToken, email };
}
async function call(u, nome, data = {}) {
  const r = await j(`${FN}/${nome}`, { method: "POST", headers: { "content-type": "application/json", ...(u ? { authorization: `Bearer ${u.token}` } : {}) }, body: JSON.stringify({ data }) });
  return r.b.error ? { erro: r.b.error } : r.b.result;
}
const val = (v) => typeof v === "string" ? { stringValue: v } : typeof v === "number" ? { integerValue: String(v) } : typeof v === "boolean" ? { booleanValue: v } : Array.isArray(v) ? { arrayValue: { values: v.map(val) } } : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, val(x)])) } };
async function put(path, obj) { return j(`${FS}/${path}`, { method: "PATCH", headers: { authorization: "Bearer owner", "content-type": "application/json" }, body: JSON.stringify({ fields: Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, val(v)])) }) }); }
const des = (f) => f ? Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.stringValue ?? (v.integerValue != null ? Number(v.integerValue) : v.doubleValue ?? v.booleanValue ?? (v.nullValue !== undefined ? null : v.mapValue ? des(v.mapValue.fields) : v.timestampValue ?? v))])) : null;
async function get(path) { const r = await j(`${FS}/${path}`, { headers: { authorization: "Bearer owner" } }); return des(r.b.fields); }
async function getAs(u, path) { return j(`${FS}/${path}`, { headers: u ? { authorization: `Bearer ${u.token}` } : {} }); }
const V = (n) => ({ videoId: `vid${String(n).padStart(8, "0")}`, titulo: `Música ${n}`, canal: "Canal", duracaoSeg: 200, thumbUrl: "" });

// limpar
await fetch(`http://127.0.0.1:8080/emulator/v1/projects/${P}/databases/(default)/documents`, { method: "DELETE" });
await fetch(`${AUTH}/emulator/v1/projects/${P}/accounts`, { method: "DELETE" });

const adm = await conta("adm@esquenta.test"), ana = await conta("ana@t.test"), beto = await conta("beto@t.test"), caio = await conta("caio@t.test");
await put(`admins/${adm.uid}`, { email: adm.email, nome: "Dono" });
ok((await call(adm, "admEntrar")).admin === true, "admEntrar reconhece o ADM");
ok((await call(ana, "admEntrar")).admin === false, "cliente comum não vira ADM");

const sem = await call(ana, "pedir", { ...V(1), tipo: "gratis" });
ok(!!sem.erro, `pedir sem perfil é recusado (${sem.erro?.message})`);
for (const [u, n] of [[ana, "Ana"], [beto, "Beto"], [caio, "Caio"]]) {
  const r = await call(u, "completarPerfil", { apelido: n, whatsapp: "83999998888", nascimento: "1995-05-05", aceitaMarketing: true });
  ok(r.creditos === 10, `${n} completa perfil e ganha 10 créditos (${JSON.stringify(r)})`);
}
const r2 = await call(ana, "completarPerfil", { apelido: "Ana", whatsapp: "83999998888", nascimento: "1995-05-05", aceitaMarketing: false });
ok(r2.creditos === 10, "bônus não é dado duas vezes");

let p = await call(ana, "pedir", { ...V(1), tipo: "gratis" });
ok(p.acao === "tocando", `1º pedido com player vazio toca na hora (${JSON.stringify(p)})`);
let e = await get("player/estado"); const id1 = e?.itemAtualId;
ok(e?.item?.videoId === V(1).videoId, "player/estado aponta a música da Ana");
p = await call(ana, "pedir", { ...V(2), tipo: "gratis" });
ok(!!p.erro, `2º grátis em menos de 5 min recusado: "${p.erro?.message}"`);
p = await call(beto, "pedir", { ...V(3), tipo: "gratis" }); ok(p.acao === "enfileirou", "Beto grátis enfileira");
p = await call(caio, "pedir", { ...V(4), tipo: "topo" }); ok(p.acao === "enfileirou" && p.creditos === 9, `Caio topo enfileira e paga 1 (${JSON.stringify(p)})`);
p = await call(beto, "pedir", { ...V(3), tipo: "topo" }); ok(!!p.erro, `mesmo vídeo já na fila é recusado: "${p.erro?.message}"`);
p = await call(beto, "pedir", { ...V(5), tipo: "agora" }); ok(p.acao === "tocando" && p.creditos === 7, `Beto 3cr corta a grátis da Ana (${JSON.stringify(p)})`);
const it1 = await get(`fila/${id1}`); ok(it1?.status === "cortada", "música da Ana ficou cortada");
e = await get("player/estado"); ok(e?.ultimoCorte != null, "ultimoCorte gravado para avisos/TV");
p = await call(caio, "pedir", { ...V(6), tipo: "agora" }); ok(p.acao === "enfileirou", "3cr não corta outra de 3: entra na fila");
p = await call(ana, "pedir", { ...V(7), tipo: "derrubar" }); ok(p.acao === "tocando" && p.creditos === 5, `Ana 5cr derruba a de 3 (${JSON.stringify(p)})`);
p = await call(caio, "pedir", { ...V(8), tipo: "derrubar" }); ok(p.acao === "enfileirou" && p.creditos === 1, `5 não derruba 5: entra na fila (${JSON.stringify(p)})`);
p = await call(caio, "pedir", { ...V(9), tipo: "derrubar" }); ok(!!p.erro, `saldo insuficiente recusado: "${p.erro?.message}"`);

// ordem da fila: derrubar(Caio V8) > agora(Caio V6) > topo(Caio V4) > gratis(Beto V3)
e = await get("player/estado"); let atual = e.itemAtualId;
const seq = [];
for (let i = 0; i < 4; i++) {
  const r = await call(adm, "playerEvento", { tipo: "fim", itemId: atual });
  e = await get("player/estado"); atual = e.itemAtualId; seq.push(e?.item?.videoId);
}
ok(JSON.stringify(seq) === JSON.stringify([V(8).videoId, V(4).videoId, V(6).videoId, V(3).videoId]), `ordem tocada (5, depois 1 normal pelo limite de 3 pagas seguidas, depois 3, depois grátis): ${seq.join(" > ")}`);
const ev = await call(adm, "playerEvento", { tipo: "fim", itemId: "nao-e-o-atual" });
e = await get("player/estado"); ok(e.itemAtualId === atual, "evento de item antigo é ignorado (idempotente)");

// veto com reembolso
await call(adm, "admAcao", { acao: "creditos", uid: beto.uid, delta: 5, obs: "teste" });
let ub = await get(`usuarios/${beto.uid}`); const antes = ub.creditos;
p = await call(beto, "pedir", { ...V(10), tipo: "topo" });
await call(adm, "admAcao", { acao: "vetar", itemId: p.itemId });
ub = await get(`usuarios/${beto.uid}`); ok(ub.creditos === antes, `veto do ADM devolve o crédito (${antes} → ${ub.creditos})`);
ok(!!(await call(ana, "admAcao", { acao: "pular" })).erro, "cliente não consegue usar admAcao");

// regras do Firestore
ok((await getAs(ana, `usuarios/${beto.uid}`)).s === 403, "cliente não lê perfil de outro cliente");
ok((await getAs(null, "player/estado")).s === 200, "TV lê player/estado sem login");
const w = await j(`${FS}/usuarios/${ana.uid}?updateMask.fieldPaths=creditos`, { method: "PATCH", headers: { authorization: `Bearer ${ana.token}`, "content-type": "application/json" }, body: JSON.stringify({ fields: { creditos: { integerValue: "999" } } }) });
ok(w.s === 403, "cliente não consegue mudar o próprio saldo");

// equipe
const na = await call(adm, "admAdicionar", { email: "funcionario@esquenta.test", nome: "Zé do Caixa" });
ok(na.uid && na.criado === true, `ADM adiciona funcionário por e-mail (${JSON.stringify(na)})`);
console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTUDO OK");
process.exit(falhas ? 1 : 0);
