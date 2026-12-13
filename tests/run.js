/* =========================================================================
   tests/run.js — the whole suite.  Usage:  node tests/run.js
   Exits non-zero when anything fails.
   ========================================================================= */
'use strict';

const suites = [
  { name: 'Extraction engine', module: require('./extract.test') },
  { name: 'App integration', module: require('./app.test') },
  { name: 'Project wiring', module: require('./static.test') }
];

let totalPassed = 0;
const failures = [];

suites.forEach(function (suite) {
  const result = suite.module.run();
  totalPassed += result.passed.length;
  result.passed.forEach(function (name) {
    console.log('  \u2713 ' + name);
  });
  result.failed.forEach(function (entry) {
    console.log('  \u2717 ' + entry.name);
    console.log('      ' + (entry.error && entry.error.message ? entry.error.message : entry.error));
    if (entry.error && entry.error.stack) {
      console.log(String(entry.error.stack).split('\n').slice(1, 4).map(function (line) {
        return '      ' + line.trim();
      }).join('\n'));
    }
  });
  console.log('');
  console.log(suite.name + ': ' + result.passed.length + ' passed, ' + result.failed.length + ' failed');
  console.log('');
  result.failed.forEach(function (entry) { failures.push(suite.name + ' / ' + entry.name); });
});

console.log('---------------------------------------------');
if (failures.length) {
  console.log('FAILED  ' + failures.length + ' test(s), ' + totalPassed + ' passed');
  process.exitCode = 1;
} else {
  console.log('PASSED  all ' + totalPassed + ' tests');
}
