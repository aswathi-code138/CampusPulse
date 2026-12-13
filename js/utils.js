/* =========================================================================
   CampusPulse — utils.js
   Small, dependency-free helpers shared by the UI and the extraction engine.
   Attached to `window` in the browser and to `globalThis` in Node so the
   extraction logic can be unit-tested without a DOM.
   ========================================================================= */
(function (root) {
  'use strict';

  var MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'];
  var MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  var HTML_ESCAPES = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
    '`': '&#96;',
    '=': '&#61;'
  };

  /** Escape a value for safe interpolation into innerHTML. */
  function escapeHtml(value) {
    if (value === null || value === undefined) return '';
    return String(value).replace(/[&<>"'`=]/g, function (ch) {
      return HTML_ESCAPES[ch];
    });
  }

  /** Collision-resistant enough id for local-only records. */
  function uid(prefix) {
    var rand = Math.random().toString(36).slice(2, 8);
    return (prefix || 'id') + '_' + Date.now().toString(36) + rand;
  }

  function pad2(n) {
    return (n < 10 ? '0' : '') + n;
  }

  /** Local-date ISO (YYYY-MM-DD) — never use toISOString(), it shifts by TZ. */
  function toISODate(date) {
    if (!date || isNaN(date.getTime())) return null;
    return date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate());
  }

  /** Parse YYYY-MM-DD into a local-midnight Date, or null when invalid. */
  function fromISODate(iso) {
    if (!iso || typeof iso !== 'string') return null;
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    if (!m) return null;
    var y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    var date = new Date(y, mo - 1, d, 0, 0, 0, 0);
    if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return null;
    return date;
  }

  function todayISO() {
    return toISODate(new Date());
  }

  /** Whole-day difference (a - b) using UTC day numbers, immune to DST. */
  function dayDiff(aISO, bISO) {
    var a = fromISODate(aISO);
    var b = fromISODate(bISO);
    if (!a || !b) return null;
    var au = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
    var bu = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
    return Math.round((au - bu) / 86400000);
  }

  function formatDate(iso, style) {
    var d = fromISODate(iso);
    if (!d) return '';
    var day = d.getDate();
    var month = MONTH_SHORT[d.getMonth()];
    if (style === 'long') return day + ' ' + MONTH_NAMES[d.getMonth()] + ' ' + d.getFullYear();
    if (style === 'with-weekday') {
      return DAY_SHORT[d.getDay()] + ', ' + day + ' ' + month + ' ' + d.getFullYear();
    }
    return day + ' ' + month + ' ' + d.getFullYear();
  }

  function formatLongDate(date) {
    if (!date) return '';
    return DAY_NAMES[date.getDay()] + ', ' + date.getDate() + ' ' + MONTH_NAMES[date.getMonth()] + ' ' + date.getFullYear();
  }

  /** Human countdown used in badges. Never claims a date that is missing. */
  function dueLabel(iso) {
    if (!iso) return { text: 'No due date', tone: 'muted', days: null };
    var diff = dayDiff(iso, todayISO());
    if (diff === null) return { text: 'Invalid date', tone: 'muted', days: null };
    if (diff < 0) {
      var over = Math.abs(diff);
      return { text: over === 1 ? 'Overdue by 1 day' : 'Overdue by ' + over + ' days', tone: 'rose', days: diff };
    }
    if (diff === 0) return { text: 'Due today', tone: 'amber', days: 0 };
    if (diff === 1) return { text: 'Due tomorrow', tone: 'amber', days: 1 };
    if (diff <= 7) return { text: 'In ' + diff + ' days', tone: 'amber', days: diff };
    return { text: 'In ' + diff + ' days', tone: 'indigo', days: diff };
  }

  function relativeTime(timestamp) {
    var then = new Date(timestamp).getTime();
    if (isNaN(then)) return '';
    var diff = Date.now() - then;
    var mins = Math.round(diff / 60000);
    if (mins < 1) return 'just now';
    if (mins < 60) return mins + ' min ago';
    var hours = Math.round(mins / 60);
    if (hours < 24) return hours === 1 ? '1 hour ago' : hours + ' hours ago';
    var days = Math.round(hours / 24);
    if (days === 1) return 'yesterday';
    if (days < 30) return days + ' days ago';
    var months = Math.round(days / 30);
    return months <= 1 ? '1 month ago' : months + ' months ago';
  }

  function truncate(text, max) {
    var s = String(text == null ? '' : text).trim();
    var limit = max || 120;
    if (s.length <= limit) return s;
    return s.slice(0, limit - 1).replace(/\s+\S*$/, '') + '…';
  }

  function titleCase(text) {
    return String(text || '').toLowerCase().replace(/\b[a-z]/g, function (c) { return c.toUpperCase(); });
  }

  function escapeRegExp(text) {
    return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function debounce(fn, wait) {
    var timer = null;
    return function () {
      var args = arguments, self = this;
      clearTimeout(timer);
      timer = setTimeout(function () { fn.apply(self, args); }, wait);
    };
  }

  function wordCount(text) {
    var m = String(text || '').trim().match(/\S+/g);
    return m ? m.length : 0;
  }

  function pluralize(count, singular, plural) {
    return count + ' ' + (count === 1 ? singular : (plural || singular + 's'));
  }

  root.CPUtils = {
    MONTH_NAMES: MONTH_NAMES,
    MONTH_SHORT: MONTH_SHORT,
    DAY_NAMES: DAY_NAMES,
    DAY_SHORT: DAY_SHORT,
    escapeHtml: escapeHtml,
    uid: uid,
    pad2: pad2,
    toISODate: toISODate,
    fromISODate: fromISODate,
    todayISO: todayISO,
    dayDiff: dayDiff,
    formatDate: formatDate,
    formatLongDate: formatLongDate,
    dueLabel: dueLabel,
    relativeTime: relativeTime,
    truncate: truncate,
    titleCase: titleCase,
    escapeRegExp: escapeRegExp,
    debounce: debounce,
    wordCount: wordCount,
    pluralize: pluralize
  };
})(typeof window !== 'undefined' ? window : globalThis);
