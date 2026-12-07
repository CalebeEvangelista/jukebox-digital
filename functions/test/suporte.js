'use strict';

// Simulador estrito: leituras após escrita falham; transações publicam alterações atomicamente.
// A serialização aqui NÃO simula o mecanismo de contenção/retry do servidor Firestore.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
function ambiente(iniciais = {}) {
  const store = new Map(Object.entries(structuredClone(iniciais)));
  let sequencia = 0;
  let tail = Promise.resolve();
  const clone = (v) => v === undefined ? undefined : structuredClone(v);
  function snapshot(ref) { return { ref, id: ref.id, exists: store.has(ref.path), data: () => clone(store.get(ref.path)) }; }
  class Query {
    constructor(nome, filtros = [], ordens = [], max = Infinity) { Object.assign(this, { nome, filtros, ordens, max }); }
    where(campo, op, valor) { return new Query(this.nome, [...this.filtros, [campo, op, valor]], this.ordens, this.max); }
    orderBy(campo, dir = 'asc') { return new Query(this.nome, this.filtros, [...this.ordens, [campo, dir]], this.max); }
    limit(max) { return new Query(this.nome, this.filtros, this.ordens, max); }
    async get() {
      let rows = [...store].filter(([p]) => p.split('/').length === 2 && p.startsWith(`${this.nome}/`));
      rows = rows.filter(([, v]) => this.filtros.every(([k, op, x]) => op === '==' ? v[k] === x : op === '>=' ? v[k] != null && v[k] >= x : false));
      rows.sort((a, b) => {
        for (const [k, dir] of this.ordens) { const cmp = a[1][k] < b[1][k] ? -1 : a[1][k] > b[1][k] ? 1 : 0; if (cmp) return dir === 'desc' ? -cmp : cmp; }
        return a[0].localeCompare(b[0]);
      });
      const docs = rows.slice(0, this.max).map(([p]) => snapshot(new Ref(p)));
      return { docs, empty: !docs.length, size: docs.length };
    }
    doc(id = `auto${String(++sequencia).padStart(10, '0')}`) { return new Ref(`${this.nome}/${id}`); }
  }
  class Ref {
    constructor(p) { this.path = p; this.id = p.split('/').at(-1); }
    async get() { return snapshot(this); }
    async create(v) { if (store.has(this.path)) throw new Error('already-exists'); store.set(this.path, clone(v)); }
    async set(v, opts) { store.set(this.path, opts?.merge ? { ...store.get(this.path), ...clone(v) } : clone(v)); }
  }
  function escritor() {
    const writes = [];
    return {
      async get(ref) { if (writes.length) throw new Error('LEITURA APÓS ESCRITA'); return ref.get(); },
      create(ref, value) { writes.push(['create', ref, clone(value)]); },
      set(ref, value, opts) { writes.push(['set', ref, clone(value), opts]); },
      update(ref, value) { writes.push(['update', ref, clone(value)]); },
      delete(ref) { writes.push(['delete', ref]); },
      async commit() {
        const novo = new Map(store);
        for (const [op, ref, v, opts] of writes) {
          if (op === 'create' && novo.has(ref.path)) throw new Error('already-exists');
          if (op === 'update' && !novo.has(ref.path)) throw new Error('not-found');
          if (op === 'delete') novo.delete(ref.path);
          else novo.set(ref.path, clone(op === 'update' || opts?.merge ? { ...novo.get(ref.path), ...v } : v));
        }
        store.clear(); for (const [k, v] of novo) store.set(k, v);
      },
    };
  }
  const db = { projectId: 'demo-esquentaradio', collection: (n) => new Query(n), batch: escritor, runTransaction: (fn) => {
    const run = tail.then(async () => { const tx = escritor(); const result = await fn(tx); await tx.commit(); return result; });
    tail = run.catch(() => {}); return run;
  } };
  const usuariosAuth = new Map();
  const infra = { db, ref: (n, id) => new Ref(`${n}/${id}`), timestamp: (n = Date.now()) => n, YOUTUBE_API_KEY: { value: () => '' }, MP_ACCESS_TOKEN: { value: () => 'token-simulado' }, FIRST_ADMIN_UID: { value: () => 'dono' }, auth: {
    async getUserByEmail(email) { if (usuariosAuth.has(email)) return usuariosAuth.get(email); throw Object.assign(new Error(), { code: 'auth/user-not-found' }); },
    async createUser(data) { const u = { ...data, uid: `auth${++sequencia}` }; usuariosAuth.set(data.email, u); return u; },
  } };
  let pagamentoMP = {};
  const youtube = { lerVideo: async (id, fallback = {}) => ({ videoId: id, titulo: fallback.titulo || `Música ${id}`, canal: 'Canal', duracaoSeg: 180, thumbUrl: '' }), jsonUrl: async () => pagamentoMP, buscarVideos: async () => ({ resultados: [] }), videoDoLink: async () => ({}) };
  const cache = new Map();
  function carregar(nome) {
    const arquivo = path.resolve(__dirname, '..', 'src', `${nome}.js`);
    if (cache.has(arquivo)) return cache.get(arquivo).exports;
    const module = { exports: {} }; cache.set(arquivo, module);
    const realRequire = createRequire(arquivo);
    const localRequire = (s) => {
      if (s === './firebase') return infra;
      if (s === './youtube') return youtube;
      if (s === 'firebase-functions') return { logger: { error() {} } };
      if (s === './regras') return realRequire(s);
      if (s.startsWith('./')) return carregar(s.slice(2));
      return realRequire(s);
    };
    const code = `(function(require,module,exports){${fs.readFileSync(arquivo, 'utf8')}\n})`;
    vm.runInThisContext(code, { filename: arquivo })(localRequire, module, module.exports);
    return module.exports;
  }
  return { store, carregar, infra, setPagamento: (p) => { pagamentoMP = p; }, dados: (p) => clone(store.get(p)), colecao: (n) => [...store].filter(([p]) => p.startsWith(`${n}/`)).map(([p, v]) => ({ ...clone(v), id: p.split('/')[1] })) };
}
module.exports = { ambiente };
