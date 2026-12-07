// TEACHER DASHBOARD — library, question bank, live control room, reports, settings.
import { getBackend, friendly, isDemo } from './backend.js';
import { h, $, mount, toast, modal, confirmBox, promptBox, fmtDate, copyText } from './ui.js';
import { TYPES, validate, publicQuestion, answerText, shuffle, uid } from './grading.js';
import { generate } from './generator.js';
import { extractText, ACCEPT, jszip } from './extract.js';
import { aiGenerate, aiSettings, webgpuSupported, WEBLLM_MODELS } from './ai.js';
import { qrSVG } from './qr.js';
import { buildReport, reportToXlsx } from './report.js';

const GRADES = ['Grade 3', 'Grade 4', 'Grade 5', 'Grade 6', 'Grade 1', 'Grade 2', 'Grade 7', 'Grade 8', 'Grade 9', 'Grade 10', 'Grade 11', 'Grade 12', 'Other'];
const FOLDERS = ['Grammar', 'Vocabulary', 'Reading', 'Spelling', 'Writing', 'Revision Worksheets', 'Exam Preparation'];
const GRADE_COLORS = { 'Grade 3': '#ff7a59', 'Grade 4': '#7b61ff', 'Grade 5': '#19a463', 'Grade 6': '#1c7ed6' };
const GEN_TYPES = ['mcq', 'tf', 'fill', 'complete', 'vocab', 'spelling', 'scramble', 'mistake', 'correct', 'match', 'sequence', 'grammar'];
const root = document.getElementById('app');
let be, user, cleanups = [];
const pref = { get: (k, d) => { try { return JSON.parse(localStorage.getItem('cp_t_' + k)) ?? d; } catch { return d; } },
               set: (k, v) => { try { localStorage.setItem('cp_t_' + k, JSON.stringify(v)); } catch {} } };
const go = hash => { if (location.hash === hash) route(); else location.hash = hash; };
const joinLink = code => new URL('play.html?s=' + code, location.href).href;

// ------------------------------------------------------------------ boot & routing
async function boot() {
  try { be = await getBackend(); }
  catch (e) { mount(root, h('div', { class: 'auth-wrap' }, h('div', { class: 'card auth-card' }, h('h2', {}, 'Cannot connect'), h('p', {}, 'Check your internet connection and the Supabase settings in js/config.js, then reload.'), h('pre', { class: 'small' }, String(e.message || e))))); return; }
  const recovery = /type=recovery/.test(location.hash);
  user = await be.getUser();
  if (recovery && user) return setPasswordView();
  if (/access_token|type=/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search + '#/library');
  window.addEventListener('hashchange', route);
  route();
}

async function route() {
  cleanups.forEach(f => { try { f(); } catch {} }); cleanups = [];
  if (!user) return loginView();
  const [, view, id, tab] = (location.hash || '#/library').split('/');
  try {
    if (view === 'lesson' && id) return await lessonView(id, tab || 'questions');
    if (view === 'live' && id) return await liveView(id);
    if (view === 'report' && id) return await reportView(id);
    if (view === 'settings') return settingsView();
    return await libraryView();
  } catch (e) { console.error(e); layout('library', h('div', { class: 'card' }, h('h2', {}, 'Something went wrong'), h('p', {}, friendly(e)), h('a', { class: 'btn', href: '#/library' }, 'Back to library'))); }
}

function layout(active, ...content) {
  mount(root, h('div', { class: 'shell' },
    h('nav', { class: 'side', 'aria-label': 'Main' },
      h('div', { class: 'logo' }, h('span', { class: 'mark' }, '🎮'), 'ClassPlay'),
      h('a', { href: '#/library', class: active === 'library' ? 'active' : '' }, '📚 Revision Library'),
      h('a', { href: '#/settings', class: active === 'settings' ? 'active' : '' }, '⚙️ Settings & AI'),
      h('a', { href: 'index.html', target: '_blank' }, '🎯 Student join page'),
      h('span', { class: 'mode-pill ' + (be.mode === 'cloud' ? 'cloud' : '') }, be.mode === 'cloud' ? be.label : 'Demo mode – this browser only'),
      h('div', { class: 'foot' }, user?.email || '', h('br'), h('a', { href: '#', style: { padding: 0, display: 'inline' }, onclick: async e => { e.preventDefault(); await be.signOut(); user = null; route(); } }, 'Sign out'))),
    h('main', { class: 'page' }, ...content)));
}

// ------------------------------------------------------------------ auth
function loginView() {
  let tab = 'in';
  const email = h('input', { class: 'input', type: 'email', autocomplete: 'email', placeholder: 'you@school.edu' });
  const pw = h('input', { class: 'input', type: 'password', autocomplete: 'current-password', placeholder: 'At least 6 characters' });
  const msg = h('p', { class: 'small', role: 'alert' });
  const btn = h('button', { class: 'btn primary big', style: { width: '100%' } });
  const tabs = h('div', { class: 'tabs' });
  const pwField = h('label', { class: 'field' }, 'Password', pw);
  const draw = () => {
    mount(tabs, [['in', 'Sign in'], ['up', 'Create account'], ['reset', 'Forgot password']].map(([k, l]) => h('button', { class: tab === k ? 'active' : '', onclick: () => { tab = k; draw(); } }, l)));
    btn.textContent = { in: 'Sign in', up: 'Create free account', reset: 'Send reset email' }[tab];
    pwField.classList.toggle('hidden', tab === 'reset');
    pw.autocomplete = tab === 'up' ? 'new-password' : 'current-password';
    msg.textContent = '';
  };
  btn.onclick = async () => {
    msg.textContent = ''; btn.disabled = true;
    try {
      if (tab === 'in') { user = await be.signIn(email.value.trim(), pw.value); go('#/library'); }
      else if (tab === 'up') {
        if (pw.value.length < 6) throw new Error('Use a password with at least 6 characters.');
        const r = await be.signUp(email.value.trim(), pw.value);
        if (r.needsConfirm) { msg.textContent = '✅ Account created. Open the confirmation email, click the link, then sign in here.'; msg.style.color = 'var(--ok)'; }
        else { user = r.user; go('#/library'); }
      } else { await be.resetPassword(email.value.trim()); msg.textContent = '✅ If that email has an account, a reset link is on its way.'; msg.style.color = 'var(--ok)'; }
    } catch (e) { msg.textContent = friendly(e); msg.style.color = 'var(--bad)'; }
    btn.disabled = false;
  };
  pw.addEventListener('keydown', e => { if (e.key === 'Enter') btn.click(); });
  if (be.mode === 'demo') {
    email.value = 'demo.teacher@classplay';
    mount(root, h('div', { class: 'auth-wrap' }, h('div', { class: 'card auth-card stack' },
      h('div', { class: 'logo', style: { color: 'var(--ink)' } }, h('span', { class: 'mark' }, '🎮'), 'ClassPlay'),
      h('div', { class: 'notice' }, h('b', {}, 'Demo mode. '), 'Supabase is not connected yet, so everything is saved in this browser only. Open student links in other tabs of this same browser to try a game. See DEPLOY.md to go live for real classes.'),
      h('label', { class: 'field' }, 'Your name or email (demo only)', email),
      h('button', { class: 'btn primary big', style: { width: '100%' }, onclick: async () => { user = await be.signIn(email.value.trim()); go('#/library'); } }, 'Enter the demo dashboard'))));
    return;
  }
  draw();
  mount(root, h('div', { class: 'auth-wrap' }, h('div', { class: 'card auth-card stack' },
    h('div', { class: 'logo', style: { color: 'var(--ink)' } }, h('span', { class: 'mark' }, '🎮'), 'ClassPlay'),
    h('p', { class: 'muted' }, 'Teacher dashboard. Students never need an account. They join with a link.'),
    tabs, h('label', { class: 'field' }, 'Email', email), pwField, btn, msg)));
  email.focus();
}

function setPasswordView() {
  const pw = h('input', { class: 'input', type: 'password', autocomplete: 'new-password' });
  mount(root, h('div', { class: 'auth-wrap' }, h('div', { class: 'card auth-card stack' }, h('h2', {}, 'Choose a new password'),
    h('label', { class: 'field' }, 'New password', pw),
    h('button', { class: 'btn primary', onclick: async () => {
      try { await be.updatePassword(pw.value); toast('Password updated', 'ok'); history.replaceState(null, '', location.pathname + '#/library'); window.addEventListener('hashchange', route); route(); }
      catch (e) { toast(friendly(e), 'bad'); } } }, 'Save password'))));
}

