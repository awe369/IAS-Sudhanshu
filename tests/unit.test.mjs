// Run: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseQuestions, parseAnswerKey, driveFileId } from '../js/parser.js';
import { scoreAttempt, rankRows, questionStatus } from '../js/scoring.js';

test('parses UPSC-style questions with numbered statements and inline options', () => {
  const src = `Q1. Consider the following statements:
1. The Governor is appointed by the President.
2. The Governor holds office during the pleasure of the President.
Which of the statements given above is/are correct?
(a) 1 only (b) 2 only (c) Both 1 and 2 (d) Neither 1 nor 2
Answer: c
Explanation: Article 155 and Article 156.

2. Which river is known as the Dakshin Ganga?
a) Krishna
b) Godavari
c) Kaveri
d) Narmada
Ans: (b)`;
  const { items, warnings } = parseQuestions(src);
  assert.equal(items.length, 2);
  assert.match(items[0].text, /1\. The Governor is appointed/);
  assert.match(items[0].text, /Which of the statements/);
  assert.deepEqual(items[0].options, ['1 only', '2 only', 'Both 1 and 2', 'Neither 1 nor 2']);
  assert.equal(items[0].answer, 'c');
  assert.equal(items[0].explanation, 'Article 155 and Article 156.');
  assert.equal(items[1].text, 'Which river is known as the Dakshin Ganga?');
  assert.deepEqual(items[1].options, ['Krishna', 'Godavari', 'Kaveri', 'Narmada']);
  assert.equal(items[1].answer, 'b');
  assert.deepEqual(warnings, []);
});

test('questions without answers produce warnings, multi-line options join', () => {
  const { items, warnings } = parseQuestions(`1. Capital of India?
(A) Delhi
(B) Mumbai
continued text
(C) Kolkata
3. Next question
(a) x
(b) y`);
  assert.equal(items.length, 2);
  assert.equal(items[0].options[1], 'Mumbai continued text');
  assert.equal(items[0].options[3], '');
  assert.ok(warnings.some((w) => w.includes('Q1: only 3')));
  assert.ok(warnings.some((w) => w.includes('Q2: no answer')));
});

test('Hindi text survives', () => {
  const { items } = parseQuestions(`प्रश्न
Q1. भारत की राजधानी क्या है?
(a) दिल्ली (b) मुंबई (c) कोलकाता (d) चेन्नई
उत्तर: a`);
  const q = items[items.length - 1];
  assert.equal(q.options[0], 'दिल्ली');
  assert.equal(q.answer, 'a');
});

test('answer key formats', () => {
  assert.deepEqual(parseAnswerKey('1-a 2-b 3-(c) 4.d', 4).key, ['a', 'b', 'c', 'd']);
  assert.deepEqual(parseAnswerKey('abcd', 4).key, ['a', 'b', 'c', 'd']);
  assert.deepEqual(parseAnswerKey('a b x d', 4).key, ['a', 'b', null, 'd']);
  assert.deepEqual(parseAnswerKey('Q1 A, Q2 C', 3).key, ['a', 'c', null]);
  assert.deepEqual(parseAnswerKey('10-b', 10).key[9], 'b');
  assert.ok(parseAnswerKey('abcde', 4).error);
  assert.ok(parseAnswerKey('1-a 7-b', 3).error);
  assert.equal(parseAnswerKey('', 3).filled, 0);
});

test('drive ids', () => {
  const id = '1AbCdEfGhIjKlMnOpQrStUvWxYz012345';
  assert.equal(driveFileId(`https://drive.google.com/file/d/${id}/view?usp=sharing`), id);
  assert.equal(driveFileId(`https://drive.google.com/open?id=${id}`), id);
  assert.equal(driveFileId('https://example.com/x.pdf'), null);
});

test('scoring with negative marks and dropped questions', () => {
  const r = scoreAttempt({ 0: 'a', 1: 'c', 3: 'd' }, ['a', 'b', 'c', null], 2, 0.66);
  assert.equal(r.correct, 1);
  assert.equal(r.wrong, 1);
  assert.equal(r.unattempted, 1);
  assert.equal(r.score, 1.34);
  assert.equal(r.maxScore, 6);
  assert.equal(r.accuracy, 50);
});

test('ranking ties', () => {
  const r = rankRows([
    { name: 'B', score: 10, correct: 5 },
    { name: 'A', score: 12, correct: 6 },
    { name: 'C', score: 10, correct: 5 },
    { name: 'D', score: 4, correct: 2 },
  ]);
  assert.deepEqual(r.map((x) => [x.name, x.rank]), [['A', 1], ['B', 2], ['C', 2], ['D', 4]]);
});

test('palette status', () => {
  const marked = new Set([1, 2]);
  const visited = new Set([0, 1, 2, 3]);
  const ans = { 0: 'a', 2: 'b' };
  assert.equal(questionStatus(0, ans, marked, visited), 'answered');
  assert.equal(questionStatus(1, ans, marked, visited), 'marked');
  assert.equal(questionStatus(2, ans, marked, visited), 'answered-marked');
  assert.equal(questionStatus(3, ans, marked, visited), 'skipped');
  assert.equal(questionStatus(4, ans, marked, visited), 'unseen');
});

test('serialize → parse round trip', async () => {
  const { serializeQuestions } = await import('../js/parser.js');
  const items = [
    { text: 'Consider:\n1. A\n2. B\nWhich is correct?', options: ['1 only', '2 only', 'Both', 'None'], answer: 'c', explanation: 'Because.\nSecond line.' },
    { text: 'Simple?', options: ['w', 'x', 'y', 'z'], answer: null, explanation: '' },
  ];
  const { items: back } = parseQuestions(serializeQuestions(items));
  assert.equal(back.length, 2);
  assert.equal(back[0].text, items[0].text);
  assert.deepEqual(back[0].options, items[0].options);
  assert.equal(back[0].answer, 'c');
  assert.equal(back[0].explanation, 'Because.\nSecond line.');
  assert.equal(back[1].answer, null);
});
