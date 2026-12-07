// OPTIONAL AI question writing. Two genuinely free routes, both optional:
//  1. In-browser AI (WebLLM): an open-source model runs on the teacher's own computer.
//     No account, no key, no limits. Needs Chrome/Edge with WebGPU; first use downloads the model (~1 GB).
//  2. Teacher's own free Google Gemini key: free tier with rate limits set by Google; key stays in this browser.
// Whatever the AI writes is checked against the source text and saved as a DRAFT for the teacher to review.
import { uid, shuffle, norm } from './grading.js';

export const WEBLLM_MODELS = [
  { id: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC', label: 'Qwen 2.5 1.5B (≈1 GB, recommended)' },
  { id: 'Llama-3.2-1B-Instruct-q4f16_1-MLC', label: 'Llama 3.2 1B (≈0.9 GB, fastest)' },
  { id: 'Llama-3.2-3B-Instruct-q4f16_1-MLC', label: 'Llama 3.2 3B (≈2 GB, better, needs a stronger laptop)' },
];

export const aiSettings = {
  get() { try { return JSON.parse(localStorage.getItem('cp_ai') || '{}'); } catch { return {}; } },
  set(v) { try { localStorage.setItem('cp_ai', JSON.stringify({ ...this.get(), ...v })); } catch {} },
};

export async function webgpuSupported() {
  try { return !!(navigator.gpu && await navigator.gpu.requestAdapter()); } catch { return false; }
}

let engine = null, engineModel = null;
async function webllmChat(messages, onProgress) {
  const model = aiSettings.get().webllmModel || WEBLLM_MODELS[0].id;
  if (!engine || engineModel !== model) {
    onProgress('Loading the in-browser AI model (first time: a large one-time download)…');
    const webllm = await import('https://esm.run/@mlc-ai/web-llm');
    engine = await webllm.CreateMLCEngine(model, {
      initProgressCallback: p => onProgress(`AI model: ${p.text || Math.round((p.progress || 0) * 100) + '%'}`),
    });
    engineModel = model;
  }
  onProgress('The in-browser AI is writing questions…');
  const r = await engine.chat.completions.create({ messages, temperature: 0.3, max_tokens: 2500, response_format: { type: 'json_object' } });
  return r.choices[0].message.content;
}

async function geminiChat(messages) {
  const s = aiSettings.get();
  if (!s.geminiKey) throw new Error('No Gemini key saved. Add one in Settings, or use the built-in generator.');
  const model = s.geminiModel || 'gemini-flash-latest';
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': s.geminiKey },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: messages[0].content }] },
      contents: [{ role: 'user', parts: [{ text: messages[1].content }] }],
      generationConfig: { temperature: 0.3, responseMimeType: 'application/json' },
    }),
  });
  if (res.status === 429) throw new Error('The free Gemini limit has been reached for now. Wait a minute (or until tomorrow) or use the built-in generator.');
  if (!res.ok) throw new Error('Gemini error ' + res.status + ': ' + (await res.text()).slice(0, 200));
  const j = await res.json();
  return j.candidates?.[0]?.content?.parts?.map(p => p.text).join('') || '';
}

const SYSTEM = `You are an experienced primary-school teacher writing revision questions for pupils aged 8–12.
STRICT RULES:
- Use ONLY information found in the SOURCE TEXT. Never add facts, words or rules that are not in it.
- Keep grammar rules exactly as the source states them.
- Simple, child-friendly English. One clearly correct answer per question.
- For every question give "evidence": a short exact quote from the source that supports the answer.
Return JSON: {"questions":[...]} where each question is one of:
{"type":"mcq","question":"...","options":["..","..",".."],"answer":"<the correct option text>","explanation":"..","evidence":"..","difficulty":"easy|medium|hard"}
{"type":"tf","question":"<statement>","answer":"True|False","explanation":"..","evidence":".."}
{"type":"fill","question":"sentence with _____ for the gap","answer":"word","options":["optional choices incl. the answer"],"explanation":"..","evidence":".."}
{"type":"reading","question":"comprehension question about the text","options":["..",".."],"answer":"..","explanation":"..","evidence":".."}
{"type":"short","question":"..","answer":"short answer","accept":["other acceptable answers"],"explanation":"..","evidence":".."}
{"type":"mistake","sentence":"sentence containing ONE wrong word","wrong_word":"..","correction":"..","explanation":"..","evidence":".."}
{"type":"grammar","question":"..","options":[..],"answer":"..","explanation":"..","evidence":".."}`;

