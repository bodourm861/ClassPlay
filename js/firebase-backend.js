// Firebase (free Spark plan) backend: Firestore + Authentication. No Cloud Functions, no Storage
// (both need the paid Blaze plan), so:
//   • Answers are graded by the TEACHER's dashboard (the teacher's browser holds the answer key).
//     Students can only create an answer once, only for the open question, only while not paused
//     and before the timer ends — enforced by firestore.rules. They can never read answers or keys.
//   • Original worksheet files are stored inside Firestore in small pieces (max 8 MB per file).
// Same method names as the Supabase and demo backends, so the app code does not change.
import { FIREBASE_CONFIG } from './config.js';
import { grade, norm } from './grading.js';

const V = '12.11.0';
const BASE = `https://www.gstatic.com/firebasejs/${V}/`;
const fail = code => { const e = new Error(code); e.code = code; throw e; };
const iso = () => new Date().toISOString();

const AUTH_MSG = {
  'auth/invalid-credential': 'Wrong email or password.', 'auth/wrong-password': 'Wrong email or password.',
  'auth/user-not-found': 'No account with this email. Use “Create account”.', 'auth/email-already-in-use': 'This email already has an account. Use “Sign in”.',
  'auth/invalid-email': 'Please type a valid email address.', 'auth/weak-password': 'Use a password with at least 6 characters.',
  'auth/too-many-requests': 'Too many attempts. Wait a few minutes and try again.', 'auth/network-request-failed': 'No internet connection.',
  'auth/operation-not-allowed': 'This sign-in method is not switched on in Firebase (see the setup guide, step 3).',
  'auth/admin-restricted-operation': 'Anonymous sign-in is not switched on in Firebase (see the setup guide, step 3).',
  'permission-denied': 'Permission denied. Check that the Firestore rules from firestore.rules were published.',
  'resource-exhausted': 'The free daily Firebase quota has been used up. It resets tomorrow.',
};
const wrapErr = e => { if (e?.code && AUTH_MSG[e.code] && !e.code.startsWith('SESSION')) { const x = new Error(AUTH_MSG[e.code]); x.code = e.code; return x; } return e; };

export async function createFirebaseBackend() {
  const [appMod, A, F] = await Promise.all([import(BASE + 'firebase-app.js'), import(BASE + 'firebase-auth.js'), import(BASE + 'firebase-firestore.js')]);
  const app = appMod.initializeApp(FIREBASE_CONFIG);
  const auth = A.getAuth(app);
  const db = F.initializeFirestore(app, { ignoreUndefinedProperties: true });
  return new FirebaseBackend(A, F, auth, db);
}

class FirebaseBackend {
  constructor(A, F, auth, db) {
    Object.assign(this, { A, F, auth, db, mode: 'cloud', provider: 'firebase', label: '● Live (Firebase)' });
    this.offset = 0;
    this.t = null;   // teacher live-room caches
    this.s = null;   // student caches
  }
  // ---------- small helpers ----------
  d(...p) { return this.F.doc(this.db, ...p); }
  c(...p) { return this.F.collection(this.db, ...p); }
  async uid() { await this.auth.authStateReady(); return this.auth.currentUser?.uid; }
  async run(p) { try { return await p; } catch (e) { throw wrapErr(e); } }
  snap(s) { return s.data({ serverTimestamps: 'estimate' }); }
  async deleteAll(colRef) {
    const qs = await this.F.getDocs(colRef);
    for (let i = 0; i < qs.docs.length; i += 400) {
      const b = this.F.writeBatch(this.db); qs.docs.slice(i, i + 400).forEach(x => b.delete(x.ref)); await b.commit();
    }
  }
  toIso(v) { return v && typeof v.toDate === 'function' ? v.toDate().toISOString() : v ?? null; }
  // raw Firestore state → the plain state the app uses (ISO times + computed deadline)
  conv(raw) {
    if (!raw) return null;
    const st = JSON.parse(JSON.stringify({ ...raw, timer: undefined, serverNow: undefined }));
    const t = { ...(raw.timer || {}) };
    t.openedAt = this.toIso(t.openedAt);
    t.deadline = t.openedAt && t.dur != null ? new Date(Date.parse(t.openedAt) + t.dur * 1000).toISOString() : null;
    st.timer = t; st.serverNow = this.toIso(raw.serverNow) || iso();
    return st;
  }

