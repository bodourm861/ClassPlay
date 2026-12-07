// STUDENT APP — no account, no password, no download. Link → first name → play.
// Students only ever see what the teacher has opened; every answer is checked by the server.
import { getBackend, friendly, errCode, isDemo } from './backend.js';
import { h, mount, toast, confetti } from './ui.js';

const app = document.getElementById('app');
const params = new URLSearchParams(location.search);
let code = (params.get('s') || params.get('code') || '').trim().toUpperCase();
let lastRev;
let be, me = null, unsub = null, st = null, status = null, offset = 0, lastKey = '', sentFor = new Set(), celebrated = false;
const SHAPES = ['▲', '◆', '●', '■', '★', '⬟'];
// Remember who this device is, so a refresh or a dropped connection rejoins automatically.
// Demo mode keeps it per browser TAB, so one computer can try several students side by side.
const mem = () => (isDemo() ? sessionStorage : localStorage);
const store = {
  get: c => { try { return JSON.parse(mem().getItem('cp_player_' + c) || 'null'); } catch { return null; } },
  set: (c, v) => { try { mem().setItem('cp_player_' + c, JSON.stringify(v)); } catch {} },
  del: c => { try { mem().removeItem('cp_player_' + c); } catch {} },
};

function shell(...kids) {
  return mount(app, h('div', { class: 's-wrap' },
    h('div', { class: 's-top' }, h('span', {}, '🎮 ClassPlay'),
      me ? h('span', { class: 'who', id: 'who' }, `👋 ${me.name}`, status?.score != null ? `  ·  ⭐ ${status.score}` : '') : (isDemo() ? h('span', { class: 'who' }, 'Demo mode') : null)),
    h('main', { class: 's-main' }, ...kids)));
}
const card = (...k) => h('div', { class: 's-card' }, ...k);

async function init() {
  try { be = await getBackend(); }
  catch (e) { shell(card(h('div', { class: 'big-emoji' }, '📡'), h('div', { class: 's-title' }, 'No connection'), h('p', { class: 's-sub' }, 'Check the internet and reload the page.'))); return; }
  if (!code) return codeScreen();
  const saved = store.get(code);
  if (saved) {
    try {
      const s = await be.myStatus(saved.token);
      if (s.found && !s.removed) { me = saved; status = s; return enter(); }
    } catch {}
    store.del(code);
  }
  joinScreen();
}

function codeScreen(err) {
  const inp = h('input', { class: 's-input', placeholder: 'GAME CODE', maxlength: 6, autocomplete: 'off', autocapitalize: 'characters', 'aria-label': 'Game code' });
  const go = () => { const c = inp.value.trim().toUpperCase(); if (c.length < 4) return; code = c; history.replaceState(null, '', '?s=' + c); joinScreen(); };
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
  shell(card(h('div', { class: 'big-emoji' }, '🎯'), h('div', { class: 's-title' }, 'Join a game'),
    err ? h('p', { class: 's-sub', style: { color: '#e5484d' } }, err) : h('p', { class: 's-sub' }, 'Type the code your teacher shared'),
    inp, h('button', { class: 's-btn', onclick: go }, 'Next ➜')));
  inp.focus();
}

async function joinScreen() {
  let live = null;
  try { live = await be.findLive(code); } catch {}
  if (!live) return codeScreen('We could not find game “' + code + '”. Check the code.');
  if (live.state?.status === 'ended') return shell(card(h('div', { class: 'big-emoji' }, '🏁'), h('div', { class: 's-title' }, 'This game has finished'), h('p', { class: 's-sub' }, 'Ask your teacher for a new link.')));
  const inp = h('input', { class: 's-input', placeholder: 'Your first name', maxlength: 24, autocomplete: 'given-name', 'aria-label': 'Your first name' });
  const msg = h('p', { class: 's-sub', role: 'alert' });
  const btn = h('button', { class: 's-btn go' }, "Let's play! 🚀");
  const go = async () => {
    const name = inp.value.trim();
    if (!name) { msg.textContent = 'Please type your first name.'; return; }
    btn.disabled = true; msg.textContent = '';
    try {
      me = await be.join(code, name);
      store.set(code, me);
      enter();
    } catch (e) { msg.textContent = friendly(e); msg.style.color = '#e5484d'; btn.disabled = false; inp.focus(); }
  };
  btn.onclick = go; inp.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
  shell(card(h('div', { class: 'big-emoji bounce' }, '🙋'), h('div', { class: 's-title' }, live.state?.title || 'Welcome!'),
    h('p', { class: 's-sub' }, 'What is your name?'), inp, btn, msg));
  inp.focus();
}

function enter() {
  unsub?.();
  unsub = be.subscribeLive(me.session_id, onState);
  setInterval(tick, 250);
}

