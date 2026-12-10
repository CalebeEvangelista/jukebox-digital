'use strict';

// Banco local do EsquentaRadio: documentos em memória, gravados num arquivo SQLite.
// Imita a parte da API do Firestore que as regras usam (collection/doc/where/orderBy/limit,
// runTransaction, batch), então o código da fila continua o mesmo que passou nos testes.
// Um processo só, transações em fila: nunca há duas escrevendo ao mesmo tempo.
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { EventEmitter } = require('node:events');

const mudancas = new EventEmitter();
mudancas.setMaxListeners(0);
let sql = null;
let store = new Map();
const clone = (v) => (v === undefined ? undefined : structuredClone(v));
const colecaoDe = (caminho) => caminho.split('/')[0];

function abrir(arquivo = process.env.BANCO || path.join(__dirname, '..', 'dados', 'esquentaradio.db')) {
  const { DatabaseSync } = require('node:sqlite');
  if (arquivo !== ':memory:') fs.mkdirSync(path.dirname(arquivo), { recursive: true });
  sql = new DatabaseSync(arquivo);
  sql.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; CREATE TABLE IF NOT EXISTS docs (caminho TEXT PRIMARY KEY, dados TEXT NOT NULL)');
  store = new Map(sql.prepare('SELECT caminho, dados FROM docs').all().map((r) => [r.caminho, JSON.parse(r.dados)]));
  return store.size;
}
function garantirAberto() { if (!sql) abrir(); }

const ALFABETO = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
function novoId(tamanho = 20) {
  let s = '';
  for (const b of randomBytes(tamanho)) s += ALFABETO[b % ALFABETO.length];
  return s;
}

function comparar(a, b) { return a < b ? -1 : a > b ? 1 : 0; }
const OPERADORES = {
  '==': (v, x) => v === x,
  '!=': (v, x) => v !== x && v !== undefined,
  '>=': (v, x) => v != null && v >= x,
  '<=': (v, x) => v != null && v <= x,
  '>': (v, x) => v != null && v > x,
  '<': (v, x) => v != null && v < x,
};

function snapshot(ref) {
  garantirAberto();
  const valor = store.get(ref.path);
  return { ref, id: ref.id, exists: store.has(ref.path), data: () => clone(valor) };
}

class Query {
  constructor(nome, filtros = [], ordens = [], max = Infinity) { Object.assign(this, { nome, filtros, ordens, max }); }
  where(campo, op, valor) {
    if (!OPERADORES[op]) throw new Error(`Operador não suportado: ${op}`);
    return new Query(this.nome, [...this.filtros, [campo, op, valor]], this.ordens, this.max);
  }
  orderBy(campo, dir = 'asc') { return new Query(this.nome, this.filtros, [...this.ordens, [campo, dir]], this.max); }
  limit(max) { return new Query(this.nome, this.filtros, this.ordens, max); }
  doc(id = novoId()) { return new Ref(`${this.nome}/${id}`); }
  /** Leitura síncrona (usada pelas escutas em tempo real): lista de { ...dados, id }. */
  lerAgora() {
    garantirAberto();
    const prefixo = `${this.nome}/`;
    let linhas = [];
    for (const [p, v] of store) {
      if (p.startsWith(prefixo) && p.indexOf('/', prefixo.length) === -1 && this.filtros.every(([k, op, x]) => OPERADORES[op](v[k], x))) linhas.push([p, v]);
    }
    linhas.sort((a, b) => {
      for (const [k, dir] of this.ordens) { const c = comparar(a[1][k], b[1][k]); if (c) return dir === 'desc' ? -c : c; }
      return a[0].localeCompare(b[0]);
    });
    if (Number.isFinite(this.max)) linhas = linhas.slice(0, this.max);
    return linhas.map(([p, v]) => ({ ...clone(v), id: p.slice(prefixo.length) }));
  }
  async get() {
    const docs = this.lerAgora().map(({ id }) => snapshot(new Ref(`${this.nome}/${id}`)));
    return { docs, empty: !docs.length, size: docs.length };
  }
}

class Ref {
  constructor(p) { this.path = p; this.id = p.split('/').at(-1); }
  async get() { return snapshot(this); }
  lerAgora() { garantirAberto(); const v = store.get(this.path); return v === undefined ? null : { ...clone(v), id: this.id }; }
  create(v) { return escrever([['create', this, v]]); }
  set(v, opts) { return escrever([['set', this, v, opts]]); }
  update(v) { return escrever([['update', this, v]]); }
  delete() { return escrever([['delete', this]]); }
}

// Aplica um conjunto de escritas de uma vez (tudo ou nada), no arquivo e na memória.
function aplicar(writes) {
  garantirAberto();
  const novos = new Map();
  const ler = (p) => (novos.has(p) ? novos.get(p) : store.get(p));
  for (const [op, ref, v, opts] of writes) {
    const atual = ler(ref.path);
    if (op === 'create' && atual !== undefined) throw Object.assign(new Error('Documento já existe.'), { code: 'already-exists' });
    if (op === 'update' && atual === undefined) throw Object.assign(new Error('Documento não encontrado.'), { code: 'not-found' });
    if (op === 'delete') novos.set(ref.path, undefined);
    else novos.set(ref.path, clone(op === 'update' || opts?.merge ? { ...(atual || {}), ...v } : v));
  }
  if (!novos.size) return;
  const gravar = sql.prepare('INSERT INTO docs (caminho, dados) VALUES (?, ?) ON CONFLICT(caminho) DO UPDATE SET dados = excluded.dados');
  const apagar = sql.prepare('DELETE FROM docs WHERE caminho = ?');
  sql.exec('BEGIN');
  try {
    for (const [p, v] of novos) { if (v === undefined) apagar.run(p); else gravar.run(p, JSON.stringify(v)); }
    sql.exec('COMMIT');
  } catch (e) { sql.exec('ROLLBACK'); throw e; }
  for (const [p, v] of novos) { if (v === undefined) store.delete(p); else store.set(p, v); }
  mudancas.emit('mudou', new Set([...novos.keys()].map(colecaoDe)));
}

let fila = Promise.resolve();
function serializar(tarefa) {
  const rodada = fila.then(tarefa);
  fila = rodada.catch(() => {});
  return rodada;
}
function escrever(writes) { return serializar(async () => aplicar(writes)); }

function escritor() {
  const writes = [];
  return {
    writes,
    async get(alvo) {
      if (writes.length) throw new Error('Leitura depois de escrita na mesma transação.');
      return alvo.get();
    },
    create(ref, v) { writes.push(['create', ref, clone(v)]); return this; },
    set(ref, v, opts) { writes.push(['set', ref, clone(v), opts]); return this; },
    update(ref, v) { writes.push(['update', ref, clone(v)]); return this; },
    delete(ref) { writes.push(['delete', ref]); return this; },
  };
}

const db = {
  collection: (nome) => new Query(nome),
  batch() { const e = escritor(); e.commit = () => escrever(e.writes); return e; },
  // A função roda inteira dentro da fila: leituras e escritas veem o mesmo estado.
  runTransaction: (fn) => serializar(async () => { const tx = escritor(); const r = await fn(tx); aplicar(tx.writes); return r; }),
};
const ref = (colecao, id) => new Ref(`${colecao}/${id}`);
const timestamp = (ms = Date.now()) => ms;
const YOUTUBE_API_KEY = { value: () => process.env.YOUTUBE_API_KEY || '' };

module.exports = { db, ref, timestamp, novoId, abrir, mudancas, YOUTUBE_API_KEY };
