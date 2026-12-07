# Browser test: real PDF / DOCX / PPTX extraction with the bundled libraries, then generation.
import json, sys
from playwright.sync_api import sync_playwright
BASE = 'http://127.0.0.1:8765'
JS = """async (name) => {
  const { extractText } = await import('/js/extract.js');
  const { generate } = await import('/js/generator.js');
  const buf = await (await fetch('/tests/fixtures/' + name)).arrayBuffer();
  const r = await extractText(new File([buf], name));
  const g = generate(r.text, { count: 20, seed: 1 });
  return { len: r.text.length, head: r.text.slice(0, 120), vocab: g.analysis.vocab.length, existing: g.analysis.existing.length,
           sentences: g.analysis.sentences.length, questions: g.questions.length };
}"""
ok = True
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome')
    pg = b.new_page(); pg.route('**/*', lambda r: r.continue_() if r.request.url.startswith(BASE) else r.abort())
    pg.goto(BASE + '/play.html')
    for f in ['worksheet.docx', 'worksheet.pptx', 'worksheet.pdf', 'worksheet.txt']:
        r = pg.evaluate(JS, f)
        good = r['vocab'] == 5 and r['existing'] >= 4 and r['sentences'] >= 8 and r['questions'] == 20
        ok &= good
        print('PASS' if good else 'FAIL', f, json.dumps(r))
    try:
        pg.evaluate("async () => { const { extractText } = await import('/js/extract.js'); await extractText(new File(['x'], 'old.doc')); }")
        print('FAIL old .doc accepted'); ok = False
    except Exception as e:
        print('PASS old .doc refused with message:', str(e).split('Error: ')[-1][:90])
    b.close()
print('EXTRACTION OK' if ok else 'EXTRACTION FAILED'); sys.exit(0 if ok else 1)
