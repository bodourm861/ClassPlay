# End-to-end classroom test in a real browser (demo mode): 1 teacher + several students on
# phone / iPad / laptop screen sizes. Follows the 16-step checklist from the project brief.
import json, os, re, sys, time
from playwright.sync_api import sync_playwright

FB = os.environ.get('BACKEND') == 'firebase'      # run through the Firebase code path against tests/mock-firebase
BASE = os.environ.get('BASE', 'http://127.0.0.1:8766' if FB else 'http://127.0.0.1:8765')
MOCK = os.path.join(os.path.dirname(__file__), 'mock-firebase')
SHOTS = '/tmp/shots'; os.makedirs(SHOTS, exist_ok=True)
results = []
def check(cond, label):
    results.append((bool(cond), label)); print(('PASS ' if cond else 'FAIL ') + label, flush=True)

def shot(page, name): page.wait_for_timeout(450); page.screenshot(path=f'{SHOTS}/{name}.png', full_page=False)
def demo_db(page):
    if not FB:
        return page.evaluate("""() => new Promise(res => { const r = indexedDB.open('classplay-demo-db', 1);
    r.onsuccess = () => { const q = r.result.transaction('kv').objectStore('kv').get('db'); q.onsuccess = () => res(q.result); }; })""")
    d = page.evaluate("fetch('/__fs/dump').then(r => r.json())")
    out = {'questions': [], 'sessions': [], 'live': [], 'players': []}
    for k, v in d.items():
        seg = k.split('/')
        if seg[0] == 'lessons' and len(seg) == 4 and seg[2] == 'questions': out['questions'].append(v)
        if seg[0] == 'sessions' and len(seg) == 2: out['sessions'].append(v)
        if seg[0] == 'live' and len(seg) == 2: out['live'].append(v)
    out['sessions'].sort(key=lambda x: x['created_at'], reverse=True)
    for k, v in d.items():
        seg = k.split('/')
        if seg[0] == 'live' and len(seg) == 4 and seg[2] == 'players':
            pts = sum((a.get('points') or 0) for kk, a in d.items() if kk.startswith(f'live/{seg[1]}/answers/') and a['uid'] == seg[3])
            out['players'].append({'name': v['name'], 'score': pts, 'removed': v['removed']})
    return out
def btn(page, text): return page.locator('button', has_text=text).first
def confirm(page, text): page.locator('.modal-foot button', has_text=text).click()
def switch(page, text): page.locator('label.switch', has_text=text).locator('input').click()