// ------------------------------------------------------------------ LIBRARY
async function libraryView() {
  const [lessons, counts] = await Promise.all([be.listLessons(), be.questionCounts().catch(() => [])]);
  const cnt = {}; for (const c of counts) { const x = (cnt[c.lesson_id] = cnt[c.lesson_id] || { a: 0, d: 0 }); c.status === 'approved' ? x.a++ : x.d++; }
  let grade = pref.get('grade', 'All'), folder = 'All', search = '';
  const gradeChips = h('div', { class: 'chips' }), folderChips = h('div', { class: 'chips' }), grid = h('div');
  const usedGrades = ['All', ...GRADES.filter(g => g.match(/Grade [3-6]$/) || lessons.some(l => l.grade === g))];
  const draw = () => {
    mount(gradeChips, usedGrades.map(g => h('button', { class: 'chip' + (grade === g ? ' active' : ''), onclick: () => { grade = g; pref.set('grade', g); folder = 'All'; draw(); } },
      g, g !== 'All' ? ` (${lessons.filter(l => l.grade === g).length})` : '')));
    const inGrade = lessons.filter(l => grade === 'All' || l.grade === grade);
    const folders = ['All', ...new Set([...FOLDERS, ...inGrade.map(l => l.folder)])];
    mount(folderChips, folders.map(f => h('button', { class: 'chip' + (folder === f ? ' active' : ''), onclick: () => { folder = f; draw(); } },
      f === 'All' ? '📁 All folders' : f, f !== 'All' ? ` ${inGrade.filter(l => l.folder === f).length}` : '')));
    const shown = inGrade.filter(l => (folder === 'All' || l.folder === folder) && (!search || l.title.toLowerCase().includes(search)));
    if (!lessons.length) return mount(grid, h('div', { class: 'card empty' }, h('div', { class: 'big-emoji' }, '📂'), h('h2', {}, 'Your Revision Library is empty'),
      h('p', {}, 'Create a lesson, upload a worksheet (PDF, Word, PowerPoint or a photo) and ClassPlay will turn it into questions and games.'),
      h('button', { class: 'btn primary big', onclick: newLesson }, '+ Create your first lesson')));
    if (!shown.length) return mount(grid, h('div', { class: 'empty' }, 'No lessons here yet.'));
    mount(grid, h('div', { class: 'grid-cards' }, shown.map(l => {
      const c = cnt[l.id] || { a: 0, d: 0 };
      return h('div', { class: 'card lesson-card', tabindex: 0, role: 'button', 'aria-label': 'Open ' + l.title,
        onclick: e => { if (!e.target.closest('.q-actions')) go('#/lesson/' + l.id); }, onkeydown: e => { if (e.key === 'Enter') go('#/lesson/' + l.id); } },
        h('div', { class: 'stripe', style: { background: GRADE_COLORS[l.grade] || '#9aa0c0' } }),
        h('div', { class: 'row' }, h('span', { class: 'badge brand' }, l.grade), h('span', { class: 'badge' }, l.folder)),
        h('h3', {}, l.title),
        h('div', { class: 'small muted' }, `✅ ${c.a} approved · 📝 ${c.d} drafts`, l.source_name ? h('div', {}, '📎 ' + l.source_name) : null),
        h('div', { class: 'small muted' }, 'Updated ' + fmtDate(l.updated_at)),
        h('div', { class: 'q-actions', style: { justifyContent: 'flex-start' } },
          h('button', { class: 'btn sm', onclick: () => renameLesson(l).then(route) }, '✏️ Rename / move'),
          h('button', { class: 'btn sm', onclick: () => duplicateLesson(l) }, '⧉ Duplicate'),
          h('button', { class: 'btn sm', onclick: async () => { if (await confirmBox('Delete lesson?', `“${l.title}”, its questions and its original file will be deleted. Past session reports are kept.`, 'Delete', true)) { await be.deleteLesson(l.id); toast('Lesson deleted'); route(); } } }, '🗑')));
    })));
  };
  const searchBox = h('input', { class: 'input', placeholder: '🔎 Search lessons', style: { maxWidth: '260px' }, oninput: e => { search = e.target.value.toLowerCase(); draw(); } });
  layout('library',
    h('div', { class: 'page-head' }, h('h1', {}, '📚 My Revision Library'), h('span', { class: 'spacer' }), searchBox, h('button', { class: 'btn primary', onclick: newLesson }, '+ New lesson')),
    h('div', { class: 'stack' }, gradeChips, folderChips, grid));
  draw();
}

function lessonForm(l = {}) {
  const title = h('input', { class: 'input', value: l.title || '', placeholder: 'e.g. Present Progressive Revision' });
  const grade = h('select', { class: 'input' }, GRADES.map(g => h('option', { value: g }, g))); grade.value = l.grade || pref.get('grade', 'Grade 4').replace('All', 'Grade 4');
  const folder = h('input', { class: 'input', list: 'folders', value: l.folder || 'Grammar' });
  const body = h('div', { class: 'stack' }, h('label', { class: 'field' }, 'Lesson title', title),
    h('div', { class: 'row' }, h('label', { class: 'field grow' }, 'Grade', grade), h('label', { class: 'field grow' }, 'Folder (choose or type a new one)', folder)),
    h('datalist', { id: 'folders' }, FOLDERS.map(f => h('option', { value: f }))));
  return { body, read: () => ({ title: title.value.trim(), grade: grade.value, folder: folder.value.trim() || 'Grammar' }) };
}
async function newLesson() {
  const f = lessonForm();
  const v = await modal('New lesson', f.body, [{ label: 'Cancel', result: null }, { label: 'Create lesson', class: 'primary', value: () => { const r = f.read(); if (!r.title) { toast('Please type a title', 'warn'); return false; } return r; } }]);
  if (!v) return;
  const l = await be.saveLesson(v);
  go(`#/lesson/${l.id}/material`);
}
async function renameLesson(l) {
  const f = lessonForm(l);
  const v = await modal('Rename or move lesson', f.body, [{ label: 'Cancel', result: null }, { label: 'Save', class: 'primary', value: () => f.read().title ? f.read() : false }]);
  if (v) { const full = await be.getLesson(l.id); await be.saveLesson({ ...full, ...v }); toast('Saved', 'ok'); }
}
async function duplicateLesson(l) {
  const full = await be.getLesson(l.id);
  const qs = await be.listQuestions(l.id);
  const copy = await be.saveLesson({ title: full.title + ' (copy)', grade: full.grade, folder: full.folder, source_text: full.source_text, source_name: full.source_name, settings: full.settings });
  await be.saveQuestions(copy.id, qs.map(q => ({ ...q, id: uid() })));
  toast('Lesson duplicated', 'ok'); route();
}

