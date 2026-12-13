/* =========================================================================
   CampusPulse — storage.js
   Thin, defensive wrapper around localStorage. Every read is validated so a
   corrupted or hand-edited key can never crash the UI.
   ========================================================================= */
(function (root) {
  'use strict';

  var KEYS = {
    tasks: 'campuspulse.tasks.v1',
    notices: 'campuspulse.notices.v1',
    opportunities: 'campuspulse.opportunities.v1',
    prefs: 'campuspulse.prefs.v1'
  };

  var memory = {};
  var hasLocalStorage = (function () {
    try {
      var probe = '__campuspulse_probe__';
      root.localStorage.setItem(probe, '1');
      root.localStorage.removeItem(probe);
      return true;
    } catch (err) {
      return false;
    }
  })();

  function readRaw(key) {
    if (!hasLocalStorage) return memory[key] === undefined ? null : memory[key];
    try {
      return root.localStorage.getItem(key);
    } catch (err) {
      return null;
    }
  }

  function writeRaw(key, value) {
    if (!hasLocalStorage) { memory[key] = value; return true; }
    try {
      root.localStorage.setItem(key, value);
      return true;
    } catch (err) {
      // Quota exceeded or storage disabled: keep working in memory.
      memory[key] = value;
      return false;
    }
  }

  function readArray(key) {
    var raw = readRaw(key);
    if (!raw) return [];
    try {
      var parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (err) {
      return [];
    }
  }

  function writeArray(key, value) {
    try {
      return writeRaw(key, JSON.stringify(Array.isArray(value) ? value : []));
    } catch (err) {
      return false;
    }
  }

  /** Keep only records that still have the fields the UI relies on. */
  function sanitizeTasks(list) {
    return list.filter(function (task) {
      return task && typeof task.id === 'string' && typeof task.title === 'string' && task.title.trim();
    }).map(function (task) {
      return {
        id: task.id,
        title: String(task.title).slice(0, 200),
        category: task.category || 'General',
        priority: task.priority || 'Medium',
        dueDate: typeof task.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(task.dueDate) ? task.dueDate : null,
        completed: Boolean(task.completed),
        createdAt: Number(task.createdAt) || Date.now(),
        source: typeof task.source === 'string' ? task.source.slice(0, 400) : null
      };
    });
  }

  function sanitizeNotices(list) {
    return list.filter(function (notice) {
      return notice && typeof notice.id === 'string' && typeof notice.text === 'string';
    }).map(function (notice) {
      return {
        id: notice.id,
        title: String(notice.title || 'Untitled notice').slice(0, 160),
        text: notice.text,
        savedAt: Number(notice.savedAt) || Date.now(),
        counts: {
          dates: Number(notice.counts && notice.counts.dates) || 0,
          actions: Number(notice.counts && notice.counts.actions) || 0,
          opportunities: Number(notice.counts && notice.counts.opportunities) || 0
        },
        dates: Array.isArray(notice.dates) ? notice.dates : []
      };
    });
  }

  function sanitizeOpportunities(list) {
    return list.filter(function (opp) {
      return opp && typeof opp.id === 'string' && typeof opp.type === 'string';
    }).map(function (opp) {
      return {
        id: opp.id,
        type: opp.type,
        label: opp.label || 'Opportunity',
        title: String(opp.title || 'Opportunity').slice(0, 180),
        organization: opp.organization || null,
        role: opp.role || null,
        eligibility: opp.eligibility || null,
        link: opp.link || null,
        deadline: opp.deadline || null,
        amount: opp.amount || null,
        mode: opp.mode || null,
        evidence: opp.evidence || null,
        sourceTitle: opp.sourceTitle || null,
        savedAt: Number(opp.savedAt) || Date.now()
      };
    });
  }

  root.CPStorage = {
    KEYS: KEYS,
    available: hasLocalStorage,
    loadTasks: function () { return sanitizeTasks(readArray(KEYS.tasks)); },
    saveTasks: function (tasks) { return writeArray(KEYS.tasks, tasks); },
    loadNotices: function () { return sanitizeNotices(readArray(KEYS.notices)); },
    saveNotices: function (notices) { return writeArray(KEYS.notices, notices); },
    loadOpportunities: function () { return sanitizeOpportunities(readArray(KEYS.opportunities)); },
    saveOpportunities: function (list) { return writeArray(KEYS.opportunities, list); },
    clearAll: function () {
      Object.keys(KEYS).forEach(function (name) {
        try { root.localStorage.removeItem(KEYS[name]); } catch (err) { /* ignore */ }
        delete memory[KEYS[name]];
      });
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
