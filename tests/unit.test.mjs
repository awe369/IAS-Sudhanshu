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

// ── bilingual / import ───────────────────────────────────────────────────────
import { serializeQuestions } from '../js/parser.js';
import { parseCsv, parseCsvQuestions, parseJsonQuestions, csvTemplate, normalizeAnswer, makeItem, isHindi, rowsToItems } from '../js/parser.js';

test('pasted text with a Hindi block, sections and Hindi explanation', () => {
  const { items, warnings } = parseQuestions(`Section: Polity
Q1. Who is the Chairman of the Rajya Sabha?
(a) President (b) Vice-President (c) Speaker (d) PM
Hindi: राज्य सभा का सभापति कौन है?
(a) राष्ट्रपति (b) उपराष्ट्रपति (c) अध्यक्ष (d) प्रधानमंत्री
Answer: b
Explanation: Article 89.
Explanation-Hindi: अनुच्छेद 89।

Section: Geography
Q2. Longest river of India?
a) Ganga
b) Godavari
c) Indus
d) Yamuna
हिंदी: भारत की सबसे लंबी नदी?
a) गंगा
b) गोदावरी
c) सिंधु
d) यमुना
Ans: a`);
  assert.equal(items.length, 2);
  assert.equal(items[0].section, 'Polity');
  assert.equal(items[0].text, 'Who is the Chairman of the Rajya Sabha?');
  assert.equal(items[0].textHi, 'राज्य सभा का सभापति कौन है?');
  assert.deepEqual(items[0].optionsHi, ['राष्ट्रपति', 'उपराष्ट्रपति', 'अध्यक्ष', 'प्रधानमंत्री']);
  assert.equal(items[0].answer, 'b');
  assert.equal(items[0].explanation, 'Article 89.');
  assert.equal(items[0].explanationHi, 'अनुच्छेद 89।');
  assert.equal(items[1].section, 'Geography');
  assert.equal(items[1].optionsHi[1], 'गोदावरी');
  assert.equal(items[1].answer, 'a');
  assert.deepEqual(warnings, []);
});

test('Hindi-only question is detected and stored in both slots', () => {
  const { items } = parseQuestions(`Q1. भारत की राजधानी क्या है?
(a) दिल्ली (b) मुंबई (c) कोलकाता (d) चेन्नई
Answer: a`);
  assert.equal(items[0].text, 'भारत की राजधानी क्या है?');
  assert.equal(items[0].textHi, items[0].text);
  assert.equal(items[0].optionsHi[0], 'दिल्ली');
});

test('English statements starting with "Hindi" do not trigger a language switch', () => {
  const { items } = parseQuestions(`Q1. Statement:
Hindi - is an official language.
Which is true?
(a) 1 (b) 2 (c) 3 (d) 4
Answer: a`);
  assert.equal(items.length, 1);
  assert.match(items[0].text, /Hindi - is an official language/);
  assert.equal(items[0].textHi, '');
});

test('bilingual serialize → parse round trip keeps everything', () => {
  const src = [{ text: 'Q?', options: ['1', '2', '3', '4'], textHi: 'प्रश्न?', optionsHi: ['क', 'ख', 'ग', 'घ'], answer: 'd', explanation: 'e', explanationHi: 'व्', section: 'S1' },
    { text: 'Only English', options: ['a', 'b', 'c', 'd'], textHi: '', optionsHi: ['', '', '', ''], answer: 'a', explanation: '', explanationHi: '', section: 'S1' }];
  const back = parseQuestions(serializeQuestions(src)).items;
  assert.equal(back.length, 2);
  assert.deepEqual(back[0], src[0]);
  assert.deepEqual(back[1], src[1]);
});

