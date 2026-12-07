// Tiny DOM helpers (no framework, so the app runs from any free static host with no build step)
export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  let value;
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v == null) continue;
    if (k === 'value') { value = v; continue; }
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  add(el, kids);
  if (value !== undefined) el.value = value;
  return el;
}
function add(el, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k == null || k === false) continue;
    el.appendChild(k instanceof Node ? k : document.createTextNode(String(k)));
  }
}
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export function mount(el, ...kids) { el.replaceChildren(); add(el, kids); return el; }

export function toast(msg, kind = 'info', ms = 3500) {
  let box = $('#toasts'); if (!box) { box = h('div', { id: 'toasts', role: 'status', 'aria-live': 'polite' }); document.body.appendChild(box); }
  const t = h('div', { class: `toast ${kind}` }, msg);
  box.appendChild(t); setTimeout(() => t.classList.add('out'), ms); setTimeout(() => t.remove(), ms + 400);
}

export function modal(title, body, actions = [], { wide = false } = {}) {
  return new Promise(resolve => {
    const close = v => { back.remove(); document.removeEventListener('keydown', esc); resolve(v); };
    const esc = e => { if (e.key === 'Escape') close(null); };
    const back = h('div', { class: 'modal-back', onclick: e => { if (e.target === back) close(null); } },
      h('div', { class: 'modal' + (wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
        h('div', { class: 'modal-head' }, h('h2', {}, title), h('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: () => close(null) }, '✕')),
        h('div', { class: 'modal-body' }, body),
        actions.length ? h('div', { class: 'modal-foot' }, actions.map(a =>
          h('button', { class: 'btn ' + (a.class || ''), onclick: async () => { const v = a.value ? await a.value() : a.result; if (v !== false) close(v); } }, a.label))) : null));
    document.body.appendChild(back); document.addEventListener('keydown', esc);
    setTimeout(() => back.querySelector('input,textarea,select')?.focus(), 30);
  });
}
export const confirmBox = (title, text, okLabel = 'Yes', danger = false) =>
  modal(title, h('p', {}, text), [{ label: 'Cancel', result: false }, { label: okLabel, class: danger ? 'danger' : 'primary', result: true }]).then(v => !!v);
export async function promptBox(title, label, value = '') {
  const inp = h('input', { class: 'input', value });
  const v = await modal(title, h('label', { class: 'field' }, label, inp), [{ label: 'Cancel', result: null }, { label: 'Save', class: 'primary', value: () => inp.value.trim() || false }]);
  return v || null;
}

export function fmtDate(s) { try { return new Date(s).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }); } catch { return s; } }
export async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return true; }
  catch { const a = h('textarea', { value: t }); document.body.appendChild(a); a.select(); const ok = document.execCommand('copy'); a.remove(); return ok; }
}
export function confetti(n = 120) {
  const colors = ['#ff595e', '#ffca3a', '#8ac926', '#1982c4', '#6a4c93', '#ff924c'];
  const box = h('div', { class: 'confetti', 'aria-hidden': 'true' });
  for (let i = 0; i < n; i++) box.appendChild(h('i', { style: { left: Math.random() * 100 + 'vw', background: colors[i % colors.length],
    animationDelay: Math.random() * 0.8 + 's', animationDuration: 2 + Math.random() * 2 + 's', transform: `rotate(${Math.random() * 360}deg)` } }));
  document.body.appendChild(box); setTimeout(() => box.remove(), 5000);
}