def answer_ui(page, q, correct=True):
    d, a, t = q.get('data', {}), q['answer'], q['type']
    if isinstance(d.get('options'), list) and t != 'mistake':
        i = a['value'] if correct else (a['value'] + 1) % len(d['options'])
        page.locator('.ans').nth(i).click(); return
    if t == 'scramble':
        joiner = d.get('joiner', ' ')
        target = a['accept'][0] if correct else None
        pieces = (list(target) if joiner == '' else target.split(' ')) if target else d['tiles'][::-1]
        used = set()
        for piece in pieces:
            k = next(i for i, x in enumerate(d['tiles']) if x == piece and i not in used); used.add(k)
            page.locator('.tiles .tile').nth(k).click()
        btn(page, 'Send').click(); return
    if t == 'mistake':
        page.locator('.word-tap button').nth(a['value'] if correct else (a['value'] + 1) % len(d['words'])).click()
        btn(page, 'Send').click(); return
    if t == 'match':
        val = a['value'] if correct else list(reversed(a['value']))
        for i, j in enumerate(val):
            page.locator('.match-cols > div').nth(0).locator('button').nth(i).click()
            page.locator('.match-cols > div').nth(1).locator('button').nth(j).click()
        btn(page, 'Send').click(); return
    if t == 'sequence':
        target = a['value'] if correct else list(range(len(d['items'])))
        order = list(range(len(d['items'])))
        for k, want in enumerate(target):
            pos = order.index(want)
            while pos > k:
                page.locator('.seq-item').nth(pos).locator('button', has_text='▲').click()
                order[pos - 1], order[pos] = order[pos], order[pos - 1]; pos -= 1
        btn(page, 'Send').click(); return
    page.locator('#inputs input').fill(a['accept'][0] if correct else 'zzz wrong')
    btn(page, 'Send').click()

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome')
    def router(r):
        u = r.request.url
        if FB and 'gstatic.com/firebasejs/' in u:
            return r.fulfill(path=os.path.join(MOCK, u.split('/')[-1]), content_type='text/javascript')
        if FB and u.startswith(BASE + '/js/config.js'):
            src = open('js/config.js').read().replace("apiKey: ''", "apiKey: 'test-key'")
            return r.fulfill(body=src, content_type='text/javascript')
        return r.continue_() if u.startswith(BASE) or u.startswith('data:') or u.startswith('blob:') else r.abort()
    def new_ctx():
        c = browser.new_context(accept_downloads=True); c.route('**/*', router); return c
    ctx = new_ctx()
    def newpage(): return (new_ctx() if FB else ctx).new_page()
    errors = []
    def watch(pg, who):
        pg.on('pageerror', lambda e: errors.append(f'{who}: {e}'))
        pg.on('console', lambda m: errors.append(f'{who} console: {m.text}') if m.type == 'error' and 'Failed to load resource' not in m.text else None)
        return pg

    T = watch(ctx.new_page(), 'teacher'); T.set_viewport_size({'width': 1440, 'height': 960})
    T.goto(BASE + '/teacher.html')
    if FB:
        T.wait_for_selector('input[type=email]'); T.fill('input[type=email]', 'teacher@school.test'); T.fill('input[type=password]', 'secret123')
        T.locator('button.btn.primary.big', has_text='Sign in').click()
        T.wait_for_selector('text=Live (Firebase)'); check(True, 'teacher signed in (Firebase mode)')
    else:
        btn(T, 'Enter the demo dashboard').click()
    T.wait_for_selector('text=Your Revision Library is empty'); shot(T, '01-library-empty')

    # ---- lesson + upload + generate ----
    btn(T, 'Create your first lesson').click()
    T.locator('.modal input.input').first.fill('Present Progressive Revision')
    confirm(T, 'Create lesson')
    T.wait_for_selector('text=Upload your worksheet')
    T.locator('input[type=file]').set_input_files('tests/fixtures/worksheet.docx')
    T.wait_for_function("document.querySelector('textarea.input') && document.querySelector('textarea.input').value.includes('Sara is eating')", timeout=15000)
    check(True, 'Word worksheet uploaded and text extracted'); shot(T, '02-material')
    btn(T, 'Save & go to question generator').click()
    T.locator('.gen-panel input[type=number]').fill('40'); T.locator('.gen-panel input[type=number]').dispatch_event('change')
    btn(T, 'Generate draft questions').click()
    T.wait_for_selector('.q-card'); time.sleep(0.4)
    n_drafts = T.locator('.q-card').count()
    check(n_drafts >= 25, f'generator produced {n_drafts} draft questions')
    db = demo_db(T); check(all(q['status'] == 'draft' for q in db['questions']), 'nothing is approved automatically')
    shot(T, '03-drafts')
    # fix the worksheet item that has no answer key, with the editor
    card = T.locator('.q-card', has_text='My sister ____ cooking dinner')
    check(card.locator('button', has_text='Approve').is_disabled(), 'question without an answer cannot be approved')
    card.locator('button', has_text='Edit').click()
    T.locator('.modal .opt-row input[type=radio]').nth(0).check()
    confirm(T, 'Save & approve'); time.sleep(0.3)
    btn(T, 'Approve all ready drafts').click(); time.sleep(0.4)
    db = demo_db(T); approved = [q for q in db['questions'] if q['status'] == 'approved']
    check(len(approved) == len(db['questions']), f'all {len(approved)} questions approved after review')
    # manual question via editor (matching)
    btn(T, '+ Add question').click()
    T.locator('.modal select').first.select_option('match')
    pr = T.locator('.modal .pair-row')
    for i, (l, r) in enumerate([('cat', 'meows'), ('dog', 'barks'), ('cow', 'moos')]):
        pr.nth(i).locator('input').nth(0).fill(l); pr.nth(i).locator('input').nth(1).fill(r)
    confirm(T, 'Save & approve'); time.sleep(0.3)
    check(len(demo_db(T)['questions']) == len(approved) + 1, 'teacher added a matching question by hand')
    shot(T, '04-approved')

    # ---- create session ----
    btn(T, 'Start live game').click()
    T.wait_for_selector('text=Teacher-paced Live Quiz'); shot(T, '05-setup')
    # 8-second timer to test auto-close quickly
    T.locator('.modal input[type=number]').nth(1).fill('8')
    confirm(T, 'Create game & get link')
    T.wait_for_selector('.join-code')
    code = T.locator('.join-code').first.inner_text().strip()
    check(re.fullmatch(r'[A-Z2-9]{6}', code), f'session created with code {code}')
    link = T.locator('p.small.muted', has_text='play.html').inner_text().strip()
    check(link.endswith('play.html?s=' + code), 'unique joining link shown: ' + link)
    btn(T, 'QR code').click(); T.wait_for_selector('img.qr-big'); shot(T, '06-qr'); confirm(T, 'Close')
    time.sleep(0.5); sess = demo_db(T)['sessions'][0]; QS = sess['questions']
    live_state = demo_db(T)['live'][0]['state']
    check('accept' not in json.dumps(live_state) and '"answer"' not in json.dumps(live_state), 'public state holds no answers')

    # ---- students join (no account) ----
    sizes = {'Sara': (390, 844), 'Omar': (820, 1180), 'Lina': (1280, 800)}
    S = {}
    for name, (w, hgt) in sizes.items():
        pg = watch(newpage(), name); pg.set_viewport_size({'width': w, 'height': hgt}); pg.goto(link)
        try: pg.wait_for_selector('input.s-input', timeout=8000)
        except Exception: print('HTML:', pg.inner_html('body')[:1500]); pg.screenshot(path='/tmp/fail.png'); raise
        pg.fill('input.s-input', name); btn(pg, "Let's play").click()
        pg.wait_for_selector(f"text=You're in, {name}!"); S[name] = pg
    check(True, 'three students joined with only a first name (phone, iPad, laptop)')
    shot(S['Sara'], '07-student-lobby-phone')
    dup = watch(newpage(), 'dup'); dup.goto(link); dup.wait_for_selector('input.s-input'); dup.fill('input.s-input', 'sara'); btn(dup, "Let's play").click()
    dup.wait_for_selector('text=Someone already has that name'); check(True, 'duplicate name refused'); dup.close()
    T.wait_for_selector('text=Students (3)'); check(True, 'teacher sees the 3 students appear live'); shot(T, '08-teacher-lobby')

    # ---- start; Q1 ----
    btn(T, 'Start game').first.click()
    for pg in S.values(): pg.wait_for_selector('text=Get ready for question 1')
    check(True, 'students wait on "Get ready" until the teacher shows the question')
    check(S['Sara'].locator('.ans').count() == 0, 'students cannot see question 1 before the teacher shows it')
    btn(T, 'Show question 1').click()
    for pg in S.values(): pg.wait_for_selector('.q-text')
    q0 = QS[0]
    check(all(QS[1]['prompt'] not in pg.content() for pg in S.values()), 'no future question is present on any student device')
    shot(S['Sara'], '09-student-question-phone'); shot(S['Omar'], '09-student-question-ipad')
    answer_ui(S['Sara'], q0, True); answer_ui(S['Omar'], q0, False); answer_ui(S['Lina'], q0, True)
    for pg in S.values(): pg.wait_for_selector('text=Answer sent!')
    check(all(pg.locator('.ans:enabled').count() == 0 and pg.locator('text=Next').count() == 0 for pg in S.values()), 'after answering students have no way to move on')
    try: T.wait_for_selector('.stat b:has-text("3/3")', timeout=8000)
    except Exception: T.screenshot(path='/tmp/failT.png'); print('ANS', demo_db(T)['answers']); print(errors); raise
    check(True, 'teacher dashboard: 3/3 answered'); shot(T, '10-teacher-q1-answered')
    btn(T, 'Close answers').click()
    for pg in S.values(): pg.wait_for_selector('text=Answer received!')
    try: S['Sara'].evaluate(f"async () => {{ const b = await (await import('/js/backend.js')).getBackend(); const me = JSON.parse(sessionStorage.getItem('cp_player_{code}') || localStorage.getItem('cp_player_{code}')); await b.submit(me.token, 1, 0); }}"); check(False, 'answer to closed/next question refused')
    except Exception as e: check('QUESTION_CLOSED' in str(e) or 'NOT_ACCEPTING' in str(e), 'a student trying to answer the next question by force is refused')
    btn(T, 'Reveal answer').click()
    S['Sara'].wait_for_selector('text=Correct!'); S['Omar'].wait_for_selector('text=Not this time'); S['Lina'].wait_for_selector('text=Correct!')
    check(True, 'reveal: right/wrong feedback on each device'); shot(S['Sara'], '11-student-correct-phone'); shot(S['Omar'], '11-student-wrong-ipad')
    db = demo_db(T); sc = {p['name']: p['score'] for p in db['players']}
    check(100 <= sc['Sara'] <= 150 and sc['Omar'] == 0 and 100 <= sc['Lina'] <= 150, f'scores after Q1 {sc}')

    # ---- Q2 with pause ----
    btn(T, 'Next question').click()
    for pg in S.values(): pg.wait_for_selector(f".q-text:has-text(\"{QS[1]['prompt'][:20]}\")")
    check(True, 'NEXT QUESTION: all devices moved to question 2')
    btn(T, 'Pause everyone').click()
    for pg in S.values(): pg.wait_for_selector('#veil')
    check(True, 'pause shows a pause screen on every device'); shot(S['Lina'], '12-paused-laptop')
    try: S['Lina'].evaluate(f"async () => {{ const b = await (await import('/js/backend.js')).getBackend(); const me = JSON.parse(sessionStorage.getItem('cp_player_{code}') || localStorage.getItem('cp_player_{code}')); await b.submit(me.token, 1, 0); }}"); check(False, 'paused refuses')
    except Exception as e: check('NOT_ACCEPTING' in str(e), 'answers are refused while paused')
    btn(T, 'Resume').click()
    for pg in S.values(): pg.wait_for_selector('#veil', state='detached')
    for name, pg in S.items(): answer_ui(pg, QS[1], name != 'Lina')
    T.wait_for_selector('.stat b:has-text("3/3")')

    # leaderboard reveal
    switch(T, 'Show leaderboard to students'); time.sleep(0.3)
    btn(T, 'Close answers').click(); btn(T, 'Reveal answer').click()
    S['Omar'].wait_for_selector('text=Leaderboard'); check(True, 'leaderboard appears only after teacher switches it on'); shot(S['Omar'], '13-leaderboard-ipad')

    # ---- late joiner + lock ----
    late = watch(newpage(), 'late'); late.set_viewport_size({'width': 390, 'height': 844}); late.goto(link)
    late.wait_for_selector('input.s-input'); late.fill('input.s-input', 'Ali'); btn(late, "Let's play").click()
    late.wait_for_selector('.s-card')
    try: T.wait_for_selector('.players .player:has-text("Ali")', timeout=5000); ok = True
    except Exception: ok = False; print('LATE PAGE:', late.inner_text('body')[:200])
    check(ok, 'late joiner allowed while "Allow late joiners" is on')
    switch(T, 'Lock joining'); time.sleep(0.3)
    lk = watch(newpage(), 'locked'); lk.goto(link); lk.wait_for_selector('input.s-input'); lk.fill('input.s-input', 'Zed'); btn(lk, "Let's play").click()
    lk.wait_for_selector('text=locked this game'); check(True, 'locked session refuses new students'); lk.close()
    switch(T, 'Lock joining')

    # ---- Q3: timer auto-close ----
    btn(T, 'Next question').click()
    S['Sara'].wait_for_selector('.timer-ring'); shot(S['Sara'], '14-timer-phone')
    answer_ui(S['Sara'], QS[2], True)
    S['Omar'].wait_for_selector('text=Answers are closed', timeout=15000)
    check(True, 'timer ran out and answering closed automatically for everyone')
    T.wait_for_selector('button:has-text("Reveal answer")')

    # ---- Q4: extend time, restart question ----
    btn(T, 'Reveal answer').click(); btn(T, 'Next question').click()
    S['Sara'].wait_for_selector('.timer-ring')
    time.sleep(0.8); before = int(re.sub(r'\D', '', T.locator('#timerchip').inner_text()) or 0)
    btn(T, '+30 s').click()
    for _ in range(20):
        time.sleep(0.25); after = int(re.sub(r'\D', '', T.locator('#timerchip').inner_text()) or 0)
        if after > before + 20: break
    check(after > before + 20, f'extend time: {before}s → {after}s')
    answer_ui(S['Sara'], QS[3], True); S['Sara'].wait_for_selector('text=Answer sent!')
    time.sleep(0.4); s_before = {p['name']: p['score'] for p in demo_db(T)['players']}['Sara']
    btn(T, 'Restart question').click(); confirm(T, 'Restart question')
    S['Sara'].wait_for_selector('#inputs'); time.sleep(0.4)
    s_after = {p['name']: p['score'] for p in demo_db(T)['players']}['Sara']
    check(s_after < s_before, f'restart question removed its points ({s_before} → {s_after}) and reopened it')
    answer_ui(S['Sara'], QS[3], True); S['Sara'].wait_for_selector('text=Answer sent!')

    # ---- remove a student ----
    T.locator('.player', has_text='Omar').locator('button').click(); confirm(T, 'Remove')
    S['Omar'].wait_for_selector('text=You have left the game'); check(True, 'removed student is disconnected'); shot(S['Omar'], '15-removed-ipad')

    # ---- other question types via jump list ----
    tested = set()
    switch(T, 'Timer')  # timer off for these
    for i, q in enumerate(QS):
        if q['type'] in ('scramble', 'match', 'mistake', 'sequence', 'tf', 'spelling', 'correct', 'vocab') and q['type'] not in tested:
            T.locator('.q-jump button').nth(i).click()
            S['Sara'].wait_for_selector(f".q-head:has-text('Question {i + 1} /')")
            S['Lina'].wait_for_selector(f".q-head:has-text('Question {i + 1} /')")
            if q['type'] in ('match', 'sequence', 'scramble', 'mistake'): shot(S['Sara'], f'16-type-{q["type"]}-phone')
            answer_ui(S['Sara'], q, True); answer_ui(S['Lina'], q, False)
            S['Sara'].wait_for_selector('text=Answer sent!'); S['Lina'].wait_for_selector('text=Answer sent!')
            btn(T, 'Close answers').click(); btn(T, 'Reveal answer').click()
            S['Sara'].wait_for_selector('text=Correct!'); S['Lina'].wait_for_selector('text=Not this time')
            check(True, f'{q["type"]}: correct answer scored, wrong answer not (UI → server grading)')
            tested.add(q['type'])
    shot(T, '17-teacher-dashboard')

    # ---- end game ----
    btn(T, 'End game').click(); confirm(T, 'End game')
    for name in ('Sara', 'Lina'): S[name].wait_for_selector('text=Well done')
    check(True, 'end game: students see final results'); shot(S['Sara'], '18-final-phone')
    db = demo_db(T); check(db['sessions'][0]['report'] is not None, 'results saved with the session')
    T.locator('a', has_text='View report').first.click(); T.wait_for_selector('text=Answer grid'); shot(T, '19-report')
    with T.expect_download() as dl: btn(T, 'Excel').click()
    dl.value.save_as('/tmp/report.xlsx'); check(os.path.getsize('/tmp/report.xlsx') > 1000, 'Excel report downloaded')

    # ---- reopen from library ----
    T.goto(BASE + '/teacher.html#/library'); T.wait_for_selector('.lesson-card')
    shot(T, '20-library')
    T.locator('.lesson-card').first.click(); T.wait_for_selector('text=Question bank')
    btn(T, 'Sessions & reports').click(); T.wait_for_selector(f'code:has-text("{code}")')
    check(True, 'lesson reopened from the Revision Library with its questions and session history')
    btn(T, 'Run again').click(); T.wait_for_selector('.join-code')
    code2 = T.locator('.join-code').first.inner_text().strip()
    check(code2 != code, f'"Run again" reuses the lesson with a new link ({code2}), no re-upload')
    check(not [e for e in errors if 'net::' not in e and 'fonts.g' not in e], 'no JavaScript errors: ' + '; '.join(errors[:5]))
    browser.close()

fails = [l for ok, l in results if not ok]
print(f"\n{len(results) - len(fails)}/{len(results)} checks passed")
if fails: print('FAILED:', *fails, sep='\n  '); sys.exit(1)
