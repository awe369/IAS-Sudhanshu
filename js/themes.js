// ─────────────────────────────────────────────────────────────────────────────
//  UPSC home themes: the list the admin picks from, and the countdown numbers
//  every theme shows. No DOM in here.
// ─────────────────────────────────────────────────────────────────────────────
import { indiaDay, nextExam } from './looks.js';

export const DEFAULT_THEME = 'ivory'; // shown until the admin picks another
const DAY = 86_400_000;
const F = 'https://fonts.googleapis.com/css2?display=swap&family=';

// live: moves and answers to touch. fonts: loaded only when the theme is open.
export const THEMES = [
  { id: 'file', name: 'Sarkari file', text: 'A green note sheet and a red stamp with the days left.', fonts: `${F}Caveat:wght@600;700&family=Mukta:wght@400;500;600;700;800` },
  { id: 'dusk', name: 'Secretariat at dusk', text: 'One window lights up for every finished day of duty.', fonts: `${F}Rozha+One&family=Hind:wght@400;500;600;700` },
  { id: 'press', name: 'Akhbaar', text: "Tomorrow's front page, with the student's own name on it.", fonts: `${F}Frank+Ruhl+Libre:wght@400;500;700;900&family=Tiro+Devanagari+Hindi&family=Rozha+One` },
  { id: 'number', name: 'Bada number', text: 'One huge number with a sunrise inside it.' },
  { id: 'rings', name: 'Rings', text: 'Three rings: duty, tests, and the year going by.' },
  { id: 'mac', name: 'Mac window', text: 'A calm desktop window over a hill wallpaper.' },
  { id: 'clock', name: 'Ghadi', text: 'Days, hours, minutes and red seconds, always running.', live: true },
  { id: 'dots', name: 'Din ke dots', text: 'One dot for each day. The last one is D-Day.' },
  { id: 'sundays', name: 'Laal Sundays', text: 'A red page that counts only the Sundays left.' },
  { id: 'stars', name: 'Taare', text: 'Stars gather into the number. Touch scatters them.', live: true },
  { id: 'sand', name: 'Ret ghadi', text: 'Real falling sand. Stir it with a finger.', live: true },
  { id: 'board', name: 'Railway board', text: 'A station board whose flaps turn every second.', live: true, fonts: `${F}Khand:wght@500;600;700` },
  { id: 'diya', name: 'Diya', text: 'A flame to light every day. It leans away from your hand.', live: true },
  { id: 'balls', name: 'Girti gendein', text: 'One ball for each day left. Pick them up and throw.', live: true },
  { id: 'doors', name: 'Gulabi darwaze', text: 'One door for each week, with D-Day behind the last.', live: true },
];
/** Home screens older than the 15 themes, drawn by the dashboard itself. */
export const CLASSIC = [
  { id: 'ivory', name: 'Pehla home', text: 'The first, plain cream home screen, now with the days left. Students see it until you pick another theme.' },
  { id: 'hill', name: 'Hill road', text: 'The road to Mussoorie at dawn.' },
];
export const classicById = (id) => CLASSIC.find((t) => t.id === id) || null;

export const themeById = (id) => THEMES.find((t) => t.id === id) || null;
export const themeNo = (id) => THEMES.findIndex((t) => t.id === id) + 1;
export const pickTheme = (id) => (classicById(id) || themeById(id) ? id : DEFAULT_THEME);

const dayUTC = (iso) => Date.parse(`${iso}T00:00:00Z`);
const longDate = (iso) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(dayUTC(iso)));

/**
 * Countdown for one moment. kind: 'count' (days left), 'dday' (exam is today)
 * or 'rest' (no date ahead). `span` is the time being counted: a year, or
 * since the previous exam if that is shorter; gone + days === span.
 */
export function countdown(ms, look) {
  const next = nextExam(ms, look.exams);
  const today = indiaDay(ms);
  if (!next) return { kind: 'rest', label: look.rest.label, short: look.rest.label, big: look.rest.big, small: look.rest.small, days: 0, span: 0, gone: 0, sundays: 0, weeks: 0, date: '', at: 0, today };
  const exam = dayUTC(next.date);
  const prev = look.exams.filter((e) => e.date < next.date).map((e) => dayUTC(e.date)).pop();
  const span = Math.max(1, Math.round((exam - Math.max(prev || 0, exam - 365 * DAY)) / DAY), next.days);
  let sundays = 0; // today counts if it is one, exam day does not
  for (let d = dayUTC(today); d < exam; d += DAY) if (new Date(d).getUTCDay() === 0) sundays += 1;
  const dday = next.days === 0;
  return {
    kind: dday ? 'dday' : 'count', id: next.id, label: next.label, short: next.label.split(' ')[0],
    big: dday ? 'D-Day' : next.days, small: dday ? 'आज' : 'दिन बाकी',
    days: next.days, span, gone: span - next.days, sundays, weeks: Math.ceil(next.days / 7),
    date: longDate(next.date), at: Date.parse(`${next.date}T09:30:00+05:30`), today,
  };
}

/** Time left as parts; all zero once the moment has passed. */
export function clockParts(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60 };
}
