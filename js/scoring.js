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
