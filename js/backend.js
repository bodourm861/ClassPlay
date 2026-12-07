// One API, two implementations:
//   CloudBackend → Supabase (real classes: students on their own devices)
//   DemoBackend  → this browser only (try-out: open teacher + student tabs side by side)
// The DemoBackend follows exactly the same rules as supabase/schema.sql.
import { SUPABASE_URL, SUPABASE_ANON_KEY, FIREBASE_CONFIG } from './config.js';
import { grade, uid } from './grading.js';

export const ERRORS = {
  SESSION_NOT_FOUND: 'We could not find that game. Check the link or code with your teacher.',
  SESSION_ENDED: 'This game has already finished.',
  SESSION_LOCKED: 'The teacher has locked this game. Ask your teacher to unlock it.',
  LATE_JOIN_CLOSED: 'The game has started and the teacher is not letting new players join.',
  NAME_TAKEN: 'Someone already has that name. Add a letter, e.g. “Sara M”.',
  BAD_NAME: 'Please type your first name (up to 24 letters).',
  SESSION_FULL: 'This game is full.',
  NOT_ACCEPTING: 'The teacher has paused answering.',
  QUESTION_CLOSED: 'This question is closed.',
  TIME_UP: 'Time is up for this question.',
  ALREADY_ANSWERED: 'You have already answered this question.',
  NOT_IN_SESSION: 'You are no longer in this game.',
  NOT_OWNER: 'You do not own this session.',
  NOT_SIGNED_IN: 'Please sign in again.',
};
export function errCode(e) {
  const m = String(e?.code && ERRORS[e.code] ? e.code : e?.message || e);
  return Object.keys(ERRORS).find(k => m.includes(k)) || null;
}
export function friendly(e) { const c = errCode(e); return c ? ERRORS[c] : (e?.message || String(e)); }
const fail = code => { const e = new Error(code); e.code = code; throw e; };

const useFirebase = () => !!FIREBASE_CONFIG?.apiKey;
export const isDemo = () => (!SUPABASE_URL && !useFirebase()) || new URLSearchParams(location.search).has('demo');

let backend = null;
export async function getBackend() {
  if (!backend) backend = isDemo() ? new DemoBackend()
    : useFirebase() ? await (await import('./firebase-backend.js')).createFirebaseBackend()
    : await CloudBackend.create();
  return backend;
}