test('CSV: quotes, newlines inside cells, BOM, semicolons, Hindi', () => {
  const csv = '﻿question_en,a_en,b_en,c_en,d_en,question_hi,a_hi,b_hi,c_hi,d_hi,answer\r\n"Line1\nLine2, with comma","say ""hi""",b,c,d,प्रश्न,क,ख,ग,घ,A\r\n';
  const r = parseCsvQuestions(csv);
  assert.equal(r.error, null);
  assert.equal(r.items[0].text, 'Line1\nLine2, with comma');
  assert.equal(r.items[0].options[0], 'say "hi"');
  assert.equal(r.items[0].optionsHi[3], 'घ');
  assert.equal(r.items[0].answer, 'a');
  const semi = parseCsvQuestions('question;a;b;c;d;answer\nQ one;1;2;3;4;2');
  assert.equal(semi.items[0].answer, 'b');
  assert.equal(semi.items[0].options[2], '3');
});

test('CSV template round-trips and flags missing pieces', () => {
  const r = parseCsvQuestions(csvTemplate());
  assert.equal(r.error, null);
  assert.equal(r.items.length, 3);
  assert.equal(r.items[0].textHi, 'राज्य सभा का पदेन सभापति कौन होता है?');
  assert.equal(r.items[2].textHi, '');
  assert.equal(r.items[2].text.split('\n').length, 4);
  assert.deepEqual(r.warnings, []);
  assert.ok(parseCsvQuestions('foo,bar\n1,2').error);
  assert.ok(parseCsvQuestions('question,a,b,c,d,answer\nQ,1,2,3,4,z').warnings.some((w) => /could not read the answer/.test(w)));
});

test('answers in many shapes', () => {
  assert.deepEqual(['A', '(b)', '3', 'घ', 'c.', '', 'x'].map(normalizeAnswer), ['a', 'b', 'c', 'd', 'c', null, null]);
});

test('JSON nested (AI output) incl. code fences, flat, and errors', () => {
  const nested = '```json\n[{"section":"Polity","question":{"en":"Q?","hi":"प्र?"},"options":{"en":["1","2","3","4"],"hi":["क","ख","ग","घ"]},"answer":"b","explanation":{"en":"E","hi":"व्"}},' +
    '{"question":"Plain","options":["w","x","y","z"],"answer":"c"}]\n```';
  const r = parseJsonQuestions(nested);
  assert.equal(r.error, null);
  assert.equal(r.items.length, 2);
  assert.equal(r.items[0].textHi, 'प्र?');
  assert.equal(r.items[0].optionsHi[2], 'ग');
  assert.equal(r.items[0].explanationHi, 'व्');
  assert.equal(r.items[1].answer, 'c');
  assert.equal(r.items[1].textHi, '');
  const flat = parseJsonQuestions('{"questions":[{"question_en":"Q","a_en":"1","b_en":"2","c_en":"3","d_en":"4","answer":"d"}]}');
  assert.equal(flat.items[0].answer, 'd');
  assert.ok(parseJsonQuestions('[{oops').error);
  assert.ok(parseJsonQuestions('{"a":1}').error);
});

test('makeItem helpers', () => {
  assert.ok(isHindi('भारत'));
  assert.ok(!isHindi('India 1947'));
  const it = makeItem({ qHi: 'हिंदी', oHi: ['क', 'ख'] });
  assert.equal(it.text, 'हिंदी');
  assert.deepEqual(it.options, ['क', 'ख', '', '']);
  assert.equal(rowsToItems([]).error, 'The file is empty.');
});

