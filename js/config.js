// ─────────────────────────────────────────────────────────────────────────────
//  Portal configuration. Change values here, not inside the views.
// ─────────────────────────────────────────────────────────────────────────────

// Only these accounts get the Admin console. Must match firestore.rules.
export const ADMIN_EMAILS = ['hc80520@gmail.com'];

export const firebaseConfig = {
  apiKey: 'AIzaSyDdjErMiMUMYG4DfS75m9it_NgJkQLvyUg',
  authDomain: 'patelexamportal.firebaseapp.com',
  projectId: 'patelexamportal',
  storageBucket: 'patelexamportal.firebasestorage.app',
  messagingSenderId: '532670965491',
  appId: '1:532670965491:web:694a2ae477b7c0b90b3986',
  measurementId: 'G-B8JLZ293K8',
};

export const APP = {
  name: 'Pariksha Hall',
  tagline: 'Online mock tests',
  version: '3.1.2',
};

// Late answers accepted by the server after a deadline. Keep equal to grace() in firestore.rules.
export const SUBMIT_GRACE_MS = 2 * 60 * 1000;

// Uploaded PDFs are stored in Firestore in pieces (a Firestore document holds at most 1 MiB).
export const PDF_CHUNK_BYTES = 900 * 1024;
export const PDF_MAX_BYTES = 20 * 1024 * 1024;

export const MAX_QUESTIONS = 300;
export const OPTION_KEYS = ['a', 'b', 'c', 'd'];

// Countdown on the exam home screens. Update when a new calendar comes out.
// ids: upsc/uppsc → prelims, mains; pgt → written. An empty list shows "date awaited".
export const EXAM_DATES = {
  upsc: [ // UPSC 2027 calendar
    { id: 'prelims', label: 'Prelims 2027', date: '2027-05-23' },
    { id: 'mains', label: 'Mains 2027', date: '2027-08-20' },
  ],
  uppsc: [], // UPPSC 2027 calendar not published yet (Dec 2026)
  pgt: [], // 2026 exam is over, next one not announced (Dec 2026)
};

export const MARKING_PRESETS = [
  { id: 'upsc-gs', label: 'UPSC GS (+2, −0.66)', correct: 2, wrong: 0.66 },
  { id: 'upsc-csat', label: 'UPSC CSAT (+2.5, −0.83)', correct: 2.5, wrong: 0.83 },
  { id: 'uppsc', label: 'UPPSC (+1.33, −0.44)', correct: 1.33, wrong: 0.44 },
  { id: 'plus1-quarter', label: '+1, −0.25', correct: 1, wrong: 0.25 },
  { id: 'no-negative', label: 'No negative (+1)', correct: 1, wrong: 0 },
];

export const DEFAULT_INSTRUCTIONS = [
  'Each question has four options. Only one option is correct.',
  'Your answers are saved automatically. If the page closes, open it again to continue from where you left off.',
  'The timer runs on the server clock. When it reaches zero your test is submitted automatically.',
  'Use "Mark for review" for questions you want to come back to. Marked questions that have an answer are still evaluated.',
  'Do not switch tabs or apps during the test. Every switch is recorded.',
].join('\n');