// ============================================================================
//  Supabase
// ============================================================================
class CloudBackend {
  static async create() {
    const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
    const b = new CloudBackend();
    b.sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: true } });
    b.mode = 'cloud'; b.provider = 'supabase'; b.label = '● Live (Supabase)';
    return b;
  }
  async q(p) { const { data, error } = await p; if (error) { const e = new Error(error.message); e.code = errCode(error); throw e; } return data; }

  // ---- auth ----
  async getUser() { const { data } = await this.sb.auth.getSession(); return data.session?.user || null; }
  async signIn(email, password) { return (await this.q(this.sb.auth.signInWithPassword({ email, password }))).user; }
  async signUp(email, password) {
    const r = await this.q(this.sb.auth.signUp({ email, password, options: { emailRedirectTo: location.href.split('?')[0] } }));
    return { user: r.user, needsConfirm: !r.session };
  }
  async resetPassword(email) { await this.q(this.sb.auth.resetPasswordForEmail(email, { redirectTo: location.href.split('?')[0] })); }
  async signOut() { await this.sb.auth.signOut(); }
  async updatePassword(password) { await this.q(this.sb.auth.updateUser({ password })); }

  // ---- library ----
  listLessons() { return this.q(this.sb.from('lessons').select('id,title,grade,folder,source_name,source_path,settings,created_at,updated_at').order('updated_at', { ascending: false })); }
  getLesson(id) { return this.q(this.sb.from('lessons').select('*').eq('id', id).single()); }
  async saveLesson(l) {
    const row = { title: l.title, grade: l.grade, folder: l.folder, source_name: l.source_name ?? null, source_path: l.source_path ?? null,
                  source_text: l.source_text ?? '', settings: l.settings || {}, updated_at: new Date().toISOString() };
    if (l.id) return this.q(this.sb.from('lessons').update(row).eq('id', l.id).select().single());
    return this.q(this.sb.from('lessons').insert(row).select().single());
  }
  async deleteLesson(id) {
    const l = await this.getLesson(id).catch(() => null);
    if (l?.source_path) await this.sb.storage.from('lesson-files').remove([l.source_path]);
    return this.q(this.sb.from('lessons').delete().eq('id', id));
  }
  async uploadOriginal(lessonId, file) {
    const user = await this.getUser();
    const path = `${user.id}/${lessonId}/${Date.now()}-${file.name.replace(/[^\w.\-]+/g, '_')}`;
    await this.q(this.sb.storage.from('lesson-files').upload(path, file, { upsert: true }));
    return path;
  }
  async originalUrl(path) { const d = await this.q(this.sb.storage.from('lesson-files').createSignedUrl(path, 600)); return d.signedUrl; }

  listQuestions(lessonId) { return this.q(this.sb.from('questions').select('*').eq('lesson_id', lessonId).order('position')); }
  questionCounts() { return this.q(this.sb.from('questions').select('lesson_id,status')); }
  async saveQuestions(lessonId, list) {
    const rows = list.map((q, i) => ({ id: q.id, lesson_id: lessonId, type: q.type, prompt: q.prompt, data: q.data || {}, answer: q.answer || {},
      explanation: q.explanation || '', topic: q.topic || '', difficulty: q.difficulty || 'medium', status: q.status || 'draft',
      origin: q.origin || 'teacher', position: i }));
    if (rows.length) await this.q(this.sb.from('questions').upsert(rows));
    const keep = rows.map(r => r.id);
    let del = this.sb.from('questions').delete().eq('lesson_id', lessonId);
    if (keep.length) del = del.not('id', 'in', `(${keep.join(',')})`);
    await this.q(del);
  }

  // ---- sessions ----
  createSession({ lessonId, title, questions, settings, state }) {
    return this.q(this.sb.rpc('create_session', { p_lesson: lessonId || null, p_title: title, p_questions: questions, p_settings: settings, p_state: state }));
  }
  listSessions(lessonId) {
    let q = this.sb.from('sessions').select('id,title,code,lesson_id,settings,created_at,ended_at,report').order('created_at', { ascending: false });
    if (lessonId) q = q.eq('lesson_id', lessonId);
    return this.q(q);
  }
  getSession(id) { return this.q(this.sb.from('sessions').select('*').eq('id', id).single()); }
  saveReport(id, report) { return this.q(this.sb.from('sessions').update({ report, ended_at: new Date().toISOString() }).eq('id', id)); }
  deleteSession(id) { return this.q(this.sb.from('sessions').delete().eq('id', id)); }
  setLive(sid, state, o = {}) {
    return this.q(this.sb.rpc('live_set', { p_session: sid, p_state: state, p_mark_open: !!o.markOpen,
      p_timer_seconds: o.timerSeconds ?? null, p_extend_seconds: o.extendSeconds ?? null }));
  }
  async getLive(sid) { const r = await this.q(this.sb.from('live').select('state').eq('session_id', sid).maybeSingle()); return r?.state || null; }
  listPlayers(sid) { return this.q(this.sb.from('players').select('id,name,team,score,removed,joined_at').eq('session_id', sid).order('joined_at')); }
  listAnswers(sid) { return this.q(this.sb.from('answers').select('player_id,q_index,answer,correct,points,ms,created_at').eq('session_id', sid)); }
  updatePlayer(id, patch) { return this.q(this.sb.from('players').update(patch).eq('id', id)); }
  resetQuestion(sid, q) { return this.q(this.sb.rpc('reset_question', { p_session: sid, p_q: q })); }
  resetGame(sid) { return this.q(this.sb.rpc('reset_game', { p_session: sid })); }
  subscribeTeacher(sid, cb) {
    const ch = this.sb.channel('t-' + sid)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'players', filter: `session_id=eq.${sid}` }, () => cb('players'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'answers', filter: `session_id=eq.${sid}` }, () => cb('answers'))
      .subscribe(s => { if (s === 'SUBSCRIBED') cb('all'); });
    const poll = setInterval(() => cb('all'), 10000);   // safety net if the connection drops
    return () => { clearInterval(poll); this.sb.removeChannel(ch); };
  }

  // ---- students ----
  async findLive(code) {
    const r = await this.q(this.sb.from('live').select('session_id,state').eq('code', String(code).trim().toUpperCase()).maybeSingle());
    return r || null;
  }
  join(code, name) { return this.q(this.sb.rpc('join_session', { p_code: code, p_name: name })); }
  submit(token, q, value) { return this.q(this.sb.rpc('submit_answer', { p_token: token, p_q: q, p_answer: { value } })); }
  myStatus(token) { return this.q(this.sb.rpc('my_status', { p_token: token })); }
  subscribeLive(sid, cb) {
    let rev = -1;
    const deliver = st => { if (st && (st.rev ?? 0) !== rev) { rev = st.rev ?? 0; cb(st); } };
    const refresh = () => this.getLive(sid).then(deliver).catch(() => {});
    const ch = this.sb.channel('s-' + sid)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'live', filter: `session_id=eq.${sid}` }, p => deliver(p.new.state))
      .subscribe(s => { if (s === 'SUBSCRIBED') refresh(); });
    const poll = setInterval(() => { if (!document.hidden) refresh(); }, 8000);
    const vis = () => { if (!document.hidden) refresh(); };
    document.addEventListener('visibilitychange', vis);
    refresh();
    return () => { clearInterval(poll); document.removeEventListener('visibilitychange', vis); this.sb.removeChannel(ch); };
  }
}

