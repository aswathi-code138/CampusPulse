/* =========================================================================
   tests/extract.test.js — unit tests for the rule-based engine.
   Run with:  node tests/run.js
   ========================================================================= */
'use strict';

const assert = require('assert');
const path = require('path');

require(path.join(__dirname, '..', 'js', 'utils.js'));
require(path.join(__dirname, '..', 'js', 'extract.js'));

const U = globalThis.CPUtils;
const X = globalThis.CampusPulseExtract;

const REF = new Date(2026, 11, 13); // 13 Dec 2026 — fixed so tests never rot

function dates(text, ref) {
  return X.extractDates(text, { referenceDate: ref || REF });
}

function analyze(text, ref) {
  return X.analyzeNotice(text, { referenceDate: ref || REF });
}

function run() {
  const passed = [];
  const failed = [];

  function test(name, fn) {
    try {
      fn();
      passed.push(name);
    } catch (err) {
      failed.push({ name, error: err });
    }
  }

  /* ---------------- sentence splitting ---------------- */
  test('splits sentences without breaking abbreviations or decimals', () => {
    const sentences = X.splitSentences('TCS is conducting a drive for B.Tech students. The fee is Rs. 2,500 per head.');
    assert.strictEqual(sentences.length, 2);
    assert.ok(sentences[0].indexOf('B.Tech') > -1);
  });

  test('keeps numbered list markers out of sentence text', () => {
    const sentences = X.splitSentences('1. Submit the form by 15 December 2026.\n2. Pay the fee at the office.');
    assert.strictEqual(sentences.length, 2);
    assert.ok(sentences[0].startsWith('Submit'));
  });

  /* ---------------- date formats ---------------- */
  test('reads the common written date formats', () => {
    const cases = [
      ['15 December 2026', '2026-12-15'],
      ['December 15, 2026', '2026-12-15'],
      ['15 Dec 2026', '2026-12-15'],
      ['21st March 2027', '2027-03-21'],
      ['15/12/2026', '2026-12-15'],
      ['15-12-2026', '2026-12-15'],
      ['15.12.2026', '2026-12-15'],
      ['2026-12-15', '2026-12-15'],
      ['12/15/2026', '2026-12-15']
    ];
    cases.forEach(function (pair) {
      const found = dates('The deadline is ' + pair[0] + '.');
      assert.strictEqual(found.length, 1, 'no date for ' + pair[0]);
      assert.strictEqual(found[0].iso, pair[1], pair[0] + ' parsed as ' + found[0].iso);
    });
  });

  test('prefers month-first order only when day-first is impossible', () => {
    const a = dates('The deadline is 15/12/2026.');
    assert.strictEqual(a[0].iso, '2026-12-15');
    const b = dates('The deadline is 12/15/2026.');
    assert.strictEqual(b[0].iso, '2026-12-15');
  });

  test('rejects impossible calendar dates instead of inventing one', () => {
    const result = analyze('The exam is on 31/02/2026 and the viva is on 15/13/2026.');
    assert.strictEqual(result.dates.length, 0);
    assert.strictEqual(result.invalidDates.length, 2);
    assert.ok(result.invalidDates[0].raw.length > 0);
  });

  test('invents no date when the text has none', () => {
    const result = analyze('All students are requested to attend the orientation programme in the main auditorium.');
    assert.strictEqual(result.dates.length, 0);
    assert.strictEqual(result.invalidDates.length, 0);
  });

  test('ignores bare DD/MM unless a deadline word is nearby', () => {
    assert.strictEqual(dates('The ratio is 3/4 of the class.').length, 0);
    const withCue = dates('Submit the form by 20/12.');
    assert.strictEqual(withCue.length, 1);
    assert.strictEqual(withCue[0].iso, '2026-12-20');
    assert.strictEqual(withCue[0].inferredYear, true);
  });

  test('infers a missing year and flags it', () => {
    const same = dates('The exam is on 18 December.');
    assert.strictEqual(same[0].iso, '2026-12-18');
    assert.strictEqual(same[0].inferredYear, true);

    const nextYear = dates('Submit the report by 5 January.');
    assert.strictEqual(nextYear[0].iso, '2027-01-05');
    assert.strictEqual(nextYear[0].inferredYear, true);
  });

  test('resolves relative dates from a reference day', () => {
    assert.strictEqual(dates('The meeting is tomorrow.')[0].iso, '2026-12-14');
    assert.strictEqual(dates('The meeting is today.')[0].iso, '2026-12-13');
    assert.strictEqual(dates('The fee is due in 3 days.')[0].iso, '2026-12-16');
  });

  test('captures a time only when the notice states one', () => {
    const withTime = dates('The exam starts at 10:00 AM on 18 December 2026.');
    assert.strictEqual(withTime[0].time, '10:00 AM');
    const with24 = dates('The viva is at 17:30 on 18 December 2026.');
    assert.strictEqual(with24[0].time, '5:30 PM');
    const noTime = dates('The exam is on 18 December 2026.');
    assert.strictEqual(noTime[0].time, null);
  });

  /* ---------------- classification ---------------- */
  test('classifies deadline kinds from context', () => {
    assert.strictEqual(X.classifyKind('The mid-semester examination will be held on 18 December.'), 'Exam');
    assert.strictEqual(X.classifyKind('Registration closes on 20 December.'), 'Registration');
    assert.strictEqual(X.classifyKind('Submit the assignment on 18 December.'), 'Assignment');
    assert.strictEqual(X.classifyKind('Apply for the internship before 20 December.'), 'Application');
    assert.strictEqual(X.classifyKind('The workshop begins on 20 December.'), 'Event');
  });

  test('attaches the date to the sentence that actually contains it', () => {
    const result = analyze('TCS is conducting a placement drive for B.Tech students on 20 December 2026. Registration closes on 16 December 2026.');
    const drive = result.dates.filter(function (d) { return d.iso === '2026-12-20'; })[0];
    assert.ok(drive.sentence.indexOf('TCS') === 0, 'got: ' + drive.sentence);
  });

  /* ---------------- action items ---------------- */
  test('turns an obligation sentence into a task with its due date', () => {
    const result = analyze('Students must submit the hard copy of the report to the department office by 15 December 2026.');
    assert.strictEqual(result.actionItems.length, 1);
    assert.strictEqual(result.actionItems[0].dueDate, '2026-12-15');
    assert.strictEqual(result.actionItems[0].category, 'Assignment');
    assert.ok(result.actionItems[0].title.length > 10);
  });

  test('reads passive obligations as actions', () => {
    const result = analyze('Hall tickets must be collected from the department office on or before 18 December 2026.');
    assert.strictEqual(result.actionItems.length, 1);
    assert.strictEqual(result.actionItems[0].dueDate, '2026-12-18');
  });

  test('does not invent tasks from purely informational text', () => {
    const result = analyze('The examination will be held in Block C on 18 December 2026 at 10:00 AM.');
    assert.strictEqual(result.actionItems.length, 0);
  });

  test('gives an action no due date rather than borrowing an unrelated one', () => {
    const result = analyze('Please carry your college ID card to every exam. The exam is on 18 December 2026.');
    assert.strictEqual(result.actionItems.length, 1);
    assert.strictEqual(result.actionItems[0].dueDate, null);
  });

  /* ---------------- opportunities ---------------- */
  test('extracts an internship with every field the notice provides', () => {
    const result = analyze([
      'The winter internship at Infosys is open for pre-final year students with a CGPA of 7.0 or above.',
      'Stipend is Rs. 25,000 per month and the internship is fully remote.',
      'Applications close on 20 December 2026.',
      'Apply at https://careers.example.com/winter'
    ].join(' '));
    const opp = result.opportunities[0];
    assert.ok(opp, 'expected an internship');
    assert.strictEqual(opp.type, 'internship');
    assert.strictEqual(opp.organization, 'Infosys');
    assert.strictEqual(opp.link, 'https://careers.example.com/winter');
    assert.strictEqual(opp.deadline.iso, '2026-12-20');
    assert.strictEqual(opp.mode, 'Remote');
    assert.ok(opp.eligibility.indexOf('CGPA') > -1);
    assert.strictEqual(opp.role, null, 'role was never stated, so it must stay null');
  });

  test('leaves missing opportunity fields null instead of guessing', () => {
    const result = analyze('A scholarship is available for second year students. The last date to apply is 12 January 2027.');
    const opp = result.opportunities[0];
    assert.strictEqual(opp.type, 'scholarship');
    assert.strictEqual(opp.organization, null);
    assert.strictEqual(opp.link, null);
    assert.strictEqual(opp.amount, null);
    assert.strictEqual(opp.deadline.iso, '2027-01-12');
  });

  test('detects a placement with role and organisation', () => {
    const result = analyze('TCS is hiring for the position of Assistant System Engineer with a package of 7 LPA. Registration closes on 16 December 2026.');
    const opp = result.opportunities[0];
    assert.strictEqual(opp.type, 'placement');
    assert.strictEqual(opp.organization, 'TCS');
    assert.strictEqual(opp.role, 'Assistant System Engineer');
    assert.strictEqual(opp.amount, '7 LPA');
  });

  test('does not mistake a room or office for an organisation', () => {
    const result = analyze('For queries, contact the scholarship cell at Room 12, Administrative Block.');
    assert.strictEqual(result.opportunities.length, 0);
  });

  /* ---------------- input handling ---------------- */
  test('rejects empty and too-short input with a reason', () => {
    assert.strictEqual(X.analyzeNotice('').ok, false);
    assert.strictEqual(X.analyzeNotice('').reason, 'empty');
    assert.strictEqual(X.analyzeNotice('    ').reason, 'empty');
    assert.strictEqual(X.analyzeNotice('hi').reason, 'short');
  });

  test('never throws on hostile or malformed input', () => {
    const inputs = [
      '!!!!', '....', '15/15/15', '0/0/0000', '//2026', '32nd December 2026',
      '<script>alert(1)</script>', 'a'.repeat(6000), 'The deadline is ,,,, 2026.',
      'Apply at javascript:alert(1) before 5 January 2027.'
    ];
    inputs.forEach(function (input) {
      assert.doesNotThrow(function () { X.analyzeNotice(input); }, 'threw on: ' + input.slice(0, 40));
    });
  });

  test('returns a summary that states what it did and did not find', () => {
    const withDate = analyze('Submit the assignment by 15 December 2026.');
    assert.ok(withDate.summary.text.indexOf('15 December 2026') > -1);

    const noDate = analyze('All students are requested to attend the orientation programme in the main auditorium.');
    assert.ok(/No date could be read/.test(noDate.summary.text));
  });

  /* ---------------- utilities ---------------- */
  test('escapes user text for safe HTML output', () => {
    const escaped = U.escapeHtml('<img src=x onerror="alert(1)">');
    assert.strictEqual(escaped.indexOf('<'), -1);
    assert.ok(escaped.startsWith('&lt;img'));
    assert.ok(escaped.indexOf('&quot;') > -1);
  });

  test('validates and formats dates safely', () => {
    assert.strictEqual(U.fromISODate('2026-02-30'), null);
    assert.strictEqual(U.fromISODate('2026-13-01'), null);
    assert.strictEqual(U.fromISODate('2026-12-15').getDate(), 15);
    assert.strictEqual(U.formatDate('2026-12-15'), '15 Dec 2026');
    assert.strictEqual(U.dayDiff('2026-12-20', '2026-12-15'), 5);
    assert.strictEqual(U.dueLabel(null).text, 'No due date');
    assert.strictEqual(U.dueLabel('nope').text, 'Invalid date');
  });

  return { passed, failed };
}

module.exports = { run };
