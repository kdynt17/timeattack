// 데이터 저장소. 두 가지를 같은 모양으로 제공합니다.
//  - firebase: Firebase Realtime Database (여러 기기 실시간 공유)
//  - local:    체험 모드. 이 브라우저의 탭끼리만 공유 (localStorage + BroadcastChannel)

const SDK_VERSION = '13.5.1';

export async function createBackend(url) {
  return url === 'local' ? createLocal() : createFirebase(url);
}

async function createFirebase(url) {
  const base = `https://www.gstatic.com/firebasejs/${SDK_VERSION}`;
  const [{ initializeApp }, D] = await Promise.all([
    import(`${base}/firebase-app.js`),
    import(`${base}/firebase-database.js`),
  ]);
  const app = initializeApp({ databaseURL: url }, 'timeattack');
  const db = D.getDatabase(app);
  const r = (p) => D.ref(db, p);
  let offset = 0;
  D.onValue(r('.info/serverTimeOffset'), (s) => { offset = s.val() || 0; });

  return {
    kind: 'firebase',
    now: () => Date.now() + offset,
    on(path, cb, onErr) {
      return D.onValue(r(path), (s) => cb(s.val()), (e) => { console.error(e); onErr?.(e); });
    },
    async get(path) { return (await D.get(r(path))).val(); },
    set: (p, v) => D.set(r(p), v),
    update: (p, v) => D.update(r(p), v),
    remove: (p) => D.remove(r(p)),
    async tx(path, fn) {
      const res = await D.runTransaction(r(path), fn, { applyLocally: false });
      return { committed: res.committed, value: res.snapshot.val() };
    },
    onConnected(cb) { return D.onValue(r('.info/connected'), (s) => cb(!!s.val())); },
  };
}

function createLocal() {
  const KEY = 'ta-local-db';
  const ch = 'BroadcastChannel' in window ? new BroadcastChannel('ta-local') : null;
  const listeners = new Set();
  const parts = (p) => p.split('/').filter(Boolean);
  const clone = (v) => (v == null ? null : JSON.parse(JSON.stringify(v)));
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };

  const getAt = (tree, p) => parts(p).reduce((o, k) => (o == null ? null : (o[k] ?? null)), tree);
  const setAt = (tree, p, v) => {
    const ks = parts(p);
    if (!ks.length) return v ?? {};
    let o = tree;
    for (let i = 0; i < ks.length - 1; i++) {
      if (typeof o[ks[i]] !== 'object' || o[ks[i]] === null) o[ks[i]] = {};
      o = o[ks[i]];
    }
    if (v == null) delete o[ks.at(-1)]; else o[ks.at(-1)] = clone(v);
    return tree;
  };
  // Firebase처럼 빈 객체는 지움
  const prune = (o) => {
    if (o && typeof o === 'object') {
      for (const k of Object.keys(o)) {
        o[k] = prune(o[k]);
        if (o[k] == null || (typeof o[k] === 'object' && !Array.isArray(o[k]) && !Object.keys(o[k]).length)) delete o[k];
      }
    }
    return o;
  };
  const notify = () => {
    const tree = read();
    for (const l of listeners) {
      const v = getAt(tree, l.path);
      const s = JSON.stringify(v);
      if (s !== l.last) { l.last = s; l.cb(clone(v)); }
    }
  };
  const write = (tree) => {
    localStorage.setItem(KEY, JSON.stringify(prune(tree)));
    ch?.postMessage('changed');
    queueMicrotask(notify);
  };
  ch && (ch.onmessage = () => notify());
  window.addEventListener('storage', (e) => { if (e.key === KEY) notify(); });

  return {
    kind: 'local',
    now: () => Date.now(),
    on(path, cb) {
      const l = { path, cb, last: undefined };
      listeners.add(l);
      queueMicrotask(notify);
      return () => listeners.delete(l);
    },
    async get(path) { return clone(getAt(read(), path)); },
    async set(p, v) { write(setAt(read(), p, v)); },
    async update(p, obj) {
      let tree = read();
      for (const [k, v] of Object.entries(obj)) tree = setAt(tree, `${p}/${k}`, v);
      write(tree);
    },
    async remove(p) { write(setAt(read(), p, null)); },
    async tx(path, fn) {
      const tree = read();
      const nv = fn(clone(getAt(tree, path)));
      if (nv === undefined) return { committed: false, value: getAt(tree, path) };
      write(setAt(tree, path, nv));
      return { committed: true, value: nv };
    },
    onConnected(cb) { queueMicrotask(() => cb(true)); return () => {}; },
  };
}
