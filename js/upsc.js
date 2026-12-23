// ─────────────────────────────────────────────────────────────────────────────
//  Content and date logic of the UPSC home screen (no DOM in here).
// ─────────────────────────────────────────────────────────────────────────────
import { UPSC_EXAMS } from './config.js';

const DAY = 86_400_000;
/** Calendar day in India as YYYY-MM-DD. */
export const indiaDay = (ms) => new Date(ms + 5.5 * 3_600_000).toISOString().slice(0, 10);
const dayNo = (iso) => Date.parse(`${iso}T00:00:00Z`) / DAY;
const isoOf = (n) => new Date(n * DAY).toISOString().slice(0, 10);

/** The next exam and how many days are left (0 = today), or null when the list is over. */
export function nextExam(ms, exams = UPSC_EXAMS) {
  const today = dayNo(indiaDay(ms));
  const e = exams.find((x) => dayNo(x.date) >= today);
  return e ? { ...e, days: dayNo(e.date) - today } : null;
}

// ── daily duty ───────────────────────────────────────────────────────────────
export const DUTIES = [
  { id: 'news', label: 'Newspaper and current affairs' },
  { id: 'book', label: 'One chapter: NCERT or standard book' },
  { id: 'mcq', label: '50 MCQs, with every mistake checked' },
  { id: 'write', label: 'One answer written by hand' },
  { id: 'revise', label: "Yesterday's topic revised" },
];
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
  const t = dayNo(todayIso);
  return Array.from({ length: n }, (_, i) => {
    const iso = isoOf(t - n + 1 + i);
    return { iso, done: (days[iso] || []).length, ok: counts(days, iso) };
  });
}

// ── services on the nameplate ────────────────────────────────────────────────
export const SERVICES = [
  { id: 'IAS', full: 'Indian Administrative Service' },
  { id: 'IPS', full: 'Indian Police Service' },
  { id: 'IFS', full: 'Indian Foreign Service' },
  { id: 'IRS', full: 'Indian Revenue Service' },
];

// ── one verse a day ──────────────────────────────────────────────────────────
export const VERSES = [
  { lines: ['मानव जब ज़ोर लगाता है,', 'पत्थर पानी बन जाता है।'], by: 'रामधारी सिंह ‘दिनकर’, रश्मिरथी', note: 'The syllabus is a rock too. Lean on it every day.' },
  { lines: ['उत्तिष्ठत जाग्रत', 'प्राप्य वरान्निबोधत।'], by: 'कठोपनिषद् 1.3.14', note: 'Arise, awake, go to the best teachers and learn.' },
  { lines: ['कर्मण्येवाधिकारस्ते', 'मा फलेषु कदाचन।'], by: 'भगवद्गीता 2.47', note: 'Your hours are in your hands. The cut-off is not.' },
  { lines: ['लहरों से डरकर नौका पार नहीं होती,', 'कोशिश करने वालों की हार नहीं होती।'], by: 'सोहनलाल द्विवेदी', note: 'A bad mock is only a wave. Keep rowing.' },
  { lines: ['उद्धरेदात्मनात्मानं', 'नात्मानमवसादयेत्।'], by: 'भगवद्गीता 6.5', note: 'Lift yourself up. Never talk yourself down.' },
  { lines: ['कौन कहता है आसमाँ में सुराख़ नहीं हो सकता,', 'एक पत्थर तो तबीयत से उछालो यारो।'], by: 'दुष्यंत कुमार', note: 'First attempt or last, throw it with full heart.' },
  { lines: ['उद्यमेन हि सिध्यन्ति', 'कार्याणि न मनोरथैः।'], by: 'हितोपदेश', note: 'Work gets it done. Wishing does not.' },
];
export const verseOfDay = (ms) => dayNo(indiaDay(ms)) % VERSES.length;

// ── the four stages ──────────────────────────────────────────────────────────
export const STAGES = [
  { id: 'prelims', hi: 'प्रारंभिक परीक्षा', name: 'Prelims', text: 'GS decides the cut-off. CSAT needs 33%.' },
  { id: 'mains', hi: 'मुख्य परीक्षा', name: 'Mains', text: 'Nine written papers, 1750 marks counted.' },
  { id: 'interview', hi: 'साक्षात्कार', name: 'Interview', text: '275 marks for who you are under pressure.' },
  { id: 'academy', hi: 'मसूरी', name: 'LBSNAA', text: 'Foundation Course. The nameplate becomes real.' },
];
