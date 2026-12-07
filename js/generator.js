// Built-in question generator. Works offline, free and unlimited.
// Every question it makes is built ONLY from words and sentences found in the uploaded text,
// and every question starts as a DRAFT that the teacher must approve.
import { shuffle, uid } from './grading.js';

const STOP = new Set(('a an the and or but if of to in on at by for with from as is are am was were be been being ' +
  'it its this that these those he she they we you i me him her them us my your his our their there here ' +
  'do does did has have had not no yes so too very can could will would should shall may might must ' +
  'what which who whom whose when where why how all any some each every than then also just only into ' +
  'out up down over about after before again more most other such own same few both one two three').split(' '));
const INSTRUCTION = /^(circle|write|choose|fill|read|match|underline|complete|answer|look|rewrite|correct|colou?r|draw|tick|put|use|find|listen|say|copy|unscramble|order|name|date|class|grade|score|section|part|exercise|activity|instructions?)\b/i;
const BE = ['am', 'is', 'are', 'was', 'were'];
const BE_SWAP = { am: 'is', is: 'are', are: 'is', was: 'were', were: 'was' };
const NEG = { is: "isn't", are: "aren't", was: "wasn't", were: "weren't", can: "can't", does: "doesn't", do: "don't", did: "didn't", has: "hasn't", have: "haven't", will: "won't" };

