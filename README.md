# ClassPlay: free, teacher-controlled live revision games

ClassPlay is a free web platform for live revision lessons. Students join from a link with only their first name, and the teacher controls every step of the game.

* **Teacher dashboard** (`teacher.html`): Revision Library, question bank, live control room, reports.
* **Student app** (`play.html`): link → first name → play, on phones, iPads and laptops. No account, password or download.
* **Costs nothing:** static files on GitHub Pages plus **either** a free Firebase project (`DEPLOY-FIREBASE.md`) **or** a free Supabase project (`DEPLOY.md`). No credit card, no paid API.

---

## What works in this release (Phase 1)

### 1. Complete teacher control (teacher-paced Live Quiz)
| Control | Status |
|---|---|
| Create session → unique link, 6-letter code, QR code | ✅ |
| See students join in real time · remove / let back a student | ✅ |
| Lock / unlock joining · allow or block late joiners | ✅ |
| Start game · pause / resume everyone · end game | ✅ |
| Show question (students can't see it before) · open answering · close answering | ✅ |
| Reveal the correct answer only when you choose (+ explanation, + answer spread) | ✅ |
| Next / previous / jump to any question · skip | ✅ |
| Timer on/off · seconds per question · +15 s / +30 s · auto-close when time is up | ✅ |
| Students see their score / rank: on or off · right/wrong feedback: on or off | ✅ |
| Leaderboard hidden until you switch it on | ✅ |
| Restart a question (removes its points) · restart the whole game | ✅ |
| “Screen-share safe” mode: hides answers on *your* screen while sharing it in Teams | ✅ |

**Students cannot skip, go back, open future questions or answer late.** This is enforced by
the database, not just hidden buttons. Future questions and all answer keys never reach
student devices. Every answer is checked and scored on the server, which refuses answers
when the question is closed, the game is paused or the time is up.

### 2. Link-only joining
Link, QR code or short code → first name → in. Duplicate names in the same game are refused. If a
student refreshes or loses connection, the device rejoins automatically as the same student.

### 3. Content upload and automatic question generation
* **Reads:** PDF, Word (.docx), PowerPoint (.pptx), photos and scanned pages (JPG/PNG via OCR), text files.
  Old `.doc` / `.ppt` files must be re-saved as .docx / .pptx / PDF first (the browser can't read them).
* **Understands your worksheet:** finds existing multiple-choice items, `(is / are)` choices, blanks
  with verb hints, True/False items, an answer key if there is one, “word – meaning” vocabulary lists,
  and the reading text.
* **Built-in generator (free, unlimited, offline):** multiple choice, true/false, fill in the blank,
  complete the sentence, vocabulary, spelling, rearrange words/letters, find the mistake, sentence
  correction, matching, sequencing, grammar choices. Every question is built **only** from
  sentences and words in your material. If the material does not support more questions, it makes
  fewer and tells you, rather than inventing content.
* **Optional AI writers** (for reading-comprehension and short-answer questions):
  * *In-browser AI* (WebLLM, open-source model on your own computer): free, no limits, private.
    Needs recent Chrome/Edge with WebGPU. The first use downloads about 1 GB.
  * *Your own free Google Gemini key*: free tier with limits set by Google. Off by default.
  * Each AI question must quote its evidence from your material. Quotes that cannot be found in
    the material are marked ⚠.
* **Nothing reaches students without your approval.** Everything starts as a draft. Edit, delete,
  add, reorder, and approve one by one or “approve all ready”. Items without an answer cannot be approved.

### 4. Revision Library
Lessons organised by grade (Grades 3–6 first, all grades available) and folder (Grammar, Vocabulary,
Reading, Spelling, Writing, Revision Worksheets, Exam Preparation, or your own). Each lesson keeps the
original file, the extracted text, the question bank with answers, the last session settings and
every session report. Rename/move, duplicate, delete, and **Run again** (new link, no re-upload).

### 5. Results and reports
Participants, class average, each student's score and percentage, right/wrong per question, most
challenging and best answered questions, question types to revise (below 60%), and a full answer grid.
Download as **Excel (.xlsx)**, or **Print / Save as PDF**.

---

## Not in this release yet (Phase 2, planned)

These are **not** built yet, so they don't appear as buttons in the app:

* The other 14 game modes (Match the Pairs, Spin the Wheel, Escape Room, Mystery Box, Word Scramble,
  Millionaire, Racing, Team Battle, …). Matching, word-scramble, find-the-mistake and sequencing
  **questions** already work inside the Live Quiz.
* Revision sessions that chain several games, plus switching games during a session.
* Team mode and student-paced mode.

## Honest limitations

* **Free Supabase projects pause after 7 days without use.** Data is kept, and one click on
  “Restore” wakes the project (see DEPLOY.md).
* **Rule-based generation is limited by the material.** It handles grammar and vocabulary worksheets
  well. It cannot write open comprehension questions; the AI options or the editor cover those.
* **OCR** (photos and scans) works on clear printed text. Handwriting and low-quality photos
  will need corrections in the text box before generating.
* **In-browser AI** quality is lower than big cloud models and depends on the computer.
* The answer-free **live state** of a running game (current question, phase, leaderboard if shown)
  can be read by anyone who has the game code. This is deliberate: students need it without logging in.
  Answer keys, question banks, reports and student lists are private to the teacher.

---

## Files

```
index.html        student “enter a code” page
play.html         student game
teacher.html      teacher dashboard
css/app.css       all styles (teacher = professional, student = colourful)
js/config.js      ← the only file you edit (Supabase URL + public key)
js/teacher.js     library, question bank & editor, live control room, reports, settings
js/play.js        student experience
js/backend.js     Supabase backend + single-browser demo backend (same rules)
js/firebase-backend.js  Firebase (Spark plan) backend
firebase/firestore.rules  Firestore security rules (paste into the Firebase console)
js/grading.js     question model and grading (mirrors the SQL exactly)
js/generator.js   built-in question generator
js/extract.js     PDF / Word / PowerPoint / image (OCR) reading
js/ai.js          optional in-browser AI / Gemini, with source checking
js/qr.js          QR code generator (no external service)
js/report.js      reports + Excel export
js/vendor/        pdf.js (Apache-2.0), JSZip (MIT): bundled so nothing paid or external is needed
supabase/schema.sql  database, security rules and game functions
tests/            automated tests (see TESTING.md)
```

## Technology (all free / open source)
Plain HTML/CSS/JavaScript (no build step) · Supabase (PostgreSQL, Auth, Realtime, Storage) on the free plan ·
pdf.js · JSZip · Tesseract.js (OCR, loaded only when needed) · WebLLM (optional) · GitHub Pages hosting.
