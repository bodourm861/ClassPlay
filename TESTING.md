# Test results

Run everything with `bash tests/run_all.sh`. Last run: all suites passed.

| Suite | What it proves | Result |
|---|---|---|
| `tests/sql_scenario.sql` | The real `schema.sql` on PostgreSQL 16, run as the actual Supabase roles (teacher = `authenticated`, student = `anon`). Checks join rules, name clashes, locking, late joining, answering only the open question, pause, timer expiry, extending time, scoring and speed bonus, hidden feedback until reveal, restart question/game, removing students, and that another teacher and students cannot read answer keys or question banks | **40/40** |
| `tests/generator.test.mjs` | Worksheet analysis (vocabulary, answer key, `(is/are)` items, verb hints), 3×30 generated questions: each one is valid, each one's own answer grades as correct, True statements come word-for-word from the text, nothing invented from empty input | **all passed** |
| `tests/ai_report.test.mjs` | AI output conversion, flagging of AI questions whose quote is not in the material, report percentages | **all passed** |
| `tests/qr.test.mjs` | Generated QR codes (short and long links) decode correctly with OpenCV | **passed** |
| `tests/extract_test.py` | Real **Word, PowerPoint and PDF** files read in Chrome with the bundled libraries, then questions generated. Old `.doc` refused with a helpful message | **passed** |
| `BACKEND=firebase tests/e2e.py` | The same full classroom test through the **Firebase code path**, against a local Firestore stand-in (`tests/mock-firebase`) that mirrors the key rules (one answer per question, open question only, pause, timer, unique names, late-join/lock) | **45/45** |
| `tests/e2e.py` | The full classroom flow in Chrome: 1 teacher plus students on **phone (390 px), iPad (820 px) and laptop (1280 px)** screen sizes | **44/44** |

## The 16-step checklist from the brief (covered by `tests/e2e.py`)

1. Teacher creates a session ✅
2. Teacher copies the joining link (link + code + QR shown) ✅
3. Student joins with the link without registration ✅ (duplicate name refused ✅)
4. Teacher sees the student appear ✅
5. Teacher starts the session ✅
6. Teacher opens Question 1 (students saw nothing before) ✅
7. Students submit answers ✅
8. Teacher closes the question ✅
9. Students cannot continue independently ✅ (also: a forced attempt to answer the next question is refused by the server)
10. Teacher reveals the correct answer (right/wrong on each device) ✅
11. Teacher moves to the next question on all devices ✅
12. Teacher changes from one game to another: ⏳ **Phase 2** (only the Live Quiz exists so far)
13. Scores update correctly ✅
14. Teacher ends the session ✅
15. Results are saved (report + Excel download) ✅
16. Teacher reopens the saved lesson from the Revision Library and runs it again ✅

Also tested: pause/resume, lock, late joiners, timer auto-close, +30 s, restart question, removing a
student, leaderboard reveal, and the student screens for matching, sequencing, rearranging,
find-the-mistake, true/false, spelling, sentence correction and vocabulary questions.

## Not tested here (and why)

The build environment has no internet access, so these were written carefully but could **not** be
run end-to-end here. Please check them during your first real test (DEPLOY.md, Step 5):

* **Real Firebase:** `firebase/firestore.rules` could not be run in Google's rules engine here (no emulator offline). The app's Firebase code was tested against a stand-in that copies those rules, but the rules file itself still needs its first check in your project (DEPLOY-FIREBASE.md, Step 7).
* **The live connection to a real Supabase project.** The SQL itself is fully tested. The browser ↔ Supabase
  calls use the standard `supabase-js` library and mirror the tested demo backend method by method.
* **OCR of photos and scanned PDFs** (Tesseract.js downloads from a public CDN on first use).
* **In-browser AI (WebLLM)** and **Gemini**. The conversion and source-checking of their output is tested.
* Real phones and tablets. Screen sizes were emulated in Chrome. Safari on iPad should be checked once.