// ── UPSC-style question types through the JSON importer ──────────────────────
import { richText } from '../js/lang.js';
test('19 JSON: statement, assertion-reason, matching table; labels stripped', () => {
  const json = JSON.stringify([
    { section: 'Polity', question: { en: 'Consider the following statements:\n1. A.\n2. B.\nWhich is/are correct?', hi: '' },
      options: { en: ['(a) 1 only', 'B. 2 only', '1 and 2', 'Neither'], hi: ['', '', '', ''] }, answer: 'c' },
    { question: { en: 'Statement I: X.\nStatement II: Y.\nWhich one is correct?' },
      options: ['Both are correct and II explains I', 'Both correct, II does not explain I', 'I correct, II incorrect', 'I incorrect, II correct'], answer: '(b)' },
    { question: { en: 'Match:\n| List-I | List-II |\n| A. Ganga | 1. Bay |\n| B. Krishna | 2. Delta |\nCode:' },
      options: ['A-1, B-2', 'A-2, B-1', 'A-1, B-1', 'A-2, B-2'], answer: 'a' },
  ]);
  const r = parseJsonQuestions('```json\n' + json + '\n```');
  assert.equal(r.error, null);
  assert.equal(r.items.length, 3);
  assert.deepEqual(r.items[0].options, ['1 only', '2 only', '1 and 2', 'Neither']);
  assert.equal(r.items[0].answer, 'c');
  assert.equal(r.items[1].answer, 'b');
  assert.ok(r.items[2].text.includes('| A. Ganga | 1. Bay |'));
});

test('20 richText renders pipe lines as a table and escapes HTML', () => {
  const out = richText('Match:\n| L1 | L2 |\n|---|---|\n| A <b> | 1 |\nCode:').s;
  assert.ok(out.includes('<table class="q-table">'));
  assert.ok(out.includes('<th>L1</th>'));
  assert.ok(out.includes('A &lt;b&gt;'));
  assert.ok(!out.includes('---'));
  assert.ok(out.includes('Match:'));
  assert.ok(out.includes('Code:'));
});

test('21 makeItem drops a stringified [object Object] stem', () => {
  const it = makeItem({ qEn: '[object Object]', oEn: ['a', 'b', 'c', 'd'], qHi: 'प्रश्न?', oHi: ['क', 'ख', 'ग', 'घ'] });
  assert.ok(!it.text.includes('object'));
  assert.equal(it.textHi, 'प्रश्न?');
});

test('22 richText: List-I/List-II side by side, bold labels and NOT', () => {
  const t = 'Match List-I (A) with List-II (B):\nList-I\nA. ATP\nB. Lactic\nList-II\n1. Marathon\n2. Sprint\nSelect the correct answer.';
  const out = richText(t).s;
  assert.ok(out.includes('q-match'));
  assert.ok(out.includes('<td>A. ATP</td><td>1. Marathon</td>'));
  assert.ok(out.includes('<td>B. Lactic</td><td>2. Sprint</td>'));
  const ar = richText('Assertion (A): Muscles grow.\nReason (R): Stress.\nWhich one is NOT correct?').s;
  assert.ok(ar.includes('<strong>Assertion (A):</strong>'));
  assert.ok(ar.includes('<strong>Reason (R):</strong>'));
  assert.ok(ar.includes('<strong class="neg">NOT</strong>'));
  const low = richText('Which of the following is not a vitamin?\nIt does not matter.').s;
  assert.ok(low.includes('<strong class="neg">not</strong> a vitamin'));
  assert.ok(!low.includes('does <strong'));
  const hi = richText('निम्नलिखित में से कौन सा कथन गलत है?').s;
  assert.ok(hi.includes('<strong class="neg">गलत</strong>'));
  const hm = richText('सूची-I\nA. क\nB. ख\nसूची-II\n1. ग\n2. घ').s;
  assert.ok(hm.includes('q-match'));
});

import { sectionBreakdown, mergeSections } from '../js/scoring.js';
test('23 sectionBreakdown + mergeSections: weakest first, dropped ignored', () => {
  const items = [{ section: 'Polity' }, { section: 'Polity' }, { section: 'History' }, { section: 'History' }, { section: '' }];
  const key = ['a', 'b', 'c', 'd', null];
  const t1 = sectionBreakdown(items, key, { 0: 'a', 1: 'x', 2: 'c' });
  assert.deepEqual(t1.find((s) => s.name === 'Polity'), { name: 'Polity', total: 2, correct: 1, wrong: 1, skipped: 0 });
  assert.deepEqual(t1.find((s) => s.name === 'History'), { name: 'History', total: 2, correct: 1, wrong: 0, skipped: 1 });
  assert.ok(!t1.some((s) => s.name === 'General')); // dropped question
  const m = mergeSections([t1, sectionBreakdown(items, key, { 0: 'x', 1: 'x', 2: 'c', 3: 'd' })]);
  assert.equal(m[0].name, 'Polity');
  assert.equal(m[0].accuracy, 25);
  assert.equal(m[1].accuracy, 100);
});