export async function aiGenerate(sourceText, { engine: which = 'webllm', count = 8, difficulty = 'mixed', focus = '' } = {}, onProgress = () => {}) {
  const src = sourceText.slice(0, which === 'webllm' ? 5000 : 20000);
  const user = `SOURCE TEXT:\n"""\n${src}\n"""\nWrite ${count} varied questions (difficulty: ${difficulty}). ${focus ? 'Focus on: ' + focus + '.' : ''} Include reading, grammar, vocabulary and find-the-mistake questions where the source allows. JSON only.`;
  const messages = [{ role: 'system', content: SYSTEM }, { role: 'user', content: user }];
  const raw = which === 'gemini' ? await geminiChat(messages) : await webllmChat(messages, onProgress);
  return convertAI(raw, sourceText);
}

// Turn AI JSON into checked draft questions. Exported for testing.
export function convertAI(raw, sourceText) {
  let j;
  try { j = JSON.parse(raw); } catch {
    const m = String(raw).match(/\{[\s\S]*\}/); if (!m) throw new Error('The AI did not return usable questions. Try again or use the built-in generator.');
    j = JSON.parse(m[0]);
  }
  const list = Array.isArray(j) ? j : (j.questions || []);
  const srcN = norm(sourceText);
  const srcWords = new Set(srcN.split(/[^a-z']+/).filter(Boolean));
  const out = []; const rejected = [];
  for (const a of list) {
    try {
      const q = toInternal(a);
      if (!q) { rejected.push(a); continue; }
      // accuracy guard: the evidence must really be in the source
      const ev = norm(a.evidence || '');
      const evWords = ev.split(/[^a-z']+/).filter(Boolean);
      const overlap = evWords.length ? evWords.filter(w => srcWords.has(w)).length / evWords.length : 0;
      const found = ev.length > 8 && (srcN.includes(ev) || overlap >= 0.85);
      q.note = found ? `AI question. Source: “${(a.evidence || '').slice(0, 120)}”`
                     : '⚠ AI question — its supporting quote was NOT found in your material. Check carefully or delete.';
      q.flagged = !found;
      out.push(q);
    } catch { rejected.push(a); }
  }
  return { questions: out, rejected: rejected.length };
}

function toInternal(a) {
  const base = { id: uid(), status: 'draft', origin: 'ai', explanation: String(a.explanation || ''), difficulty: ['easy', 'medium', 'hard'].includes(a.difficulty) ? a.difficulty : 'medium', points: 100, topic: '' };
  const type = String(a.type || '').toLowerCase();
  const opts = Array.isArray(a.options) ? a.options.map(String).filter(Boolean) : [];
  const ans = String(a.answer ?? '').trim();
  const pick = () => {
    let i = opts.findIndex(o => norm(o) === norm(ans));
    if (i < 0 && /^[a-d]$/i.test(ans)) i = ans.toLowerCase().charCodeAt(0) - 97;
    return i;
  };
  if (['mcq', 'reading', 'grammar', 'vocab'].includes(type)) {
    const i = pick(); if (opts.length < 2 || i < 0 || i >= opts.length) return null;
    return { ...base, type: type === 'vocab' ? 'vocab' : type, prompt: String(a.question), data: { options: opts }, answer: { mode: 'choice', value: i } };
  }
  if (type === 'tf') {
    const v = /^t/i.test(ans) ? 0 : /^f/i.test(ans) ? 1 : -1; if (v < 0) return null;
    return { ...base, type: 'tf', prompt: String(a.question), data: { options: ['True', 'False'] }, answer: { mode: 'choice', value: v } };
  }
  if (type === 'fill' || type === 'complete') {
    if (!ans) return null;
    if (opts.length >= 2) {
      const all = opts.some(o => norm(o) === norm(ans)) ? opts : shuffle([...opts.slice(0, 3), ans]);
      return { ...base, type: 'fill', prompt: String(a.question), data: { options: all }, answer: { mode: 'choice', value: all.findIndex(o => norm(o) === norm(ans)) } };
    }
    return { ...base, type: 'fill', prompt: String(a.question), data: {}, answer: { mode: 'text', accept: [ans, ...(a.accept || []).map(String)] } };
  }
  if (type === 'short') {
    if (!ans) return null;
    return { ...base, type: 'short', prompt: String(a.question), data: {}, answer: { mode: 'text', accept: [ans, ...(a.accept || []).map(String)] } };
  }
  if (type === 'mistake') {
    const words = String(a.sentence || '').split(/\s+/).filter(Boolean);
    const wi = words.findIndex(w => norm(w).replace(/[^a-z']/g, '') === norm(a.wrong_word || '').replace(/[^a-z']/g, ''));
    if (wi < 0) return null;
    return { ...base, type: 'mistake', prompt: 'Tap the word that is wrong.', data: { words, fix: String(a.correction || '') }, answer: { mode: 'choice', value: wi } };
  }
  return null;
}