// ------------------------------------------------------------------ LESSON
async function lessonView(id, tab) {
  let lesson = await be.getLesson(id);
  let questions = (await be.listQuestions(id)).map(q => ({ ...q }));
  const save = async () => { await be.saveQuestions(id, questions); };
  const counts = () => ({ a: questions.filter(q => q.status === 'approved').length, d: questions.filter(q => q.status !== 'approved').length });
  const tabsEl = h('div', { class: 'tabs', role: 'tablist' }), body = h('div');
  const setTab = t => { tab = t; history.replaceState(null, '', `#/lesson/${id}/${t}`); drawTabs(); drawBody(); };
  const drawTabs = () => mount(tabsEl, [['material', '📎 Material'], ['questions', `❓ Question bank (${questions.length})`], ['sessions', '📊 Sessions & reports']]
    .map(([k, l]) => h('button', { role: 'tab', class: tab === k ? 'active' : '', onclick: () => setTab(k) }, l)));
  const drawBody = () => { if (tab === 'material') materialTab(); else if (tab === 'sessions') sessionsTab(); else questionsTab(); };

  layout('library',
    h('div', { class: 'crumbs' }, h('a', { href: '#/library' }, 'Library'), ` › ${lesson.grade} › ${lesson.folder}`),
    h('div', { class: 'page-head' }, h('h1', {}, lesson.title), h('button', { class: 'btn sm', onclick: async () => { await renameLesson(lesson); route(); } }, '✏️'),
      h('span', { class: 'spacer' }), h('button', { class: 'btn primary big', onclick: () => startSetup() }, '▶ Start live game')),
    tabsEl, body);
  drawTabs(); drawBody();

  // ---------- material ----------
  function materialTab() {
    const status = h('div', { class: 'small muted', role: 'status' });
    const text = h('textarea', { class: 'input', style: { minHeight: '340px', fontFamily: 'ui-monospace, Consolas, monospace', fontSize: '14px' }, value: lesson.source_text || '', placeholder: 'Upload a file above, or paste/type your lesson text here…' });
    const file = h('input', { type: 'file', accept: ACCEPT, class: 'hidden', onchange: e => handle(e.target.files[0]) });
    const dz = h('div', { class: 'dropzone', tabindex: 0, role: 'button', onclick: () => file.click(), onkeydown: e => { if (e.key === 'Enter') file.click(); } },
      h('div', { class: 'big-emoji' }, '📤'), h('h3', {}, 'Upload your worksheet or lesson'),
      h('p', { class: 'muted' }, 'PDF · Word (.docx) · PowerPoint (.pptx) · photos / scans (JPG, PNG) · text files'), file);
    dz.addEventListener('dragover', e => { e.preventDefault(); dz.classList.add('over'); });
    dz.addEventListener('dragleave', () => dz.classList.remove('over'));
    dz.addEventListener('drop', e => { e.preventDefault(); dz.classList.remove('over'); handle(e.dataTransfer.files[0]); });
    async function handle(f) {
      if (!f) return;
      if (f.size > 25 * 1024 * 1024) return toast('That file is larger than 25 MB. Please upload a smaller file.', 'bad');
      status.textContent = 'Reading ' + f.name + '…'; dz.style.opacity = .6;
      try {
        const r = await extractText(f, m => { status.textContent = m; });
        text.value = r.text;
        status.textContent = '';
        let path = lesson.source_path;
        try { path = await be.uploadOriginal(id, f); } catch (e) { toast('The text was read, but the original file could not be stored: ' + friendly(e), 'warn', 6000); }
        lesson = await be.saveLesson({ ...lesson, source_text: r.text, source_name: f.name, source_path: path });
        r.warnings.forEach(w => toast(w, 'warn', 7000));
        toast(`✅ Read ${r.text.split(/\s+/).length} words from ${f.name}. Check the text, then generate questions.`, 'ok', 5000);
        materialTab();
      } catch (e) { status.textContent = ''; toast(friendly(e), 'bad', 7000); }
      dz.style.opacity = 1;
    }
    mount(body, h('div', { class: 'stack' },
      dz, status,
      lesson.source_name ? h('div', { class: 'row small' }, '📎 Original file: ', h('b', {}, lesson.source_name),
        lesson.source_path ? h('button', { class: 'btn sm', onclick: async () => { const u = await be.originalUrl(lesson.source_path); if (u) window.open(u, '_blank'); else toast('Original file not found', 'warn'); } }, 'Open original') : null) : null,
      h('div', { class: 'card stack' },
        h('div', { class: 'row' }, h('h3', { style: { margin: 0 } }, 'Lesson text'), h('span', { class: 'spacer' }), h('span', { class: 'small muted' }, 'You can correct anything that was read wrongly.')),
        text,
        h('div', { class: 'row' },
          h('button', { class: 'btn', onclick: async () => { lesson = await be.saveLesson({ ...lesson, source_text: text.value }); toast('Text saved', 'ok'); } }, '💾 Save text'),
          h('button', { class: 'btn primary', onclick: async () => { lesson = await be.saveLesson({ ...lesson, source_text: text.value }); setTab('questions'); } }, 'Save & go to question generator ➜')))));
  }

  // ---------- question bank ----------
  function questionsTab() {
    const s = { count: 15, difficulty: 'mixed', types: GEN_TYPES.slice(), engine: 'builtin', ...(lesson.settings?.gen || {}) };
    let filter = 'all';
    const list = h('div', { class: 'q-list' }), head = h('div', { class: 'row' });
    const genStatus = h('div', { class: 'small muted', role: 'status' });
    const engineBox = h('div', { class: 'stack' });
    (async () => {
      const gpu = await webgpuSupported(); const key = !!aiSettings.get().geminiKey;
      if (s.engine === 'webllm' && !gpu) s.engine = 'builtin';
      if (s.engine === 'gemini' && !key) s.engine = 'builtin';
      const opt = (v, label, desc, ok = true) => h('label', { class: 'check', style: { alignItems: 'flex-start', opacity: ok ? 1 : .5 } },
        h('input', { type: 'radio', name: 'engine', value: v, checked: s.engine === v, disabled: !ok, onchange: () => { s.engine = v; } }),
        h('span', {}, h('b', {}, label), h('br'), h('span', { class: 'small muted' }, desc)));
      mount(engineBox, opt('builtin', 'Built-in generator', 'Free, unlimited, offline. Uses only sentences and words from your material.'),
        opt('webllm', 'In-browser AI', gpu ? 'Free & private. Runs on this computer. First use downloads ≈1 GB.' : 'Not available: this browser/computer has no WebGPU (use recent Chrome or Edge).', gpu),
        opt('gemini', 'Google Gemini (your free key)', key ? 'Uses your own free key. Google sets daily limits.' : 'Add a free key in Settings to enable.', key));
    })();
    const typeBoxes = GEN_TYPES.map(t => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: s.types.includes(t), onchange: e => { s.types = e.target.checked ? [...s.types, t] : s.types.filter(x => x !== t); } }), TYPES[t].icon + ' ' + TYPES[t].label));
    const genBtn = h('button', { class: 'btn primary', style: { width: '100%' }, onclick: runGen }, '✨ Generate draft questions');
    async function runGen() {
      if (!(lesson.source_text || '').trim()) { toast('Add lesson material first (Material tab).', 'warn'); return setTab('material'); }
      genBtn.disabled = true;
      try {
        let made = [];
        if (s.engine === 'builtin') {
          const r = generate(lesson.source_text, { count: s.count, difficulty: s.difficulty, types: s.types });
          made = r.questions;
          if (!made.length) toast('No questions could be built from this text. Check the Material tab: the text needs full sentences or “word – meaning” lines.', 'warn', 7000);
          else if (made.length < s.count) toast(`Only ${made.length} good questions could be built from this material without inventing content.`, 'warn', 6000);
        } else {
          const r = await aiGenerate(lesson.source_text, { engine: s.engine, count: Math.min(s.count, 15), difficulty: s.difficulty }, m => { genStatus.textContent = m; });
          made = r.questions;
          if (r.rejected) toast(`${r.rejected} AI question(s) were unusable and were skipped.`, 'warn');
          const flagged = made.filter(q => q.flagged).length;
          if (flagged) toast(`${flagged} AI question(s) could not be matched to your material. They are marked ⚠. Check them carefully.`, 'warn', 7000);
        }
        made.forEach(q => { q.topic = q.topic || lesson.title; });
        questions = questions.concat(made);
        await save();
        lesson = await be.saveLesson({ ...lesson, settings: { ...(lesson.settings || {}), gen: s } });
        if (made.length) toast(`Added ${made.length} draft questions. Review and approve them before playing.`, 'ok', 5000);
        filter = 'draft'; drawTabs(); drawList();
      } catch (e) { toast(friendly(e), 'bad', 8000); }
      genStatus.textContent = ''; genBtn.disabled = false;
    }
    const panel = h('div', { class: 'card stack gen-panel' },
      h('h3', { style: { margin: 0 } }, '✨ Generate questions'),
      h('div', { class: 'row' },
        h('label', { class: 'field grow' }, 'How many', h('input', { class: 'input', type: 'number', min: 1, max: 60, value: s.count, onchange: e => { s.count = Math.max(1, Math.min(60, +e.target.value || 10)); } })),
        h('label', { class: 'field grow' }, 'Difficulty', (() => { const sel = h('select', { class: 'input', onchange: e => { s.difficulty = e.target.value; } },
          [['mixed', 'Mixed'], ['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']].map(([v, l]) => h('option', { value: v }, l))); sel.value = s.difficulty; return sel; })())),
      h('details', {}, h('summary', { class: 'small', style: { cursor: 'pointer', fontWeight: 700 } }, 'Question types'), h('div', { class: 'type-grid', style: { marginTop: '8px' } }, typeBoxes)),
      h('div', {}, h('div', { class: 'field', style: { marginBottom: '6px' } }, 'Question writer'), engineBox),
      genBtn, genStatus,
      h('p', { class: 'small muted', style: { margin: 0 } }, 'New questions are saved as drafts. Students only ever see questions you approve.'));

    function drawList() {
      const c = counts();
      mount(head,
        ...[['all', `All (${questions.length})`], ['draft', `📝 Drafts (${c.d})`], ['approved', `✅ Approved (${c.a})`]].map(([k, l]) => h('button', { class: 'chip' + (filter === k ? ' active' : ''), onclick: () => { filter = k; drawList(); } }, l)),
        h('span', { class: 'spacer' }),
        c.d ? h('button', { class: 'btn sm ok', onclick: async () => { let n = 0; questions.forEach(q => { if (q.status !== 'approved' && !validate(q).length) { q.status = 'approved'; n++; } }); await save(); toast(`${n} question(s) approved`, 'ok'); drawTabs(); drawList(); } }, '✅ Approve all ready drafts') : null,
        c.d ? h('button', { class: 'btn sm', onclick: async () => { if (await confirmBox('Delete all drafts?', `${c.d} draft question(s) will be deleted.`, 'Delete drafts', true)) { questions = questions.filter(q => q.status === 'approved'); await save(); drawTabs(); drawList(); } } }, '🗑 Delete drafts') : null,
        h('button', { class: 'btn sm primary', onclick: async () => { const q = await editQuestion(null); if (q) { questions.push(q); await save(); drawTabs(); drawList(); } } }, '+ Add question'));
      const shown = questions.map((q, i) => [q, i]).filter(([q]) => filter === 'all' || (filter === 'approved' ? q.status === 'approved' : q.status !== 'approved'));
      if (!shown.length) return mount(list, h('div', { class: 'card empty' }, h('div', { class: 'big-emoji' }, '❓'), questions.length ? 'Nothing in this filter.' : 'No questions yet. Use “Generate questions” or “+ Add question”.'));
      mount(list, shown.map(([q, i]) => questionCard(q, i)));
    }
    function questionCard(q, i) {
      const errs = validate(q), d = q.data || {}, a = q.answer || {};
      const opts = Array.isArray(d.options) && q.type !== 'mistake'
        ? h('div', { class: 'q-opts' }, d.options.map((o, k) => h('span', { class: 'q-opt' + (a.value === k ? ' right' : '') }, o)))
        : h('div', { class: 'small' }, h('span', { class: 'muted' }, 'Answer: '), h('b', {}, answerText(q) || '—'));
      const move = async dir => { const j = i + dir; if (j < 0 || j >= questions.length) return; [questions[i], questions[j]] = [questions[j], questions[i]]; await save(); drawList(); };
      return h('div', { class: 'card q-card' + (q.flagged ? ' flagged' : '') },
        h('div', { class: 'q-num' }, i + 1),
        h('div', {},
          h('div', { class: 'row' }, h('span', { class: 'badge' }, TYPES[q.type]?.icon + ' ' + (TYPES[q.type]?.label || q.type)),
            h('span', { class: 'badge ' + (q.status === 'approved' ? 'ok' : 'warn') }, q.status === 'approved' ? 'Approved' : 'Draft'),
            h('span', { class: 'badge' }, q.difficulty), q.origin === 'ai' ? h('span', { class: 'badge brand' }, 'AI') : null),
          d.passage ? h('div', { class: 'small muted', style: { marginTop: '6px' } }, '📖 ' + d.passage.slice(0, 140) + (d.passage.length > 140 ? '…' : '')) : null,
          h('div', { class: 'q-prompt' }, q.type === 'mistake' ? (d.words || []).join(' ') : q.prompt),
          q.type === 'scramble' ? h('div', { class: 'small muted' }, 'Pieces: ' + (d.tiles || []).join(' · ')) : null,
          opts,
          q.note ? h('div', { class: 'q-note' }, q.note) : null,
          errs.length ? h('div', { class: 'q-note', style: { color: 'var(--bad)' } }, '⚠ ' + errs.join(' ')) : null),
        h('div', { class: 'q-actions' },
          q.status === 'approved'
            ? h('button', { class: 'btn sm', title: 'Move back to drafts', onclick: async () => { q.status = 'draft'; await save(); drawTabs(); drawList(); } }, '↩ Unapprove')
            : h('button', { class: 'btn sm ok', disabled: errs.length > 0, title: errs.join(' '), onclick: async () => { q.status = 'approved'; await save(); drawTabs(); drawList(); } }, '✅ Approve'),
          h('button', { class: 'btn sm', onclick: async () => { const n = await editQuestion(q); if (n) { questions[i] = n; await save(); drawTabs(); drawList(); } } }, '✏️ Edit'),
          h('button', { class: 'btn sm', 'aria-label': 'Move up', onclick: () => move(-1) }, '↑'), h('button', { class: 'btn sm', 'aria-label': 'Move down', onclick: () => move(1) }, '↓'),
          h('button', { class: 'btn sm', 'aria-label': 'Delete question', onclick: async () => { questions.splice(i, 1); await save(); drawTabs(); drawList(); toast('Question deleted'); } }, '🗑')));
    }
    mount(body, h('div', { class: 'two-col' }, panel, h('div', { class: 'stack' }, head, list)));
    drawList();
  }

  // ---------- sessions ----------
  async function sessionsTab() {
    mount(body, h('div', { class: 'muted' }, 'Loading…'));
    const ss = await be.listSessions(id);
    if (!ss.length) return mount(body, h('div', { class: 'card empty' }, h('div', { class: 'big-emoji' }, '📊'), 'No sessions yet. Click “▶ Start live game” to run one.'));
    mount(body, h('div', { class: 'card' }, h('table', { class: 't' },
      h('thead', {}, h('tr', {}, ['Date', 'Session', 'Code', 'Players', 'Class average', ''].map(x => h('th', {}, x)))),
      h('tbody', {}, ss.map(s => h('tr', {},
        h('td', {}, fmtDate(s.created_at)), h('td', {}, s.title, s.ended_at ? '' : h('span', { class: 'badge ok', style: { marginLeft: '6px' } }, 'open')),
        h('td', {}, h('code', {}, s.code)), h('td', {}, s.report?.participants ?? '–'),
        h('td', {}, s.report ? pctEl(s.report.average) : '–'),
        h('td', { class: 'row', style: { justifyContent: 'flex-end' } },
          !s.ended_at ? h('a', { class: 'btn sm primary', href: '#/live/' + s.id }, 'Control room') : null,
          h('a', { class: 'btn sm', href: '#/report/' + s.id }, '📊 Report'),
          h('button', { class: 'btn sm', onclick: () => rerun(s) }, '↻ Run again'),
          h('button', { class: 'btn sm', 'aria-label': 'Delete session', onclick: async () => { if (await confirmBox('Delete this session and its results?', 'This cannot be undone.', 'Delete', true)) { await be.deleteSession(s.id); sessionsTab(); } } }, '🗑'))))))));
  }
  async function rerun(s) {
    const full = await be.getSession(s.id);
    await launch(full.questions, full.title, full.settings);
  }

  // ---------- start a live game ----------
  async function startSetup() {
    const approved = questions.filter(q => q.status === 'approved' && !validate(q).length);
    if (!approved.length) { toast('Approve at least one question first (Question bank tab).', 'warn', 5000); return setTab('questions'); }
    const last = { count: approved.length, order: 'listed', timer: true, seconds: 30, autoOpen: true, autoClose: true, feedback: true, scores: true, late: true, ...(lesson.settings?.lastSession || {}) };
    last.count = Math.min(last.count || approved.length, approved.length);
    const f = {
      title: h('input', { class: 'input', value: lesson.title }),
      count: h('input', { class: 'input', type: 'number', min: 1, max: approved.length, value: last.count }),
      order: (() => { const s = h('select', { class: 'input' }, h('option', { value: 'listed' }, 'In question-bank order'), h('option', { value: 'shuffle' }, 'Random order')); s.value = last.order; return s; })(),
      timer: h('input', { type: 'checkbox', checked: last.timer }), seconds: h('input', { class: 'input', type: 'number', min: 5, max: 600, value: last.seconds, style: { width: '90px' } }),
      autoOpen: h('input', { type: 'checkbox', checked: last.autoOpen }), autoClose: h('input', { type: 'checkbox', checked: last.autoClose }),
      feedback: h('input', { type: 'checkbox', checked: last.feedback }), scores: h('input', { type: 'checkbox', checked: last.scores }), late: h('input', { type: 'checkbox', checked: last.late }),
    };
    const sw = (inp, label) => h('label', { class: 'switch' }, h('span', {}, label), inp);
    const body2 = h('div', { class: 'stack' },
      h('label', { class: 'field' }, 'Session title (students see this)', f.title),
      h('div', { class: 'row' }, h('label', { class: 'field grow' }, `Number of questions (max ${approved.length} approved)`, f.count), h('label', { class: 'field grow' }, 'Order', f.order)),
      h('div', { class: 'notice info small' }, '🎓 ', h('b', {}, 'Teacher-paced Live Quiz. '), 'Students cannot skip, go back or see the next question until you open it.'),
      h('div', {}, sw(f.timer, '⏱ Use a timer'), h('div', { class: 'row small' }, 'Seconds per question:', f.seconds),
        sw(f.autoClose, 'Close answering automatically when the timer ends'),
        sw(f.autoOpen, 'Students can answer as soon as a question is shown'),
        sw(f.feedback, 'Show each student if they were right (after you reveal)'),
        sw(f.scores, 'Show students their own score and rank'),
        sw(f.late, 'Let students join after the game has started')));
    const ok = await modal('Start a live game', body2, [{ label: 'Cancel', result: null }, { label: '🚀 Create game & get link', class: 'primary', result: true }]);
    if (!ok) return;
    const cfg = { count: Math.max(1, Math.min(approved.length, +f.count.value || approved.length)), order: f.order.value, timer: f.timer.checked,
      seconds: Math.max(5, Math.min(600, +f.seconds.value || 30)), autoOpen: f.autoOpen.checked, autoClose: f.autoClose.checked,
      feedback: f.feedback.checked, scores: f.scores.checked, late: f.late.checked };
    lesson = await be.saveLesson({ ...lesson, settings: { ...(lesson.settings || {}), lastSession: cfg } });
    let picked = cfg.order === 'shuffle' ? shuffle(approved) : approved.slice();
    picked = picked.slice(0, cfg.count).map(({ id: _id, lesson_id, owner, position, created_at, status, ...q }) => ({ ...q, points: q.points || 100 }));
    await launch(picked, f.title.value.trim() || lesson.title, cfg);
  }
  async function launch(qs, title, cfg) {
    try {
      const state = { title, status: 'lobby', phase: 'waiting', qIndex: -1, total: qs.length, locked: false, allowLateJoin: cfg.late !== false,
        showScores: cfg.scores !== false, showFeedback: cfg.feedback !== false, showLeaderboard: false, leaderboard: [], paused: false,
        timer: { enabled: !!cfg.timer, seconds: cfg.seconds || 30 }, question: null, reveal: null, mode: 'teacher', game: 'quiz' };
      const r = await be.createSession({ lessonId: id, title, questions: qs, settings: cfg, state });
      go('#/live/' + r.session_id);
    } catch (e) { toast(friendly(e), 'bad'); }
  }
}