import { parseAnswerKeyAny, AI_KEY_PROMPT } from '../js/parser.js';
test('24 parseAnswerKeyAny: JSON map, array, objects, fences, bonus, plain text fallback', () => {
  let r = parseAnswerKeyAny('```json\n{"1":"b","2":"D","3":"ग","5":null,"6":"bonus"}\n```', 4);
  assert.equal(r.error, null);
  assert.deepEqual(r.key.slice(0, 3), ['b', 'd', 'c']);
  assert.equal(r.key.length, 6);            // grows to the highest question number
  assert.equal(r.key[4], null);
  assert.ok(r.warnings[0].includes('6'));    // bonus flagged
  r = parseAnswerKeyAny('["a","b",null,"d"]', 4);
  assert.deepEqual(r.key, ['a', 'b', null, 'd']);
  r = parseAnswerKeyAny('{"answers":[{"q":2,"answer":"c"},{"no":1,"ans":"1"}]}', 2);
  assert.deepEqual(r.key, ['a', 'c']);
  r = parseAnswerKeyAny('1-b 2-c 3-a', 3);       // old text format still works
  assert.deepEqual(r.key, ['b', 'c', 'a']);
  r = parseAnswerKeyAny('{"1": "b",', 3);
  assert.ok(r.error && r.filled === 0);
  assert.ok(AI_KEY_PROMPT.includes('null'));
});

test('itemsToJson round-trips through parseJsonQuestions', async () => {
  const { itemsToJson, parseJsonQuestions, makeItem } = await import('../js/parser.js');
  const items = [
    makeItem({ qEn: 'Who?', oEn: ['a1', 'b1', 'c1', 'd1'], qHi: 'कौन?', oHi: ['अ', 'ब', 'स', 'द'], answer: 'b', expEn: 'Because', section: 'Polity' }),
    makeItem({ qEn: 'Which river?', oEn: ['x', 'y', 'z', 'w'], answer: 'c' }),
  ];
  const back = parseJsonQuestions(itemsToJson(items)).items;
  assert.equal(back.length, 2);
  assert.deepEqual(back.map((q) => [q.text, q.textHi, q.answer, q.section, q.explanation]), items.map((q) => [q.text, q.textHi, q.answer, q.section, q.explanation]));
  assert.deepEqual(back[0].optionsHi, items[0].optionsHi);
});

test('two devices never wipe each other (the phone/laptop bug)', async () => {
  const { diffAnswers, adoptRemote } = await import('../js/scoring.js');
  // server holds the phone's 4 answers
  const server = { 0: 'a', 1: 'b', 2: 'c', 3: 'd' };
  // laptop opens, adopts them, then answers 35 more
  const laptop = { ...server }; const laptopBase = { ...server };
  for (let i = 4; i < 39; i++) laptop[i] = 'a';
  const patch = diffAnswers(laptopBase, laptop);
  assert.equal(Object.keys(patch).length, 35);               // only the new ones are written
  Object.assign(server, patch);
  // the old phone tab (still showing 4 answers, nothing changed since) wants to sync/submit
  const phone = { 0: 'a', 1: 'b', 2: 'c', 3: 'd' }; const phoneBase = { ...phone };
  assert.deepEqual(diffAnswers(phoneBase, phone), {});        // writes nothing → cannot clobber
  const changed = adoptRemote(phone, phoneBase, server);      // and it picks up the laptop's answers
  assert.equal(changed.length, 35);
  assert.equal(Object.keys(phone).length, 39);
});

