// Tiny in-memory Firestore stand-in for tests (serves the app too).
// It mirrors the important parts of firebase/firestore.rules for live games:
// one answer per question, only for the open question, not when paused, not after the timer, unique names.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
const ROOT = path.resolve(new URL('../..', import.meta.url).pathname);
const PORT = +process.env.PORT || 8766;
const docs = new Map();            // path -> data
const listeners = new Set();       // {path, kind, res}
const now = () => Date.now();
const parent = p => p.split('/').slice(0, -1).join('/');
const resolveST = v => v && typeof v === 'object' && v.__st ? { __ts: now() } : Array.isArray(v) ? v.map(resolveST)
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, resolveST(x)])) : v;
const ms = v => v && v.__ts;
const deny = () => { const e = new Error('permission-denied'); e.code = 'permission-denied'; throw e; };

function checkRules(w, uid, after) {
  const seg = w.path.split('/');
  if (seg[0] !== 'live' || seg.length !== 4) return;
  const sid = seg[1], sub = seg[2];
  const live = docs.get('live/' + sid); const s = live?.state || {};
  const exists = docs.has(w.path);
  if (sub === 'names' && w.op !== 'delete') { if (exists || w.data.uid !== uid) deny(); }
  if (sub === 'players' && w.op === 'set' && !exists) {
    if (seg[3] !== uid) deny();
    const nm = w.data.name; if (typeof nm !== 'string' || !nm.length || nm.length > 24 || w.data.nameKey !== nm.toLowerCase()) deny();
    if ((after.get('live/' + sid + '/names/' + w.data.nameKey) || {}).uid !== uid) deny();
    if (s.status === 'ended' || s.locked || (s.status !== 'lobby' && s.allowLateJoin === false)) deny();
  }
  if (sub === 'answers') {
    if (w.op === 'set' && !exists) {
      const d = w.data;
      if (d.uid !== uid || seg[3] !== uid + '_' + d.q || !Number.isInteger(d.q)) deny();
      const p = docs.get('live/' + sid + '/players/' + uid); if (!p || p.removed) deny();
      if (s.status !== 'running' || s.paused || s.phase !== 'open' || s.qIndex !== d.q) deny();
      if (s.timer?.enabled && !(now() < ms(s.timer.openedAt) + (s.timer.dur + 2) * 1000)) deny();
      if (Object.keys(d).some(k => !['uid', 'q', 'value', 'at'].includes(k))) deny();
    } else if (w.op !== 'delete' && uid !== live?.owner) deny();      // only the teacher may grade
  }
}

function commit(writes, uid) {
  const after = new Map(docs);
  for (const w of writes) {
    if (w.op === 'set') after.set(w.path, w.merge ? { ...(after.get(w.path) || {}), ...w.data } : w.data);
    else if (w.op === 'update') { if (!after.has(w.path)) throw Object.assign(new Error('not-found'), { code: 'not-found' }); after.set(w.path, { ...after.get(w.path), ...w.data }); }
    else after.delete(w.path);
  }
  for (const w of writes) checkRules(w, uid, after);
  const changed = [];
  for (const w of writes) {
    const was = docs.has(w.path);
    if (w.op === 'delete') { if (was) { docs.delete(w.path); changed.push({ path: w.path, type: 'removed' }); } continue; }
    const data = resolveST(w.op === 'set' && !w.merge ? w.data : { ...(docs.get(w.path) || {}), ...w.data });
    docs.set(w.path, data); changed.push({ path: w.path, type: was ? 'modified' : 'added', data });
  }
  for (const l of listeners) {
    if (l.kind === 'doc') { if (changed.some(c => c.path === l.path)) send(l, { data: docs.get(l.path) ?? null }); }
    else { const ch = changed.filter(c => parent(c.path) === l.path); if (ch.length) send(l, { changes: ch }); }
  }
}
const send = (l, m) => l.res.write('data: ' + JSON.stringify(m) + '\n\n');
const children = p => [...docs].filter(([k]) => parent(k) === p);

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.docx': 'application/octet-stream', '.pdf': 'application/pdf' };
http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  try {
    if (u.pathname === '/__fs/listen') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      const l = { path: u.searchParams.get('path'), kind: u.searchParams.get('kind'), res };
      listeners.add(l); req.on('close', () => listeners.delete(l));
      if (l.kind === 'doc') send(l, { data: docs.get(l.path) ?? null });
      else send(l, { changes: children(l.path).map(([p, d]) => ({ path: p, type: 'added', data: d })) });
      return;
    }
    if (u.pathname === '/__fs/dump') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(Object.fromEntries(docs))); }
    if (u.pathname.startsWith('/__fs/')) {
      let body = ''; for await (const c of req) body += c; const j = JSON.parse(body || '{}');
      let out = {};
      if (u.pathname === '/__fs/get') out = { data: docs.get(j.path) ?? null };
      else if (u.pathname === '/__fs/query') out = { docs: children(j.path).filter(([, d]) => (j.where || []).every(w => w.op === '==' ? d[w.f] === w.v : true)).map(([p, d]) => ({ path: p, data: d })) };
      else if (u.pathname === '/__fs/commit') { commit(j.writes, j.uid); out = { ok: true }; }
      res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(out));
    }
    const file = path.join(ROOT, decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname));
    if (!file.startsWith(ROOT)) throw new Error('bad path');
    const data = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }); res.end(data);
  } catch (e) {
    const code = e.code === 'ENOENT' ? 404 : e.code === 'permission-denied' ? 403 : 400;
    res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify({ code: e.code || String(e.message) }));
  }
}).listen(PORT, '127.0.0.1', () => console.log('mock firebase on', PORT));