// ------------------------------------------------------------------ question editor
const CHOICE_TYPES = ['mcq', 'tf', 'vocab', 'grammar', 'reading'];
async function editQuestion(orig) {
  const q = orig ? JSON.parse(JSON.stringify(orig)) : { id: uid(), type: 'mcq', prompt: '', data: { options: ['', '', ''] }, answer: { mode: 'choice', value: 0 }, explanation: '', difficulty: 'medium', status: 'draft', origin: 'teacher', points: 100 };
  // working form state
  const d = q.data || {}, a = q.answer || {};
  const F = {
    type: q.type, prompt: q.prompt || '', passage: d.passage || '', explanation: q.explanation || '', difficulty: q.difficulty || 'medium',
    options: Array.isArray(d.options) ? d.options.slice() : ['', '', ''], correct: a.mode === 'choice' ? a.value : 0,
    useOptions: q.type === 'fill' || q.type === 'complete' ? Array.isArray(d.options) : true,
    accept: a.mode === 'text' ? (a.accept || []).join('\n') : '', hint: d.hint || '',
    scrambleAnswer: q.type === 'scramble' ? (a.accept || [''])[0] : '', joiner: d.joiner ?? ' ',
    mistakeSentence: q.type === 'mistake' ? (d.words || []).join(' ') : '', fix: d.fix || '',
    pairs: q.type === 'match' ? (d.left || []).map((l, i) => [l, (d.right || [])[a.value?.[i]] ?? '']) : [['', ''], ['', ''], ['', '']],
    seqItems: q.type === 'sequence' ? (a.value || []).map(i => d.items[i]).join('\n') : '',
  };
  if (F.type === 'mistake' && a.mode === 'choice') F.correct = a.value;
  const typeSel = h('select', { class: 'input', onchange: e => { F.type = e.target.value; if (F.type === 'tf') { F.options = ['True', 'False']; if (F.correct > 1) F.correct = 0; } drawSpecific(); } },
    Object.entries(TYPES).map(([k, v]) => h('option', { value: k }, v.icon + ' ' + v.label)));
  typeSel.value = F.type;
  const prompt = h('textarea', { class: 'input', style: { minHeight: '64px' }, value: F.prompt, oninput: e => { F.prompt = e.target.value; } });
  const specific = h('div', { class: 'stack' });
  const diff = h('select', { class: 'input', onchange: e => { F.difficulty = e.target.value; } }, ['easy', 'medium', 'hard'].map(x => h('option', { value: x }, x))); diff.value = F.difficulty;
  const expl = h('input', { class: 'input', value: F.explanation, oninput: e => { F.explanation = e.target.value; }, placeholder: 'Shown to students when you reveal the answer' });
  const errBox = h('div', { class: 'small', style: { color: 'var(--bad)' } });
  const promptField = h('label', { class: 'field' }, 'Question / instruction', prompt);

  function optionsEditor(fixed = false) {
    const box = h('div');
    const draw = () => mount(box, h('div', { class: 'field' }, 'Options: tick the correct one'),
      F.options.map((o, i) => h('div', { class: 'opt-row' },
        h('input', { type: 'radio', name: 'correct', checked: F.correct === i, 'aria-label': 'Correct option ' + (i + 1), onchange: () => { F.correct = i; } }),
        h('input', { class: 'input', value: o, disabled: fixed, oninput: e => { F.options[i] = e.target.value; } }),
        !fixed && F.options.length > 2 ? h('button', { class: 'icon-btn', 'aria-label': 'Remove option', onclick: () => { F.options.splice(i, 1); if (F.correct >= F.options.length) F.correct = 0; draw(); } }, '✕') : h('span'))),
      !fixed && F.options.length < 6 ? h('button', { class: 'btn sm', style: { marginTop: '8px' }, onclick: () => { F.options.push(''); draw(); } }, '+ Add option') : null);
    draw(); return box;
  }
  const acceptEditor = label => h('label', { class: 'field' }, label || 'Accepted answers (one per line, capitals & final full stop are ignored)',
    h('textarea', { class: 'input', style: { minHeight: '70px' }, value: F.accept, oninput: e => { F.accept = e.target.value; } }));

  function drawSpecific() {
    promptField.classList.toggle('hidden', ['mistake', 'scramble', 'match', 'sequence'].includes(F.type) && false);
    const t = F.type, parts = [];
    if (t === 'reading') parts.push(h('label', { class: 'field' }, 'Reading passage', h('textarea', { class: 'input', value: F.passage, oninput: e => { F.passage = e.target.value; } })));
    if (CHOICE_TYPES.includes(t)) parts.push(optionsEditor(t === 'tf'));
    else if (t === 'fill' || t === 'complete') {
      parts.push(h('p', { class: 'small muted', style: { margin: 0 } }, 'Write the sentence with _____ where the gap is.'));
      parts.push(h('div', { class: 'row' }, h('label', { class: 'check' }, h('input', { type: 'radio', name: 'fm', checked: F.useOptions, onchange: () => { F.useOptions = true; drawSpecific(); } }), 'Students choose from options'),
        h('label', { class: 'check' }, h('input', { type: 'radio', name: 'fm', checked: !F.useOptions, onchange: () => { F.useOptions = false; drawSpecific(); } }), 'Students type the answer')));
      parts.push(F.useOptions ? optionsEditor() : acceptEditor());
    } else if (['spelling', 'short', 'correct'].includes(t)) {
      parts.push(acceptEditor(t === 'correct' ? 'The corrected sentence (add other acceptable versions on new lines)' : null));
      if (t === 'spelling') parts.push(h('label', { class: 'field' }, 'Hint shown to students (optional)', h('input', { class: 'input', value: F.hint, oninput: e => { F.hint = e.target.value; } })));
    } else if (t === 'scramble') {
      parts.push(h('label', { class: 'field' }, 'Correct answer (a sentence or a single word)', h('input', { class: 'input', value: F.scrambleAnswer, oninput: e => { F.scrambleAnswer = e.target.value; } })));
      parts.push(h('div', { class: 'row' }, h('label', { class: 'check' }, h('input', { type: 'radio', name: 'jn', checked: F.joiner === ' ', onchange: () => { F.joiner = ' '; } }), 'Mix the words'),
        h('label', { class: 'check' }, h('input', { type: 'radio', name: 'jn', checked: F.joiner === '', onchange: () => { F.joiner = ''; } }), 'Mix the letters')));
    } else if (t === 'mistake') {
      const pick = h('div', { class: 'word-pick' });
      const drawPick = () => mount(pick, F.mistakeSentence.split(/\s+/).filter(Boolean).map((w, i) => h('button', { class: F.correct === i ? 'sel' : '', onclick: () => { F.correct = i; drawPick(); } }, w)));
      parts.push(h('label', { class: 'field' }, 'Sentence WITH the mistake in it', h('input', { class: 'input', value: F.mistakeSentence, oninput: e => { F.mistakeSentence = e.target.value; drawPick(); } })),
        h('div', { class: 'field' }, 'Tap the wrong word:'), pick,
        h('label', { class: 'field' }, 'Correct word (shown when you reveal)', h('input', { class: 'input', value: F.fix, oninput: e => { F.fix = e.target.value; } })));
      drawPick();
    } else if (t === 'match') {
      const box = h('div');
      const draw = () => mount(box, h('div', { class: 'field' }, 'Pairs (left ↔ right). Students see the right side mixed up.'),
        F.pairs.map((p, i) => h('div', { class: 'pair-row' }, h('input', { class: 'input', value: p[0], placeholder: 'Word', oninput: e => { p[0] = e.target.value; } }),
          h('input', { class: 'input', value: p[1], placeholder: 'Match', oninput: e => { p[1] = e.target.value; } }),
          F.pairs.length > 2 ? h('button', { class: 'icon-btn', 'aria-label': 'Remove pair', onclick: () => { F.pairs.splice(i, 1); draw(); } }, '✕') : h('span'))),
        F.pairs.length < 8 ? h('button', { class: 'btn sm', style: { marginTop: '8px' }, onclick: () => { F.pairs.push(['', '']); draw(); } }, '+ Add pair') : null);
      draw(); parts.push(box);
    } else if (t === 'sequence') {
      parts.push(h('label', { class: 'field' }, 'Items in the CORRECT order (one per line). Students see them mixed up.',
        h('textarea', { class: 'input', style: { minHeight: '120px' }, value: F.seqItems, oninput: e => { F.seqItems = e.target.value; } })));
    }
    mount(specific, parts);
  }
  drawSpecific();

  const build = () => {
    const t = F.type; const out = { ...q, type: t, prompt: F.prompt.trim(), explanation: F.explanation.trim(), difficulty: F.difficulty, data: {}, flagged: false };
    const lines = s => s.split('\n').map(x => x.trim()).filter(Boolean);
    if (CHOICE_TYPES.includes(t) || ((t === 'fill' || t === 'complete') && F.useOptions)) {
      out.data.options = (t === 'tf' ? ['True', 'False'] : F.options).map(o => o.trim());
      out.answer = { mode: 'choice', value: F.correct };
      if (t === 'reading') out.data.passage = F.passage.trim();
    } else if (['fill', 'complete', 'spelling', 'short', 'correct'].includes(t)) {
      out.answer = { mode: 'text', accept: lines(F.accept) };
      if (t === 'spelling' && F.hint.trim()) out.data.hint = F.hint.trim();
    } else if (t === 'scramble') {
      const ans = F.scrambleAnswer.trim().replace(/[.!?]+$/, '');
      const pieces = F.joiner === '' ? ans.split('') : ans.split(/\s+/).filter(Boolean);
      let tiles = pieces, n = 0; while (pieces.length > 1 && tiles.join(F.joiner) === ans && n++ < 20) tiles = shuffle(pieces);
      out.data = { tiles, joiner: F.joiner }; out.answer = { mode: 'text', accept: ans ? [ans] : [] };
      if (!out.prompt) out.prompt = F.joiner === '' ? 'Unscramble the letters.' : 'Put the words in the correct order.';
    } else if (t === 'mistake') {
      out.data = { words: F.mistakeSentence.split(/\s+/).filter(Boolean), fix: F.fix.trim() };
      out.answer = { mode: 'choice', value: F.correct };
      if (!out.prompt) out.prompt = 'Tap the word that is wrong.';
    } else if (t === 'match') {
      const pairs = F.pairs.map(p => [p[0].trim(), p[1].trim()]).filter(p => p[0] && p[1]);
      if (new Set(pairs.map(p => p[1])).size !== pairs.length) return ['Each item on the right must be different.'];
      let right = pairs.map(p => p[1]), n = 0; while (pairs.length > 1 && right.join() === pairs.map(p => p[1]).join() && n++ < 20) right = shuffle(right);
      out.data = { left: pairs.map(p => p[0]), right }; out.answer = { mode: 'seq', value: pairs.map(p => right.indexOf(p[1])) };
      if (!out.prompt) out.prompt = 'Match each item to its pair.';
    } else if (t === 'sequence') {
      const items = lines(F.seqItems);
      if (new Set(items).size !== items.length) return ['Each item must be different.'];
      let shown = items, n = 0; while (items.length > 1 && shown.join() === items.join() && n++ < 20) shown = shuffle(items);
      out.data = { items: shown }; out.answer = { mode: 'seq', value: items.map(x => shown.indexOf(x)) };
      if (!out.prompt) out.prompt = 'Put these in the correct order.';
    }
    const errs = validate(out);
    if (errs.length) return errs;
    if (orig && JSON.stringify(orig) !== JSON.stringify(out)) out.note = orig.origin === 'teacher' ? '' : 'Edited by you.';
    return out;
  };
  return modal(orig ? 'Edit question' : 'Add a question', h('div', { class: 'stack' },
    h('div', { class: 'row' }, h('label', { class: 'field grow' }, 'Question type', typeSel), h('label', { class: 'field' }, 'Difficulty', diff)),
    promptField, specific, h('label', { class: 'field' }, 'Explanation (optional)', expl), errBox),
    [{ label: 'Cancel', result: null },
     { label: 'Save as draft', value: () => { const r = build(); if (Array.isArray(r)) { errBox.textContent = '⚠ ' + r.join(' '); return false; } return { ...r, status: 'draft' }; } },
     { label: '✅ Save & approve', class: 'primary', value: () => { const r = build(); if (Array.isArray(r)) { errBox.textContent = '⚠ ' + r.join(' '); return false; } return { ...r, status: 'approved' }; } }],
    { wide: true });
}

