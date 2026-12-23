// ─────────────────────────────────────────────────────────────────────────────
//  Exam-specific home screens ("looks"): which tag opens which one, and the
//  words, dates and daily duties on them. No DOM in here.
// ─────────────────────────────────────────────────────────────────────────────
import { EXAM_DATES } from './config.js';

const DAY = 86_400_000;
/** Calendar day in India as YYYY-MM-DD. */
export const indiaDay = (ms) => new Date(ms + 5.5 * 3_600_000).toISOString().slice(0, 10);
const dayNo = (iso) => Date.parse(`${iso}T00:00:00Z`) / DAY;
const isoOf = (n) => new Date(n * DAY).toISOString().slice(0, 10);
export const addDays = (iso, n) => isoOf(dayNo(iso) + n);

/** The next exam and how many days are left (0 = today), or null when no date is known. */
export function nextExam(ms, exams) {
  const today = dayNo(indiaDay(ms));
  const e = (exams || []).find((x) => dayNo(x.date) >= today);
  return e ? { ...e, days: dayNo(e.date) - today } : null;
}

// ── daily duty ───────────────────────────────────────────────────────────────
export const DUTY_MIN = 3; // ticks needed for a day to count
const counts = (days, iso) => (days[iso] || []).length >= DUTY_MIN;

/** Consecutive days that count. An unfinished today does not break the streak. */
export function dutyStreak(days, todayIso) {
  let d = dayNo(todayIso);
  if (!counts(days, todayIso)) d -= 1;
  let n = 0;
  while (counts(days, isoOf(d))) { n += 1; d -= 1; }
  return n;
}
/** The last `n` days, oldest first: [{ iso, done, ok }]. */
export function dutyHistory(days, todayIso, n = 14) {
  return Array.from({ length: n }, (_, i) => {
    const iso = addDays(todayIso, i - n + 1);
    return { iso, done: (days[iso] || []).length, ok: counts(days, iso) };
  });
}

// ── content ──────────────────────────────────────────────────────────────────
const V = {
  dinkar: { lines: ['मानव जब ज़ोर लगाता है,', 'पत्थर पानी बन जाता है।'], by: 'रामधारी सिंह ‘दिनकर’, रश्मिरथी', note: 'The syllabus is a rock too. Lean on it every day.' },
  katha: { lines: ['उत्तिष्ठत जाग्रत', 'प्राप्य वरान्निबोधत।'], by: 'कठोपनिषद् 1.3.14', note: 'Arise, awake, go to the best teachers and learn.' },
  gita247: { lines: ['कर्मण्येवाधिकारस्ते', 'मा फलेषु कदाचन।'], by: 'भगवद्गीता 2.47', note: 'Your hours are in your hands. The cut-off is not.' },
  dwivedi: { lines: ['लहरों से डरकर नौका पार नहीं होती,', 'कोशिश करने वालों की हार नहीं होती।'], by: 'सोहनलाल द्विवेदी', note: 'A bad mock is only a wave. Keep rowing.' },
  gita65: { lines: ['उद्धरेदात्मनात्मानं', 'नात्मानमवसादयेत्।'], by: 'भगवद्गीता 6.5', note: 'Lift yourself up. Never talk yourself down.' },
  dushyant: { lines: ['कौन कहता है आसमाँ में सुराख़ नहीं हो सकता,', 'एक पत्थर तो तबीयत से उछालो यारो।'], by: 'दुष्यंत कुमार', note: 'First attempt or last, throw it with full heart.' },
  hito: { lines: ['उद्यमेन हि सिध्यन्ति', 'कार्याणि न मनोरथैः।'], by: 'हितोपदेश', note: 'Work gets it done. Wishing does not.' },
  vrind: { lines: ['करत करत अभ्यास के जड़मति होत सुजान,', 'रसरी आवत जात ते सिल पर परत निसान।'], by: 'वृंद', note: 'Even a rope marks stone. Practise daily.' },
  kabir: { lines: ['धीरे धीरे रे मना, धीरे सब कुछ होय,', 'माली सींचे सौ घड़ा, ऋतु आए फल होय।'], by: 'कबीर', note: 'Water it every day. The season will come.' },
  tulsi: { lines: ['सकल पदारथ एहि जग माहीं,', 'करमहीन नर पावत नाहीं।'], by: 'तुलसीदास, रामचरितमानस', note: 'Everything is on offer. Effort collects it.' },
  bachchan: { lines: ['तू न थकेगा कभी,', 'तू न थमेगा कभी।'], by: 'हरिवंश राय बच्चन, अग्निपथ', note: 'Written by a poet of Allahabad, for days like this.' },
  guru: { lines: ['गुरु गोविंद दोऊ खड़े, काके लागूँ पाँय,', 'बलिहारी गुरु आपने, गोविंद दियो बताय।'], by: 'कबीर', note: 'This is the work you are preparing for.' },
  vidya: { lines: ['विद्या ददाति विनयं,', 'विनयाद् याति पात्रताम्।'], by: 'हितोपदेश', note: 'Learning brings humility, and humility makes you worthy.' },
  gita438: { lines: ['न हि ज्ञानेन सदृशं', 'पवित्रमिह विद्यते।'], by: 'भगवद्गीता 4.38', note: 'Nothing here is as pure as knowledge.' },
};

const mcq = { id: 'mcq', label: '50 MCQs, with every mistake checked' };
const book = { id: 'book', label: 'One chapter: NCERT or standard book' };
const revise = { id: 'revise', label: "Yesterday's topic revised" };