async function onState(state) {
  st = state;
  // clock correction: only from FRESH state changes (an old cached state would give a wrong offset)
  if (st.serverNow && lastRev !== undefined && st.rev !== lastRev) offset = Date.parse(st.serverNow) - Date.now();
  lastRev = st.rev;
  try { status = await be.myStatus(me.token); } catch (e) { if (errCode(e) === 'NOT_IN_SESSION') status = { found: false }; }
  if (!status?.found || status.removed) {
    unsub?.(); store.del(code);
    shell(card(h('div', { class: 'big-emoji' }, '👋'), h('div', { class: 's-title' }, 'You have left the game'), h('p', { class: 's-sub' }, 'Your teacher removed you from this game. Ask your teacher if this is a mistake.')));
    me = null; return;
  }
  const who = document.getElementById('who'); if (who) who.textContent = `👋 ${me.name}` + (status.score != null ? `  ·  ⭐ ${status.score}` : '');
  // pause veil
  let veil = document.getElementById('veil');
  if (st.paused && st.status === 'running') { if (!veil) document.body.appendChild(h('div', { class: 'paused-veil', id: 'veil' }, h('div', {}, h('div', { class: 'big-emoji' }, '⏸️'), 'Paused', h('div', { style: { fontSize: '18px', fontWeight: 600 } }, 'Wait for your teacher…')))); }
  else veil?.remove();
  const answered = status.answered || sentFor.has(st.qIndex + ':' + (st.timer?.openedAt || ''));
  const key = JSON.stringify([st.status, st.phase, st.qIndex, st.question?.prompt, answered, st.showLeaderboard && st.leaderboard, st.showScores, st.showFeedback, st.reveal, status.correct, st.status === 'lobby' ? status.players : 0, document.getElementById('inputs')?.dataset.timeup ? st.timer?.deadline : '']);
  if (key === lastKey) return;
  lastKey = key;
  render(answered);
}

function render(answered) {
  if (st.status === 'lobby') {
    return shell(card(h('div', { class: 'big-emoji bounce' }, '✅'), h('div', { class: 's-title' }, `You're in, ${me.name}!`),
      h('p', { class: 's-sub' }, 'Look at your teacher’s screen. The game will start soon.'),
      h('p', { class: 's-sub' }, `👥 ${status.players} player${status.players === 1 ? '' : 's'} joined`), leaderboardEl()));
  }
  if (st.status === 'ended') return finalScreen();
  const q = st.question; const n = (st.qIndex ?? 0) + 1;
  switch (st.phase) {
    case 'waiting':
      return shell(card(h('div', { class: 'big-emoji bounce' }, '👀'), h('div', { class: 's-title' }, `Get ready for question ${n}`),
        h('p', { class: 's-sub' }, `Question ${n} of ${st.total}. Your teacher will open it soon.`), leaderboardEl()));
    case 'preview': case 'open':
      return questionScreen(q, answered);
    case 'closed':
      return shell(card(h('div', { class: 'big-emoji' }, answered ? '📨' : '⌛'),
        h('div', { class: 's-title' }, answered ? 'Answer received!' : 'Answers are closed'),
        h('p', { class: 's-sub' }, answered ? 'Wait for your teacher to show the correct answer.' : 'You did not answer this one. Get ready for the next!'),
        leaderboardEl()));
    case 'revealed': return revealScreen(answered);
    default: return shell(card(h('div', { class: 'big-emoji' }, '⏳'), h('div', { class: 's-title' }, 'Please wait…')));
  }
}

function questionScreen(q, answered) {
  if (!q) return shell(card(h('div', { class: 's-title' }, 'Please wait…')));
  const canAnswer = st.phase === 'open' && !answered;
  const head = h('div', { class: 'q-head' }, h('span', { class: 'q-count' }, `Question ${q.index + 1} / ${q.total}`),
    st.timer?.enabled && st.phase === 'open' ? h('div', { class: 'timer-ring', id: 'ring' }, h('span', { id: 'ringtxt' }, '')) : null);
  const body = [];
  if (q.data?.passage) body.push(h('div', { class: 'passage' }, q.data.passage));
  body.push(h('div', { class: 'q-text' }, q.prompt));
  if (answered) {
    body.push(h('div', { class: 'big-emoji' }, '📨'), h('div', { class: 's-title' }, 'Answer sent!'), h('p', { class: 's-sub' }, 'Wait for your teacher…'));
  } else {
    body.push(inputFor(q, canAnswer));
    if (!canAnswer) body.push(h('p', { class: 's-sub', id: 'waitmsg' }, '⏳ Read the question. Your teacher will open answering soon.'));
  }
  shell(card(head, ...body));
  tick();
}

