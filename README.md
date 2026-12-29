# Pariksha Hall · Online mock tests

A private online test portal: students sign up, the admin approves them, and each test is shown only to the students it is assigned to.

**Live site:** https://awe369.github.io/IAS-Sudhanshu/

## What it does

| Admin (you) | Students |
|---|---|
| Approve / reject / block sign-ups, sort students with tags (UPSC, PGT…) | Sign in with Google or e-mail, wait for approval |
| Create tests two ways: **online questions (CBT)** pasted as text, or **PDF paper + OMR sheet** | See only the tests assigned to them |
| Pick exactly who can see each test; several tests can run at the same time | Waiting room with countdown and the number of students online → test opens by itself |
| Fixed time for everyone, or a flexible window | Question palette, mark for review, OMR bubbles, auto-save, resume after refresh |
| Watch who is writing, extend time, end a test, reset or force-submit an attempt | Server-clock timer with auto-submit |
| Automatic scoring with negative marking, CSV export, publish/hide results | Score, rank list, and answer review with explanations |

## Tags and home screens

- A student can have several tags. On **Students**, tap a tag to filter, tap the **×** on it to take it from that student, tap **+** to change a student's tags, and use **+ New tag** to tag many students at once. A selected tag can be renamed or deleted.
- Tags starting with `UPSC`, `UPPSC` (or `UPPCS`) and `PGT` open their own home screen (`js/looks.js`). Everyone else keeps the normal one.
- With several of these tags the first one opens, and a switch at the top changes the screen. The choice is remembered on the device. All tests are listed on every screen; daily duty is separate for each.
- Exam dates are `EXAM_DATES` in `js/config.js`; update them every year. Without a date the countdown says "Exam date awaited".
- Tags are stored as `tags` on `users/{uid}`. Old `group` values are read as a tag, so nothing has to be migrated.

### Themes of the UPSC home screen

**Themes** in the admin menu lists 15 home screens for students with a UPSC tag (`js/themes.js`). **Preview** opens one with sample tests, today or on D-Day; **Use this theme** changes it for every UPSC student at once. The choice is stored in `settings/site`, so the current `firestore.rules` must be published. Until then, and until one is chosen, everyone sees the first, plain cream home screen with a countdown on it. That one and the hill road can also be picked at the bottom of the page.

### Tests that follow a tag

Tap a tag in the test editor and students who get that tag later receive the test too, until it ends. Students you untick stay out, and removing a tag does not take a test away. The adding is done by the admin's browser: at once when the admin tags someone, otherwise when the admin next opens the portal.

## Practice, analysis and copies

- **Practise again:** once a result with visible answers is published, everyone who wrote the test can start it again from the result page. Practice runs stay on the student's device (`js/practice.js`); score, rank and Firestore are not touched.
- **Question analysis** on a test's page shows how many got each question wrong and what they chose. "Check answer" marks questions where at least three tried and half or more agree on another option than the key.
- **Copy** makes a new test with the same questions, key, marking, PDF and students. Only the title and date change; attempts and results stay with the old test.

## Mistake notebook

Off for everyone until the admin switches it on under **Students → Mistake notebook** (or for all students with a tag). Without it there is no menu entry and `#/mistakes` leads home. It collects wrong answers from published online tests with a visible answer key (not PDF tests) and repeats them after 1, 7 and 21 days. Progress is stored in `users/{uid}/study/mistakes`; until the current `firestore.rules` are published it stays on the student's device.

## One-time Firebase setup

The site uses the Firebase project **patelexamportal** (config in `js/config.js`).

1. **Sign-in methods** — Firebase console → Authentication → Sign-in method → enable **Google** and **Email/Password**.
2. **Authorized domain** — Authentication → Settings → Authorized domains → add `awe369.github.io`.
3. **Security rules** — Firestore Database → Rules → replace everything with the contents of [`firestore.rules`](firestore.rules) → Publish.
   (With the Firebase CLI: `firebase deploy --only firestore:rules`.)
4. Open the site and sign in with **hc80520@gmail.com** — that account is the admin.

To change the admin, edit the e-mail in **both** `js/config.js` and `firestore.rules`.

## Writing questions (CBT)

```
Q1. Consider the following statements:
1. ...
2. ...
Which of the statements given above is/are correct?
(a) 1 only (b) 2 only (c) Both 1 and 2 (d) Neither 1 nor 2
Answer: c
Explanation: optional, can be several lines

Q2. Next question…
a) one
b) two
c) three
d) four
Answer: b
```

Options may be on one line or one per line; `(a)`, `a)`, `A.` all work. Answers can also be pasted separately as `1-c 2-b …` or `cb…`.

## Security model

All access control is enforced by `firestore.rules`, not by the page:

* only approved accounts can read anything; only the admin can approve, create tests or read answer keys;
* a test is readable only by the students listed in it, and only once published;
* the paper opens only after the start time **and** after the student starts their attempt;
* answers are accepted only until the student's deadline (+2 min network grace) and never after submitting;
* the answer key stays private until the admin publishes results.

Uploaded PDFs are stored inside Firestore in ~900 KB pieces (max 20 MB), so the free Spark plan is enough.

## Project layout

```
index.html            app shell
assets/app.css        design system
assets/themes.css     UPSC home themes (pictures for the admin in assets/themes/)
js/config.js          admin e-mail, Firebase config, presets
js/firebase.js        the only file that imports the Firebase SDK
js/db.js              all reads/writes
js/parser.js          question & answer-key parsing (pure)
js/scoring.js         scoring & ranking (pure)
js/views/*.js         pages
firestore.rules       security rules
tests/                unit tests + browser end-to-end test with a fake backend
```

## Tests

```
node --test tests/unit.test.mjs     # parser & scoring
python3 tests/e2e.py                # full flow in Chromium (needs playwright, pdfjs-dist 3.11.174)
```

## v2.1 — Bilingual CBT (Hindi + English)

Each question can be English, Hindi or both. In the exam hall the student picks **English / हिन्दी / English + हिन्दी** (remembered per device); A−/A+ changes text size; the palette is grouped by section; the submit dialog shows a per-section summary.

### Uploading questions (admin → test editor → section 3)
1. **Excel / CSV** — download the template, fill one row per question, upload. Columns: `section, question_en, a_en..d_en, question_hi, a_hi..d_hi, answer, explanation_en, explanation_hi`. `.xlsx` is read with SheetJS (loaded on demand).
2. **Paste text** — `Q1.` blocks; put the Hindi version after the English options, starting with `Hindi:`. `Section: Name` lines group questions. `Answer: b`, `Explanation:`, `Explanation-Hindi:`.
3. **JSON** — for PDFs/photos: press *Copy AI prompt*, give the prompt plus your PDF to an AI, then upload the `.json` file it gives (or paste the JSON).

Always review the preview (EN / हिन्दी toggle) before saving. Tests: `node --test tests/unit.test.mjs` and `python3 tests/e2e.py`.
