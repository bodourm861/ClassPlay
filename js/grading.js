// Shared question model + grading. The database (supabase/schema.sql: cp_norm / cp_grade)
// uses exactly the same rules, so scores are identical in demo mode and live mode.

export const TYPES = {
  mcq:      { label: 'Multiple choice',        icon: '🔘' },
  tf:       { label: 'True or false',          icon: '✅' },
  fill:     { label: 'Fill in the blank',      icon: '✏️' },
  complete: { label: 'Complete the sentence',  icon: '🧩' },
  vocab:    { label: 'Vocabulary',             icon: '📖' },
  spelling: { label: 'Spelling',               icon: '🔤' },
  scramble: { label: 'Rearrange',              icon: '🔀' },
  mistake:  { label: 'Find the mistake',       icon: '🔍' },
  correct:  { label: 'Sentence correction',    icon: '🛠️' },
  match:    { label: 'Matching',               icon: '🔗' },
  sequence: { label: 'Sequencing',             icon: '🔢' },
  reading:  { label: 'Reading comprehension',  icon: '📚' },
  short:    { label: 'Short answer',           icon: '💬' },
  grammar:  { label: 'Grammar challenge',      icon: '🧠' },
};

export function norm(t) {
  return String(t ?? '')
    .toLowerCase()
    .replace(/[’‘]/g, "'").replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ').trim()
    .replace(/[.!?,;:]+$/, '').trim();
}

// key: {mode:'choice', value:n} | {mode:'text', accept:[..]} | {mode:'seq', value:[..]}
// ans: {value: ...}
export function grade(key, ans) {
  if (!key || !ans || ans.value === undefined || ans.value === null) return false;
  switch (key.mode) {
    case 'choice': return String(ans.value) === String(key.value);
    case 'text':   return (key.accept || []).some(a => norm(a) === norm(ans.value));
    case 'seq':    return Array.isArray(ans.value) && JSON.stringify(ans.value) === JSON.stringify(key.value);
    default: return false;
  }
}

// What students are allowed to see: never the answer or the explanation.
export function publicQuestion(q, index, total) {
  return { index, total, type: q.type, prompt: q.prompt, data: q.data || {}, points: q.points || 100 };
}

// Human readable correct answer, shown only when the teacher reveals it.
export function answerText(q) {
  const a = q.answer || {}, d = q.data || {};
  if (a.mode === 'choice') {
    if (q.type === 'mistake') return `Mistake: “${(d.words || [])[a.value]}”` + (d.fix ? ` → “${d.fix}”` : '');
    return (d.options || [])[a.value] ?? '';
  }
  if (a.mode === 'text') return (a.accept || [])[0] ?? '';
  if (a.mode === 'seq') {
    if (q.type === 'match') return (d.left || []).map((l, i) => `${l} → ${(d.right || [])[a.value[i]]}`).join(' · ');
    if (q.type === 'sequence') return a.value.map(i => (d.items || [])[i]).join(' → ');
  }
  return '';
}

// Is the question complete enough to be approved and played?
export function validate(q) {
  const errs = [];
  const a = q.answer || {}, d = q.data || {};
  if (!q.prompt || !q.prompt.trim()) errs.push('The question text is empty.');
  if (a.mode === 'choice') {
    const n = q.type === 'mistake' ? (d.words || []).length : (d.options || []).length;
    if (n < 2) errs.push('Add at least two options.');
    if (a.value === null || a.value === undefined || a.value < 0 || a.value >= n) errs.push('Choose the correct answer.');
    if (q.type !== 'mistake' && (d.options || []).some(o => !String(o).trim())) errs.push('An option is empty.');
  } else if (a.mode === 'text') {
    if (!(a.accept || []).some(x => String(x).trim())) errs.push('Type at least one accepted answer.');
  } else if (a.mode === 'seq') {
    const len = q.type === 'match' ? (d.left || []).length : (d.items || []).length;
    if (len < 2 || (a.value || []).length !== len) errs.push('The order/pairs are incomplete.');
  } else errs.push('No answer key.');
  return errs;
}

export function shuffle(arr, rnd = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

export function uid() {
  return (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36));
}
