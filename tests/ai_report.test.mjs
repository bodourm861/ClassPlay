import { convertAI } from '../js/ai.js';
import { buildReport } from '../js/report.js';
import { grade } from '../js/grading.js';
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
globalThis.crypto ??= (await import('node:crypto')).webcrypto;
const src = 'Sara is eating her breakfast. Her brothers are running to the bus. The cat is sleeping on the sofa.';
const ai = JSON.stringify({ questions: [
  { type: 'mcq', question: 'What is Sara eating?', options: ['lunch', 'breakfast', 'dinner'], answer: 'breakfast', evidence: 'Sara is eating her breakfast.' },
  { type: 'tf', question: 'The cat is sleeping on the bed.', answer: 'False', evidence: 'The cat is sleeping on the sofa.' },
  { type: 'fill', question: 'Her brothers are _____ to the bus.', answer: 'running', evidence: 'Her brothers are running to the bus' },
  { type: 'mistake', sentence: 'The cat are sleeping on the sofa.', wrong_word: 'are', correction: 'is', evidence: 'The cat is sleeping on the sofa.' },
  { type: 'mcq', question: 'Where does Sara live?', options: ['London', 'Paris'], answer: 'London', evidence: 'Sara lives in London.' },
  { type: 'mcq', question: 'Broken', options: ['a'], answer: 'b' },
  { type: 'reading', question: 'Who is running?', options: ['Her brothers', 'The cat'], answer: 'B', evidence: 'Her brothers are running' },
]});
const r = convertAI('```json\n' + ai + '\n```', src);
ok(r.questions.length === 6 && r.rejected === 1, `AI: 6 usable, 1 rejected (got ${r.questions.length}/${r.rejected})`);
ok(r.questions.every(q => q.status === 'draft' && q.origin === 'ai'), 'AI questions are drafts');
const invented = r.questions.find(q => q.prompt.includes('live'));
ok(invented.flagged && invented.note.startsWith('⚠'), 'invented fact (not in source) is flagged');
ok(r.questions.filter(q => q.flagged).length === 1, 'supported questions are not flagged');
ok(grade(r.questions[0].answer, { value: 1 }), 'AI mcq answer mapped to option index');
ok(grade(r.questions[1].answer, { value: 1 }), 'AI true/false mapped');
ok(grade(r.questions[3].answer, { value: 2 }), 'AI find-the-mistake mapped to word index');
ok(r.questions[5].answer.value === 1, 'letter answer "B" mapped to option 2');

const sess = { title: 'T', code: 'ABC123', created_at: new Date().toISOString(), questions: [
  { type: 'mcq', prompt: 'Q1', data: { options: ['a', 'b'] }, answer: { mode: 'choice', value: 0 } },
  { type: 'tf', prompt: 'Q2', data: { options: ['True', 'False'] }, answer: { mode: 'choice', value: 1 } },
  { type: 'mcq', prompt: 'Q3 not played', data: { options: ['a', 'b'] }, answer: { mode: 'choice', value: 0 } }] };
const players = [{ id: 'p1', name: 'A', score: 200 }, { id: 'p2', name: 'B', score: 100 }, { id: 'p3', name: 'C', score: 0, removed: true }];
const answers = [{ player_id: 'p1', q_index: 0, correct: true }, { player_id: 'p1', q_index: 1, correct: true },
  { player_id: 'p2', q_index: 0, correct: true }, { player_id: 'p2', q_index: 1, correct: false }, { player_id: 'p3', q_index: 0, correct: true }];
const rep = buildReport(sess, players, answers);
ok(rep.participants === 2, 'removed students excluded from participants');
ok(rep.students[0].pct === 100 && rep.students[1].pct === 50 && rep.average === 75, 'percentages use questions actually played');
ok(rep.questions[1].pct === 50 && rep.hardest[0].index === 1, 'hardest question found');
ok(rep.questionsAsked === 2 && rep.totalQuestions === 3, 'asked vs total');
console.log(fails ? `${fails} FAILED` : 'ALL AI/REPORT TESTS PASSED'); process.exit(fails ? 1 : 0);
