// Pure scoring helpers — unit-tested in tests/.

const round2 = (n) => Math.round(n * 100) / 100;

/**
 * answers: { "0": "a", "5": "c", … } (question index → chosen option)
 * key:     ['a', 'b', null, …]     (null = question dropped / not evaluated)
 */
export function scoreAttempt(answers, key, marksCorrect, marksWrong) {
  const res = { correct: 0, wrong: 0, unattempted: 0, attempted: 0, score: 0, maxScore: 0, accuracy: null, evaluated: 0 };
  const a = answers || {};
  (key || []).forEach((k, i) => {
    const mine = a[i] ?? a[String(i)] ?? null;
    if (!k) return; // dropped question: ignored completely
    res.evaluated += 1;
    if (!mine) res.unattempted += 1;
    else if (mine === k) res.correct += 1;
    else res.wrong += 1;
  });
  res.attempted = res.correct + res.wrong;
  res.score = round2(res.correct * marksCorrect - res.wrong * marksWrong);
  res.maxScore = round2(res.evaluated * marksCorrect);
  res.accuracy = res.attempted ? Math.round((res.correct / res.attempted) * 1000) / 10 : null;
  return res;
}

/** Standard competition ranking (1, 2, 2, 4). Sorts a copy by score desc, then name. */
export function rankRows(rows) {
  const sorted = [...rows].sort((x, y) => y.score - x.score || y.correct - x.correct || String(x.name).localeCompare(String(y.name)));
  let lastScore = null;
  let lastRank = 0;
  return sorted.map((r, i) => {
    const rank = r.score === lastScore ? lastRank : i + 1;
    lastScore = r.score;
    lastRank = rank;
    return { ...r, rank };
  });
}

/**
 * How a group answered each question. list: answers of every student, key: ['a', null…].
 * doubt = at least three tried it and half or more of them agree on one other option:
 * the key may be wrong (or the question is a real trap).
 */
export function questionStats(list, key, n) {
  return Array.from({ length: n }, (_, i) => {
    const k = key?.[i] || null;
    const picks = { a: 0, b: 0, c: 0, d: 0 };
    list.forEach((ans) => { const v = ans?.[i]; if (v in picks) picks[v] += 1; });
    const tried = picks.a + picks.b + picks.c + picks.d;
    const right = k ? picks[k] : 0;
    const wrong = k ? tried - right : 0;
    const rival = Object.keys(picks).filter((o) => o !== k).sort((x, y) => picks[y] - picks[x])[0];
    return {
      i, key: k, picks, tried, right, wrong, skipped: list.length - tried,
      wrongPct: k && tried ? Math.round((wrong / tried) * 100) : 0,
      rival: picks[rival] ? rival : null,
      doubt: !!k && tried >= 3 && picks[rival] > right && picks[rival] * 2 >= tried,
    };
  });
}

/** Statuses for the question palette. */
export function questionStatus(i, answers, marked, visited) {
  const ans = !!(answers && answers[i]);
  const mk = marked && marked.has(i);
  if (ans && mk) return 'answered-marked';
  if (mk) return 'marked';
  if (ans) return 'answered';
  if (visited && visited.has(i)) return 'skipped';
  return 'unseen';
}

/** Per-section tally for one attempt. items: [{section}], key: ['a',null…], answers: {0:'a'} */
export function sectionBreakdown(items, key, answers) {
  const out = new Map();
  const a = answers || {};
  (items || []).forEach((q, i) => {
    const k = key?.[i];
    if (!k) return; // dropped / unknown answer
    const name = (q && q.section) || 'General';
    const s = out.get(name) || { name, total: 0, correct: 0, wrong: 0, skipped: 0 };
    const mine = a[i] ?? a[String(i)] ?? null;
    s.total += 1;
    if (!mine) s.skipped += 1; else if (mine === k) s.correct += 1; else s.wrong += 1;
    out.set(name, s);
  });
  return [...out.values()];
}

/**
 * What wrong answers cost. sections: from sectionBreakdown (may be empty for PDF tests).
 * net = marks earned minus marks lost; below 0 the attempts there cost more than they gave.
 */
export function negativeReport(sections, wrong, marksCorrect, marksWrong) {
  return {
    lost: round2(wrong * marksWrong),
    breakEven: Math.ceil((marksWrong / (marksCorrect + marksWrong)) * 100),
    sections: sections.map((s) => ({
      name: s.name, correct: s.correct, wrong: s.wrong,
      lost: round2(s.wrong * marksWrong), net: round2(s.correct * marksCorrect - s.wrong * marksWrong),
    })).filter((s) => s.wrong).sort((a, b) => b.lost - a.lost || a.net - b.net),
  };
}

/** Merge many per-test section lists into one, weakest accuracy first. */
export function mergeSections(lists) {
  const m = new Map();
  for (const list of lists) {
    for (const s of list) {
      const t = m.get(s.name) || { name: s.name, total: 0, correct: 0, wrong: 0, skipped: 0 };
      t.total += s.total; t.correct += s.correct; t.wrong += s.wrong; t.skipped += s.skipped;
      m.set(s.name, t);
    }
  }
  return [...m.values()]
    .map((s) => ({ ...s, accuracy: s.correct + s.wrong ? Math.round((s.correct / (s.correct + s.wrong)) * 1000) / 10 : null }))
    .sort((x, y) => (x.accuracy ?? 101) - (y.accuracy ?? 101) || y.total - x.total);
}


// ── multi-device merge helpers ───────────────────────────────────────────────
/** Keys whose value differs between what the server had (base) and what this device now has. value null = cleared. */
export function diffAnswers(base, cur) {
  const out = {};
  const keys = new Set([...Object.keys(base || {}), ...Object.keys(cur || {})]);
  keys.forEach((k) => {
    const a = (base || {})[k] ?? null;
    const b = (cur || {})[k] ?? null;
    if (a !== b) out[k] = b;
  });
  return out;
}

/**
 * Fold answers saved from another device into this one. A question this device has
 * changed itself since the last sync is never overwritten (this device wins); every other
 * question takes the server's value. Mutates `answers` and `base`; returns the changed keys.
 */
export function adoptRemote(answers, base, remote) {
  const changedKeys = [];
  const keys = new Set([...Object.keys(remote || {}), ...Object.keys(base || {})]);
  keys.forEach((k) => {
    const r = (remote || {})[k] ?? null;
    const mine = answers[k] ?? null;
    const was = base[k] ?? null;
    if (mine !== was) return; // edited here since last sync → keep mine, it will be sent next
    if (r !== mine) {
      if (r == null) delete answers[k]; else answers[k] = r;
      changedKeys.push(k);
    }
    if (r == null) delete base[k]; else base[k] = r;
  });
  return changedKeys;
}