function send(value) {
  const tag = st.qIndex + ':' + (st.timer?.openedAt || '');
  if (sentFor.has(tag)) return;
  document.querySelectorAll('.s-card button, .s-card input').forEach(b => b.disabled = true);
  be.submit(me.token, st.qIndex, value).then(() => {
    sentFor.add(tag); lastKey = ''; onState(st);
  }).catch(e => {
    const c = errCode(e);
    if (c === 'ALREADY_ANSWERED') { sentFor.add(tag); lastKey = ''; onState(st); return; }
    toast(friendly(e), 'bad');
    if (!['QUESTION_CLOSED', 'TIME_UP', 'NOT_IN_SESSION'].includes(c)) document.querySelectorAll('.s-card button, .s-card input').forEach(b => b.disabled = false);
  });
}

function inputFor(q, enabled) {
  const d = q.data || {};
  const box = h('div', { id: 'inputs' });
  if (Array.isArray(d.options) && q.type !== 'mistake') {
    const isTF = q.type === 'tf';
    const grid = h('div', { class: 'answers' + (d.options.length <= 2 && !isTF ? ' one' : '') });
    d.options.forEach((o, i) => grid.appendChild(h('button', {
      class: `ans ${isTF ? (i === 0 ? 'tf-true' : 'tf-false') : 'c' + (i % 6)}`, disabled: !enabled,
      onclick: e => { e.currentTarget.classList.add('chosen'); grid.querySelectorAll('.ans').forEach(b => { if (b !== e.currentTarget) b.classList.add('dim'); }); send(i); },
    }, h('span', { class: 'shape' }, isTF ? (i === 0 ? '👍' : '👎') : SHAPES[i % 6]), h('span', {}, o))));
    box.appendChild(grid);
  } else if (q.type === 'scramble') {
    const tiles = d.tiles || [], built = [];
    const area = h('div', { class: 'built', 'aria-label': 'Your answer' });
    const pool = h('div', { class: 'tiles' });
    const sendBtn = h('button', { class: 's-btn go', disabled: true, onclick: () => send(built.map(i => tiles[i]).join(d.joiner ?? ' ')) }, 'Send ✔');
    const draw = () => {
      mount(area, built.length ? built.map((ti, k) => h('button', { class: 'tile', disabled: !enabled, onclick: () => { built.splice(k, 1); draw(); } }, tiles[ti])) : h('span', { class: 'muted' }, 'Tap the pieces in the right order'));
      mount(pool, tiles.map((t, i) => h('button', { class: 'tile' + (built.includes(i) ? ' used' : ''), disabled: !enabled, onclick: () => { built.push(i); draw(); } }, t)));
      sendBtn.disabled = !enabled || built.length !== tiles.length;
    };
    draw(); box.append(area, pool, sendBtn);
  } else if (q.type === 'mistake') {
    let sel = -1;
    const words = h('div', { class: 'word-tap' });
    const sendBtn = h('button', { class: 's-btn go', disabled: true, onclick: () => send(sel) }, 'Send ✔');
    (d.words || []).forEach((w, i) => words.appendChild(h('button', { disabled: !enabled, onclick: e => {
      sel = i; words.querySelectorAll('button').forEach(b => b.classList.remove('sel')); e.currentTarget.classList.add('sel'); sendBtn.disabled = false; } }, w)));
    box.append(words, sendBtn);
  } else if (q.type === 'match') {
    const left = d.left || [], right = d.right || [], pairs = new Array(left.length).fill(null);
    const colors = ['#e5484d', '#1c7ed6', '#f2a10c', '#2f9e44', '#8e44ad', '#e8590c'];
    let pick = null;
    const L = h('div'), R = h('div');
    const sendBtn = h('button', { class: 's-btn go', disabled: true, onclick: () => send(pairs) }, 'Send ✔');
    const draw = () => {
      mount(L, left.map((t, i) => h('button', { class: pick === i ? 'sel' : '', disabled: !enabled, onclick: () => { pick = i; draw(); } }, t,
        pairs[i] != null ? h('span', { class: 'tag', style: { background: colors[i % 6] } }, i + 1) : null)));
      mount(R, right.map((t, j) => { const li = pairs.indexOf(j); return h('button', { disabled: !enabled, onclick: () => {
        if (pick == null) { toast('First tap a word on the left'); return; }
        const prev = pairs.indexOf(j); if (prev >= 0) pairs[prev] = null; pairs[pick] = j; pick = pairs.indexOf(null) >= 0 ? pairs.indexOf(null) : null; draw(); } },
        t, li >= 0 ? h('span', { class: 'tag', style: { background: colors[li % 6] } }, li + 1) : null); }));
      sendBtn.disabled = !enabled || pairs.includes(null);
    };
    pick = 0; draw();
    box.append(h('p', { class: 's-sub' }, 'Tap a word on the left, then its match on the right.'), h('div', { class: 'match-cols' }, L, R), sendBtn);
  } else if (q.type === 'sequence') {
    const order = (d.items || []).map((_, i) => i);
    const list = h('div', { class: 'seq-list' });
    const draw = () => mount(list, order.map((ix, k) => h('div', { class: 'seq-item' }, h('b', {}, k + 1), h('span', {}, d.items[ix]),
      h('span', {}, h('button', { disabled: !enabled || k === 0, 'aria-label': 'Move up', onclick: () => { [order[k - 1], order[k]] = [order[k], order[k - 1]]; draw(); } }, '▲'), ' ',
        h('button', { disabled: !enabled || k === order.length - 1, 'aria-label': 'Move down', onclick: () => { [order[k + 1], order[k]] = [order[k], order[k + 1]]; draw(); } }, '▼')))));
    draw();
    box.append(list, h('button', { class: 's-btn go', disabled: !enabled, onclick: () => send(order.slice()) }, 'Send ✔'));
  } else {
    const inp = h('input', { class: 's-input', placeholder: 'Type your answer', disabled: !enabled, autocomplete: 'off', autocapitalize: 'off', spellcheck: false, 'aria-label': 'Your answer' });
    const go = () => { if (inp.value.trim()) send(inp.value.trim()); };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
    if (d.hint) box.appendChild(h('p', { class: 's-sub' }, 'Hint: ', h('b', {}, d.hint)));
    box.append(inp, h('button', { class: 's-btn go', disabled: !enabled, onclick: go }, 'Send ✔'));
    if (enabled) setTimeout(() => inp.focus(), 50);
  }
  return box;
}