export function mulberry32(seed) {
  return function () {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const words = s => s.split(/\s+/).filter(Boolean);
const bare = w => w.replace(/^[^A-Za-z']+|[^A-Za-z']+$/g, '');
const endPunct = s => (s.match(/[.!?]$/) || ['.'])[0];

export function ingForm(v) {
  v = v.toLowerCase().trim();
  if (!/^[a-z]+$/.test(v)) return null;
  if (v.endsWith('ie')) return v.slice(0, -2) + 'ying';
  if (v.endsWith('ee') || v === 'be') return v + 'ing';
  if (v.endsWith('e') && v.length > 2) return v.slice(0, -1) + 'ing';
  // one-syllable consonant-vowel-consonant words double the last letter (run → running)
  if (/^[^aeiou]*[aeiou][bdgklmnprt]$/.test(v) && v.length <= 4) return v + v.slice(-1) + 'ing';
  if (['begin', 'forget', 'travel', 'swim'].includes(v)) return v + v.slice(-1) + 'ing';
  return v + 'ing';
}

// ---------------------------------------------------------------------------
// 1. ANALYSE the text: vocabulary, sentences, existing worksheet questions
// ---------------------------------------------------------------------------
export function analyze(text) {
  const raw = String(text || '').replace(/\r/g, '').replace(/[\t ]+/g, ' ');
  const lines = raw.split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);

  // ---- answer key (e.g. "Answers: 1-b 2-a 3. c") ----
  const key = {};
  let inKey = false;
  for (const l of lines) {
    if (/^answer\s*key|^answers?\s*[:\-]/i.test(l)) inKey = true;
    if (inKey) for (const m of l.matchAll(/(\d+)\s*[.)\-:]\s*\(?([a-dA-D]|true|false|t|f)\b\)?/gi)) key[+m[1]] = m[2].toLowerCase();
  }

  // ---- existing questions ----
  const existing = [];
  const usedLines = new Set();
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^(\d+)\s*[.)]\s*(.+)$/);
    if (!m || inKeyLine(lines[i])) continue;
    const num = +m[1]; let stem = m[2];
    let opts = [];
    // inline options: "She ___ playing. a) is b) are c) am"
    const inline = stem.split(/\s+\(?([a-dA-D])[).]\s+/);
    if (inline.length >= 5) { stem = inline[0]; for (let k = 2; k < inline.length; k += 2) opts.push(inline[k].trim()); }
    // options on following lines
    let j = i + 1;
    while (!inline[4] && j < lines.length) {
      const o = lines[j].match(/^\(?([a-dA-D])[).]\s+(.+)$/);
      if (!o || o[1].toLowerCase().charCodeAt(0) - 97 !== opts.length) break;   // must be a, b, c, d in order
      opts.push(o[2].trim()); usedLines.add(j); j++;
    }
    if (opts.length >= 2) {
      const k = key[num]; const ans = k && /^[a-d]$/.test(k) ? k.charCodeAt(0) - 97 : null;
      existing.push({ kind: 'mcq', stem, options: opts, answer: ans < opts.length ? ans : null }); usedLines.add(i);
      continue;
    }
    // (is / are) choice in brackets
    const ch = stem.match(/\(([^()]+\/[^()]+)\)/);
    if (ch) {
      const options = ch[1].split('/').map(s => s.trim()).filter(Boolean);
      existing.push({ kind: 'choice', stem: stem.replace(ch[0], '____'), options, answer: null }); usedLines.add(i); continue;
    }
    // blank with verb hint: "She is ____ (read) a book."
    if (/_{2,}/.test(stem)) {
      const hint = stem.match(/_{2,}\s*\(([A-Za-z]+)\)/);
      let answer = null, why = '';
      if (hint) {
        const before = stem.slice(0, stem.indexOf(hint[0])).trim().split(/\s+/).pop()?.toLowerCase();
        if (BE.includes(before) || /n't$/.test(before || '')) { answer = ingForm(hint[1]); why = `After “${before}” we use the -ing form: ${hint[1]} → ${answer}.`; }
      }
      existing.push({ kind: 'blank', stem: stem.replace(/\s*\(([A-Za-z]+)\)/, m => m), hint: hint && hint[1], answer, why }); usedLines.add(i); continue;
    }
    if (/\b(T\s*\/\s*F|true or false)\b/i.test(stem) || /^(true|false)/i.test(key[num] || '')) {
      const k = key[num]; const ans = k ? (k.startsWith('t') ? 0 : 1) : null;
      existing.push({ kind: 'tf', stem: stem.replace(/\(?\b(T\s*\/\s*F)\b\)?/i, '').trim(), answer: ans }); usedLines.add(i);
    }
  }
  function inKeyLine(l) { return /^answer/i.test(l); }

  // ---- vocabulary pairs ("word - meaning", "word: meaning", "word means ...") ----
  const vocab = []; const seenTerm = new Set();
  for (let i = 0; i < lines.length; i++) {
    if (usedLines.has(i)) continue;
    const m = lines[i].match(/^(?:\d+[.)]\s*|[•\-*]\s*)?([A-Za-z][A-Za-z' ]{1,28}?)\s*(?:\s[-–—=]\s|:\s*|\s+means\s+)(.{3,140})$/);
    if (!m) continue;
    const term = m[1].trim(), def = m[2].trim().replace(/\.$/, '');
    if (words(term).length > 3 || INSTRUCTION.test(term) || /_{2,}/.test(def) || seenTerm.has(term.toLowerCase())) continue;
    if (/^(answers?|key|example|note|rule|remember|title|topic|unit|lesson|grade|name|date|form|structure|use|usage|tip)$/i.test(term) || /[\/+]/.test(def)) continue;
    seenTerm.add(term.toLowerCase());
    vocab.push({ term, def }); usedLines.add(i);
  }

  // ---- rules / notes (kept for AI context, not turned into questions) ----
  const rules = lines.filter(l => /\b(we use|is used|rule|remember|form:|structure)\b/i.test(l));

  // ---- sentences from content lines + solved worksheet items ----
  const sentences = [];
  const addSentence = s => {
    s = s.replace(/\s+/g, ' ').trim();
    const n = words(s).length;
    if (n < 4 || n > 22 || /_{2,}|\(|\)|\?$|:/.test(s) || INSTRUCTION.test(s) || !/^[A-Z"']/.test(s)) return;
    if (!/[.!]$/.test(s)) return;
    if (!sentences.includes(s)) sentences.push(s);
  };
  const paragraphs = [];
  let para = [];
  for (let i = 0; i < lines.length; i++) {
    if (usedLines.has(i) || /^\d+\s*[.)]/.test(lines[i]) && /_{2,}/.test(lines[i])) { if (para.length) { paragraphs.push(para); para = []; } continue; }
    const parts = lines[i].replace(/^\d+\s*[.)]\s*/, '').match(/[^.!?]+[.!?]+["']?/g) || [];
    const before = sentences.length;
    parts.forEach(p => addSentence(p.trim()));
    const added = sentences.slice(before);
    if (added.length) para.push(...added); else if (para.length) { paragraphs.push(para); para = []; }
  }
  if (para.length) paragraphs.push(para);
  // solved worksheet items are good practice sentences, but they are NOT facts from a text,
  // so they are never used for True/False questions
  const solved = new Set();
  const addSolved = s => { const n = sentences.length; addSentence(s); if (sentences.length > n) solved.add(sentences[n]); };
  for (const q of existing) {
    if ((q.kind === 'mcq' || q.kind === 'choice') && q.answer != null && /_{2,}/.test(q.stem)) addSolved(q.stem.replace(/_{2,}/, q.options[q.answer]));
    if (q.kind === 'blank' && q.answer) addSolved(q.stem.replace(/_{2,}\s*\([A-Za-z]+\)/, q.answer).replace(/_{2,}/, q.answer));
  }

  // ---- keywords (frequent content words) ----
  const freq = {};
  for (const s of sentences) for (const w of words(s)) {
    const b = bare(w).toLowerCase();
    if (b.length >= 4 && !STOP.has(b)) freq[b] = (freq[b] || 0) + 1;
  }
  const keywords = Object.entries(freq).sort((a, b) => b[1] - a[1]).map(e => e[0]);
  const ingWords = [...new Set(keywords.filter(w => /ing$/.test(w) && w.length > 4))];

  const topic = guessTopic(lines, sentences);
  return { lines, vocab, sentences, solved, paragraphs, existing, rules, keywords, ingWords, topic };
}

function guessTopic(lines, sentences) {
  const t = lines.find(l => l.length < 60 && !/[.?!]$/.test(l) && !INSTRUCTION.test(l) && words(l).length <= 7);
  if (t) return t;
  const all = sentences.join(' ');
  if (/\b(am|is|are) \w+ing\b/i.test(all)) return 'Present progressive';
  return 'Lesson';
}

// ---------------------------------------------------------------------------
// 2. BUILD candidate questions
// ---------------------------------------------------------------------------
export function generate(text, opts = {}) {
  const { count = 10, difficulty = 'mixed', types = null, seed = Date.now() } = opts;
  const rnd = mulberry32(seed);
  const A = analyze(text);
  const pool = [];
  const push = q => pool.push({ id: uid(), status: 'draft', origin: 'generator', topic: A.topic, explanation: '', points: 100, ...q });

  // existing worksheet questions first — they are the teacher's own material
  for (const e of A.existing) {
    if (e.kind === 'mcq' || e.kind === 'choice') {
      push({ type: e.kind === 'choice' ? 'grammar' : 'mcq', prompt: e.stem, data: { options: e.options },
             answer: { mode: 'choice', value: e.answer }, difficulty: 'medium',
             note: e.answer == null ? 'From your worksheet — please choose the correct answer.' : 'From your worksheet (answer key).' });
    } else if (e.kind === 'blank') {
      push({ type: 'fill', prompt: e.stem, data: {}, answer: { mode: 'text', accept: e.answer ? [e.answer] : [] },
             explanation: e.why || '', difficulty: 'medium',
             note: e.answer ? 'From your worksheet — answer worked out with the -ing spelling rule. Please check.' : 'From your worksheet — please type the correct answer.' });
    } else if (e.kind === 'tf') {
      push({ type: 'tf', prompt: e.stem, data: { options: ['True', 'False'] }, answer: { mode: 'choice', value: e.answer }, difficulty: 'easy',
             note: e.answer == null ? 'From your worksheet — please choose True or False.' : 'From your worksheet (answer key).' });
    }
  }

  const terms = A.vocab.map(v => v.term);
  // --- vocabulary ---
  for (const v of A.vocab) {
    const others = shuffle(A.vocab.filter(o => o !== v), rnd);
    if (others.length >= 2) {
      const opts1 = shuffle([v.def, ...others.slice(0, 3).map(o => o.def)], rnd);
      push({ type: 'vocab', prompt: `What does “${v.term}” mean?`, data: { options: opts1 }, answer: { mode: 'choice', value: opts1.indexOf(v.def) },
             difficulty: 'easy', explanation: `${v.term}: ${v.def}.` });
      const opts2 = shuffle([v.term, ...others.slice(0, 3).map(o => o.term)], rnd);
      push({ type: 'vocab', prompt: `Which word means: “${v.def}”?`, data: { options: opts2 }, answer: { mode: 'choice', value: opts2.indexOf(v.term) },
             difficulty: 'medium', explanation: `${v.term}: ${v.def}.` });
    }
    if (/^[A-Za-z]{3,12}$/.test(v.term)) {
      push({ type: 'spelling', prompt: `Spell the word that means: “${v.def}”`, data: { hint: `${v.term[0]}${' _'.repeat(v.term.length - 1)}  (${v.term.length} letters)` },
             answer: { mode: 'text', accept: [v.term] }, difficulty: 'hard', explanation: `${v.term}: ${v.def}.` });
      let tiles; let tries = 0;
      do { tiles = shuffle(v.term.split(''), rnd); } while (tiles.join('') === v.term && tries++ < 10);
      push({ type: 'scramble', prompt: `Unscramble the letters. Meaning: “${v.def}”`, data: { tiles, joiner: '' },
             answer: { mode: 'text', accept: [v.term] }, difficulty: v.term.length > 6 ? 'medium' : 'easy' });
    }
  }
  // matching sets of 4
  for (let i = 0; i + 3 < A.vocab.length; i += 4) {
    const set = A.vocab.slice(i, i + 4);
    const right = shuffle(set.map(s => s.def), rnd);
    push({ type: 'match', prompt: 'Match each word to its meaning.', data: { left: set.map(s => s.term), right },
           answer: { mode: 'seq', value: set.map(s => right.indexOf(s.def)) }, difficulty: 'medium' });
  }

  // --- sentence based ---
  const beCount = {};
  for (const s of A.sentences) {
    const w = words(s);
    const lw = w.map(x => bare(x).toLowerCase());

    // fill / complete with be-verb (unambiguous grammar)
    const bi = lw.findIndex((x, i) => BE.includes(x) && i > 0);
    if (bi > 0 && (beCount[lw[bi]] = (beCount[lw[bi]] || 0) + 1) <= 3) {
      const set = lw[bi] === 'was' || lw[bi] === 'were' ? ['was', 'were'] : ['am', 'is', 'are'];
      const opts = shuffle(set, rnd);
      push({ type: 'fill', prompt: blankAt(w, bi), data: { options: opts }, answer: { mode: 'choice', value: opts.indexOf(lw[bi]) },
             difficulty: 'easy', explanation: `“${s}”` });
    }
    // -ing verb: typed with base-verb hint OR choice
    const ii = lw.findIndex((x, i) => i > 0 && /ing$/.test(x) && x.length > 4 && BE.includes(lw[i - 1]));
    if (ii > 0) {
      const ing = lw[ii];
      const others = shuffle(A.ingWords.filter(x => x !== ing), rnd).slice(0, 3);
      if (others.length >= 2) {
        const opts = shuffle([ing, ...others], rnd);
        push({ type: 'complete', prompt: blankAt(w, ii), data: { options: opts }, answer: { mode: 'choice', value: opts.indexOf(ing) },
               difficulty: 'medium', explanation: `“${s}”`, note: 'Check that only one option fits this sentence.' });
      }
      const base = baseOf(ing);
      if (base && ingForm(base) === ing) {
        push({ type: 'fill', prompt: blankAt(w, ii) + ` (${base})`, data: {}, answer: { mode: 'text', accept: [ing] },
               difficulty: 'hard', explanation: `${base} → ${ing}. “${s}”` });
      }
    }
    // vocabulary term inside a sentence
    const ti = lw.findIndex(x => terms.some(t => t.toLowerCase() === x));
    if (ti >= 0 && terms.length >= 3) {
      const t = lw[ti]; const opts = shuffle([t, ...shuffle(terms.map(x => x.toLowerCase()).filter(x => x !== t), rnd).slice(0, 3)], rnd);
      push({ type: 'complete', prompt: blankAt(w, ti), data: { options: opts }, answer: { mode: 'choice', value: opts.indexOf(t) },
             difficulty: 'medium', explanation: `“${s}”` });
    }

    // rearrange the words
    if (w.length >= 4 && w.length <= 9) {
      const clean = s.replace(/[.!]+$/, '');
      const tw = words(clean);
      let tiles; let tries = 0;
      do { tiles = shuffle(tw, rnd); } while (tiles.join(' ') === clean && tries++ < 10);
      push({ type: 'scramble', prompt: 'Put the words in the correct order.', data: { tiles, joiner: ' ' },
             answer: { mode: 'text', accept: [clean] }, difficulty: w.length <= 6 ? 'medium' : 'hard' });
    }

    // true / false: original sentence is TRUE according to the text
    if (w.length <= 16 && !A.solved.has(s)) {
      push({ type: 'tf', prompt: s, data: { options: ['True', 'False'] }, answer: { mode: 'choice', value: 0 }, difficulty: 'easy',
             explanation: 'This sentence is in the lesson text.' });
      const ni = lw.findIndex((x, i) => i > 0 && NEG[x]);
      if (ni > 0) {
        const f = w.slice(); f[ni] = matchCase(w[ni], NEG[lw[ni]]);
        push({ type: 'tf', prompt: f.join(' '), data: { options: ['True', 'False'] }, answer: { mode: 'choice', value: 1 }, difficulty: 'easy',
               explanation: `The text says: “${s}”` });
      } else if (ti >= 0 && terms.length >= 2) {
        const other = terms.find(t => t.toLowerCase() !== lw[ti]);
        const f = w.slice(); f[ti] = w[ti].replace(new RegExp(lw[ti], 'i'), other.toLowerCase());
        push({ type: 'tf', prompt: f.join(' '), data: { options: ['True', 'False'] }, answer: { mode: 'choice', value: 1 }, difficulty: 'medium',
               explanation: `The text says: “${s}”` });
      }
    }

    // find the mistake (agreement or -ing spelling)
    let mi = -1, wrong = null;
    if (bi > 0) { mi = bi; wrong = matchCase(w[bi], BE_SWAP[lw[bi]]); }
    else if (ii > 0) { const sp = misspellIng(lw[ii]); if (sp) { mi = ii; wrong = sp; } }
    if (mi > 0 && w.length <= 14) {
      const shown = w.slice(); const punct = w[mi].match(/[^A-Za-z']+$/); shown[mi] = wrong + (punct ? punct[0] : '');
      push({ type: 'mistake', prompt: 'Tap the word that is wrong.', data: { words: shown, fix: bare(w[mi]) },
             answer: { mode: 'choice', value: mi }, difficulty: 'hard', explanation: `Correct sentence: “${s}”` });
      push({ type: 'correct', prompt: `Correct the sentence: “${shown.join(' ')}”`, data: {},
             answer: { mode: 'text', accept: [s] }, difficulty: 'hard', explanation: `Correct sentence: “${s}”` });
    }
  }

  // sequencing (story order) from paragraphs with 4+ sentences
  for (const p of A.paragraphs) {
    if (p.length < 4) continue;
    for (let i = 0; i + 3 < p.length && i < 8; i += 4) {
      const items = shuffle(p.slice(i, i + 4), rnd);
      push({ type: 'sequence', prompt: 'Put these sentences in the order they happen in the text.', data: { items },
             answer: { mode: 'seq', value: p.slice(i, i + 4).map(x => items.indexOf(x)) }, difficulty: 'hard' });
    }
  }

  return { questions: select(pool, count, difficulty, types, rnd), analysis: A, poolSize: pool.length };
}

function blankAt(w, i) {
  const out = w.slice(); const m = w[i].match(/[^A-Za-z']+$/);
  out[i] = '_____' + (m ? m[0] : ''); return out.join(' ');
}
function matchCase(orig, rep) { return /^[A-Z]/.test(orig) ? cap(rep) : rep; }
function baseOf(ing) {
  const s = ing.slice(0, -3);
  if (/([bdgklmnprt])\1$/.test(s)) return s.slice(0, -1);
  if (['ly', 'dy', 'ty'].includes(s)) return s.slice(0, -1) + 'ie';
  for (const cand of [s, s + 'e']) if (ingForm(cand) === ing) return cand;
  return null;
}
function misspellIng(ing) {
  const base = baseOf(ing); if (!base) return null;
  if (/([bdgklmnprt])\1ing$/.test(ing)) return ing.replace(/([bdgklmnprt])\1ing$/, '$1ing');   // running → runing
  if (base.endsWith('e') && !base.endsWith('ee')) return base + 'ing';                            // making → makeing
  return null;
}

// Balanced selection across question types, respecting difficulty.
function select(pool, count, difficulty, types, rnd) {
  const seen = new Set();
  let cands = pool.filter(q => {
    const k = q.type + '|' + q.prompt;
    if (seen.has(k)) return false; seen.add(k);
    if (types && types.length && !types.includes(q.type)) return false;
    return true;
  });
  if (difficulty !== 'mixed') {
    const exact = cands.filter(q => q.difficulty === difficulty);
    cands = exact.length >= Math.min(count, cands.length) ? exact : [...exact, ...cands.filter(q => q.difficulty !== difficulty)];
  }
  const fromSheet = cands.filter(q => q.note && q.note.startsWith('From your worksheet'));
  const rest = cands.filter(q => !fromSheet.includes(q));
  const byType = {};
  for (const q of shuffle(rest, rnd)) (byType[q.type] = byType[q.type] || []).push(q);
  const out = fromSheet.slice(0, count);
  const order = shuffle(Object.keys(byType), rnd);
  while (out.length < count && order.some(t => byType[t].length)) {
    for (const t of order) { if (out.length >= count) break; const q = byType[t].shift(); if (q) out.push(q); }
  }
  return out;
}
