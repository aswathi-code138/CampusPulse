/* =========================================================================
   tests/app.test.js — integration tests that boot the real app.js against
   the real index.html markup using a small DOM shim (tests/harness.js).
   ========================================================================= */
'use strict';

const assert = require('assert');
const { boot } = require('./harness');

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

  test('boots and renders every empty state', () => {
    const app = boot();
    assert.strictEqual(app.element('statTotal').textContent, 0);
    assert.ok(app.element('taskList').innerHTML.indexOf('No tasks to show') > -1);
    assert.ok(app.element('oppGrid').innerHTML.indexOf('No opportunities tracked yet') > -1);
    assert.ok(app.element('libraryGrid').innerHTML.indexOf('No saved notices yet') > -1);
    assert.ok(app.element('dashDeadlines').innerHTML.indexOf('No deadlines tracked yet') > -1);
    assert.ok(app.element('dashRecent').innerHTML.indexOf('No announcements saved') > -1);
    assert.ok(app.element('sampleChips').innerHTML.indexOf('data-sample="exam-internship"') > -1);
    assert.ok(app.document.title.indexOf('Dashboard') > -1);
    app.restore();
  });

  test('sidebar navigation switches views', () => {
    const app = boot();
    app.click({ 'data-goto': 'tasks' });
    const tasksView = app.views.filter(function (view) {
      return view.getAttribute('data-view') === 'tasks';
    })[0];
    assert.ok(tasksView.classList.contains('is-active'));
    assert.ok(app.document.title.indexOf('Task Manager') > -1);
    assert.strictEqual(app.element('crumbCurrent').textContent, 'Task Manager');
    app.restore();
  });

  test('Try Demo fills tasks, a saved notice and an opportunity', () => {
    const app = boot();
    app.click({ 'data-demo': '' });

    const tasks = app.readStore('campuspulse.tasks.v1');
    const notices = app.readStore('campuspulse.notices.v1');
    const opps = app.readStore('campuspulse.opportunities.v1');

    assert.ok(tasks.length >= 2, 'expected demo tasks, got ' + tasks.length);
    assert.strictEqual(notices.length, 1);
    assert.strictEqual(opps.length, 1);
    assert.ok(app.element('taskList').innerHTML.indexOf('Hall tickets') > -1);
    assert.ok(app.element('resultsMount').innerHTML.indexOf('Deadlines') > -1);
    app.restore();
  });

  test('running the demo twice does not duplicate records', () => {
    const app = boot();
    app.click({ 'data-demo': '' });
    const taskCount = app.readStore('campuspulse.tasks.v1').length;
    app.click({ 'data-demo': '' });
    assert.strictEqual(app.readStore('campuspulse.tasks.v1').length, taskCount);
    assert.strictEqual(app.readStore('campuspulse.notices.v1').length, 1);
    assert.strictEqual(app.readStore('campuspulse.opportunities.v1').length, 1);
    app.restore();
  });

  test('a task can be added, completed and deleted', () => {
    const app = boot();

    app.element('taskTitle').value = 'Collect hall ticket';
    app.element('taskDue').value = '2026-12-20';
    app.element('taskCategory').value = 'Exam';
    app.element('taskPriority').value = 'High';
    app.element('taskForm').dispatch('submit', { preventDefault() {} });

    let tasks = app.readStore('campuspulse.tasks.v1');
    assert.strictEqual(tasks.length, 1);
    assert.strictEqual(tasks[0].title, 'Collect hall ticket');
    assert.strictEqual(tasks[0].dueDate, '2026-12-20');
    assert.strictEqual(tasks[0].category, 'Exam');
    assert.strictEqual(tasks[0].completed, false);
    assert.strictEqual(app.element('statPending').textContent, 1);

    const id = tasks[0].id;
    app.click({ 'data-action': 'toggle-task', 'data-id': id });
    tasks = app.readStore('campuspulse.tasks.v1');
    assert.strictEqual(tasks[0].completed, true);
    assert.strictEqual(app.element('statDone').textContent, 1);

    app.click({ 'data-action': 'delete-task', 'data-id': id });
    assert.strictEqual(app.readStore('campuspulse.tasks.v1').length, 0);
    app.restore();
  });

  test('an empty task title is refused with a message', () => {
    const app = boot();
    app.element('taskTitle').value = '   ';
    app.element('taskForm').dispatch('submit', { preventDefault() {} });
    assert.strictEqual(app.element('taskError').hidden, false);
    assert.ok(app.element('taskError').textContent.length > 0);
    assert.strictEqual(app.readStore('campuspulse.tasks.v1').length, 0);
    app.restore();
  });

  test('an impossible due date is refused with a message', () => {
    const app = boot();
    app.element('taskTitle').value = 'Submit form';
    app.element('taskDue').value = '2026-02-31';
    app.element('taskForm').dispatch('submit', { preventDefault() {} });
    assert.strictEqual(app.element('taskError').hidden, false);
    assert.strictEqual(app.readStore('campuspulse.tasks.v1').length, 0);
    app.restore();
  });

  test('analyzing an empty textarea changes nothing and does not throw', () => {
    const app = boot();
    app.element('noticeInput').value = '';
    app.click({ 'data-action': 'analyze' });
    assert.strictEqual(app.element('resultsMount').innerHTML, '');
    assert.strictEqual(app.readStore('campuspulse.notices.v1').length, 0);
    app.restore();
  });

  test('analysis renders deadlines, actions and opportunities', () => {
    const app = boot();
    app.element('noticeInput').value = [
      'The winter internship at Infosys is open for pre-final year students with a CGPA of 7.0 or above.',
      'Applications close on 20 December 2026.',
      'Students must submit the consent form to the department office by 18 December 2026.'
    ].join(' ');

    app.click({ 'data-action': 'analyze' });

    const html = app.element('resultsMount').innerHTML;
    assert.ok(html.indexOf('What this notice says') > -1);
    assert.ok(html.indexOf('Sentences that matter') > -1);
    assert.ok(html.indexOf('Deadlines') > -1);
    assert.ok(html.indexOf('Action items') > -1);
    assert.ok(html.indexOf('Opportunities') > -1);
    assert.ok(html.indexOf('Infosys') > -1);
    assert.ok(html.indexOf('20 Dec 2026') > -1);
    assert.strictEqual(app.element('resultsEmpty').hidden, true);
    app.restore();
  });

  test('user-supplied HTML is escaped everywhere it is rendered', () => {
    const app = boot();
    app.element('noticeInput').value = 'Submit the form by 15 December 2026 <img src=x onerror="alert(1)">.';
    app.click({ 'data-action': 'analyze' });

    const html = app.element('resultsMount').innerHTML;
    assert.strictEqual(html.indexOf('<img src=x'), -1, 'raw markup leaked into the page');
    assert.ok(html.indexOf('&lt;img') > -1);
    app.restore();
  });

  test('a deadline row can be turned into a task with the extracted date', () => {
    const app = boot();
    app.element('noticeInput').value = 'The mid-semester examination will be held on 18 December 2026.';
    app.click({ 'data-action': 'analyze' });
    app.click({ 'data-action': 'deadline-task', 'data-iso': '2026-12-18', 'data-kind': 'Exam' });

    const tasks = app.readStore('campuspulse.tasks.v1');
    assert.strictEqual(tasks.length, 1);
    assert.strictEqual(tasks[0].dueDate, '2026-12-18');
    assert.strictEqual(tasks[0].category, 'Exam');
    app.restore();
  });

  test('add all creates one task per action item', () => {
    const app = boot();
    app.element('noticeInput').value = 'Students must submit the form by 15 December 2026. Collect the hall ticket from the office on or before 12 December 2026.';
    app.click({ 'data-action': 'analyze' });
    app.click({ 'data-action': 'add-all-actions' });

    const tasks = app.readStore('campuspulse.tasks.v1');
    assert.strictEqual(tasks.length, 2);
    app.restore();
  });

  test('tracking an opportunity marks the fields the notice never gave', () => {
    const app = boot();
    app.element('noticeInput').value = 'The winter internship at Infosys is open for pre-final year students with a CGPA of 7.0. Applications close on 20 December 2026.';
    app.click({ 'data-action': 'analyze' });
    app.click({ 'data-action': 'track-opp', 'data-index': '0' });

    const opps = app.readStore('campuspulse.opportunities.v1');
    assert.strictEqual(opps.length, 1);
    assert.strictEqual(opps[0].organization, 'Infosys');

    const html = app.element('oppGrid').innerHTML;
    assert.ok(html.indexOf('Infosys') > -1);
    assert.ok(html.indexOf('Not specified in the notice') > -1, 'missing role must be stated');
    assert.ok(html.indexOf('No application link in the notice') > -1);
    app.restore();
  });

  test('saving a notice persists it across a reload', () => {
    const app = boot();
    app.element('noticeInput').value = 'Registration closes on 20 December 2026.';
    app.click({ 'data-action': 'analyze' });
    app.click({ 'data-action': 'save-notice' });

    assert.strictEqual(app.readStore('campuspulse.notices.v1').length, 1);
    const snapshot = Array.from(app.localStorage._store.entries());
    app.restore();

    const reloaded = boot({ seed: snapshot });
    assert.ok(reloaded.element('libraryGrid').innerHTML.indexOf('Registration closes') > -1);
    assert.ok(reloaded.element('dashDeadlines').innerHTML.indexOf('20 Dec') > -1);
    assert.ok(reloaded.element('dashRecent').innerHTML.indexOf('Registration closes') > -1);
    reloaded.restore();
  });

  test('tasks survive a reload too', () => {
    const app = boot();
    app.element('taskTitle').value = 'Pay the exam fee';
    app.element('taskDue').value = '2026-12-19';
    app.element('taskForm').dispatch('submit', { preventDefault() {} });
    const snapshot = Array.from(app.localStorage._store.entries());
    app.restore();

    const reloaded = boot({ seed: snapshot });
    assert.strictEqual(reloaded.element('statTotal').textContent, 1);
    assert.ok(reloaded.element('taskList').innerHTML.indexOf('Pay the exam fee') > -1);
    reloaded.restore();
  });

  test('corrupted localStorage is ignored instead of breaking the page', () => {
    const app = boot({
      seed: [
        ['campuspulse.tasks.v1', 'this is not json'],
        ['campuspulse.notices.v1', '{"unexpected":true}'],
        ['campuspulse.opportunities.v1', '[{"nope":true}]']
      ]
    });
    assert.ok(app.element('taskList').innerHTML.indexOf('No tasks to show') > -1);
    assert.ok(app.element('libraryGrid').innerHTML.indexOf('No saved notices yet') > -1);
    app.restore();
  });

  test('task and opportunity filters do not throw', () => {
    const app = boot();
    app.click({ 'data-task-filter': 'completed' });
    app.click({ 'data-task-filter': 'pending' });
    app.click({ 'data-opp-filter': 'scholarship' });
    app.click({ 'data-opp-filter': 'all' });
    assert.ok(app.element('taskList').innerHTML.length > 0);
    app.restore();
  });

  test('opening a saved notice re-analyzes it', () => {
    const app = boot();
    app.click({ 'data-demo': '' });
    const notice = app.readStore('campuspulse.notices.v1')[0];

    app.element('resultsMount').innerHTML = '';
    app.element('noticeInput').value = '';
    app.click({ 'data-action': 'open-notice', 'data-id': notice.id });

    assert.ok(app.element('noticeInput').value.length > 0);
    assert.ok(app.element('resultsMount').innerHTML.indexOf('Deadlines') > -1);
    app.restore();
  });

  return { passed, failed };
}

module.exports = { run };