test('adoptRemote keeps answers edited on this device and handles clears', async () => {
  const { adoptRemote, diffAnswers } = await import('../js/scoring.js');
  const base = { 0: 'a', 1: 'b' }; const mine = { 0: 'c', 1: 'b' }; // I changed Q0 here
  adoptRemote(mine, base, { 0: 'd', 1: null, 2: 'a' });          // other device: Q0=d, cleared Q1, answered Q2
  assert.equal(mine[0], 'c');            // my edit wins
  assert.equal(mine[1], undefined);      // their clear is adopted
  assert.equal(mine[2], 'a');
  assert.deepEqual(diffAnswers(base, mine), { 0: 'c' });
});

// ── tags ─────────────────────────────────────────────────────────────────────
const tags = await import('../js/tags.js');
const upsc = await import('../js/looks.js');
const { EXAM_DATES } = await import('../js/config.js');
const auto = await import('../js/autoassign.js');
const mk = await import('../js/mistakes.js');

test('tags: cleaned, de-duplicated without case, first one mirrored to group', () => {
  assert.deepEqual(tags.tagPatch(['  UPSC  ', 'upsc', '', 'Bhaiya,  batch']), { tags: ['UPSC', 'Bhaiya batch'], group: 'UPSC' });
  assert.deepEqual(tags.tagPatch([]), { tags: [], group: '' });
  assert.deepEqual(tags.renameTag(['UPSC', 'PGT'], 'pgt', 'upsc'), ['UPSC']);
  assert.deepEqual(tags.withoutTag(['UPSC', 'PGT'], 'upsc'), ['PGT']);
});

test('looks: each exam tag opens its own home; several tags keep tag order', () => {
  for (const t of ['UPSC', 'upsc', 'UPSC 2027', 'UPSC-Prelims']) assert.deepEqual(upsc.looksFor([t]), ['upsc'], t);
  for (const t of ['UPPSC', 'UPPCS 2027', 'UP PCS']) assert.deepEqual(upsc.looksFor([t]), ['uppsc'], t);
  for (const t of ['PGT', 'pgt Hindi']) assert.deepEqual(upsc.looksFor([t]), ['pgt'], t);
  for (const t of ['UPSCA', 'non UPSC', 'TGT']) assert.deepEqual(upsc.looksFor([t]), [], t);
  assert.deepEqual(upsc.looksFor(['Morning', 'UPPSC', 'UPSC', 'UPSC 2027']), ['uppsc', 'upsc']);
  assert.deepEqual(upsc.looksFor(undefined), []);
  assert.equal(upsc.pickLook(['uppsc', 'upsc'], 'upsc'), 'upsc');
  assert.equal(upsc.pickLook(['uppsc'], 'upsc'), 'uppsc'); // the chosen tag was taken away
  assert.equal(upsc.pickLook([], 'upsc'), '');
});

test('tags: counts per tag', () => {
  assert.deepEqual(tags.tagStats([{ tags: ['UPSC', 'PGT'] }, { tags: ['upsc'] }, { tags: [] }]),
    [{ name: 'PGT', count: 1 }, { name: 'UPSC', count: 2 }]);
});

test('upsc: countdown uses the Indian calendar day and moves to the next exam', () => {
  const at = (s) => Date.parse(s);
  assert.deepEqual([upsc.nextExam(at('2026-12-23T10:00:00Z'), EXAM_DATES.upsc).id, upsc.nextExam(at('2026-12-23T10:00:00Z'), EXAM_DATES.upsc).days], ['prelims', 151]);
  assert.equal(upsc.nextExam(at('2026-12-23T19:00:00Z'), EXAM_DATES.upsc).days, 150); // already the 24th in India
  assert.equal(upsc.nextExam(at('2027-05-23T05:00:00Z'), EXAM_DATES.upsc).days, 0);
  assert.equal(upsc.nextExam(at('2027-05-24T05:00:00Z'), EXAM_DATES.upsc).id, 'mains');
  assert.equal(upsc.nextExam(at('2027-09-01T05:00:00Z'), EXAM_DATES.upsc), null);
});