// ============================================================================
//  Demo mode (single browser). Same rules as the database functions.
// ============================================================================
const empty = () => ({ lessons: [], questions: [], sessions: [], live: [], keys: [], players: [], answers: [] });

// Demo data lives in IndexedDB: unlike localStorage, its transactions are consistent across
// browser tabs, so several "student" tabs answering at the same moment never overwrite each other.
class DemoBackend {
  constructor() {
    this.mode = 'demo';
    this.bc = 'BroadcastChannel' in window ? new BroadcastChannel('classplay-demo') : null;
    this.listeners = new Set();
    const fire = msg => this.listeners.forEach(l => l(msg));
    if (this.bc) this.bc.onmessage = e => fire(e.data);
    this.fire = fire;
    this.dbp = new Promise((res, rej) => {
      const r = indexedDB.open('classplay-demo-db', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
  }
  async read() {
    const db = await this.dbp;
    return new Promise((res, rej) => {
      const q = db.transaction('kv', 'readonly').objectStore('kv').get('db');
      q.onsuccess = () => res({ ...empty(), ...(q.result || {}) }); q.onerror = () => rej(q.error);
    });
  }
  async tx(fn, notify) {
    const db = await this.dbp;
    const out = await new Promise((res, rej) => {
      const t = db.transaction('kv', 'readwrite'), st = t.objectStore('kv');
      let result, err = null;
      const g = st.get('db');
      g.onsuccess = () => {
        const data = { ...empty(), ...(g.result || {}) };
        try { result = fn(data); st.put(data, 'db'); } catch (e) { err = e; t.abort(); }
      };
      t.oncomplete = () => res(result);
      t.onabort = () => rej(err || t.error || new Error('Demo database error'));
    });
    if (notify) { this.bc?.postMessage(notify); this.fire(notify); }
    return out;
  }
  async clearAll() { await this.tx(db => { Object.assign(db, empty()); }, { table: '*' }); }
  now() { return new Date().toISOString(); }

  // ---- auth (demo teacher) ----
  async getUser() { return localStorage.getItem('classplay-demo-user') ? { id: 'demo-teacher', email: localStorage.getItem('classplay-demo-user') } : null; }
  async signIn(email) { localStorage.setItem('classplay-demo-user', email || 'teacher@demo'); return this.getUser(); }
  async signUp(email) { await this.signIn(email); return { user: await this.getUser(), needsConfirm: false }; }
  async resetPassword() {}
  async signOut() { localStorage.removeItem('classplay-demo-user'); }

  // ---- library ----
  async listLessons() { return (await this.read()).lessons.map(({ source_text, ...l }) => l).sort((a, b) => b.updated_at.localeCompare(a.updated_at)); }
  async getLesson(id) { return (await this.read()).lessons.find(l => l.id === id) || fail('NOT_FOUND'); }
  saveLesson(l) {
    return this.tx(db => {
      const now = this.now();
      if (l.id) { const i = db.lessons.findIndex(x => x.id === l.id); db.lessons[i] = { ...db.lessons[i], ...l, updated_at: now }; return db.lessons[i]; }
      const row = { source_text: '', settings: {}, ...l, id: uid(), created_at: now, updated_at: now }; db.lessons.push(row); return row;
    });
  }
  deleteLesson(id) {
    idb('del', 'lesson:' + id).catch(() => {});
    return this.tx(db => { db.lessons = db.lessons.filter(l => l.id !== id); db.questions = db.questions.filter(q => q.lesson_id !== id);
      db.sessions.forEach(s => { if (s.lesson_id === id) s.lesson_id = null; }); });
  }
  async uploadOriginal(lessonId, file) { await idb('put', 'lesson:' + lessonId, file); return 'idb:lesson:' + lessonId; }
  async originalUrl(path) { const f = await idb('get', path.replace(/^idb:/, '')); return f ? URL.createObjectURL(f) : null; }
  async questionCounts() { return (await this.read()).questions.map(q => ({ lesson_id: q.lesson_id, status: q.status })); }
  async updatePassword() {}
  async listQuestions(lessonId) { return (await this.read()).questions.filter(q => q.lesson_id === lessonId).sort((a, b) => a.position - b.position); }
  saveQuestions(lessonId, list) {
    return this.tx(db => { db.questions = db.questions.filter(q => q.lesson_id !== lessonId).concat(list.map((q, i) => ({ ...q, lesson_id: lessonId, position: i }))); });
  }

  // ---- sessions ----
  createSession({ lessonId, title, questions, settings, state }) {
    return this.tx(db => {
      const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; let code;
      do { code = Array.from({ length: 6 }, () => A[Math.floor(Math.random() * A.length)]).join(''); } while (db.live.some(l => l.code === code));
      const id = uid();
      db.sessions.push({ id, lesson_id: lessonId || null, title: title || 'Revision session', code, settings: settings || {}, questions, report: null, created_at: this.now(), ended_at: null });
      questions.forEach((q, i) => db.keys.push({ session_id: id, q_index: i, key: q.answer, points: q.points || 100 }));
      db.live.push({ session_id: id, code, state: { ...state, serverNow: this.now(), rev: 1 } });
      return { session_id: id, code };
    }, { table: 'live' });
  }
  async listSessions(lessonId) { return (await this.read()).sessions.filter(s => !lessonId || s.lesson_id === lessonId).sort((a, b) => b.created_at.localeCompare(a.created_at)); }
  async getSession(id) { return (await this.read()).sessions.find(s => s.id === id); }
  saveReport(id, report) { return this.tx(db => { const s = db.sessions.find(x => x.id === id); s.report = report; s.ended_at = this.now(); }); }
  deleteSession(id) { return this.tx(db => { for (const t of ['sessions']) db[t] = db[t].filter(x => x.id !== id); for (const t of ['live', 'keys', 'players', 'answers']) db[t] = db[t].filter(x => x.session_id !== id); }); }
  setLive(sid, state, o = {}) {
    return this.tx(db => {
      const l = db.live.find(x => x.session_id === sid); if (!l) fail('NOT_OWNER');
      const t = { ...(state.timer || {}) }; const now = Date.now();
      if (o.markOpen) t.openedAt = new Date(now).toISOString();
      if (o.timerSeconds != null) t.deadline = new Date(now + o.timerSeconds * 1000).toISOString();
      if (o.extendSeconds != null) t.deadline = new Date(Math.max(Date.parse(t.deadline || now), now) + o.extendSeconds * 1000).toISOString();
      l.state = { ...state, timer: t, serverNow: new Date(now).toISOString(), rev: (l.state.rev || 0) + 1 };
      return l.state;
    }, { table: 'live', session_id: sid });
  }
  async getLive(sid) { return (await this.read()).live.find(x => x.session_id === sid)?.state || null; }
  async listPlayers(sid) { return (await this.read()).players.filter(p => p.session_id === sid).map(({ token, ...p }) => p); }
  async listAnswers(sid) { return (await this.read()).answers.filter(a => a.session_id === sid); }
  updatePlayer(id, patch) { return this.tx(db => { Object.assign(db.players.find(p => p.id === id), patch); }, { table: 'players' }); }
  resetQuestion(sid, q) {
    return this.tx(db => {
      db.answers.filter(a => a.session_id === sid && a.q_index === q).forEach(a => { const p = db.players.find(x => x.id === a.player_id); p.score = Math.max(0, p.score - a.points); });
      db.answers = db.answers.filter(a => !(a.session_id === sid && a.q_index === q));
    }, { table: 'answers' });
  }
  resetGame(sid) {
    return this.tx(db => { db.answers = db.answers.filter(a => a.session_id !== sid); db.players.forEach(p => { if (p.session_id === sid) p.score = 0; }); }, { table: 'answers' });
  }
  subscribeTeacher(sid, cb) {
    const l = m => { if (['players', 'answers', '*'].includes(m.table)) cb(m.table === '*' ? 'all' : m.table); };
    this.listeners.add(l); setTimeout(() => cb('all'));
    return () => this.listeners.delete(l);
  }

  // ---- students ----
  async findLive(code) { const l = (await this.read()).live.find(x => x.code === String(code).trim().toUpperCase()); return l ? { session_id: l.session_id, state: l.state } : null; }
  join(code, name) {
    return this.tx(db => {
      const l = db.live.find(x => x.code === String(code || '').trim().toUpperCase()); if (!l) fail('SESSION_NOT_FOUND');
      const st = l.state;
      if (st.status === 'ended') fail('SESSION_ENDED');
      if (st.locked) fail('SESSION_LOCKED');
      if ((st.status || 'lobby') !== 'lobby' && st.allowLateJoin === false) fail('LATE_JOIN_CLOSED');
      const nm = String(name || '').replace(/\s+/g, ' ').trim();
      if (nm.length < 1 || nm.length > 24) fail('BAD_NAME');
      const ps = db.players.filter(p => p.session_id === l.session_id);
      if (ps.length >= 150) fail('SESSION_FULL');
      if (ps.some(p => p.name.toLowerCase() === nm.toLowerCase())) fail('NAME_TAKEN');
      const p = { id: uid(), session_id: l.session_id, name: nm, token: uid(), team: null, score: 0, removed: false, joined_at: this.now() };
      db.players.push(p);
      return { player_id: p.id, token: p.token, session_id: l.session_id, name: nm, code: l.code };
    }, { table: 'players' });
  }
  submit(token, q, value) {
    return this.tx(db => {
      const p = db.players.find(x => x.token === token); if (!p || p.removed) fail('NOT_IN_SESSION');
      const st = db.live.find(x => x.session_id === p.session_id).state;
      if (st.status !== 'running' || st.paused) fail('NOT_ACCEPTING');
      if (st.phase !== 'open' || st.qIndex !== q) fail('QUESTION_CLOSED');
      const timed = !!st.timer?.enabled, now = Date.now();
      const dl = st.timer?.deadline ? Date.parse(st.timer.deadline) : null, opened = st.timer?.openedAt ? Date.parse(st.timer.openedAt) : null;
      if (timed && dl && now > dl + 2000) fail('TIME_UP');
      const k = db.keys.find(x => x.session_id === p.session_id && x.q_index === q);
      if (db.answers.some(a => a.player_id === p.id && a.q_index === q)) fail('ALREADY_ANSWERED');
      const ok = grade(k.key, { value });
      let pts = 0;
      if (ok) { pts = k.points; if (timed && dl && opened && dl > opened) pts += Math.max(0, Math.min(50, Math.round(50 * (dl - now) / (dl - opened)))); }
      db.answers.push({ session_id: p.session_id, player_id: p.id, q_index: q, answer: { value }, correct: ok, points: pts, ms: Math.max(0, now - (opened || now)), created_at: this.now() });
      p.score += pts;
      return { ok: true };
    }, { table: 'answers' });
  }
  async myStatus(token) {
    const db = await this.read(); const p = db.players.find(x => x.token === token); if (!p) return { found: false };
    const st = db.live.find(x => x.session_id === p.session_id).state;
    const q = st.qIndex ?? -1, revealed = st.phase === 'revealed', show = st.showScores !== false || st.status === 'ended';
    const a = db.answers.find(x => x.player_id === p.id && x.q_index === q);
    const active = db.players.filter(x => x.session_id === p.session_id && !x.removed);
    return { found: true, removed: p.removed, name: p.name, team: p.team, qIndex: q, answered: !!a,
      correct: revealed && a ? a.correct : null, points: revealed && a ? a.points : null,
      score: show ? p.score : null, rank: show ? active.filter(x => x.score > p.score).length + 1 : null, players: active.length };
  }
  subscribeLive(sid, cb) {
    let rev = -1;
    const check = () => this.getLive(sid).then(st => { if (st && st.rev !== rev) { rev = st.rev; cb(st); } });
    const l = m => { if (m.table === 'live' || m.table === '*') check(); };
    this.listeners.add(l); check();
    const poll = setInterval(check, 3000);
    return () => { this.listeners.delete(l); clearInterval(poll); };
  }
}

// tiny IndexedDB helper for demo-mode original files
function idb(op, key, val) {
  return new Promise((res, rej) => {
    const r = indexedDB.open('classplay-demo-files', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('f');
    r.onerror = () => rej(r.error);
    r.onsuccess = () => {
      const t = r.result.transaction('f', op === 'get' ? 'readonly' : 'readwrite').objectStore('f');
      const q = op === 'get' ? t.get(key) : op === 'put' ? t.put(val, key) : t.delete(key);
      q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error);
    };
  });
}
