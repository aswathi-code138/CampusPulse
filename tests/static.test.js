/* =========================================================================
   tests/static.test.js — checks the files actually wire up: every element
   the app looks for exists, every icon resolves, no external dependencies.
   ========================================================================= */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

function read(relative) {
  return fs.readFileSync(path.join(ROOT, relative), 'utf8');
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

  const html = read('index.html');
  const appJs = read('js/app.js');
  const css = read('css/styles.css');

  test('index.html only references files that exist', () => {
    const refs = [];
    const matches = html.matchAll(/(?:src|href)="([^"]+)"/g);
    for (const match of matches) {
      const value = match[1];
      if (value.startsWith('#') || /^https?:/i.test(value) || value.startsWith('data:')) continue;
      refs.push(value);
    }
    assert.ok(refs.length >= 6, 'expected css/js references, found ' + refs.length);
    refs.forEach(function (ref) {
      const full = path.join(ROOT, ref);
      assert.ok(fs.existsSync(full), 'missing file referenced by index.html: ' + ref);
    });
  });

  test('the app loads no third-party scripts or fonts', () => {
    const scriptSrcs = Array.from(html.matchAll(/<script[^>]+src="([^"]+)"/g), (m) => m[1]);
    scriptSrcs.forEach(function (src) {
      assert.ok(!/^https?:/i.test(src), 'external script dependency: ' + src);
    });
    assert.strictEqual((html.match(/<link[^>]+fonts\.googleapis/g) || []).length, 0, 'no external fonts allowed');
    assert.strictEqual((html.match(/@import/g) || []).length, 0, 'no CSS @import allowed');
  });

  test('every element id used by app.js exists in index.html', () => {
    const htmlIds = new Set(Array.from(html.matchAll(/\bid="([^"]+)"/g), (m) => m[1]));
    const used = Array.from(appJs.matchAll(/\$\('([^']+)'\)/g), (m) => m[1]);
    assert.ok(used.length > 20, 'expected many id lookups, found ' + used.length);
    used.forEach(function (id) {
      assert.ok(htmlIds.has(id), 'app.js looks up #' + id + ' but index.html has no such id');
    });
  });

  test('every icon referenced is defined in the sprite', () => {
    const defined = new Set(Array.from(html.matchAll(/<symbol id="i-([a-z-]+)"/g), (m) => m[1]));
    const referenced = new Set();
    for (const match of html.matchAll(/#i-([a-z-]+)/g)) referenced.add(match[1]);
    for (const match of appJs.matchAll(/icon\('([a-z-]+)'/g)) referenced.add(match[1]);
    assert.ok(defined.size > 15, 'sprite looks empty: ' + defined.size);
    referenced.forEach(function (name) {
      assert.ok(defined.has(name), 'icon "' + name + '" is used but not defined in the sprite');
    });
  });

  test('every data-goto target is a real view', () => {
    const views = new Set(Array.from(html.matchAll(/data-view="([^"]+)"/g), (m) => m[1]));
    const targets = new Set();
    for (const match of html.matchAll(/data-goto="([^"]+)"/g)) targets.add(match[1]);
    for (const match of appJs.matchAll(/data-goto="([^"]+)"/g)) targets.add(match[1]);
    targets.forEach(function (target) {
      assert.ok(views.has(target), 'data-goto="' + target + '" has no matching view section');
    });
  });

  test('every data-action rendered by app.js has a handler', () => {
    const handlers = new Set(Array.from(appJs.matchAll(/name === '([a-z-]+)'/g), (m) => m[1]));
    const actions = new Set(Array.from(appJs.matchAll(/data-action="([a-z-]+)"/g), (m) => m[1]));
    assert.ok(handlers.size > 5, 'expected handlers, found ' + handlers.size);
    actions.forEach(function (action) {
      assert.ok(handlers.has(action), 'button data-action="' + action + '" has no handler branch');
    });
  });

  test('the stylesheet has balanced braces', () => {
    const open = (css.match(/{/g) || []).length;
    const close = (css.match(/}/g) || []).length;
    assert.strictEqual(open, close, 'unbalanced CSS braces: ' + open + ' open / ' + close + ' close');
    assert.ok(css.length > 8000, 'stylesheet looks truncated');
  });

  test('the README documents setup and honest limitations', () => {
    const readme = read('README.md');
    assert.ok(/limitation/i.test(readme), 'README must have a limitations section');
    assert.ok(/rule-based/i.test(readme), 'README must state the extraction method honestly');
    assert.ok(/index\.html/i.test(readme), 'README must explain how to run it');
  });

  return { passed, failed };
}

module.exports = { run };
