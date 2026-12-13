/* =========================================================================
   CampusPulse — extract.js
   Rule-based notice analysis. No network calls, no model, no guessing.

   Design rules that matter:
   - A date is only reported when a date pattern literally appears in the text.
   - A missing year is inferred (and flagged), never silently invented.
   - Impossible dates (31/02/2026) are rejected, not "fixed".
   - A missing field on an opportunity stays null so the UI can say so.
   ========================================================================= */
(function (root) {
  'use strict';

  var U = root.CPUtils;

  /* ---------------------------------------------------------------------
     Sentence splitting (manual, so we don't depend on regex lookbehind)
     --------------------------------------------------------------------- */
  var ABBREVIATIONS = /(?:^|\s)(?:mr|mrs|ms|dr|prof|sr|jr|rs|no|nos|vs|etc|approx|fig|dept|univ|i\.e|e\.g)\.$/i;

  /**
   * Split into sentences while remembering where each one lives in the source.
   * Offsets matter: a date's sentence decides how the deadline is classified.
   */
  function buildSentenceIndex(text) {
    var source = String(text == null ? '' : text).replace(/\r\n?/g, '\n');
    var out = [];
    var lineStart = 0;

    while (lineStart <= source.length) {
      var nl = source.indexOf('\n', lineStart);
      var lineEnd = nl === -1 ? source.length : nl;
      scanLine(source.slice(lineStart, lineEnd), lineStart);
      if (nl === -1) break;
      lineStart = nl + 1;
    }
    return out;

    function scanLine(line, baseOffset) {
      var cursor = 0;
      var lead = /^[\s>*•·\-–—]+/.exec(line);
      if (lead) cursor = lead[0].length;
      var numbered = /^\d+[.)]\s+/.exec(line.slice(cursor));
      if (numbered) cursor += numbered[0].length;

      var bufferStart = cursor;
      for (var i = cursor; i < line.length; i++) {
        var ch = line.charAt(i);
        if (ch !== '.' && ch !== '!' && ch !== '?') continue;

        var nextCh = line.charAt(i + 1);
        if (nextCh && !/\s/.test(nextCh)) continue;                 // 10.00, example.com, 3.5
        var segment = line.slice(bufferStart, i + 1);
        if (ch === '.' && /^\s*\d+\.$/.test(segment)) continue;      // "1." list marker
        if (ch === '.' && ABBREVIATIONS.test(segment)) continue;     // "Rs." / "Dept."
        if (ch === '.' && /(?:^|\s)[A-Z]\.$/.test(segment)) continue; // "B.Tech" / "M.Sc"

        push(bufferStart, i + 1);
        bufferStart = i + 1;
        while (bufferStart < line.length && /\s/.test(line.charAt(bufferStart))) bufferStart++;
        i = bufferStart - 1;
      }
      if (bufferStart < line.length) push(bufferStart, line.length);

      function push(from, to) {
        var raw = line.slice(from, to);
        var leading = /^\s*/.exec(raw)[0].length;
        var value = raw.trim();
        if (!value) return;
        out.push({
          text: value,
          start: baseOffset + from + leading,
          end: baseOffset + from + leading + value.length
        });
      }
    }
  }

  function splitSentences(text) {
    return buildSentenceIndex(text).map(function (s) { return s.text; });
  }

  /* ---------------------------------------------------------------------
     Date vocabulary
     --------------------------------------------------------------------- */
  var MONTH_LOOKUP = (function () {
    var map = {};
    U.MONTH_NAMES.forEach(function (name, index) {
      map[name.toLowerCase()] = index;
      map[name.slice(0, 3).toLowerCase()] = index;
    });
    map.sept = 8;
    return map;
  })();

  var MONTH_RE_SRC = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
  var WEEKDAY_RE_SRC = '(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)';
  var NUMBER_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, a: 1, an: 1 };

  var WEEKDAY_INDEX = {
    sunday: 0, sun: 0, monday: 1, mon: 1, tuesday: 2, tue: 2, tues: 2,
    wednesday: 3, wed: 3, thursday: 4, thu: 4, thur: 4, thurs: 4,
    friday: 5, fri: 5, saturday: 6, sat: 6
  };

  function monthIndex(name) {
    return MONTH_LOOKUP[String(name || '').toLowerCase().replace(/\.$/, '')];
  }

  /** Build a validated ISO date string, or null when the calendar disagrees. */
  function makeISO(year, month, day) {
    if (!(year >= 1900 && year <= 2200)) return null;
    if (!(month >= 0 && month <= 11)) return null;
    if (!(day >= 1 && day <= 31)) return null;
    var d = new Date(year, month, day, 0, 0, 0, 0);
    if (d.getFullYear() !== year || d.getMonth() !== month || d.getDate() !== day) return null;
    return U.toISODate(d);
  }

  function addDays(base, days) {
    var d = new Date(base.getFullYear(), base.getMonth(), base.getDate());
    d.setDate(d.getDate() + days);
    return d;
  }

  /** Choose a year when the notice omitted it. Flagged in the result. */
  function inferYear(month, day, refDate) {
    var year = refDate.getFullYear();
    var candidate = makeISO(year, month, day);
    if (!candidate) return { iso: null, year: year };
    var diff = U.dayDiff(candidate, U.toISODate(refDate));
    if (diff !== null && diff < -45) {
      var rolled = makeISO(year + 1, month, day);
      if (rolled) return { iso: rolled, year: year + 1 };
    }
    return { iso: candidate, year: year };
  }

  function normalizeYear(raw) {
    var n = Number(raw);
    if (raw.length === 2) return 2000 + n;
    return n;
  }

  /**
   * Two numbers with a separator. Day-first is the default because campus
   * notices in this context are DD/MM; a number above 12 forces the order.
   */
  function resolveNumericPair(first, second, year) {
    var attempts = [];
    if (first > 12 && second <= 12) attempts = ['dm'];
    else if (second > 12 && first <= 12) attempts = ['md'];
    else attempts = ['dm', 'md'];

    for (var i = 0; i < attempts.length; i++) {
      var iso = attempts[i] === 'dm'
        ? makeISO(year, second - 1, first)
        : makeISO(year, first - 1, second);
      if (iso) return { iso: iso, order: attempts[i] === 'dm' ? 'day-first' : 'month-first' };
    }
    return { iso: null, order: null };
  }

  /* ---------------------------------------------------------------------
     Time of day (only when written)
     --------------------------------------------------------------------- */
  function findTime(text) {
    var m = /(?:^|[^\d])(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)(?![a-z])/i.exec(text);
    if (m) {
      var hour = Number(m[1]);
      if (hour >= 1 && hour <= 12) {
        return (m[2] ? m[1] + ':' + m[2] : hour + ':00') + ' ' + (m[3].toLowerCase().charAt(0) === 'a' ? 'AM' : 'PM');
      }
    }
    var m24 = /(?:^|[^\d:])([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?(?!\d)/.exec(text);
    if (m24) {
      var h = Number(m24[1]);
      var suffix = h >= 12 ? 'PM' : 'AM';
      var h12 = h % 12 === 0 ? 12 : h % 12;
      return h12 + ':' + m24[2] + ' ' + suffix;
    }
    return null;
  }

  /* ---------------------------------------------------------------------
     Pattern collection
     --------------------------------------------------------------------- */
  function buildPatterns() {
    return [
      {
        name: 'iso',
        re: /\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/g,
        parse: function (m) {
          var iso = makeISO(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
          return iso
            ? { iso: iso, hasYear: true }
            : { iso: null, invalid: true, reason: 'Not a real calendar date' };
        }
      },
      {
        name: 'numeric',
        re: /\b(\d{1,2})[\/.\-](\d{1,2})(?:[\/.\-](\d{2,4}))?\b/g,
        parse: function (m, refDate) {
          var first = Number(m[1]);
          var second = Number(m[2]);
          var hasYear = Boolean(m[3]);
          if (hasYear) {
            var res = resolveNumericPair(first, second, normalizeYear(m[3]));
            return res.iso
              ? { iso: res.iso, hasYear: true, order: res.order }
              : { iso: null, invalid: true, reason: 'Not a real calendar date' };
          }
          // No year: only trust it when a deadline cue sits next to it.
          return { pending: true, first: first, second: second };
        }
      },
      {
        name: 'day-month',
        re: new RegExp('\\b(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:of\\s+)?(' + MONTH_RE_SRC + ')\\.?(?:\\s*,?\\s*(\\d{4}))?\\b', 'gi'),
        parse: function (m, refDate) {
          var day = Number(m[1]);
          var month = monthIndex(m[2]);
          if (month === undefined || month === null) return { iso: null, invalid: true, reason: 'Unknown month' };
          if (m[3]) {
            var iso = makeISO(Number(m[3]), month, day);
            return iso ? { iso: iso, hasYear: true } : { iso: null, invalid: true, reason: 'Not a real calendar date' };
          }
          var inferred = inferYear(month, day, refDate);
          return inferred.iso
            ? { iso: inferred.iso, hasYear: false, inferredYear: true }
            : { iso: null, invalid: true, reason: 'Not a real calendar date' };
        }
      },
      {
        name: 'month-day',
        re: new RegExp('\\b(' + MONTH_RE_SRC + ')\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:\\s*,?\\s*(\\d{4}))?\\b', 'gi'),
        parse: function (m, refDate) {
          var month = monthIndex(m[1]);
          var day = Number(m[2]);
          if (month === undefined || month === null) return { iso: null, invalid: true, reason: 'Unknown month' };
          if (m[3]) {
            var iso = makeISO(Number(m[3]), month, day);
            return iso ? { iso: iso, hasYear: true } : { iso: null, invalid: true, reason: 'Not a real calendar date' };
          }
          var inferred = inferYear(month, day, refDate);
          return inferred.iso
            ? { iso: inferred.iso, hasYear: false, inferredYear: true }
            : { iso: null, invalid: true, reason: 'Not a real calendar date' };
        }
      },
      {
        name: 'relative',
        re: /\b(today|tonight|tomorrow|day after tomorrow|yesterday)\b/gi,
        parse: function (m, refDate) {
          var word = m[1].toLowerCase();
          var offset = word === 'tomorrow' ? 1 : word === 'day after tomorrow' ? 2 : word === 'yesterday' ? -1 : 0;
          return { iso: U.toISODate(addDays(refDate, offset)), hasYear: true, relative: true };
        }
      },
      {
        name: 'in-duration',
        re: /\b(?:in|within|after)\s+(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|a|an)\s+(days?|weeks?|months?)\b/gi,
        parse: function (m, refDate) {
          var amount = /^\d+$/.test(m[1]) ? Number(m[1]) : NUMBER_WORDS[m[1].toLowerCase()];
          if (!amount) return { skip: true };
          var unit = m[2].toLowerCase();
          if (unit.charAt(0) === 'd') return { iso: U.toISODate(addDays(refDate, amount)), hasYear: true, relative: true };
          if (unit.charAt(0) === 'w') return { iso: U.toISODate(addDays(refDate, amount * 7)), hasYear: true, relative: true };
          var d = new Date(refDate.getFullYear(), refDate.getMonth() + amount, refDate.getDate());
          return { iso: U.toISODate(d), hasYear: true, relative: true };
        }
      },
      {
        name: 'weekday',
        re: new RegExp('\\b(this|next|coming|upcoming|by|on)\\s+(' + WEEKDAY_RE_SRC + ')\\b', 'gi'),
        parse: function (m, refDate) {
          var target = WEEKDAY_INDEX[m[2].toLowerCase()];
          if (target === undefined) return { skip: true };
          var current = refDate.getDay();
          var delta = (target - current + 7) % 7;
          if (delta === 0) delta = 7;
          if (m[1].toLowerCase() === 'next' && delta < 7) delta += 7;
          return { iso: U.toISODate(addDays(refDate, delta)), hasYear: true, relative: true };
        }
      },
      {
        name: 'next-period',
        re: /\bnext\s+(week|month)\b/gi,
        parse: function (m, refDate) {
          if (m[1].toLowerCase() === 'week') return { iso: U.toISODate(addDays(refDate, 7)), hasYear: true, relative: true };
          var d = new Date(refDate.getFullYear(), refDate.getMonth() + 1, refDate.getDate());
          return { iso: U.toISODate(d), hasYear: true, relative: true };
        }
      }
    ];
  }

  var DEADLINE_CUE = /\b(by|before|on|due|deadline|last date|closes?|closing|till|until|upto|up to|submit|submission|on or before)\b/i;

  /**
   * Scan text for date candidates, resolve overlaps and return them in order.
   * `options.cueRequired` forces bare DD/MM to need a nearby deadline word.
   */
  function extractDates(text, options) {
    var opts = options || {};
    var refDate = opts.referenceDate instanceof Date ? opts.referenceDate : new Date();
    var source = String(text == null ? '' : text).replace(/\r\n?/g, '\n');
    var sentenceIndex = buildSentenceIndex(source);
    var patterns = buildPatterns();
    var candidates = [];

    for (var p = 0; p < patterns.length; p++) {
      var pattern = patterns[p];
      pattern.re.lastIndex = 0;
      var match;
      while ((match = pattern.re.exec(source)) !== null) {
        if (match[0].length === 0) { pattern.re.lastIndex++; continue; }
        var parsed = pattern.parse(match, refDate);

        if (parsed.skip) continue;
        if (parsed.pending) {
          var windowStart = Math.max(0, match.index - 40);
          var before = source.slice(windowStart, match.index);
          if (!DEADLINE_CUE.test(before) && !opts.allowBare) continue;
          var resolved = resolveNumericPair(parsed.first, parsed.second, refDate.getFullYear());
          if (!resolved.iso) {
            candidates.push({
              start: match.index, end: match.index + match[0].length, raw: match[0],
              iso: null, invalid: true, reason: 'Ambiguous or impossible date', pattern: pattern.name
            });
            continue;
          }
          var diff = U.dayDiff(resolved.iso, U.toISODate(refDate));
          var isoNoYear = resolved.iso;
          if (diff !== null && diff < -45) {
            var rolled = resolveNumericPair(parsed.first, parsed.second, refDate.getFullYear() + 1);
            if (rolled.iso) isoNoYear = rolled.iso;
          }
          candidates.push({
            start: match.index, end: match.index + match[0].length, raw: match[0],
            iso: isoNoYear, hasYear: false, inferredYear: true, order: resolved.order, pattern: pattern.name
          });
          continue;
        }

        candidates.push({
          start: match.index,
          end: match.index + match[0].length,
          raw: match[0].replace(/\s+/g, ' ').trim(),
          iso: parsed.iso || null,
          hasYear: parsed.hasYear !== false,
          inferredYear: Boolean(parsed.inferredYear),
          relative: Boolean(parsed.relative),
          order: parsed.order || null,
          invalid: Boolean(parsed.invalid),
          reason: parsed.reason || null,
          pattern: pattern.name
        });
      }
    }

    // Prefer the earliest, then the longest match, and never overlap.
    candidates.sort(function (a, b) {
      if (a.start !== b.start) return a.start - b.start;
      return (b.end - b.start) - (a.end - a.start);
    });

    var accepted = [];
    var lastEnd = -1;
    for (var c = 0; c < candidates.length; c++) {
      var cand = candidates[c];
      if (cand.start < lastEnd) continue;
      accepted.push(cand);
      lastEnd = cand.end;
    }

    return accepted.map(function (item) {
      var sentence = sentenceFromIndex(sentenceIndex, source, item.start, item.end);
      var time = item.iso ? findTime(sentence || item.raw) : null;
      return {
        raw: item.raw,
        iso: item.iso,
        display: item.iso ? U.formatDate(item.iso, 'long') : null,
        weekday: item.iso ? U.DAY_NAMES[U.fromISODate(item.iso).getDay()] : null,
        time: time,
        kind: classifyKind(sentence || item.raw),
        sentence: sentence,
        hasYear: item.hasYear,
        inferredYear: item.inferredYear,
        relative: item.relative,
        order: item.order,
        invalid: item.invalid,
        reason: item.reason,
        pattern: item.pattern
      };
    });
  }

  /** The sentence containing [start, end), used to give a date its context. */
  function sentenceFromIndex(index, source, start, end) {
    for (var i = 0; i < index.length; i++) {
      if (start >= index[i].start && start < index[i].end) return index[i].text;
    }
    for (var j = index.length - 1; j >= 0; j--) {
      if (start >= index[j].end) return index[j].text;
    }
    return source.slice(Math.max(0, start - 120), Math.min(source.length, end + 120)).trim();
  }

  function sentenceAt(source, start, end) {
    return sentenceFromIndex(buildSentenceIndex(source), source, start, end);
  }

  /* ---------------------------------------------------------------------
     Deadline classification
     --------------------------------------------------------------------- */
  var KIND_RULES = [
    { kind: 'Exam', re: /\b(exam(?:ination)?s?|test|quiz|viva|mid[\s-]?sem(?:ester)?|end[\s-]?sem(?:ester)?|practical|assessment|internal)\b/gi },
    { kind: 'Registration', re: /\b(regist(?:er|ration)|enrol(?:l)?ment|sign[\s-]?up|form|portal|counsel?ling|seat allotment|hall ?tickets?|fee|fees)\b/gi },
    { kind: 'Assignment', re: /\b(assignment|submi(?:t|ssion)|homework|report|thesis|dissertation|lab record|project|deliverable|journal)\b/gi },
    { kind: 'Application', re: /\b(appl(?:y|ication|ications)|interview|shortlist\w*|recruit\w*|hiring|offer|placement|internship|scholarship)\b/gi },
    { kind: 'Event', re: /\b(event|workshop|seminar|webinar|hackathon|fest|conference|competition|contest|bootcamp)\b/gi },
    { kind: 'Deadline', re: /\b(deadline|last date|due|clos(?:es|ing)|cut[\s-]?off|expires?)\b/gi }
  ];

  function classifyKind(text) {
    var source = String(text || '');
    var best = { kind: 'General', score: 0 };
    for (var i = 0; i < KIND_RULES.length; i++) {
      var rule = KIND_RULES[i];
      rule.re.lastIndex = 0;
      var hits = (source.match(rule.re) || []).length;
      if (hits > best.score) best = { kind: rule.kind, score: hits };
    }
    return best.kind;
  }

  /* ---------------------------------------------------------------------
     Important sentences
     --------------------------------------------------------------------- */
  var IMPORTANCE_SIGNALS = [
    { label: 'deadline', weight: 3, re: /\b(deadline|last date|due date|closes?|closing|cut[\s-]?off|on or before|no later than)\b/gi },
    { label: 'action', weight: 2, re: /\b(submit|register|apply|upload|fill|pay|collect|complete|confirm|report to)\b/gi },
    { label: 'required', weight: 2, re: /\b(mandatory|compulsory|must|required|important|strictly|attention)\b/gi },
    { label: 'exam', weight: 2, re: /\b(exam(?:ination)?|test|viva|quiz|assessment|semester)\b/gi },
    { label: 'eligibility', weight: 2, re: /\b(cgpa|gpa|eligib\w*|criteria|percentage|branch|stream|batch|open to|only for)\b/gi },
    { label: 'money', weight: 2, re: /(\b(fee|fees|fine|penalty|stipend|salary|package|lpa|amount)\b|\brs\.?\s?\d|₹)/gi },
    { label: 'opportunity', weight: 2, re: /\b(internship|placement|scholarship|fellowship|hiring|opening|opportunity|recruitment|hackathon|workshop|seminar|webinar|fest|conference|competition|contest|bootcamp)\b/gi },
    { label: 'link', weight: 1, re: /(https?:\/\/|www\.|\blink\b|\bportal\b|\bform\b)/gi },
    { label: 'venue', weight: 1, re: /\b(venue|room no|hall|auditorium|block [a-z]|lab\b)/gi }
  ];

  var GREETING_RE = /^(dear|hello|hi|greetings|good (morning|afternoon|evening)|respected|notice:?$|announcement:?$)/i;

  function scoreSentences(sentences, dateSentences) {
    var hasDate = {};
    (dateSentences || []).forEach(function (s) { hasDate[s] = true; });

    var scored = [];
    for (var i = 0; i < sentences.length; i++) {
      var sentence = sentences[i];
      if (sentence.length < 24) continue;
      if (GREETING_RE.test(sentence)) continue;

      var score = 0;
      var labels = [];
      for (var s = 0; s < IMPORTANCE_SIGNALS.length; s++) {
        var signal = IMPORTANCE_SIGNALS[s];
        signal.re.lastIndex = 0;
        var hits = (sentence.match(signal.re) || []).length;
        if (hits > 0) {
          score += signal.weight * Math.min(hits, 2);
          if (labels.indexOf(signal.label) === -1) labels.push(signal.label);
        }
      }
      if (hasDate[sentence]) score += 2;
      if (score <= 0) continue;
      scored.push({ text: sentence, score: score, labels: labels, index: i });
    }

    scored.sort(function (a, b) { return b.score - a.score || a.index - b.index; });
    var top = scored.slice(0, 6);
    top.sort(function (a, b) { return a.index - b.index; });
    return top;
  }

  /* ---------------------------------------------------------------------
     Action items → tasks
     --------------------------------------------------------------------- */
  var VERB_SRC = 'submit|register|apply|complete|fill|upload|pay|attend|collect|bring|report|contact|send|verify|renew|download|carry|sign|book|confirm|enrol|enroll|appear|join|respond|share|provide|return|deposit|prepare|review|check|update|ensure|note|print|attach|draft|select|nominate|participate|reach|produce|email|call|visit|read|watch|install|create|login|log';

  var STARTS_IMPERATIVE = new RegExp('^(?:please\\s+|kindly\\s+)?(?:' + VERB_SRC + ')\\b', 'i');
  var OBLIGATION_RE = /\b(must|should|need to|needs to|required to|have to|has to|requested to|advised to|instructed to|directed to|kindly|please)\b/i;
  // Passive voice matters here: "hall tickets must be collected" is a task.
  var VERB_ANYWHERE = new RegExp('\\b(?:' + VERB_SRC + ')(?:ed|d|ing|s)?\\b', 'i');

  var BOILERPLATE_PREFIXES = [
    /^(dear|hello|hi|respected)\b[^,]{0,60},\s*/i,
    /^(all|every)\s+(the\s+)?(students?|candidates?|applicants?|participants?|aspirants?|faculty)\s+(are|is)\s+(hereby\s+)?(informed|notified|requested|advised|directed|instructed)\s+(that\s+)?/i,
    /^(this is to (?:inform|remind|notify)(?:\s+all\s+students)?\s+(?:that\s+)?)/i,
    /^(it is (?:hereby\s+)?(?:mandatory|compulsory|important|required)\s+(?:that|for)\s+(?:all\s+)?(?:the\s+)?(?:students?|candidates?)?\s*(?:to\s+)?)/i,
    /^(students?\s+(?:are|is)\s+(?:requested|advised|required|instructed|directed)\s+to\s+)/i,
    /^(you\s+(?:must|should|need to|have to|are required to)\s+)/i,
    /^(please\s+|kindly\s+)/i,
    /^(also\s*,?\s*)/i
  ];

  function cleanActionTitle(sentence) {
    var s = String(sentence || '').trim();
    for (var i = 0; i < BOILERPLATE_PREFIXES.length; i++) {
      var next = s.replace(BOILERPLATE_PREFIXES[i], '');
      if (next !== s) { s = next; i = -1; }
    }
    s = s.replace(/^(?:that|to)\s+/i, '');
    function tidy(value) {
      return value.replace(/\s+/g, ' ').replace(/^[\s,;:\-–—]+/, '').replace(/[\s,;:\-–—.]+$/, '').trim();
    }
    var withoutLink = tidy(s.replace(/\s+(?:at|on|via|through|using)\s+https?:\/\/\S+/gi, ''));
    // "Apply at <url>" is a real task, so keep the link when nothing else is left.
    s = withoutLink.length >= 12 ? withoutLink : tidy(s);
    if (s.length > 96) {
      var cut = s.slice(0, 96);
      var lastSpace = cut.lastIndexOf(' ');
      s = (lastSpace > 60 ? cut.slice(0, lastSpace) : cut).replace(/[\s,;:.\-]+$/, '') + '…';
    }
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  function mapTaskCategory(kind) {
    if (kind === 'Deadline' || !kind) return 'General';
    return kind;
  }

  function priorityFor(sentence, dueDate, refDate) {
    if (/\b(urgent|immediately|mandatory|compulsory|last date|final|strict(?:ly)?)\b/i.test(sentence)) return 'High';
    if (dueDate) {
      var diff = U.dayDiff(dueDate, U.toISODate(refDate));
      if (diff !== null && diff <= 3) return 'High';
      return 'Medium';
    }
    return 'Low';
  }

  function extractActionItems(sentences, options) {
    var opts = options || {};
    var refDate = opts.referenceDate instanceof Date ? opts.referenceDate : new Date();
    var seen = {};
    var items = [];

    for (var i = 0; i < sentences.length; i++) {
      var sentence = sentences[i];
      if (sentence.length < 16) continue;
      if (GREETING_RE.test(sentence)) continue;

      var title = cleanActionTitle(sentence);
      if (!title || title.length < 12) continue;

      var isAction = STARTS_IMPERATIVE.test(title) ||
        (OBLIGATION_RE.test(sentence) && VERB_ANYWHERE.test(sentence));
      if (!isAction) continue;

      var key = title.toLowerCase().replace(/[^a-z0-9 ]/g, '').slice(0, 70);
      if (seen[key]) continue;
      seen[key] = true;

      var dates = extractDates(sentence, { referenceDate: refDate });
      var valid = dates.filter(function (d) { return d.iso && !d.invalid; });
      var dueDate = valid.length ? valid[0].iso : null;
      var kind = classifyKind(sentence);

      items.push({
        id: U.uid('act'),
        title: title,
        category: mapTaskCategory(kind),
        dueDate: dueDate,
        priority: priorityFor(sentence, dueDate, refDate),
        source: sentence
      });
    }

    return items;
  }

  /* ---------------------------------------------------------------------
     Opportunities
     --------------------------------------------------------------------- */
  var OPP_TYPES = [
    { type: 'internship', label: 'Internship', re: /\b(intern(?:ship)?s?|industrial training|summer training|winter training)\b/gi },
    { type: 'placement', label: 'Placement', re: /\b(placement|placements|campus drive|full[\s-]?time (?:role|position|job|opportunity)|job opening|hiring|recruit(?:ment|ing|er)?|ctc|package)\b/gi },
    { type: 'scholarship', label: 'Scholarship', re: /\b(scholarship|fellowship|grant|financial aid|tuition waiver|merit award|bursary)\b/gi },
    { type: 'event', label: 'Event', re: /\b(hackathon|workshop|seminar|webinar|fest|conference|competition|contest|bootcamp|meetup|symposium)\b/gi }
  ];

  var OPP_LABELS = { internship: 'Internship', placement: 'Placement', scholarship: 'Scholarship', event: 'Event' };

  // A sentence needs more than the word "scholarship" to become a card.
  var OPP_SIGNAL_RE = /\b(open|opens|opening|available|invit(?:e|es|ing|ation)|hiring|apply|applications?|deadline|closes?|eligible|eligibility|opportunit(?:y|ies)|position|role|programme|program|drive|conducting|organis(?:e|es|ing)|organiz(?:e|es|ing)|register|registration|walk[\s-]?in|vacanc(?:y|ies)|stipend|prize|award)\b/i;
  var APPLICATION_CUE_RE = /\b(applications?|apply|applying|registration|register|last date to apply|deadline)\b/i;
  var APPLICATION_TYPES = { internship: 1, placement: 1, scholarship: 1, event: 1 };

  // Words that describe a place, never an organisation.
  var PLACE_WORDS = {
    room: 1, rooms: 1, hall: 1, halls: 1, block: 1, blocks: 1, office: 1, offices: 1,
    cell: 1, department: 1, dept: 1, auditorium: 1, campus: 1, floor: 1, gate: 1,
    lab: 1, labs: 1, library: 1, canteen: 1, ground: 1, hostel: 1, building: 1,
    main: 1, administrative: 1, admin: 1, seminar: 1, centre: 1, center: 1,
    portal: 1, website: 1, link: 1, form: 1, page: 1, section: 1, venue: 1,
    desk: 1, counter: 1, notice: 1, board: 1
  };

  function deadlineRank(date) {
    if (!date) return 0;
    if (date.kind === 'Registration' || date.kind === 'Deadline') return 3;
    if (date.kind === 'Application') return 2;
    return 1;
  }

  function eligibilityScore(sentence) {
    var score = 0;
    if (/\b(eligib\w*|cgpa|gpa|percentage|aggregate|criteria|qualification)\b/i.test(sentence)) score += 3;
    if (/\b(branch|stream|batch|semester|final year|pre-final|pursuing|year of study)\b/i.test(sentence)) score += 2;
    if (/\b(minimum|at least|above|below|no active backlogs)\b/i.test(sentence)) score += 1;
    return score;
  }

  function detectOppType(sentence) {
    var best = null;
    var bestScore = 0;
    for (var i = 0; i < OPP_TYPES.length; i++) {
      var rule = OPP_TYPES[i];
      rule.re.lastIndex = 0;
      var hits = (sentence.match(rule.re) || []).length;
      if (hits > bestScore) {
        bestScore = hits;
        best = rule.type;
      }
    }
    return best;
  }

  var CAP_TOKEN = "[A-Z][A-Za-z0-9&.'\u2019\\-]*";
  var CAP_SEQ = CAP_TOKEN + "(?:\\s+(?:" + CAP_TOKEN + "|of|and|&)){0,4}";

  var ORG_SUFFIX_RE = new RegExp('(' + CAP_SEQ + '\\s+(?:University|Institute|College|Technologies|Technology|Solutions|Systems|Labs|Laboratories|Limited|Ltd|Inc|Corp|Corporation|Foundation|Bank|School|Pvt\\.?\\s*Ltd\\.?))(?![A-Za-z])');
  var ORG_PREP_RE = new RegExp('\\b(?:at|by|from|with|for|into)\\s+(' + CAP_SEQ + ')(?![A-Za-z])');
  var ORG_SUBJECT_RE = new RegExp('^(' + CAP_SEQ + ')\\s+(?:is|are|invites|invite|offers|offer|announces|announce|conducts|conduct|organises|organizes|hiring|will|has|have)\\b');

  var ORG_STOPWORDS = {
    the: 1, a: 1, an: 1, all: 1, dear: 1, students: 1, student: 1, note: 1, please: 1,
    our: 1, your: 1, we: 1, it: 1, there: 1, this: 1, that: 1, these: 1, those: 1,
    every: 1, any: 1, and: 1, or: 1, for: 1, from: 1, with: 1, by: 1, at: 1, on: 1,
    in: 1, of: 1, to: 1, is: 1, are: 1, will: 1, be: 1, has: 1, have: 1, kindly: 1,
    last: 1, date: 1, deadline: 1, application: 1, applications: 1, interested: 1,
    candidates: 1, eligible: 1, details: 1, link: 1,
    today: 1, tomorrow: 1, monday: 1, tuesday: 1, wednesday: 1, thursday: 1,
    friday: 1, saturday: 1, sunday: 1, january: 1, february: 1, march: 1, april: 1,
    may: 1, june: 1, july: 1, august: 1, september: 1, october: 1, november: 1, december: 1
  };

  // Nouns that can start a sentence but are never an organisation.
  var NON_ORG_WORDS = {
    stipend: 1, salary: 1, fee: 1, fees: 1, deadline: 1, registration: 1, application: 1,
    applications: 1, exam: 1, examination: 1, test: 1, tests: 1, venue: 1, date: 1, time: 1,
    attendance: 1, eligibility: 1, prize: 1, amount: 1, package: 1, link: 1, form: 1,
    result: 1, results: 1, notice: 1, circular: 1, schedule: 1, class: 1, classes: 1,
    semester: 1, interview: 1, interviews: 1, drive: 1, workshop: 1, hackathon: 1,
    internship: 1, placement: 1, scholarship: 1, team: 1, teams: 1, contact: 1, query: 1,
    queries: 1, details: 1, process: 1, round: 1, mode: 1, duration: 1, certificate: 1,
    documents: 1, document: 1, submission: 1, report: 1, project: 1, assignment: 1,
    batch: 1, branch: 1, course: 1, subject: 1, theme: 1, themes: 1, participation: 1,
    selection: 1, shortlist: 1, note: 1, notes: 1, important: 1, mandatory: 1,
    compulsory: 1, timing: 1, timings: 1, days: 1, day: 1, college: 1, university: 1
  };

  function trimOrgTail(name) {
    var tokens = String(name).trim().split(/\s+/);
    while (tokens.length && ORG_STOPWORDS[tokens[tokens.length - 1].toLowerCase().replace(/[.,;:]$/, '')]) {
      tokens.pop();
    }
    while (tokens.length && /^(the|a|an|our|this|all)$/i.test(tokens[0])) {
      tokens.shift();
    }
    return tokens.join(' ').replace(/[\s,;:.]+$/, '');
  }

  function isPlausibleOrg(name) {
    var clean = trimOrgTail(name);
    if (!clean || clean.length < 3) return false;
    var tokens = clean.split(/\s+/);
    var meaningful = tokens.filter(function (t) {
      return !ORG_STOPWORDS[t.toLowerCase().replace(/[.,;:]$/, '')];
    });
    if (!meaningful.length) return false;
    if (MONTH_LOOKUP[clean.toLowerCase()] !== undefined) return false;
    var placeish = tokens.every(function (t) {
      return PLACE_WORDS[t.toLowerCase().replace(/[.,;:]$/, '')];
    });
    if (placeish) return false;
    // "Stipend is Rs. 25,000" is a sentence, not a company.
    if (meaningful.length === 1 && NON_ORG_WORDS[meaningful[0].toLowerCase().replace(/[.,;:]$/, '')]) return false;
    return true;
  }

  function findOrg(sentence) {
    var m = ORG_SUFFIX_RE.exec(sentence);
    if (m && isPlausibleOrg(m[1])) return trimOrgTail(m[1]);

    m = ORG_PREP_RE.exec(sentence);
    if (m && isPlausibleOrg(m[1])) return trimOrgTail(m[1]);

    m = ORG_SUBJECT_RE.exec(sentence);
    if (m && isPlausibleOrg(m[1])) return trimOrgTail(m[1]);

    return null;
  }

  var ROLE_PREFIX_RE = /\b(?:role|position|post|profile|designation|vacancy|opening)\s+(?:of|for)?\s*([A-Za-z][A-Za-z0-9 /&+.\-]{2,48})/i;
  var ROLE_TITLE_RE = new RegExp('\\b(' + CAP_SEQ + ')\\s+(?:Intern|Internship|Fellow|Trainee|Analyst|Engineer|Developer|Associate|Executive|Manager|Coordinator)\\b');

  function cleanRole(raw) {
    if (!raw) return null;
    var s = String(raw)
      .split(/\s+(?:at|with|for|by|in|from|and)\s+/i)[0]
      .replace(/[\s,;:.]+$/, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (s.length < 3 || s.length > 60) return null;
    if (/^(the|a|an|this|that|all|students?)$/i.test(s)) return null;
    return s;
  }

  function findRole(sentence) {
    var m = ROLE_PREFIX_RE.exec(sentence);
    if (m) {
      var role = cleanRole(m[1]);
      if (role) return role;
    }
    m = ROLE_TITLE_RE.exec(sentence);
    if (m) {
      var titled = cleanRole(m[1] + ' ' + m[0].slice(m[1].length).trim().split(/\s+/)[0]);
      if (titled) return titled;
    }
    return null;
  }

  var ELIGIBILITY_RE = /\b(eligib\w*|cgpa|gpa|percentage|branch|stream|batch|semester|year of study|open to|only for|criteria|qualification|pursuing|final year|pre-final)\b/i;

  function findLink(text) {
    var m = /(https?:\/\/[^\s<>"')\]]+)|(\bwww\.[^\s<>"')\]]+)/i.exec(String(text || ''));
    if (!m) return null;
    var url = (m[1] || m[2] || '').replace(/[.,;:!?]+$/, '');
    if (!url) return null;
    if (/^www\./i.test(url)) url = 'https://' + url;
    return url;
  }

  function findAmount(text) {
    var m = /(?:stipend|salary|package|ctc|prize|award|amount|honorarium|remuneration|tuition waiver)[^.\d]{0,24}((?:₹|rs\.?|inr|\$)\s?[\d,]+(?:\.\d+)?(?:\s?(?:k|lpa|lakhs?|per month|\/month|pm))?|[\d,]+\s?(?:lpa|lakhs?|per month|\/month))/i.exec(text);
    if (!m) return null;
    return m[1].replace(/\s+/g, ' ').trim();
  }

  function findMode(text) {
    if (/\bremote\b/i.test(text)) return 'Remote';
    if (/\bhybrid\b/i.test(text)) return 'Hybrid';
    if (/\b(on[\s-]?site|in[\s-]?person)\b/i.test(text)) return 'On-site';
    if (/\b(online|virtual)\b/i.test(text)) return 'Online';
    return null;
  }

  function extractOpportunities(sentences, options) {
    var opts = options || {};
    var refDate = opts.referenceDate instanceof Date ? opts.referenceDate : new Date();
    var allText = sentences.join(' ');
    var globalLinks = (allText.match(/https?:\/\/[^\s<>"')\]]+/gi) || []);
    var buckets = [];

    function lastBucketOfType(type) {
      for (var b = buckets.length - 1; b >= 0; b--) {
        if (buckets[b].type === type) return buckets[b];
      }
      return null;
    }

    function lastApplicationBucket() {
      for (var b = buckets.length - 1; b >= 0; b--) {
        if (APPLICATION_TYPES[buckets[b].type]) return buckets[b];
      }
      return null;
    }

    function lastBucket() {
      return buckets.length ? buckets[buckets.length - 1] : null;
    }

    /** Copy whatever this sentence tells us into the card, never overwriting. */
    function fillBucket(bucket, sentence, dates) {
      bucket.sentences.push(sentence);

      if (ELIGIBILITY_RE.test(sentence)) {
        var eligScore = eligibilityScore(sentence);
        if (!bucket.eligibility || eligScore > (bucket._eligibilityScore || 0)) {
          bucket.eligibility = U.truncate(sentence, 190);
          bucket._eligibilityScore = eligScore;
        }
      }
      if (!bucket.link) {
        var link = findLink(sentence);
        if (link) bucket.link = link;
      }
      if (!bucket.amount) {
        var amount = findAmount(sentence);
        if (amount) bucket.amount = amount;
      }
      if (!bucket.mode) {
        var mode = findMode(sentence);
        if (mode) bucket.mode = mode;
      }
      for (var d = 0; d < dates.length; d++) {
        if (!bucket.deadline || deadlineRank(dates[d]) > deadlineRank(bucket.deadline)) {
          bucket.deadline = dates[d];
        }
      }
    }

    for (var i = 0; i < sentences.length; i++) {
      var sentence = sentences[i];
      var type = detectOppType(sentence);
      var sentenceDates = extractDates(sentence, { referenceDate: refDate }).filter(function (d) {
        return d.iso && !d.invalid;
      });

      if (!type) {
        // Follow-on sentences ("Applications close on ...", "Eligible branches
        // are ...") describe the opportunity stated just above them.
        var hasDeadlineCue = APPLICATION_CUE_RE.test(sentence) && sentenceDates.length > 0;
        var isFollowUp = hasDeadlineCue || ELIGIBILITY_RE.test(sentence) ||
          Boolean(findLink(sentence)) || Boolean(findAmount(sentence));
        if (!isFollowUp) continue;
        var target = hasDeadlineCue ? lastApplicationBucket() : lastBucket();
        if (target) fillBucket(target, sentence, sentenceDates);
        continue;
      }

      var org = findOrg(sentence);
      var role = findRole(sentence);
      var bucket = null;

      if (org) {
        for (var b = 0; b < buckets.length; b++) {
          if (buckets[b].type === type && buckets[b].organization &&
            buckets[b].organization.toLowerCase() === org.toLowerCase()) {
            bucket = buckets[b];
            break;
          }
        }
        if (!bucket) {
          for (var b2 = 0; b2 < buckets.length; b2++) {
            if (buckets[b2].type === type && !buckets[b2].organization) { bucket = buckets[b2]; break; }
          }
        }
      } else {
        bucket = lastBucketOfType(type);
      }

      if (!bucket) {
        if (!OPP_SIGNAL_RE.test(sentence)) continue;
        if (buckets.length >= 6) continue;
        bucket = {
          type: type,
          sentences: [],
          organization: null,
          role: null,
          eligibility: null,
          link: null,
          deadline: null,
          amount: null,
          mode: null
        };
        buckets.push(bucket);
      }

      if (!bucket.organization && org) bucket.organization = org;
      if (!bucket.role && role) bucket.role = role;
      fillBucket(bucket, sentence, sentenceDates);
    }

    return buckets.map(function (bucket) {
      var label = OPP_LABELS[bucket.type];
      var title;
      if (bucket.role && bucket.organization) title = bucket.role + ' — ' + bucket.organization;
      else if (bucket.role) title = bucket.role;
      else if (bucket.organization) title = label + ' — ' + bucket.organization;
      else title = U.truncate(bucket.sentences[0] || label, 78);

      // A single unambiguous link in the whole notice is safe to attach.
      if (!bucket.link && globalLinks.length === 1) bucket.link = findLink(globalLinks[0]);

      return {
        id: U.uid('opp'),
        type: bucket.type,
        label: label,
        title: title,
        organization: bucket.organization,
        role: bucket.role,
        eligibility: bucket.eligibility,
        link: bucket.link,
        deadline: bucket.deadline,
        amount: bucket.amount,
        mode: bucket.mode,
        evidence: bucket.sentences[0],
        sentences: bucket.sentences
      };
    });
  }


  /* ---------------------------------------------------------------------
     Summary
     --------------------------------------------------------------------- */
  var TOPIC_PHRASES = {
    Exam: 'an exam or assessment',
    Assignment: 'a submission',
    Registration: 'a registration step',
    Application: 'an application or recruitment',
    Event: 'a campus event',
    Deadline: 'a deadline',
    General: 'a general announcement'
  };

  function article(word) {
    return /^[aeiou]/i.test(String(word)) ? 'an' : 'a';
  }

  function buildSummary(dates, invalidDates, actionItems, opportunities, sentences) {
    var parts = [];
    var dateCount = dates.length;
    var actionCount = actionItems.length;
    var oppCount = opportunities.length;

    if (oppCount) {
      var names = opportunities.map(function (o) { return o.label.toLowerCase(); });
      var uniqueNames = names.filter(function (n, i) { return names.indexOf(n) === i; });
      parts.push('This notice advertises ' + (uniqueNames.length === 1
        ? article(uniqueNames[0]) + ' ' + uniqueNames[0] + ' opportunity'
        : uniqueNames.length + ' kinds of opportunity (' + uniqueNames.join(', ') + ')') + '.');
    } else if (dateCount || actionCount) {
      var kind = dates.length ? dates[0].kind : classifyKind(sentences.join(' '));
      parts.push('This notice centres on ' + (TOPIC_PHRASES[kind] || TOPIC_PHRASES.General) + '.');
    } else {
      parts.push('This reads as a general announcement without a concrete instruction.');
    }

    if (dateCount) {
      parts.push('It contains ' + U.pluralize(dateCount, 'dated deadline') + ', the earliest on ' +
        U.formatDate(dates[0].iso, 'long') + ' (' + dates[0].kind.toLowerCase() + ').');
    } else {
      parts.push('No date could be read from the text, so nothing was added to your deadline list.');
    }

    if (actionCount) {
      parts.push('CampusPulse found ' + U.pluralize(actionCount, 'action item') +
        ' that you can turn into tasks in one click.');
    } else {
      parts.push('No direct instruction was detected — the highlighted sentences are the safest summary.');
    }

    if (invalidDates.length) {
      parts.push(U.pluralize(invalidDates.length, 'date-like value') +
        ' could not be read as a real calendar date and was ignored rather than guessed.');
    }

    return {
      text: parts.join(' '),
      topic: dates.length ? dates[0].kind : (opportunities.length ? opportunities[0].label : 'General')
    };
  }

  /* ---------------------------------------------------------------------
     Public entry point
     --------------------------------------------------------------------- */
  function analyzeNotice(text, options) {
    var opts = options || {};
    var raw = String(text == null ? '' : text);
    var trimmed = raw.trim();

    if (!trimmed) {
      return { ok: false, reason: 'empty', message: 'Paste an announcement first — there is nothing to analyze yet.' };
    }
    if (trimmed.length < 15) {
      return { ok: false, reason: 'short', message: 'That is too short to analyze. Paste the full announcement text.' };
    }

    var refDate = opts.referenceDate instanceof Date ? opts.referenceDate : new Date();
    var sentences = splitSentences(trimmed);
    var allDates = extractDates(trimmed, { referenceDate: refDate });
    var invalidDates = allDates.filter(function (d) { return d.invalid; });

    var seen = {};
    var dates = [];
    allDates.forEach(function (d) {
      if (!d.iso || d.invalid) return;
      if (seen[d.iso]) return;
      seen[d.iso] = true;
      dates.push(d);
    });
    dates.sort(function (a, b) { return a.iso < b.iso ? -1 : a.iso > b.iso ? 1 : 0; });

    var keySentences = scoreSentences(sentences, allDates.map(function (d) { return d.sentence; }));
    var actionItems = extractActionItems(sentences, { referenceDate: refDate });
    var opportunities = extractOpportunities(sentences, { referenceDate: refDate });
    var summary = buildSummary(dates, invalidDates, actionItems, opportunities, sentences);

    return {
      ok: true,
      generatedAt: Date.now(),
      summary: summary,
      stats: {
        chars: trimmed.length,
        words: U.wordCount(trimmed),
        sentences: sentences.length
      },
      sentences: sentences,
      keySentences: keySentences,
      dates: dates,
      invalidDates: invalidDates,
      actionItems: actionItems,
      opportunities: opportunities,
      flags: {
        hasDates: dates.length > 0,
        hasActions: actionItems.length > 0,
        hasOpportunities: opportunities.length > 0
      }
    };
  }

  root.CampusPulseExtract = {
    splitSentences: splitSentences,
    buildSentenceIndex: buildSentenceIndex,
    extractDates: extractDates,
    extractOpportunities: extractOpportunities,
    analyzeNotice: analyzeNotice,
    detectOppType: detectOppType,
    classifyKind: classifyKind,
    findTime: findTime,
    makeISO: makeISO,
    resolveNumericPair: resolveNumericPair,
    inferYear: inferYear,
    monthIndex: monthIndex,
    sentenceAt: sentenceAt,
    scoreSentences: scoreSentences,
    extractActionItems: extractActionItems,
    cleanActionTitle: cleanActionTitle
  };
})(typeof window !== 'undefined' ? window : globalThis);