// ------------------------------------------------------------------ LIVE CONTROL ROOM
async function liveView(sid) {
  const sess = await be.getSession(sid);
  if (!sess) throw new Error('Session not found.');
  let state = await be.getLive(sid);
  let players = [], answers = [], busy = false, offset = 0, autoClosing = false;
  let safe = pref.get('safe', true);
  const cfg = sess.settings || {};
  const QS = sess.questions || [];
  const link = joinLink(sess.code);
  const left = h('div', { class: 'card panel' }), center = h('div', { class: 'card panel' }), right = h('div', { class: 'card panel' });
  const top = h('div', { class: 'live-top' });

  const setState = async (next, opts = {}) => {
    if (busy) return; busy = true;
    try { state = await be.setLive(sid, next, opts); if (state.serverNow) offset = Date.parse(state.serverNow) - Date.now(); }
    catch (e) { toast(friendly(e), 'bad'); }
    busy = false; drawAll();
  };
  const active = () => players.filter(p => !p.removed);
  const curAnswers = () => answers.filter(a => a.q_index === state.qIndex && active().some(p => p.id === a.player_id));
  const leaderboard = () => active().slice().sort((a, b) => b.score - a.score).slice(0, 10).map(p => ({ name: p.name, score: p.score }));
  const showQ = i => {
    const q = QS[i];
    const open = cfg.autoOpen !== false;
    const t = { ...state.timer, openedAt: null, deadline: null, remaining: null };
    const next = { ...state, status: 'running', paused: false, qIndex: i, phase: open ? 'open' : 'preview', question: publicQuestion(q, i, QS.length), reveal: null, timer: t,
      leaderboard: state.showLeaderboard ? leaderboard() : [] };
    return setState(next, open ? { markOpen: true, timerSeconds: t.enabled ? t.seconds : null } : {});
  };
  const A = {
    start: () => setState({ ...state, status: 'running', qIndex: 0, phase: 'waiting', question: null, reveal: null }),
    show: () => showQ(state.qIndex),
    open: () => setState({ ...state, phase: 'open' }, { markOpen: true, timerSeconds: state.timer.enabled ? state.timer.seconds : null }),
    close: () => setState({ ...state, phase: 'closed', timer: { ...state.timer, remaining: null } }),
    reveal: () => {
      const q = QS[state.qIndex];
      let dist = null;
      if (Array.isArray(q.data?.options) && q.type !== 'mistake') { dist = q.data.options.map(() => 0); curAnswers().forEach(a => { if (dist[a.answer?.value] != null) dist[a.answer.value]++; }); }
      return setState({ ...state, phase: 'revealed', reveal: { answer: answerText(q), explanation: q.explanation || '', dist }, leaderboard: state.showLeaderboard ? leaderboard() : [] });
    },
    next: () => state.qIndex + 1 < QS.length ? showQ(state.qIndex + 1) : A.end(),
    prev: () => state.qIndex > 0 && showQ(state.qIndex - 1),
    jump: i => showQ(i),
    restartQ: async () => { if (!await confirmBox('Restart this question?', 'Answers and points for this question will be removed and students can answer again.', 'Restart question')) return; await be.resetQuestion(sid, state.qIndex); await refresh(); showQ(state.qIndex); },
    restartGame: async () => { if (!await confirmBox('Restart the whole game?', 'All answers and scores are cleared. Students stay connected and the game goes back to the waiting room.', 'Restart game', true)) return;
      await be.resetGame(sid); await refresh(); setState({ ...state, status: 'lobby', phase: 'waiting', qIndex: -1, question: null, reveal: null, paused: false, leaderboard: [] }); },
    pause: () => {
      const t = { ...state.timer };
      if (state.phase === 'open' && t.enabled && t.deadline) t.remaining = Math.max(1, Math.round((Date.parse(t.deadline) - (Date.now() + offset)) / 1000));
      return setState({ ...state, paused: true, timer: t });
    },
    resume: () => {
      const t = { ...state.timer }; const rem = t.remaining; t.remaining = null;
      return setState({ ...state, paused: false, timer: t }, state.phase === 'open' && t.enabled && rem ? { timerSeconds: rem } : {});
    },
    extend: s => setState({ ...state }, { extendSeconds: s }),
    end: async () => {
      if (!await confirmBox('End the game?', 'Students will see their final results. You can view the report afterwards.', 'End game', true)) return;
      await refresh();
      await setState({ ...state, status: 'ended', phase: 'closed', paused: false, leaderboard: state.showLeaderboard ? leaderboard() : [] });
      try { await be.saveReport(sid, buildReport(sess, players, answers)); toast('Game ended. Results saved to the lesson.', 'ok'); } catch (e) { toast('Could not save the report: ' + friendly(e), 'bad'); }
      drawAll();
    },
    toggle: (k, v) => {
      const next = { ...state, [k]: v };
      if (k === 'showLeaderboard') next.leaderboard = v ? leaderboard() : [];
      return setState(next);
    },
    timerOn: v => {
      const t = { ...state.timer, enabled: v };
      return setState({ ...state, timer: t }, v && state.phase === 'open' && !state.paused ? { timerSeconds: t.seconds } : {});
    },
    seconds: s => setState({ ...state, timer: { ...state.timer, seconds: s } }),
    kick: async (p, removed) => { await be.updatePlayer(p.id, { removed }); await refresh(); setState({ ...state }); },
  };

  async function refresh() {
    try { [players, answers] = await Promise.all([be.listPlayers(sid), be.listAnswers(sid)]); } catch (e) { console.warn(e); }
    drawCenter(); drawPlayers(); drawTop();
    if (!left.contains(document.activeElement)) drawLeft();
  }
  let rt = null;
  cleanups.push(be.subscribeTeacher(sid, () => { clearTimeout(rt); rt = setTimeout(refresh, 250); }));
  const iv = setInterval(() => {
    const chip = document.getElementById('timerchip');
    if (state.phase === 'open' && state.timer?.enabled && state.timer.deadline) {
      const left = state.paused ? (state.timer.remaining || 0) * 1000 : Date.parse(state.timer.deadline) - (Date.now() + offset);
      if (chip) { chip.textContent = '⏱ ' + Math.max(0, Math.ceil(left / 1000)) + 's'; chip.classList.toggle('low', left < 6000); }
      if (!state.paused && left < -1000 && cfg.autoClose !== false && !autoClosing && !busy) { autoClosing = true; A.close().then(() => { autoClosing = false; }); }
    } else if (chip) chip.textContent = state.timer?.enabled ? `⏱ ${state.timer.seconds}s` : '⏱ off';
  }, 300);
  cleanups.push(() => clearInterval(iv));

  function drawTop() {
    mount(top,
      h('div', {}, h('div', { class: 'crumbs' }, h('a', { href: sess.lesson_id ? `#/lesson/${sess.lesson_id}/sessions` : '#/library' }, '← Back to lesson')), h('h1', { style: { margin: 0, fontSize: '22px' } }, sess.title)),
      h('span', { class: `status-pill st-${state.paused ? 'paused' : state.status}` }, state.paused ? 'Paused' : { lobby: 'Waiting room', running: 'Live', ended: 'Ended' }[state.status]),
      h('span', { class: 'spacer' }),
      h('div', { class: 'join-box' },
        h('div', {}, h('div', { class: 'small', style: { opacity: .8 } }, 'Join code'), h('div', { class: 'join-code' }, sess.code)),
        h('button', { class: 'btn', onclick: async () => { await copyText(link); toast('Joining link copied. Paste it into Teams or WhatsApp.', 'ok'); } }, '🔗 Copy link'),
        h('button', { class: 'btn', onclick: showQR }, '▦ QR code'),
        h('span', { class: 'small', style: { opacity: .85 } }, `👥 ${active().length}`)));
  }
  function showQR() {
    modal('Scan to join', h('div', { style: { textAlign: 'center' } },
      h('img', { class: 'qr-big', alt: 'QR code to join', src: 'data:image/svg+xml;utf8,' + encodeURIComponent(qrSVG(link)) }),
      h('div', { class: 'join-code', style: { color: 'var(--ink)', marginTop: '8px' } }, sess.code),
      h('p', { class: 'small muted', style: { wordBreak: 'break-all' } }, link)), [{ label: 'Copy link', value: async () => { await copyText(link); toast('Copied', 'ok'); return false; } }, { label: 'Close', class: 'primary', result: true }], { wide: true });
  }
  function drawLeft() {
    const sw = (label, checked, onchange, title) => h('label', { class: 'switch', title }, h('span', {}, label), h('input', { type: 'checkbox', checked, disabled: state.status === 'ended', onchange: e => onchange(e.target.checked) }));
    const secs = h('input', { class: 'input', type: 'number', min: 5, max: 600, value: state.timer?.seconds || 30, style: { width: '80px', padding: '6px 8px' },
      onchange: e => A.seconds(Math.max(5, Math.min(600, +e.target.value || 30))) });
    mount(left,
      h('h3', {}, 'Session control'),
      h('div', { class: 'ctrl-group btn-col' },
        state.status === 'lobby' ? h('button', { class: 'btn ok big', onclick: A.start, disabled: !active().length, title: active().length ? '' : 'Wait for students to join' }, '▶ Start game') : null,
        state.status === 'running' ? (state.paused ? h('button', { class: 'btn ok', onclick: A.resume }, '▶ Resume') : h('button', { class: 'btn warn', onclick: A.pause }, '⏸ Pause everyone')) : null,
        state.status !== 'ended' ? h('button', { class: 'btn danger', onclick: A.end }, '🏁 End game') : h('a', { class: 'btn primary', href: '#/report/' + sid }, '📊 View report'),
        state.status !== 'lobby' && state.status !== 'ended' ? h('button', { class: 'btn', onclick: A.restartGame }, '↺ Restart whole game') : null),
      h('div', { class: 'ctrl-group' },
        sw('🔒 Lock joining', !!state.locked, v => A.toggle('locked', v), 'Nobody new can join while locked'),
        sw('🚪 Allow late joiners', state.allowLateJoin !== false, v => A.toggle('allowLateJoin', v)),
        sw('⏱ Timer', !!state.timer?.enabled, A.timerOn),
        h('div', { class: 'row small' }, 'Seconds:', secs, h('span', { class: 'muted' }, '(next question)'))),
      h('div', { class: 'ctrl-group' },
        sw('⭐ Students see their score', state.showScores !== false, v => A.toggle('showScores', v)),
        sw('✔ Students see right / wrong', state.showFeedback !== false, v => A.toggle('showFeedback', v)),
        sw('🏆 Show leaderboard to students', !!state.showLeaderboard, v => A.toggle('showLeaderboard', v), 'Hidden until you switch it on')),
      be.provider === 'firebase' ? h('p', { class: 'small muted' }, 'ℹ Keep this page open during the game: it marks the answers.') : null,
      h('div', { class: 'ctrl-group' },
        sw('🙈 Screen-share safe', safe, v => { safe = v; pref.set('safe', v); drawCenter(); drawPlayers(); }, 'Hides answers and right/wrong on THIS screen until you reveal (useful when sharing your screen in Teams)')),
      h('div', { class: 'ctrl-group' }, h('h3', {}, 'Questions'),
        h('div', { class: 'q-jump' }, QS.map((q, i) => h('button', { class: i === state.qIndex ? 'cur' : '', disabled: state.status !== 'running', onclick: () => A.jump(i), title: q.prompt },
          `${i + 1}. ${answers.some(a => a.q_index === i) ? '✓ ' : ''}${q.type === 'mistake' ? (q.data.words || []).join(' ') : q.prompt}`)))));
  }
  function drawCenter() {
    const q = QS[state.qIndex];
    const phases = [['waiting', 'Get ready'], ['preview', 'Shown'], ['open', 'Answering'], ['closed', 'Closed'], ['revealed', 'Revealed']];
    const pi = phases.findIndex(p => p[0] === state.phase);
    const kids = [];
    if (state.status === 'lobby') {
      kids.push(h('h3', {}, 'Waiting room'), h('div', { class: 'current-q' }, active().length ? `${active().length} student(s) have joined.` : 'Share the link or code. Students appear on the right as they join.'),
        h('div', { class: 'row' }, h('button', { class: 'btn', onclick: async () => { await copyText(link); toast('Link copied', 'ok'); } }, '🔗 Copy joining link'), h('button', { class: 'btn', onclick: showQR }, '▦ Show QR code')),
        h('p', { class: 'small muted', style: { wordBreak: 'break-all' } }, link),
        h('div', { class: 'main-actions' }, h('button', { class: 'btn ok big', onclick: A.start, disabled: !active().length }, '▶ Start game')));
      return mount(center, ...kids);
    }
    if (state.status === 'ended') {
      kids.push(h('h3', {}, 'Game over'), h('div', { class: 'current-q' }, '🏁 The game has ended. Students can see their final results.'),
        h('div', { class: 'main-actions' }, h('a', { class: 'btn primary big', href: '#/report/' + sid }, '📊 View full report')),
        h('h3', {}, 'Final leaderboard'), h('div', { class: 'lb' }, leaderboard().map(p => h('div', {}, h('span', {}, p.name), h('b', {}, p.score)))));
      return mount(center, ...kids);
    }
    const hide = safe && state.phase !== 'revealed';
    kids.push(h('div', { class: 'phase-steps' }, phases.map((p, i) => h('span', { class: i === pi ? 'on' : i < pi ? 'done' : '' }, p[1]))));
    kids.push(h('div', { class: 'row' }, h('b', {}, `Question ${state.qIndex + 1} of ${QS.length}`), h('span', { class: 'badge' }, TYPES[q.type]?.icon + ' ' + TYPES[q.type]?.label), h('span', { class: 'spacer' }), h('span', { class: 'timer-chip', id: 'timerchip' }, '⏱')));
    if (q.data?.passage) kids.push(h('div', { class: 'small muted', style: { marginTop: '6px' } }, '📖 ' + q.data.passage));
    kids.push(h('div', { class: 'current-q' }, q.type === 'mistake' ? (q.data.words || []).join(' ') : q.prompt));
    kids.push(h('div', { class: 'small' }, h('span', { class: 'muted' }, 'Answer: '), hide ? h('span', { class: 'muted' }, '🙈 hidden until you reveal') : h('b', { style: { color: 'var(--ok)' } }, answerText(q))));
    // main buttons by phase
    const B = (label, fn, cls = '', dis = false) => h('button', { class: 'btn big ' + cls, onclick: fn, disabled: dis || state.paused }, label);
    const last = state.qIndex + 1 >= QS.length;
    const main = [];
    if (state.phase === 'waiting') main.push(B(`👁 Show question ${state.qIndex + 1}`, A.show, 'primary'));
    if (state.phase === 'preview') main.push(B('🟢 Open answering', A.open, 'ok'));
    if (state.phase === 'open') { main.push(B('⏹ Close answers', A.close, 'warn')); if (state.timer?.enabled) main.push(B('+15 s', () => A.extend(15)), B('+30 s', () => A.extend(30))); }
    if (state.phase === 'closed') main.push(B('✅ Reveal answer', A.reveal, 'primary'), B('🟢 Reopen answering', A.open));
    if (state.phase === 'revealed') main.push(last ? B('🏁 Finish game', A.end, 'danger') : B(`Next question ▶`, A.next, 'primary'));
    kids.push(h('div', { class: 'main-actions' }, main));
    kids.push(h('div', { class: 'row' },
      h('button', { class: 'btn sm', onclick: A.prev, disabled: state.qIndex === 0 || state.paused }, '◀ Previous'),
      h('button', { class: 'btn sm', onclick: A.restartQ, disabled: state.paused }, '↺ Restart question'),
      state.phase !== 'revealed' && !last ? h('button', { class: 'btn sm', onclick: A.next, disabled: state.paused }, 'Skip to next ▶') : null));
    // live stats
    const ca = curAnswers(), n = active().length, right = ca.filter(a => a.correct).length;
    kids.push(h('div', { class: 'stat-row' },
      h('div', { class: 'stat' }, h('b', {}, `${ca.length}/${n}`), h('span', {}, 'Answered')),
      h('div', { class: 'stat' }, h('b', {}, n - ca.length), h('span', {}, 'Not yet')),
      h('div', { class: 'stat' }, h('b', { style: { color: 'var(--ok)' } }, hide ? '–' : right), h('span', {}, 'Correct')),
      h('div', { class: 'stat' }, h('b', { style: { color: 'var(--bad)' } }, hide ? '–' : ca.length - right), h('span', {}, 'Incorrect'))));
    if (Array.isArray(q.data?.options) && q.type !== 'mistake') {
      const cnt = q.data.options.map((_, i) => ca.filter(a => a.answer?.value === i).length);
      kids.push(h('div', { class: 'dist' }, q.data.options.map((o, i) => h('div', { class: 'dist-row' },
        h('div', { class: 'dist-bar' + (!hide && q.answer.value === i ? ' right' : '') }, h('i', { style: { width: (ca.length ? 100 * cnt[i] / ca.length : 0) + '%' } }), h('span', {}, (!hide && q.answer.value === i ? '✅ ' : '') + o)),
        h('b', {}, cnt[i])))));
    }
    const pct = n ? Math.round(100 * active().reduce((s, p) => s + answers.filter(a => a.player_id === p.id && a.correct).length, 0) / Math.max(1, answers.filter(a => active().some(p => p.id === a.player_id)).length)) : 0;
    kids.push(h('p', { class: 'small muted' }, `Class accuracy so far: ${answers.length ? pct + '%' : '–'}`));
    mount(center, ...kids);
  }
  function drawPlayers() {
    const ca = curAnswers(); const hide = safe && state.phase !== 'revealed';
    const sorted = players.slice().sort((a, b) => (a.removed - b.removed) || (b.score - a.score) || a.name.localeCompare(b.name));
    mount(right, h('h3', {}, `Students (${active().length})`),
      !players.length ? h('p', { class: 'muted small' }, 'Nobody has joined yet.') : null,
      h('div', { class: 'players' }, sorted.map(p => {
        const a = ca.find(x => x.player_id === p.id);
        const dot = !a ? '' : hide ? 'ans' : a.correct ? 'right' : 'wrong';
        return h('div', { class: 'player' + (p.removed ? ' removed' : '') },
          h('span', { class: 'dot ' + dot, title: !a ? 'Not answered' : hide ? 'Answered' : a.correct ? 'Correct' : 'Incorrect' }),
          h('span', {}, p.name), h('b', {}, p.score),
          p.removed ? h('button', { class: 'btn sm', onclick: () => A.kick(p, false) }, 'Let back')
                    : h('button', { class: 'icon-btn', title: 'Remove ' + p.name, 'aria-label': 'Remove ' + p.name, onclick: async () => { if (await confirmBox('Remove student?', `${p.name} will be disconnected from this game.`, 'Remove', true)) A.kick(p, true); } }, '✕'));
      })),
      h('p', { class: 'small muted' }, '● purple = answered · green/red = right/wrong'));
  }
  function drawAll() { drawTop(); drawLeft(); drawCenter(); drawPlayers(); }

  layout('library', top, h('div', { class: 'live-grid' }, left, center, right));
  drawAll(); refresh();
}