export const LOOKS = {
  upsc: {
    id: 'upsc', name: 'UPSC', match: /^upsc(?![a-z0-9])/i, exams: EXAM_DATES.upsc,
    hello: (n) => `Keep climbing${n}.`,
    posts: ['IAS Indian Administrative Service', 'IPS Indian Police Service', 'IFS Indian Foreign Service', 'IRS Indian Revenue Service']
      .map((s) => ({ id: s.slice(0, 3), suffix: s.slice(0, 3), full: s.slice(4) })),
    rest: { label: 'LBSNAA', big: 'मसूरी', small: 'Keep going' },
    duties: [{ id: 'news', label: 'Newspaper and current affairs' }, book, mcq, { id: 'write', label: 'One answer written by hand' }, revise],
    verses: [V.dinkar, V.katha, V.gita247, V.dwivedi, V.gita65, V.dushyant, V.hito],
    roadTitle: 'The road to Mussoorie', afterExams: 'interview',
    stages: [
      { id: 'prelims', hi: 'प्रारंभिक परीक्षा', name: 'Prelims', text: 'GS decides the cut-off. CSAT needs 33%.' },
      { id: 'mains', hi: 'मुख्य परीक्षा', name: 'Mains', text: 'Nine written papers, 1750 marks counted.' },
      { id: 'interview', hi: 'साक्षात्कार', name: 'Interview', text: '275 marks for who you are under pressure.' },
      { id: 'academy', hi: 'मसूरी', name: 'LBSNAA', text: 'Foundation Course. The nameplate becomes real.' },
    ],
  },
  uppsc: {
    id: 'uppsc', name: 'UPPSC', match: /^(uppsc|uppcs|up[ -]?pcs)(?![a-z0-9])/i, exams: EXAM_DATES.uppsc,
    hello: (n) => `Hold your course${n}.`,
    posts: [
      { id: 'SDM', suffix: 'SDM', full: 'Deputy Collector, Uttar Pradesh' },
      { id: 'DSP', suffix: 'DSP', full: 'Deputy Superintendent of Police' },
      { id: 'BDO', suffix: 'BDO', full: 'Block Development Officer' },
      { id: 'ARTO', suffix: 'ARTO', full: 'Assistant Regional Transport Officer' },
    ],
    rest: { label: 'UPPSC PCS', big: 'संगम', small: 'Exam date awaited' },
    duties: [{ id: 'news', label: 'Newspaper, with UP news marked' }, book, mcq, { id: 'up', label: 'One Uttar Pradesh special topic' }, revise],
    verses: [V.kabir, V.bachchan, V.vrind, V.dwivedi, V.tulsi, V.hito],
    roadTitle: 'Downstream to your posting', afterExams: '',
    stages: [
      { id: 'prelims', hi: 'प्रारंभिक परीक्षा', name: 'Prelims', text: 'GS decides the merit. CSAT needs 33%.' },
      { id: 'mains', hi: 'मुख्य परीक्षा', name: 'Mains', text: 'Hindi, essay and six GS papers, two of them on UP.' },
      { id: 'interview', hi: 'साक्षात्कार', name: 'Interview', text: 'Know your district, your subject and yourself.' },
      { id: 'posting', hi: 'तैनाती', name: 'Posting', text: 'Your office, your tehsil, your signature.' },
    ],
  },
  pgt: {
    id: 'pgt', name: 'PGT', match: /^pgt(?![a-z0-9])/i, exams: EXAM_DATES.pgt,
    hello: (n, hour) => `${hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'}${n}.`,
    posts: ['Hindi', 'English', 'Sanskrit', 'History', 'Geography', 'Civics', 'Economics', 'Maths', 'Science', 'PE']
      .map((s) => ({ id: s, suffix: 'प्रवक्ता', full: `Lecturer, ${{ PE: 'Physical Education', Maths: 'Mathematics' }[s] || s}` })),
    rest: { label: 'PGT', big: 'तैयारी', small: 'Exam date awaited' },
    duties: [{ id: 'unit', label: 'One unit of your own subject' }, mcq, { id: 'teach', label: 'One topic explained aloud, as in class' }, { id: 'notes', label: 'Short notes made for one chapter' }, revise],
    verses: [V.guru, V.vidya, V.vrind, V.gita438, V.katha],
    roadTitle: 'From this desk to that one', afterExams: '',
    stages: [
      { id: 'written', hi: 'लिखित परीक्षा', name: 'Written exam', text: 'Your own subject, in depth.' },
      { id: 'interview', hi: 'साक्षात्कार', name: 'Interview', text: 'Explain it the way you would teach it.' },
      { id: 'panel', hi: 'चयन सूची', name: 'Final list', text: 'Your name, your subject, your college.' },
      { id: 'class', hi: 'पहली कक्षा', name: 'First class', text: 'You walk in, and the chalk is yours.' },
    ],
  },
};

const clean = (t) => String(t || '').trim();
/** Looks a student's tags open, in the order of the tags: ['uppsc', 'upsc']. */
export function looksFor(tags) {
  const out = [];
  (tags || []).forEach((t) => {
    const l = Object.values(LOOKS).find((x) => x.match.test(clean(t)));
    if (l && !out.includes(l.id)) out.push(l.id);
  });
  return out;
}
/** The student's last choice while its tag is still there, else the first tag's look. */
export const pickLook = (looks, saved) => (looks.includes(saved) ? saved : looks[0] || '');
export const verseOfDay = (look, ms) => dayNo(indiaDay(ms)) % look.verses.length;
