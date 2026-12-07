// Mock of firebase-firestore (subset used by ClassPlay) talking to tests/mock-firebase/server.mjs
export class Timestamp {
  constructor(ms) { this.ms = ms; }
  static fromDate(d) { return new Timestamp(d.getTime()); }
  toDate() { return new Date(this.ms); } toMillis() { return this.ms; }
}
const ST = { __st: 1 };
export const serverTimestamp = () => ST;
const enc = v => v instanceof Timestamp ? { __ts: v.ms } : v === ST ? ST : Array.isArray(v) ? v.map(enc)
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => [k, enc(x)])) : v;
const dec = v => v && typeof v === 'object' && '__ts' in v ? new Timestamp(v.__ts) : Array.isArray(v) ? v.map(dec)
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, dec(x)])) : v;
const uid = () => localStorage.getItem('mockauth_user') ? JSON.parse(localStorage.getItem('mockauth_user')).uid : null;
export function initializeFirestore() { return { db: 1 }; }
const join = (...p) => p.filter(x => x != null).join('/');
export function collection(base, ...segs) { return { kind: 'col', path: join(base.path, ...segs) }; }
export function doc(base, ...segs) {
  if (base.kind === 'col' && !segs.length) segs = [Math.random().toString(36).slice(2, 12) + Date.now().toString(36)];
  const path = join(base.path, ...segs); return { kind: 'doc', path, id: path.split('/').pop() };
}
export const where = (f, op, v) => ({ f, op, v });
export const query = (col, ...w) => ({ kind: 'query', path: col.path, where: w });
async function call(url, body) {
  const r = await fetch('/__fs/' + url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, uid: uid() }) });
  const j = await r.json();
  if (!r.ok) { const e = new Error(j.code || 'error'); e.code = j.code; throw e; }
  return j;
}
const snapOf = (path, data) => ({ id: path.split('/').pop(), ref: { kind: 'doc', path, id: path.split('/').pop() },
  exists: () => data != null, data: () => (data == null ? undefined : dec(data)) });
export async function getDoc(ref) { const j = await call('get', { path: ref.path }); return snapOf(ref.path, j.data); }
export async function getDocs(q) { const j = await call('query', { path: q.path, where: q.where || [] }); return { docs: j.docs.map(d => snapOf(d.path, d.data)) }; }
export const setDoc = (ref, data, opt) => call('commit', { writes: [{ op: 'set', path: ref.path, data: enc(data), merge: !!opt?.merge }] });
export const updateDoc = (ref, data) => call('commit', { writes: [{ op: 'update', path: ref.path, data: enc(data) }] });
export const deleteDoc = ref => call('commit', { writes: [{ op: 'delete', path: ref.path }] });
export function writeBatch() {
  const w = [];
  return { set: (r, d, o) => w.push({ op: 'set', path: r.path, data: enc(d), merge: !!o?.merge }), update: (r, d) => w.push({ op: 'update', path: r.path, data: enc(d) }),
           delete: r => w.push({ op: 'delete', path: r.path }), commit: () => call('commit', { writes: w }) };
}
export function onSnapshot(ref, next, err) {
  const es = new EventSource('/__fs/listen?path=' + encodeURIComponent(ref.path) + '&kind=' + ref.kind + '&uid=' + encodeURIComponent(uid() || ''));
  const docs = new Map();
  es.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.error) { err && err(Object.assign(new Error(m.error), { code: m.error })); return; }
    if (ref.kind === 'doc') return next(snapOf(ref.path, m.data));
    const changes = m.changes.map(c => { if (c.type === 'removed') docs.delete(c.path); else docs.set(c.path, c.data); return { type: c.type, doc: snapOf(c.path, c.data) }; });
    next({ docs: [...docs].map(([p, d]) => snapOf(p, d)), docChanges: () => changes });
  };
  return () => es.close();
}