const themes = await import('../js/themes.js');
test('themes: 15 of them, unknown ids fall back to the default', () => {
  assert.equal(themes.THEMES.length, 15);
  assert.equal(new Set(themes.THEMES.map((t) => t.id)).size, 15);
  assert.equal(themes.themeNo('dots'), 8);
  assert.equal(themes.pickTheme(undefined), 'ivory');
  assert.equal(themes.pickTheme('nope'), 'ivory');
  assert.equal(themes.pickTheme('sand'), 'sand');
  assert.equal(themes.pickTheme('hill'), 'hill');
});

test('themes: countdown for count, D-Day and no date', () => {
  const at = (s) => themes.countdown(Date.parse(s), upsc.LOOKS.upsc);
  const c = at('2026-12-24T12:00:00+05:30');
  assert.deepEqual([c.kind, c.big, c.gone, c.span, c.sundays, c.weeks], ['count', 150, 215, 365, 21, 22]);
  assert.equal(at('2027-05-16T12:00:00+05:30').sundays, 1); // today is a Sunday, exam day is not counted
  const d = at('2027-05-23T07:00:00+05:30');
  assert.deepEqual([d.kind, d.big, d.days, d.gone, d.span], ['dday', 'D-Day', 0, 365, 365]);
  const m = at('2027-05-24T00:10:00+05:30');
  assert.deepEqual([m.short, m.gone, m.days, m.span], ['Mains', 1, 88, 89]); // counted from Prelims
  assert.equal(at('2027-09-01T12:00:00+05:30').kind, 'rest');
  assert.deepEqual(themes.clockParts(-5), { d: 0, h: 0, m: 0, s: 0 });
  assert.deepEqual(themes.clockParts((86400 + 3600 + 61) * 1000), { d: 1, h: 1, m: 1, s: 1 });
});

test('upsc: duty streak needs 3 ticks a day; an unfinished today does not break it', () => {
  const d = { '2026-12-30': ['a', 'b', 'c'], '2026-12-31': ['a', 'b', 'c'], '2027-01-01': ['a'] };
  assert.equal(upsc.dutyStreak(d, '2027-01-01'), 2);
  assert.equal(upsc.dutyStreak(d, '2027-01-02'), 0);
  assert.equal(upsc.dutyStreak({ ...d, '2027-01-01': ['a', 'b', 'c'] }, '2027-01-01'), 3);
  assert.equal(upsc.dutyHistory(d, '2027-01-01').length, 14);
});

test('names: first letter of every word is capital, the rest is untouched', async () => {
  const { capName } = await import('../js/util.js');
  assert.equal(capName('ravi kumar'), 'Ravi Kumar');
  assert.equal(capName('s.k. McDonald'), 'S.K. McDonald');
  assert.equal(capName('रवि कुमार'), 'रवि कुमार');
  assert.equal(capName(undefined), '');
});

test('auto-assign: only adds approved, tagged, not-unticked students to tests that have not ended', () => {
  const ex = (o) => ({ id: 'e', status: 'published', endAt: 100, autoTags: ['UPSC'], autoExclude: [], allowedUids: ['a'], visibleTo: ['a'], ...o });
  const users = [
    { uid: 'a', status: 'approved', tags: ['UPSC'] }, { uid: 'b', status: 'approved', tags: ['upsc', 'PGT'] },
    { uid: 'c', status: 'pending', tags: ['UPSC'] }, { uid: 'd', status: 'approved', tags: ['PGT'] },
  ];
  const plan = (e, t = 50) => auto.autoAssignPlan([e], users, t).map((x) => x.uids);
  assert.deepEqual(plan(ex()), [['b']]);
  assert.deepEqual(plan(ex({ autoExclude: ['b'] })), []);
  assert.deepEqual(plan(ex(), 100), []);
  assert.deepEqual(plan(ex({ autoTags: [] })), []);
  assert.deepEqual(plan(ex({ allowedUids: ['a', 'b'] })), [['b']]); // published but not visible yet
  assert.deepEqual(plan(ex({ status: 'draft', allowedUids: ['a', 'b'], visibleTo: [] })), []);
});

