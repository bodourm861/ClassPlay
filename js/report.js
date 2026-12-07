// Performance reports + Excel export (real .xlsx built in the browser with the bundled JSZip)
import { answerText, TYPES } from './grading.js';

export function buildReport(session, players, answers) {
  const qs = session.questions || [];
  const active = players.filter(p => !p.removed);
  const byPlayer = new Map(active.map(p => [p.id, []]));
  for (const a of answers) if (byPlayer.has(a.player_id)) byPlayer.get(a.player_id).push(a);
  const questions = qs.map((q, i) => {
    const as = answers.filter(a => a.q_index === i && byPlayer.has(a.player_id));
    const correct = as.filter(a => a.correct).length;
    return { index: i, prompt: q.prompt, type: q.type, typeLabel: TYPES[q.type]?.label || q.type, topic: q.topic || '',
             answer: answerText(q), answered: as.length, correct, incorrect: as.length - correct,
             pct: as.length ? Math.round(100 * correct / as.length) : null };
  });
  // percentages are out of the questions that were actually played, not the whole bank
  const askedN = questions.filter(q => q.answered > 0).length;
  const students = active.map(p => {
    const as = byPlayer.get(p.id);
    const correct = as.filter(a => a.correct).length;
    return { name: p.name, score: p.score, answered: as.length, correct, pct: askedN ? Math.round(100 * correct / askedN) : 0,
             perQuestion: qs.map((_, i) => { const a = as.find(x => x.q_index === i); return a ? (a.correct ? 1 : 0) : null; }) };
  }).sort((a, b) => b.score - a.score);
  const asked = questions.filter(q => q.answered > 0);
  const avg = students.length ? Math.round(students.reduce((s, x) => s + x.pct, 0) / students.length) : 0;
  const byType = {};
  for (const q of asked) { const t = (byType[q.typeLabel] = byType[q.typeLabel] || { c: 0, n: 0 }); t.c += q.correct; t.n += q.answered; }
  const revise = Object.entries(byType).map(([k, v]) => ({ area: k, pct: Math.round(100 * v.c / v.n) })).filter(x => x.pct < 60).sort((a, b) => a.pct - b.pct);
  return {
    title: session.title, code: session.code, date: session.created_at, generated: new Date().toISOString(),
    participants: students.length, questionsAsked: asked.length, totalQuestions: qs.length, average: avg,
    questions, students,
    hardest: [...asked].sort((a, b) => a.pct - b.pct).slice(0, 3),
    easiest: [...asked].sort((a, b) => b.pct - a.pct).slice(0, 3),
    revise,
  };
}

const esc = s => String(s ?? '').replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]))
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
function colName(i) { let s = ''; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
function sheetXML(rows) {
  const out = rows.map((r, ri) => `<row r="${ri + 1}">` + r.map((v, ci) => {
    const ref = colName(ci) + (ri + 1), st = ri === 0 ? ' s="1"' : '';
    if (v == null || v === '') return `<c r="${ref}"${st}/>`;
    if (typeof v === 'number' && isFinite(v)) return `<c r="${ref}"${st}><v>${v}</v></c>`;
    return `<c r="${ref}" t="inlineStr"${st}><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
  }).join('') + '</row>').join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetData>${out}</sheetData></worksheet>`;
}

export async function reportToXlsx(rep, JSZip) {
  const sheets = [
    ['Summary', [['Item', 'Value'], ['Session', rep.title], ['Code', rep.code], ['Date', new Date(rep.date).toLocaleString()],
      ['Participants', rep.participants], ['Questions asked', rep.questionsAsked], ['Class average (%)', rep.average],
      ['Most challenging', rep.hardest.map(q => `Q${q.index + 1} (${q.pct}%)`).join(', ')],
      ['Best answered', rep.easiest.map(q => `Q${q.index + 1} (${q.pct}%)`).join(', ')],
      ['Needs more revision', rep.revise.map(r => `${r.area} (${r.pct}%)`).join(', ') || 'None below 60%']]],
    ['Students', [['Rank', 'Name', 'Score', 'Correct', 'Answered', 'Percent correct'],
      ...rep.students.map((s, i) => [i + 1, s.name, s.score, s.correct, s.answered, s.pct])]],
    ['Questions', [['#', 'Question', 'Type', 'Correct answer', 'Answered', 'Correct', 'Incorrect', 'Percent correct'],
      ...rep.questions.map(q => [q.index + 1, q.prompt, q.typeLabel, q.answer, q.answered, q.correct, q.incorrect, q.pct])]],
    ['Answer grid', [['Name', ...rep.questions.map(q => 'Q' + (q.index + 1))],
      ...rep.students.map(s => [s.name, ...s.perQuestion.map(v => v == null ? '–' : v ? '✓' : '✗')])]],
  ];
  const zip = new JSZip();
  zip.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`);
  zip.file('_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  zip.file('xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${s[0]}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`);
  zip.file('xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`);
  zip.file('xl/styles.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>`);
  sheets.forEach((s, i) => zip.file(`xl/worksheets/sheet${i + 1}.xml`, sheetXML(s[1])));
  return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