function revealScreen(answered) {
  const r = st.reveal || {};
  const kids = [];
  if (st.showFeedback !== false) {
    if (status.correct === true) kids.push(h('div', { class: 'result-banner ok' }, '🎉 Correct!', status.points ? `  +${status.points}` : ''));
    else if (status.correct === false) kids.push(h('div', { class: 'result-banner bad' }, '😮 Not this time'));
    else kids.push(h('div', { class: 'result-banner none' }, 'No answer'));
    if (status.correct === true) confetti(60);
  }
  kids.push(h('div', { class: 'q-text', style: { fontSize: '20px', marginBottom: '4px' } }, st.question?.prompt || ''));
  kids.push(h('div', { class: 'correct-box' }, '✅ ', r.answer || ''));
  if (r.explanation) kids.push(h('p', { class: 'expl' }, '💡 ', r.explanation));
  if (status.score != null) kids.push(h('div', {}, h('span', { class: 'score-pill' }, `⭐ ${status.score} points`), status.rank ? h('span', { class: 'score-pill' }, `🏅 #${status.rank}`) : null));
  kids.push(leaderboardEl());
  shell(card(...kids));
}

function finalScreen() {
  if (!celebrated) { confetti(160); celebrated = true; }
  shell(card(h('div', { class: 'big-emoji bounce' }, '🏆'), h('div', { class: 's-title' }, `Well done, ${me.name}!`),
    h('p', { class: 's-sub' }, 'The game has finished.'),
    status.score != null ? h('div', {}, h('span', { class: 'score-pill' }, `⭐ ${status.score} points`), status.rank ? h('span', { class: 'score-pill' }, `🏅 Place ${status.rank} of ${status.players}`) : null) : null,
    leaderboardEl()));
  store.del(code);
}

function leaderboardEl() {
  if (!st?.showLeaderboard || !st.leaderboard?.length) return null;
  return h('div', {}, h('h3', { style: { marginTop: '18px' } }, '🏆 Leaderboard'),
    h('div', { class: 's-lb' }, st.leaderboard.map((p, i) => h('div', { class: p.name === me?.name ? 'me' : '' },
      h('span', { class: 'rk' }, ['🥇', '🥈', '🥉'][i] || i + 1), h('span', {}, p.name), h('span', {}, p.score)))));
}

function tick() {
  if (!st || st.phase !== 'open' || !st.timer?.enabled) return;
  const ring = document.getElementById('ring'); if (!ring) return;
  let left;
  if (st.paused && st.timer.remaining != null) left = st.timer.remaining * 1000;
  else left = Date.parse(st.timer.deadline) - (Date.now() + offset);
  const total = (st.timer.seconds || 30) * 1000;
  const secs = Math.max(0, Math.ceil(left / 1000));
  document.getElementById('ringtxt').textContent = secs;
  ring.style.setProperty('--p', Math.max(0, Math.min(100, 100 * left / total)) + '%');
  ring.classList.toggle('low', secs <= 5);
  if (left <= 0) {
    const inputs = document.getElementById('inputs');
    if (inputs && !inputs.dataset.timeup) {
      inputs.dataset.timeup = '1';
      inputs.querySelectorAll('button,input').forEach(b => b.disabled = true);
      inputs.appendChild(h('div', { class: 'result-banner none' }, '⏰ Time is up!'));
    }
  }
}

init();
