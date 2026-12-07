import { generate, analyze, ingForm } from '../js/generator.js';
import { grade, validate, norm, answerText, publicQuestion } from '../js/grading.js';
import { readFileSync } from 'node:fs';
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };

// ing rules
for (const [b, e] of [['run','running'],['make','making'],['play','playing'],['lie','lying'],['swim','swimming'],['write','writing'],['read','reading'],['sit','sitting'],['see','seeing'],['cook','cooking'],['begin','beginning']]) ok(ingForm(b) === e, `ingForm ${b} -> ${ingForm(b)}`);
// normaliser & grading
ok(norm('  It’s   RAINING!! ') === "it's raining", 'norm');
ok(grade({mode:'choice',value:1},{value:1}) && !grade({mode:'choice',value:1},{value:0}), 'grade choice');
ok(grade({mode:'text',accept:['running']},{value:' Running. '}), 'grade text normalised');
ok(grade({mode:'seq',value:[2,0,1]},{value:[2,0,1]}) && !grade({mode:'seq',value:[2,0,1]},{value:[0,1,2]}), 'grade seq');
ok(!grade({mode:'text',accept:['x']},{value:null}), 'null answer is wrong');

const text = readFileSync(new URL('./fixtures/worksheet.txt', import.meta.url), 'utf8');
const A = analyze(text);
ok(A.vocab.length === 5, `vocab pairs found: ${A.vocab.map(v=>v.term).join(', ')}`);
ok(A.existing.length === 5, `existing worksheet questions: ${A.existing.map(e=>e.kind+':'+e.answer).join(' | ')}`);
ok(A.existing[0].answer === 0 && A.existing[1].answer === 1, "answer key applied to worksheet MCQs");
ok(A.existing[1].options.length === 3, "section heading not taken as an option");
ok(A.existing[2].answer === 'running' && A.existing[3].answer === 'writing', 'verb hints solved with -ing rule');
ok(A.sentences.includes('Sara is eating her breakfast.'), 'content sentences extracted');
ok(A.sentences.includes('She is watching TV now.'), 'solved worksheet items become sentences');
ok(!A.sentences.some(s => /^(Read|Choose|Write)/.test(s)), 'instructions ignored');

const src = norm(text);
for (const seed of [1, 2, 3]) {
  const { questions, poolSize } = generate(text, { count: 30, seed });
  ok(questions.length === 30, `seed ${seed}: 30 questions from pool of ${poolSize}`);
  ok(questions.every(q => q.status === 'draft'), 'all generated questions are drafts');
  const types = new Set(questions.map(q => q.type));
  ok(types.size >= 8, `variety of types: ${[...types].join(', ')}`);
  // every question that is complete must validate and its own answer must grade correct
  for (const q of questions) {
    const errs = validate(q);
    const needsTeacher = q.note && /please (choose|type)/.test(q.note);
    if (needsTeacher) { ok(errs.length > 0, `incomplete worksheet item is flagged: ${q.prompt}`); continue; }
    if (errs.length) { ok(false, `invalid ${q.type}: ${q.prompt} ${errs}`); continue; }
    const a = q.answer;
    const ans = a.mode === 'text' ? a.accept[0] : a.value;
    ok(grade(a, { value: ans }), `self-consistent ${q.type}: ${q.prompt.slice(0,50)} => ${answerText(q)}`);
    ok(!JSON.stringify(publicQuestion(q,0,1)).includes('"accept"') && !('answer' in publicQuestion(q,0,1)), 'public question hides answer');
    // source faithfulness: text answers / tf true statements come from the source
    if (q.type === 'tf' && a.value === 0) ok(src.includes(norm(q.prompt)), `TRUE statement is verbatim from text: ${q.prompt}`);
    if (q.type === 'scramble') ok(src.includes(norm(a.accept[0])) || A.sentences.map(norm).includes(norm(a.accept[0])), `scramble answer from text: ${a.accept[0]}`);
    if (q.type === 'scramble' && q.data.joiner === ' ') ok(q.data.tiles.join(' ') !== a.accept[0], 'tiles are actually shuffled');
  }
}
// difficulty filter
const easy = generate(text, { count: 8, difficulty: 'easy', seed: 9 }).questions;
ok(easy.filter(q => q.difficulty === 'easy' || q.note).length >= 6, 'difficulty preference honoured');
const onlyTypes = generate(text, { count: 6, types: ['vocab','match'], seed: 4 }).questions;
ok(onlyTypes.every(q => ['vocab','match'].includes(q.type)), 'type filter honoured');
// empty / junk input
ok(generate('', { count: 5 }).questions.length === 0, 'empty text gives no questions (no invention)');
console.log(fails ? `\n${fails} FAILED` : '\nALL GENERATOR TESTS PASSED'); process.exit(fails ? 1 : 0);