  // ---------- teacher authentication ----------
  async getUser() { await this.auth.authStateReady(); const u = this.auth.currentUser; return u && !u.isAnonymous ? { id: u.uid, email: u.email } : null; }
  async signIn(email, password) { const r = await this.run(this.A.signInWithEmailAndPassword(this.auth, email, password)); return { id: r.user.uid, email: r.user.email }; }
  async signUp(email, password) { const r = await this.run(this.A.createUserWithEmailAndPassword(this.auth, email, password)); return { user: { id: r.user.uid, email: r.user.email }, needsConfirm: false }; }
  async resetPassword(email) { await this.run(this.A.sendPasswordResetEmail(this.auth, email)); }
  async signOut() { await this.A.signOut(this.auth); }
  async updatePassword(pw) { await this.run(this.A.updatePassword(this.auth.currentUser, pw)); }

  // ---------- library ----------
  async listLessons() {
    const me = await this.uid();
    const qs = await this.run(this.F.getDocs(this.F.query(this.c('lessons'), this.F.where('owner', '==', me))));
    return qs.docs.map(x => { const { source_text, ...l } = x.data(); return { id: x.id, ...l }; }).sort((a, b) => String(b.updated_at).localeCompare(a.updated_at));
  }
  async getLesson(id) { const s = await this.run(this.F.getDoc(this.d('lessons', id))); if (!s.exists()) fail('NOT_FOUND'); return { id, ...s.data() }; }
  async saveLesson(l) {
    const me = await this.uid();
    const row = { title: l.title, grade: l.grade, folder: l.folder, source_name: l.source_name ?? null, source_path: l.source_path ?? null,
      source_text: String(l.source_text ?? '').slice(0, 400000), settings: l.settings || {}, updated_at: iso() };
    if (l.id) { await this.run(this.F.setDoc(this.d('lessons', l.id), row, { merge: true })); return this.getLesson(l.id); }
    const ref = this.F.doc(this.c('lessons'));
    await this.run(this.F.setDoc(ref, { ...row, owner: me, counts: { a: 0, d: 0 }, created_at: iso() }));
    return this.getLesson(ref.id);
  }
  async deleteLesson(id) {
    await this.deleteAll(this.c('lessons', id, 'questions'));
    await this.deleteAll(this.c('lessons', id, 'chunks'));
    await this.run(this.F.deleteDoc(this.d('lessons', id)));
  }
  async uploadOriginal(lessonId, file) {
    if (file.size > 8 * 1024 * 1024) throw new Error('The text was read, but files over 8 MB are not stored on the free plan.');
    const me = await this.uid();
    const url = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(file); });
    const parts = []; for (let i = 0; i < url.length; i += 700000) parts.push(url.slice(i, i + 700000));
    await this.deleteAll(this.c('lessons', lessonId, 'chunks'));
    for (let i = 0; i < parts.length; i++) {
      await this.run(this.F.setDoc(this.d('lessons', lessonId, 'chunks', String(i).padStart(3, '0')), { owner: me, i, n: parts.length, name: file.name, data: parts[i] }));
    }
    return 'firestore:' + lessonId;
  }
  async originalUrl(path) {
    const id = path.replace(/^firestore:/, '');
    const qs = await this.run(this.F.getDocs(this.c('lessons', id, 'chunks')));
    if (!qs.docs.length) return null;
    const url = qs.docs.map(x => x.data()).sort((a, b) => a.i - b.i).map(x => x.data).join('');
    return URL.createObjectURL(await (await fetch(url)).blob());
  }
  async listQuestions(lessonId) {
    const qs = await this.run(this.F.getDocs(this.c('lessons', lessonId, 'questions')));
    return qs.docs.map(x => { const { owner, ...q } = x.data(); return { ...q, id: x.id }; }).sort((a, b) => a.position - b.position);
  }
  async questionCounts() {
    const ls = await this.listLessons(); const out = [];
    for (const l of ls) { for (let i = 0; i < (l.counts?.a || 0); i++) out.push({ lesson_id: l.id, status: 'approved' }); for (let i = 0; i < (l.counts?.d || 0); i++) out.push({ lesson_id: l.id, status: 'draft' }); }
    return out;
  }
  async saveQuestions(lessonId, list) {
    const me = await this.uid();
    const existing = await this.run(this.F.getDocs(this.c('lessons', lessonId, 'questions')));
    const keep = new Set(list.map(q => q.id));
    const ops = [];
    list.forEach((q, i) => { const { lesson_id, ...rest } = q; ops.push(b => b.set(this.d('lessons', lessonId, 'questions', q.id), { ...rest, owner: me, position: i })); });
    existing.docs.forEach(x => { if (!keep.has(x.id)) ops.push(b => b.delete(x.ref)); });
    for (let i = 0; i < ops.length; i += 400) { const b = this.F.writeBatch(this.db); ops.slice(i, i + 400).forEach(f => f(b)); await this.run(b.commit()); }
    const a = list.filter(q => q.status === 'approved').length;
    await this.run(this.F.setDoc(this.d('lessons', lessonId), { counts: { a, d: list.length - a }, updated_at: iso() }, { merge: true }));
  }

  // ---------- sessions (teacher) ----------
  async createSession({ lessonId, title, questions, settings, state }) {
    const me = await this.uid();
    const sid = this.F.doc(this.c('sessions')).id;
    const AL = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    let code = null;
    for (let tries = 0; tries < 12 && !code; tries++) {
      const c = Array.from({ length: 6 }, () => AL[Math.floor(Math.random() * AL.length)]).join('');
      try { await this.F.setDoc(this.d('codes', c), { sid, owner: me }); code = c; } catch { /* code taken → try another */ }
    }
    if (!code) throw new Error('Could not create a join code. Check the Firestore rules were published.');
    const b = this.F.writeBatch(this.db);
    b.set(this.d('sessions', sid), { owner: me, lesson_id: lessonId || null, title: title || 'Revision session', code, settings: settings || {},
      questions, report: null, created_at: iso(), ended_at: null });
    const t = { enabled: !!state.timer?.enabled, seconds: state.timer?.seconds || 30, dur: state.timer?.seconds || 30, openedAt: null };
    b.set(this.d('live', sid), { owner: me, code, state: { ...state, paused: false, timer: t, serverNow: this.F.serverTimestamp(), rev: 1 } });
    await this.run(b.commit());
    // separate write: the rules check ownership of the live game, which must exist first
    await this.run(this.F.setDoc(this.d('live', sid, 'meta', 'results'), { q: -1, n: 0, p: {} }));
    return { session_id: sid, code };
  }
  async listSessions(lessonId) {
    const me = await this.uid();
    const cons = [this.F.where('owner', '==', me)]; if (lessonId) cons.push(this.F.where('lesson_id', '==', lessonId));
    const qs = await this.run(this.F.getDocs(this.F.query(this.c('sessions'), ...cons)));
    return qs.docs.map(x => ({ id: x.id, ...x.data() })).sort((a, b) => String(b.created_at).localeCompare(a.created_at));
  }
  async getSession(id) { const s = await this.run(this.F.getDoc(this.d('sessions', id))); return s.exists() ? { id, ...s.data() } : null; }
  async saveReport(id, report) { await this.run(this.F.setDoc(this.d('sessions', id), { report: JSON.parse(JSON.stringify(report)), ended_at: iso() }, { merge: true })); }
  async deleteSession(id) {
    const s = await this.getSession(id);
    for (const sub of ['players', 'names', 'answers', 'meta']) await this.deleteAll(this.c('live', id, sub)).catch(() => {});
    await this.F.deleteDoc(this.d('live', id)).catch(() => {});
    if (s?.code) await this.F.deleteDoc(this.d('codes', s.code)).catch(() => {});
    await this.run(this.F.deleteDoc(this.d('sessions', id)));
  }

  async setLive(sid, state, o = {}) {
    const F = this.F;
    const prev = this.t?.sid === sid ? this.t.raw : (await F.getDoc(this.d('live', sid))).data()?.state;
    const t = { ...(state.timer || {}) }; delete t.deadline;
    t.enabled = !!t.enabled; t.seconds = Math.round(t.seconds || 30);
    t.openedAt = t.openedAt ? F.Timestamp.fromDate(new Date(t.openedAt)) : null;
    t.dur = Math.round(t.dur ?? t.seconds);
    if (o.markOpen || o.timerSeconds != null) { t.openedAt = F.serverTimestamp(); t.dur = Math.max(1, Math.round(o.timerSeconds ?? t.seconds)); }
    if (o.extendSeconds != null && state.timer?.openedAt) {
      const elapsed = Math.ceil((Date.now() + this.offset - Date.parse(state.timer.openedAt)) / 1000);
      t.dur = Math.max(t.dur, elapsed) + Math.round(o.extendSeconds);
    }
    const { serverNow, ...rest } = state;
    const raw = JSON.parse(JSON.stringify({ ...rest, timer: { ...t, openedAt: null } }));
    raw.timer.openedAt = t.openedAt; raw.paused = !!raw.paused;
    raw.serverNow = F.serverTimestamp(); raw.rev = (prev?.rev || 0) + 1;
    await this.run(F.updateDoc(this.d('live', sid), { state: raw }));
    const fresh = this.snap(await F.getDoc(this.d('live', sid))).state;
    if (this.t?.sid === sid) this.t.raw = fresh;
    const out = this.conv(fresh);
    this.offset = Date.parse(out.serverNow) - Date.now();
    if (this.t?.sid === sid) { this.t.state = out; if (out.phase === 'open' && out.timer.openedAt) this.t.qt[out.qIndex] = { openedAt: Date.parse(out.timer.openedAt), dur: out.timer.dur, enabled: out.timer.enabled }; }
    if (out.phase !== 'open' && out.phase !== 'preview') await this.publishResults(sid).catch(e => console.warn('results', e));
    return out;
  }
  async getLive(sid) { const s = await this.run(this.F.getDoc(this.d('live', sid))); return s.exists() ? this.conv(this.snap(s).state) : null; }

  // teacher caches: players + answers listened to in real time
  async listPlayers(sid) { if (this.t?.sid !== sid) await this.loadTeacher(sid); return this.playerRows(); }
  async listAnswers(sid) { if (this.t?.sid !== sid) await this.loadTeacher(sid); return this.answerRows(); }
  async loadTeacher(sid) {
    const [ps, as, live] = await Promise.all([this.run(this.F.getDocs(this.c('live', sid, 'players'))), this.run(this.F.getDocs(this.c('live', sid, 'answers'))), this.F.getDoc(this.d('live', sid))]);
    const sess = await this.getSession(sid);
    this.t = { sid, sess, players: new Map(ps.docs.map(x => [x.id, this.snap(x)])), answers: new Map(as.docs.map(x => [x.id, { ...this.snap(x), _id: x.id }])),
      raw: live.data()?.state, state: this.conv(this.snap(live).state), qt: {} };
    await this.gradePending();
  }
  answerRows() {
    return [...this.t.answers.values()].map(a => ({ player_id: a.uid, q_index: a.q, answer: { value: a.value }, correct: !!a.correct,
      points: a.points ?? 0, graded: a.correct !== undefined, ms: 0, created_at: this.toIso(a.at) }));
  }
  playerRows() {
    const score = {}; for (const a of this.t.answers.values()) score[a.uid] = (score[a.uid] || 0) + (a.points || 0);
    return [...this.t.players.entries()].map(([id, p]) => ({ id, name: p.name, team: p.team || null, score: score[id] || 0, removed: !!p.removed, joined_at: this.toIso(p.joinedAt) }))
      .sort((a, b) => String(a.joined_at).localeCompare(b.joined_at));
  }
  // the teacher's browser grades every new answer with the answer key it holds
  async gradePending() {
    const T = this.t; if (!T?.sess) return;
    const todo = [...T.answers.values()].filter(a => a.correct === undefined);
    if (!todo.length) return;
    const b = this.F.writeBatch(this.db);
    for (const a of todo) {
      const q = T.sess.questions[a.q]; if (!q) continue;
      const ok = grade(q.answer, { value: a.value });
      let pts = 0;
      if (ok) {
        pts = q.points || 100;
        const qt = T.qt[a.q] || (T.state?.qIndex === a.q && T.state.timer?.openedAt ? { openedAt: Date.parse(T.state.timer.openedAt), dur: T.state.timer.dur, enabled: T.state.timer.enabled } : null);
        const at = a.at && a.at.toMillis ? a.at.toMillis() : Date.parse(this.toIso(a.at));
        if (qt?.enabled && qt.dur > 0 && at) pts += Math.max(0, Math.min(50, Math.round(50 * (qt.openedAt + qt.dur * 1000 - at) / (qt.dur * 1000))));
      }
      a.correct = ok; a.points = pts;
      b.update(this.d('live', T.sid, 'answers', a._id), { correct: ok, points: pts });
    }
    await this.run(b.commit());
  }
  // what students may know: scores/ranks (+ right/wrong for the current question once revealed)
  async publishResults(sid) {
    const T = this.t; if (!T || T.sid !== sid) return;
    await this.gradePending();
    const st = T.state || {}; const players = this.playerRows().filter(p => !p.removed);
    const sorted = players.slice().sort((a, b) => b.score - a.score);
    const p = {};
    for (const pl of players) {
      const a = T.answers.get(pl.id + '_' + st.qIndex);
      p[pl.id] = { s: pl.score, r: sorted.filter(x => x.score > pl.score).length + 1,
        c: st.phase === 'revealed' && a ? !!a.correct : null, pt: st.phase === 'revealed' && a ? a.points || 0 : null };
    }
    await this.run(this.F.setDoc(this.d('live', sid, 'meta', 'results'), { q: st.qIndex ?? -1, phase: st.phase || '', n: players.length, p }));
  }
  async updatePlayer(id, patch) { await this.run(this.F.updateDoc(this.d('live', this.t.sid, 'players', id), patch)); }
  async resetQuestion(sid, q) {
    const ids = [...this.t.answers.values()].filter(a => a.q === q).map(a => a._id);
    const b = this.F.writeBatch(this.db); ids.forEach(id => b.delete(this.d('live', sid, 'answers', id))); await this.run(b.commit());
    ids.forEach(id => this.t.answers.delete(id));
  }
  async resetGame(sid) { await this.deleteAll(this.c('live', sid, 'answers')); this.t.answers.clear(); }
  subscribeTeacher(sid, cb) {
    let stopped = false, unsubs = [];
    (async () => {
      if (this.t?.sid !== sid) await this.loadTeacher(sid);
      if (stopped) return;
      let lastN = -1;
      unsubs.push(this.F.onSnapshot(this.c('live', sid, 'players'), qs => {
        qs.docChanges().forEach(ch => { if (ch.type === 'removed') this.t.players.delete(ch.doc.id); else this.t.players.set(ch.doc.id, this.snap(ch.doc)); });
        const n = this.playerRows().filter(p => !p.removed).length;
        if (n !== lastN && this.t.state?.phase !== 'open') { lastN = n; this.publishResults(sid).catch(() => {}); }
        cb('players');
      }, e => console.warn(e)));
      unsubs.push(this.F.onSnapshot(this.c('live', sid, 'answers'), async qs => {
        qs.docChanges().forEach(ch => { if (ch.type === 'removed') this.t.answers.delete(ch.doc.id); else this.t.answers.set(ch.doc.id, { ...this.snap(ch.doc), _id: ch.doc.id }); });
        await this.gradePending().catch(e => console.warn('grading', e));
        cb('answers');
      }, e => console.warn(e)));
    })();
    return () => { stopped = true; unsubs.forEach(u => u()); };
  }

  // ---------- students (anonymous sign-in happens silently; no account) ----------
  async student() {
    await this.auth.authStateReady();
    if (!this.auth.currentUser) await this.run(this.A.signInAnonymously(this.auth));
    return this.auth.currentUser.uid;
  }
  async findLive(code) {
    const c = String(code || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{4,8}$/.test(c)) return null;
    const s = await this.F.getDoc(this.d('codes', c)).catch(() => null);
    if (!s?.exists()) return null;
    const l = await this.F.getDoc(this.d('live', s.data().sid));
    return l.exists() ? { session_id: s.data().sid, state: this.conv(this.snap(l).state) } : null;
  }
  async join(code, name) {
    const uid = await this.student();
    const live = await this.findLive(code); if (!live) fail('SESSION_NOT_FOUND');
    const st = live.state, sid = live.session_id;
    if (st.status === 'ended') fail('SESSION_ENDED');
    const nm = String(name || '').replace(/\s+/g, ' ').trim();
    if (nm.length < 1 || nm.length > 24 || /[\/]/.test(nm) || /^\.+$/.test(nm)) fail('BAD_NAME');
    const me = await this.F.getDoc(this.d('live', sid, 'players', uid)).catch(() => null);
    if (me?.exists()) {
      if (me.data().removed) fail('NOT_IN_SESSION');
      return { player_id: uid, token: uid, session_id: sid, name: me.data().name, code: String(code).toUpperCase() };
    }
    if (st.locked) fail('SESSION_LOCKED');
    if ((st.status || 'lobby') !== 'lobby' && st.allowLateJoin === false) fail('LATE_JOIN_CLOSED');
    const key = nm.toLowerCase();
    const b = this.F.writeBatch(this.db);
    b.set(this.d('live', sid, 'names', key), { uid });
    b.set(this.d('live', sid, 'players', uid), { name: nm, nameKey: key, removed: false, joinedAt: this.F.serverTimestamp() });
    try { await b.commit(); }
    catch (e) {
      const taken = await this.F.getDoc(this.d('live', sid, 'names', key)).catch(() => null);
      if (taken?.exists() && taken.data().uid !== uid) fail('NAME_TAKEN');
      throw wrapErr(e);
    }
    return { player_id: uid, token: uid, session_id: sid, name: nm, code: String(code).toUpperCase() };
  }
  async submit(token, q, value) {
    const sid = this.s?.sid; if (!sid) fail('NOT_IN_SESSION');
    try {
      await this.F.setDoc(this.d('live', sid, 'answers', token + '_' + q), { uid: token, q, value, at: this.F.serverTimestamp() });
      return { ok: true };
    } catch (e) {
      // explain WHY the rules refused it, from what this device knows
      const st = this.s.state || {};
      if (this.s.player?.removed) fail('NOT_IN_SESSION');
      if (st.status !== 'running' || st.paused) fail('NOT_ACCEPTING');
      if (st.phase !== 'open' || st.qIndex !== q) fail('QUESTION_CLOSED');
      if (st.timer?.enabled && st.timer.deadline && Date.now() + this.offset > Date.parse(st.timer.deadline)) fail('TIME_UP');
      if (e?.code === 'permission-denied') fail('ALREADY_ANSWERED');
      throw wrapErr(e);
    }
  }
  async myStatus(token) {
    let S = this.s;
    if (!S || S.uid !== token) {
      // not subscribed yet: look the player up once
      await this.student();
      const sid = S?.sid || this.lastSid; if (!sid) return { found: false };
      const p = await this.F.getDoc(this.d('live', sid, 'players', token)).catch(() => null);
      if (!p?.exists()) return { found: false };
      return { found: true, removed: !!p.data().removed, name: p.data().name, answered: false };
    }
    const st = S.state || {}, r = S.results || {}, me = (r.p || {})[token] || {};
    const show = st.showScores !== false || st.status === 'ended';
    const revealed = st.phase === 'revealed' && r.q === st.qIndex && r.phase === 'revealed';
    return { found: !!S.player, removed: !!S.player?.removed, name: S.player?.name, qIndex: st.qIndex, answered: false,
      correct: revealed ? me.c ?? null : null, points: revealed ? me.pt ?? null : null,
      score: show ? me.s ?? 0 : null, rank: show ? me.r ?? null : null, players: r.n ?? 0 };
  }
  subscribeLive(sid, cb) {
    this.lastSid = sid;
    const uid = this.auth.currentUser?.uid;
    const S = this.s = { sid, uid, state: null, results: null, player: null, ready: 0 };
    const fire = () => { if (S.ready >= 3 && this.s === S) cb(S.state); };
    const u1 = this.F.onSnapshot(this.d('live', sid), s => { const raw = this.snap(s)?.state; S.state = this.conv(raw); this.offset = Date.parse(S.state.serverNow) - Date.now(); if (!S.r1) { S.r1 = 1; S.ready++; } fire(); }, e => console.warn(e));
    const u2 = this.F.onSnapshot(this.d('live', sid, 'meta', 'results'), s => { S.results = s.exists() ? s.data() : {}; if (!S.r2) { S.r2 = 1; S.ready++; } fire(); }, e => console.warn(e));
    const u3 = this.F.onSnapshot(this.d('live', sid, 'players', uid), s => { S.player = s.exists() ? s.data() : null; if (!S.r3) { S.r3 = 1; S.ready++; } fire(); }, e => { S.player = { removed: true }; S.ready = 3; fire(); });
    return () => { u1(); u2(); u3(); };
  }
}

export { norm };