test('mistakes: only wrong answers with a visible key are collected', () => {
  const a = {
    exam: { id: 'x', title: 'T' }, questions: [{ section: 'Polity' }, {}, {}, {}],
    solutions: { answers: ['a', 'b', null, 'd'] }, attempt: { answers: { 0: 'b', 1: 'b', 2: 'c' }, submittedAt: Date.parse('2027-01-01T10:00:00Z') },
  };
  const out = mk.collectMistakes(a);
  assert.deepEqual(out.map((e) => [e.id, e.section, e.mine, e.answer, e.firstDue]), [['x_0', 'Polity', 'b', 'a', '2027-01-02']]);
  assert.deepEqual(mk.collectMistakes({ ...a, solutions: { answers: ['a'], hidden: true } }), []);
});

test('mistakes: 1, 7, 21 days; third right answer clears; a wrong one restarts', () => {
  let s = mk.stateOf({ firstDue: '2027-01-02' });
  assert.equal(mk.isDue(s, '2027-01-01'), false);
  assert.equal(mk.isDue(s, '2027-01-02'), true);
  s = mk.afterAnswer(s, true, '2027-01-02'); assert.deepEqual(s, { s: 1, d: '2027-01-09' });
  assert.deepEqual(mk.afterAnswer(s, false, '2027-01-09'), { s: 0, d: '2027-01-10' });
  s = mk.afterAnswer(s, true, '2027-01-09'); assert.deepEqual(s, { s: 2, d: '2027-01-30' });
  s = mk.afterAnswer(s, true, '2027-01-30'); assert.equal(s.s, mk.CLEARED);
  assert.equal(mk.isDue(s, '2030-01-01'), false);
  assert.deepEqual(mk.mergeProgress({ q: { s: 1, t: 5 } }, { q: { s: 2, t: 9 }, r: { s: 1, t: 1 } }), { q: { s: 2, t: 9 }, r: { s: 1, t: 1 } });
});

test('negative marking: cost per subject, dearest first', async () => {
  const { negativeReport } = await import('../js/scoring.js');
  const r = negativeReport([{ name: 'P', correct: 5, wrong: 1 }, { name: 'H', correct: 1, wrong: 4 }, { name: 'G', correct: 2, wrong: 0 }], 5, 2, 0.66);
  assert.equal(r.lost, 3.3);
  assert.equal(r.breakEven, 25);
  assert.deepEqual(r.sections.map((s) => [s.name, s.lost, s.net]), [['H', 2.64, -0.64], ['P', 0.66, 9.34]]);
});

test('question analysis: counts, wrong share, and doubtful keys', async () => {
  const { questionStats } = await import('../js/scoring.js');
  const list = [{ 0: 'b', 1: 'a' }, { 0: 'b', 1: 'a' }, { 0: 'b', 1: 'c' }, { 0: 'a' }];
  const [q1, q2, q3] = questionStats(list, ['a', 'a', null], 3);
  assert.deepEqual([q1.right, q1.wrong, q1.skipped, q1.wrongPct, q1.rival, q1.doubt], [1, 3, 0, 75, 'b', true]);
  assert.deepEqual([q2.right, q2.wrong, q2.skipped, q2.doubt], [2, 1, 1, false]);
  assert.deepEqual([q3.key, q3.tried, q3.doubt], [null, 0, false]);
  assert.equal(questionStats([{ 0: 'b' }, { 0: 'b' }], ['a'], 1)[0].doubt, false); // two students are too few
});
