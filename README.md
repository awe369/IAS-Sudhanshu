# Pariksha Hall · Online mock tests

A private online test portal: students sign up, the admin approves them, and each test is shown only to the students it is assigned to.

**Live site:** https://awe369.github.io/IAS-Sudhanshu/

## What it does

| Admin (you) | Students |
|---|---|
| Approve / reject / block sign-ups, sort students with tags (UPSC, PGT…) | Sign in with Google or e-mail, wait for approval |
| Create tests two ways: **online questions (CBT)** pasted as text, or **PDF paper + OMR sheet** | See only the tests assigned to them |
| Pick exactly who can see each test; several tests can run at the same time | Waiting room with countdown → test opens by itself |
| Fixed time for everyone, or a flexible window | Question palette, mark for review, OMR bubbles, auto-save, resume after refresh |
| Watch who is writing, extend time, end a test, reset or force-submit an attempt | Server-clock timer with auto-submit |
| Automatic scoring with negative marking, CSV export, publish/hide results | Score, rank list, and answer review with explanations |

## Tags and the UPSC home screen

- A student can have several tags. On **Students**, tap a tag to filter, tap **+** to change a student's tags, and use **+ New tag** to tag many students at once. A selected tag can be renamed or deleted.
- Students with a tag that starts with the word `UPSC` (`UPSC`, `UPSC 2027`…) get their own home screen: nameplate, exam countdown, daily duty and verse. Everyone else keeps the normal one.
- The countdown dates are `UPSC_EXAMS` in `js/config.js`; update them every year.
- Tags are stored as `tags` on `users/{uid}`. Old `group` values are read as a tag, so nothing has to be migrated and `firestore.rules` does not change.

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
3. **JSON** — for PDFs/photos: press *Copy AI prompt*, give the prompt plus your PDF to an AI, paste the JSON back.

Always review the preview (EN / हिन्दी toggle) before saving. Tests: `node --test tests/unit.test.mjs` and `python3 tests/e2e.py`.