// ------------------------------------------------------------------ REPORT
function pctEl(p) { return h('span', { class: 'pct ' + (p == null ? '' : p < 50 ? 'low' : p < 75 ? 'mid' : 'high') }, p == null ? '–' : p + '%'); }
async function reportView(sid) {
  const sess = await be.getSession(sid);
  if (!sess) throw new Error('Session not found.');
  let rep = sess.report;
  const live = !rep;
  if (!rep) rep = buildReport(sess, await be.listPlayers(sid), await be.listAnswers(sid));
  const xlsx = async () => {
    try { const blob = await reportToXlsx(rep, await jszip()); const a = h('a', { href: URL.createObjectURL(blob), download: `${rep.title.replace(/[^\w\- ]+/g, '').trim() || 'report'} ${new Date(rep.date).toISOString().slice(0, 10)}.xlsx` }); document.body.appendChild(a); a.click(); a.remove(); }
    catch (e) { toast(friendly(e), 'bad'); }
  };
  layout('library',
    h('div', { class: 'crumbs no-print' }, h('a', { href: sess.lesson_id ? `#/lesson/${sess.lesson_id}/sessions` : '#/library' }, '← Back to lesson')),
    h('div', { class: 'page-head' }, h('h1', {}, '📊 ' + rep.title), h('span', { class: 'muted' }, fmtDate(rep.date) + ' · code ' + rep.code), h('span', { class: 'spacer' }),
      h('button', { class: 'btn no-print', onclick: xlsx }, '⬇ Excel'), h('button', { class: 'btn no-print', onclick: () => window.print() }, '🖨 Print / save as PDF')),
    live ? h('div', { class: 'notice no-print', style: { marginBottom: '14px' } }, 'This game has not ended yet. Figures are live so far.') : null,
    h('div', { class: 'kpis' },
      h('div', { class: 'card kpi' }, h('span', { class: 'muted small' }, 'Participants'), h('b', {}, rep.participants)),
      h('div', { class: 'card kpi' }, h('span', { class: 'muted small' }, 'Class average'), h('b', {}, pctEl(rep.average))),
      h('div', { class: 'card kpi' }, h('span', { class: 'muted small' }, 'Questions asked'), h('b', {}, `${rep.questionsAsked}/${rep.totalQuestions}`))),
    h('div', { class: 'grid-cards', style: { marginBottom: '16px' } },
      h('div', { class: 'card' }, h('h3', {}, '🧗 Most challenging'), rep.hardest.length ? rep.hardest.map(q => h('p', { class: 'small' }, pctEl(q.pct), ` Q${q.index + 1}: ${q.prompt}`)) : h('p', { class: 'muted' }, '–')),
      h('div', { class: 'card' }, h('h3', {}, '🌟 Best answered'), rep.easiest.length ? rep.easiest.map(q => h('p', { class: 'small' }, pctEl(q.pct), ` Q${q.index + 1}: ${q.prompt}`)) : h('p', { class: 'muted' }, '–')),
      h('div', { class: 'card' }, h('h3', {}, '📌 Revise again'), rep.revise.length ? rep.revise.map(r => h('p', { class: 'small' }, pctEl(r.pct), ' ' + r.area)) : h('p', { class: 'muted small' }, 'No question type below 60%. 🎉'))),
    h('div', { class: 'card', style: { marginBottom: '16px' } }, h('h3', {}, 'Students'), h('table', { class: 't' },
      h('thead', {}, h('tr', {}, ['#', 'Name', 'Score', 'Correct', 'Answered', '%'].map(x => h('th', {}, x)))),
      h('tbody', {}, rep.students.map((s, i) => h('tr', {}, h('td', {}, i + 1), h('td', {}, s.name), h('td', {}, s.score), h('td', {}, s.correct), h('td', {}, s.answered), h('td', {}, pctEl(s.pct))))))),
    h('div', { class: 'card', style: { marginBottom: '16px' } }, h('h3', {}, 'Questions'), h('table', { class: 't' },
      h('thead', {}, h('tr', {}, ['#', 'Question', 'Correct answer', 'Right', 'Wrong', '%'].map(x => h('th', {}, x)))),
      h('tbody', {}, rep.questions.map(q => h('tr', {}, h('td', {}, q.index + 1), h('td', {}, q.prompt, h('div', { class: 'small muted' }, q.typeLabel)), h('td', {}, q.answer), h('td', {}, q.correct), h('td', {}, q.incorrect), h('td', {}, pctEl(q.pct))))))),
    h('div', { class: 'card' }, h('h3', {}, 'Answer grid'), h('div', { style: { overflow: 'auto' } }, h('table', { class: 't' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Name'), rep.questions.map(q => h('th', {}, 'Q' + (q.index + 1))))),
      h('tbody', {}, rep.students.map(s => h('tr', {}, h('td', {}, s.name), s.perQuestion.map(v => h('td', { style: { color: v == null ? '#aaa' : v ? 'var(--ok)' : 'var(--bad)', fontWeight: 800 } }, v == null ? '–' : v ? '✓' : '✗')))))))));
}

// ------------------------------------------------------------------ SETTINGS
async function settingsView() {
  const s = aiSettings.get();
  const gpu = await webgpuSupported();
  const model = h('select', { class: 'input', onchange: e => aiSettings.set({ webllmModel: e.target.value }) }, WEBLLM_MODELS.map(m => h('option', { value: m.id }, m.label)));
  model.value = s.webllmModel || WEBLLM_MODELS[0].id;
  const key = h('input', { class: 'input', type: 'password', value: s.geminiKey || '', placeholder: 'Paste your free API key', autocomplete: 'off' });
  const gm = h('input', { class: 'input', value: s.geminiModel || 'gemini-flash-latest' });
  layout('settings',
    h('div', { class: 'page-head' }, h('h1', {}, '⚙️ Settings & AI')),
    h('div', { class: 'grid-cards', style: { gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))' } },
      h('div', { class: 'card stack' }, h('h3', {}, '✨ Built-in generator'), h('span', { class: 'badge ok' }, 'Always on · free · unlimited'),
        h('p', { class: 'small' }, 'Builds multiple choice, true/false, fill in the blanks, word order, spelling, find-the-mistake, sentence correction, matching and sequencing questions using ONLY the sentences and word lists in your material. It also reads the questions already on your worksheet (and its answer key, if there is one).'),
        h('p', { class: 'small muted' }, 'It cannot write open reading-comprehension questions. For those use the AI options or add them yourself.')),
      h('div', { class: 'card stack' }, h('h3', {}, '💻 In-browser AI'), h('span', { class: 'badge ' + (gpu ? 'ok' : 'bad') }, gpu ? 'Supported on this computer' : 'Not supported in this browser'),
        h('p', { class: 'small' }, 'An open-source AI model runs on this computer. It is free, needs no account and has no limits, and your material never leaves your computer. The first use downloads the model (about 1 GB), and the browser keeps it for next time. Needs a recent Chrome or Edge and a reasonably modern laptop. It is slower than cloud AI and makes more mistakes, so always review.'),
        h('label', { class: 'field' }, 'Model', model)),
      h('div', { class: 'card stack' }, h('h3', {}, '☁️ Google Gemini (optional)'),
        h('p', { class: 'small' }, 'If you want stronger AI, create a free API key at ', h('a', { href: 'https://aistudio.google.com/apikey', target: '_blank', rel: 'noopener' }, 'Google AI Studio'),
          ' (no credit card needed). The free tier has request limits that Google sets and can change. Google may use free-tier data to improve its products, so only worksheet text is sent, never student names. The key is stored only in this browser.'),
        h('label', { class: 'field' }, 'API key', key), h('label', { class: 'field' }, 'Model name', gm),
        h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: () => { aiSettings.set({ geminiKey: key.value.trim(), geminiModel: gm.value.trim() || 'gemini-flash-latest' }); toast('Saved', 'ok'); } }, 'Save'),
          h('button', { class: 'btn', onclick: () => { aiSettings.set({ geminiKey: '' }); key.value = ''; toast('Key removed'); } }, 'Remove key'))),
      h('div', { class: 'card stack' }, h('h3', {}, '👤 Account & data'),
        h('p', { class: 'small' }, 'Signed in as ', h('b', {}, user?.email || '')),
        be.mode === 'demo'
          ? h('div', { class: 'stack' }, h('div', { class: 'notice small' }, 'Demo mode: data lives only in this browser. Follow DEPLOY.md to connect a free Supabase project for real classes.'),
              h('button', { class: 'btn danger', onclick: async () => { if (await confirmBox('Clear all demo data?', 'All demo lessons, questions and sessions in this browser will be deleted.', 'Clear', true)) { await be.clearAll(); toast('Demo data cleared'); go('#/library'); } } }, 'Clear demo data'))
          : be.provider === 'firebase'
            ? h('p', { class: 'small muted' }, 'Free Firebase Spark plan: 50,000 reads and 20,000 writes a day and 1 GB of data. One 40-minute game with 30 students uses roughly 3,000–6,000 reads. If the daily quota runs out, the app stops until it resets. You are never charged. Keep this dashboard open during a game: it marks the answers.')
            : h('p', { class: 'small muted' }, 'Free Supabase plan: 500 MB database, 1 GB file storage, 200 students connected at the same time, 2 million real-time messages a month. Free projects pause after 7 days of no use. Your data is kept, and you press “Restore” in the Supabase dashboard to wake it up.'))));
}

boot();
