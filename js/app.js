/* =========================================================================
   CampusPulse — app.js
   View routing, rendering and all user interactions. No framework, no build.
   ========================================================================= */
(function () {
  'use strict';

  var U = window.CPUtils;
  var X = window.CampusPulseExtract;
  var S = window.CPStorage;
  var D = window.CPSamples;

  var esc = U.escapeHtml;

  var VIEW_TITLES = {
    dashboard: 'Dashboard',
    analyzer: 'Notice Analyzer',
    tasks: 'Task Manager',
    opportunities: 'Opportunity Tracker',
    library: 'Saved Notices'
  };

  var CATEGORIES = ['General', 'Assignment', 'Exam', 'Registration', 'Application', 'Event'];
  var CATEGORY_TONE = {
    General: 'slate', Assignment: 'amber', Exam: 'rose',
    Registration: 'indigo', Application: 'teal', Event: 'green'
  };
  var CATEGORY_COLOR = {
    General: '#94a3b8', Assignment: '#d97706', Exam: '#e11d48',
    Registration: '#4f46e5', Application: '#0d9488', Event: '#059669'
  };

  var state = {
    view: 'dashboard',
    tasks: [],
    notices: [],
    opportunities: [],
    lastResult: null,
    lastText: '',
    taskFilter: 'all',
    oppFilter: 'all'
  };

  /* ---------- tiny DOM helpers ---------- */
  function $(id) { return document.getElementById(id); }
  function qsa(selector) { return Array.prototype.slice.call(document.querySelectorAll(selector)); }

  function icon(name, extra) {
    return '<svg class="icon' + (extra ? ' ' + extra : '') + '" aria-hidden="true" focusable="false"><use href="#i-' + name + '"/></svg>';
  }

  function badge(text, tone, iconName) {
    return '<span class="badge badge--' + (tone || 'slate') + '">' +
      (iconName ? icon(iconName) : '') + esc(text) + '</span>';
  }

  function toneForCategory(category) { return CATEGORY_TONE[category] || 'slate'; }

  /* ---------- toasts ---------- */
  function toast(message, tone) {
    var stack = $('toasts');
    if (!stack) return;
    var el = document.createElement('div');
    el.className = 'toast' + (tone ? ' is-' + tone : '');
    el.innerHTML = icon(tone === 'warn' || tone === 'error' ? 'alert' : 'check') + '<span>' + esc(message) + '</span>';
    stack.appendChild(el);
    window.setTimeout(function () {
      el.classList.add('is-out');
      window.setTimeout(function () {
        if (el.parentNode) el.parentNode.removeChild(el);
      }, 260);
    }, 3800);
  }

  /* ---------- persistence ---------- */
  function persist() {
    S.saveTasks(state.tasks);
    S.saveNotices(state.notices);
    S.saveOpportunities(state.opportunities);
  }

  /* ---------- navigation ---------- */
  function openSidebar() {
    var sidebar = $('sidebar');
    var scrim = $('scrim');
    var btn = $('menuBtn');
    if (!sidebar) return;
    sidebar.classList.add('is-open');
    if (scrim) scrim.hidden = false;
    if (btn) btn.setAttribute('aria-expanded', 'true');
  }

  function closeSidebar() {
    var sidebar = $('sidebar');
    var scrim = $('scrim');
    var btn = $('menuBtn');
    if (sidebar) sidebar.classList.remove('is-open');
    if (scrim) scrim.hidden = true;
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }

  function go(view) {
    var next = VIEW_TITLES[view] ? view : 'dashboard';
    state.view = next;

    qsa('.view').forEach(function (section) {
      section.classList.toggle('is-active', section.getAttribute('data-view') === next);
    });
    qsa('.nav-item').forEach(function (item) {
      item.classList.toggle('is-active', item.getAttribute('data-goto') === next);
    });

    var crumb = $('crumbCurrent');
    if (crumb) crumb.textContent = VIEW_TITLES[next];
    document.title = 'CampusPulse — ' + VIEW_TITLES[next];

    closeSidebar();
    if (window.scrollY > 0) window.scrollTo(0, 0);
  }

  /* =======================================================================
     Dashboard
     ======================================================================= */
  function pendingTasks() {
    return state.tasks.filter(function (task) { return !task.completed; });
  }

  function renderStats() {
    var total = state.tasks.length;
    var done = state.tasks.filter(function (task) { return task.completed; }).length;
    var pending = total - done;
    var soon = pendingTasks().filter(function (task) {
      if (!task.dueDate) return false;
      var diff = U.dayDiff(task.dueDate, U.todayISO());
      return diff !== null && diff >= 0 && diff <= 7;
    }).length;

    $('statTotal').textContent = total;
    $('statPending').textContent = pending;
    $('statDone').textContent = done;
    $('statSoon').textContent = soon;

    $('statTotalTrend').textContent = total === 1 ? 'task' : 'tasks';
    $('statPendingTrend').textContent = pending === 1 ? 'open item' : 'open items';
    $('statDoneTrend').textContent = total ? Math.round((done / total) * 100) + '% done' : 'nothing yet';
    $('statSoonTrend').textContent = 'next 7 days';
  }

  function collectDeadlines() {
    var today = U.todayISO();
    var entries = [];

    state.tasks.forEach(function (task) {
      if (task.completed || !task.dueDate) return;
      entries.push({
        title: task.title,
        iso: task.dueDate,
        kind: task.category,
        origin: 'Task',
        originIcon: 'check-square'
      });
    });

    state.notices.forEach(function (notice) {
      (notice.dates || []).forEach(function (date) {
        if (!date || !date.iso) return;
        if (date.iso < today) return; // past notice dates are history, not a deadline
        entries.push({
          title: notice.title,
          iso: date.iso,
          kind: date.kind || 'Deadline',
          time: date.time || null,
          origin: 'Notice',
          originIcon: 'file'
        });
      });
    });

    var seen = {};
    entries = entries.filter(function (entry) {
      var key = entry.iso + '|' + entry.title.toLowerCase();
      if (seen[key]) return false;
      seen[key] = true;
      return true;
    });

    entries.sort(function (a, b) {
      if (a.iso !== b.iso) return a.iso < b.iso ? -1 : 1;
      return a.title.localeCompare(b.title);
    });

    return entries.slice(0, 5);
  }

  function renderDeadlines() {
    var list = $('dashDeadlines');
    if (!list) return;
    var entries = collectDeadlines();

    if (!entries.length) {
      list.innerHTML =
        '<li class="empty-state" style="padding:30px 18px">' +
          '<div class="empty-orb">' + icon('calendar') + '</div>' +
          '<h3>No deadlines tracked yet</h3>' +
          '<p>Analyze a notice or add a task with a due date and it will show up here.</p>' +
          '<button class="btn btn-soft btn-sm" type="button" data-demo>' + icon('wand') + '<span>Try the demo</span></button>' +
        '</li>';
      return;
    }

    var today = U.todayISO();
    list.innerHTML = entries.map(function (entry) {
      var date = U.fromISODate(entry.iso);
      var diff = U.dayDiff(entry.iso, today);
      var tone = diff < 0 ? 'is-overdue' : diff <= 3 ? 'is-soon' : '';
      var due = U.dueLabel(entry.iso);

      return '<li class="timeline-item">' +
        '<div class="tl-date ' + tone + '">' +
          '<strong>' + date.getDate() + '</strong>' +
          '<small>' + U.MONTH_SHORT[date.getMonth()] + '</small>' +
        '</div>' +
        '<div class="tl-body">' +
          '<p class="tl-title">' + esc(entry.title) + '</p>' +
          '<div class="tl-meta">' +
            badge(entry.kind, toneForCategory(entry.kind)) +
            '<span class="dot"></span>' +
            '<span>' + esc(entry.origin) + (entry.time ? ' · ' + esc(entry.time) : '') + '</span>' +
          '</div>' +
        '</div>' +
        '<div class="tl-side">' + badge(due.text, due.tone) + '</div>' +
      '</li>';
    }).join('');
  }

  function renderRecent() {
    var list = $('dashRecent');
    if (!list) return;

    if (!state.notices.length) {
      list.innerHTML =
        '<li class="empty-state" style="padding:30px 18px">' +
          '<div class="empty-orb">' + icon('inbox') + '</div>' +
          '<h3>No announcements saved</h3>' +
          '<p>Saved notices appear here so you can re-read them without scrolling back through chats.</p>' +
          '<button class="btn btn-soft btn-sm" type="button" data-goto="analyzer">' + icon('sparkles') + '<span>Analyze a notice</span></button>' +
        '</li>';
      return;
    }

    list.innerHTML = state.notices.slice(0, 4).map(function (notice) {
      var counts = notice.counts || { dates: 0, actions: 0 };
      return '<li>' +
        '<button class="notice-item" type="button" data-action="open-notice" data-id="' + esc(notice.id) + '">' +
          '<span class="notice-icon">' + icon('file') + '</span>' +
          '<span class="notice-body">' +
            '<span class="notice-title">' + esc(notice.title) + '</span>' +
            '<span class="notice-meta">' + esc(U.relativeTime(notice.savedAt)) +
              ' · ' + counts.dates + ' deadline' + (counts.dates === 1 ? '' : 's') +
              ' · ' + counts.actions + ' task' + (counts.actions === 1 ? '' : 's') +
            '</span>' +
          '</span>' +
          icon('arrow-right', 'icon-chev') +
        '</button>' +
      '</li>';
    }).join('');
  }

  function renderProgress() {
    var total = state.tasks.length;
    var done = state.tasks.filter(function (task) { return task.completed; }).length;
    var pct = total ? Math.round((done / total) * 100) : 0;

    var ring = $('progressRing');
    if (ring) ring.style.setProperty('--pct', String(pct));
    $('progressPct').textContent = pct + '%';

    var counts = {};
    pendingTasks().forEach(function (task) {
      var key = CATEGORIES.indexOf(task.category) >= 0 ? task.category : 'General';
      counts[key] = (counts[key] || 0) + 1;
    });

    var rows = CATEGORIES.filter(function (category) { return counts[category]; });
    var legend = $('progressLegend');

    if (!rows.length) {
      legend.innerHTML = '<li style="color:var(--muted-2)">' +
        (total ? 'Everything is done. Nice.' : 'No tasks yet — add one to start tracking.') + '</li>';
      return;
    }

    legend.innerHTML = rows.map(function (category) {
      return '<li>' +
        '<span class="swatch" style="background:' + CATEGORY_COLOR[category] + '"></span>' +
        '<span>' + esc(category) + '</span>' +
        '<span class="legend-count">' + counts[category] + '</span>' +
      '</li>';
    }).join('');
  }

  function renderDashboard() {
    renderStats();
    renderDeadlines();
    renderRecent();
    renderProgress();
  }

  function updateBadges() {
    var pending = pendingTasks().length;
    var taskBadge = $('navTaskBadge');
    taskBadge.textContent = pending;
    taskBadge.hidden = pending === 0;

    var oppBadge = $('navOppBadge');
    oppBadge.textContent = state.opportunities.length;
    oppBadge.hidden = state.opportunities.length === 0;
  }

  /* =======================================================================
     Task manager
     ======================================================================= */
  function taskItemHtml(task) {
    var due = U.dueLabel(task.dueDate);
    var overdue = due.days !== null && due.days < 0 && !task.completed;
    var priorityTone = task.priority === 'High' ? 'rose' : task.priority === 'Low' ? 'slate' : 'indigo';

    return '<article class="task-item' + (task.completed ? ' is-done' : '') + (overdue ? ' is-overdue' : '') + '">' +
      '<button class="task-check" type="button" role="checkbox" aria-checked="' + (task.completed ? 'true' : 'false') + '" ' +
        'aria-label="' + (task.completed ? 'Mark as not done' : 'Mark as done') + '" ' +
        'data-action="toggle-task" data-id="' + esc(task.id) + '">' + icon('check') + '</button>' +
      '<div class="task-body">' +
        '<p class="task-title">' + esc(task.title) + '</p>' +
        '<div class="task-meta">' +
          badge(task.category, toneForCategory(task.category)) +
          badge(due.text, due.tone, 'calendar') +
          badge(task.priority + ' priority', priorityTone) +
        '</div>' +
        (task.source ? '<p class="task-source">From: ' + esc(U.truncate(task.source, 130)) + '</p>' : '') +
      '</div>' +
      '<div class="task-actions">' +
        '<button class="task-del" type="button" aria-label="Delete task" data-action="delete-task" data-id="' + esc(task.id) + '">' + icon('trash') + '</button>' +
      '</div>' +
    '</article>';
  }

  function renderTasks() {
    var total = state.tasks.length;
    var completed = state.tasks.filter(function (task) { return task.completed; }).length;

    $('countAll').textContent = total;
    $('countPending').textContent = total - completed;
    $('countCompleted').textContent = completed;

    qsa('[data-task-filter]').forEach(function (button) {
      button.classList.toggle('is-active', button.getAttribute('data-task-filter') === state.taskFilter);
    });

    var list = state.tasks.filter(function (task) {
      if (state.taskFilter === 'pending') return !task.completed;
      if (state.taskFilter === 'completed') return task.completed;
      return true;
    });

    list = list.slice().sort(function (a, b) {
      if (a.completed !== b.completed) return a.completed ? 1 : -1;
      if (a.dueDate && b.dueDate) return a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0;
      if (a.dueDate) return -1;
      if (b.dueDate) return 1;
      return b.createdAt - a.createdAt;
    });

    var container = $('taskList');

    if (!list.length) {
      var message = state.taskFilter === 'completed'
        ? 'Nothing completed yet. Tick a task off and it will move here.'
        : state.taskFilter === 'pending'
          ? 'No pending tasks. Your list is clear.'
          : 'Your task list is empty. Add one above, or generate tasks from a notice.';

      container.innerHTML = '<div class="empty-state">' +
        '<div class="empty-orb">' + icon('check-square') + '</div>' +
        '<h3>No tasks to show</h3>' +
        '<p>' + esc(message) + '</p>' +
        '<button class="btn btn-soft" type="button" data-goto="analyzer">' + icon('sparkles') + '<span>Generate from a notice</span></button>' +
      '</div>';
      return;
    }

    container.innerHTML = list.map(taskItemHtml).join('');
  }

  function addTask(data, silent) {
    var title = String(data.title == null ? '' : data.title).trim();
    if (!title) {
      if (!silent) toast('Give the task a title first.', 'warn');
      return false;
    }
    if (title.length > 140) title = title.slice(0, 140) + '…';

    var dueDate = null;
    if (data.dueDate) {
      if (U.fromISODate(data.dueDate)) {
        dueDate = data.dueDate;
      } else if (!silent) {
        toast('That due date is not valid, so the task was saved without one.', 'warn');
      }
    }

    var normalized = title.toLowerCase().replace(/\s+/g, ' ');
    var duplicate = state.tasks.some(function (task) {
      return task.title.toLowerCase().replace(/\s+/g, ' ') === normalized &&
        (task.dueDate || null) === dueDate;
    });
    if (duplicate) {
      if (!silent) toast('That task is already on your list.', 'warn');
      return false;
    }

    state.tasks.unshift({
      id: U.uid('task'),
      title: title,
      category: CATEGORIES.indexOf(data.category) >= 0 ? data.category : 'General',
      priority: ['High', 'Medium', 'Low'].indexOf(data.priority) >= 0 ? data.priority : 'Medium',
      dueDate: dueDate,
      completed: false,
      createdAt: Date.now(),
      source: data.source ? String(data.source).slice(0, 400) : null
    });

    persist();
    renderTasks();
    renderDashboard();
    updateBadges();
    if (!silent) toast('Task added to your list.');
    return true;
  }

  function toggleTask(id) {
    var task = state.tasks.filter(function (item) { return item.id === id; })[0];
    if (!task) return;
    task.completed = !task.completed;
    persist();
    renderTasks();
    renderDashboard();
    updateBadges();
    toast(task.completed ? 'Nice — one less thing to worry about.' : 'Task moved back to pending.');
  }

  function deleteTask(id) {
    var before = state.tasks.length;
    state.tasks = state.tasks.filter(function (task) { return task.id !== id; });
    if (state.tasks.length === before) return;
    persist();
    renderTasks();
    renderDashboard();
    updateBadges();
    toast('Task deleted.');
  }

  function clearCompleted() {
    var completed = state.tasks.filter(function (task) { return task.completed; }).length;
    if (!completed) {
      toast('There are no completed tasks to clear.', 'warn');
      return;
    }
    state.tasks = state.tasks.filter(function (task) { return !task.completed; });
    persist();
    renderTasks();
    renderDashboard();
    updateBadges();
    toast(completed + ' completed task' + (completed === 1 ? '' : 's') + ' cleared.');
  }

  /* =======================================================================
     Opportunities
     ======================================================================= */
  function safeUrl(url) {
    if (!url) return null;
    var value = String(url).trim();
    if (!/^https?:\/\//i.test(value)) return null;
    return value;
  }

  function prettyLink(url) {
    return U.truncate(String(url).replace(/^https?:\/\//i, '').replace(/\/$/, ''), 40);
  }

  function oppKey(opp) {
    return [
      opp.type,
      String(opp.organization || '').toLowerCase(),
      String(opp.title || '').toLowerCase(),
      opp.deadline && opp.deadline.iso ? opp.deadline.iso : ''
    ].join('|');
  }

  function oppRowHtml(iconName, label, valueHtml) {
    return '<div class="opp-row">' + icon(iconName) +
      '<span class="label">' + esc(label) + '</span>' +
      '<span class="value">' + valueHtml + '</span></div>';
  }

  function oppMissing(text) {
    return '<span class="is-missing">' + esc(text || 'Not specified in the notice') + '</span>';
  }

  function oppRowsHtml(opp) {
    var rows = '';

    rows += oppRowHtml('building', 'Organization', opp.organization ? esc(opp.organization) : oppMissing());
    rows += oppRowHtml('users', 'Role', opp.role ? esc(opp.role) : oppMissing());
    rows += oppRowHtml('cap', 'Eligibility', opp.eligibility ? esc(opp.eligibility) : oppMissing());

    var deadlineHtml;
    if (opp.deadline && opp.deadline.iso) {
      var due = U.dueLabel(opp.deadline.iso);
      deadlineHtml = esc(U.formatDate(opp.deadline.iso)) +
        (opp.deadline.time ? ' · ' + esc(opp.deadline.time) : '') +
        ' ' + badge(due.text, due.tone);
    } else {
      deadlineHtml = oppMissing('No deadline in the notice');
    }
    rows += oppRowHtml('calendar', 'Deadline', deadlineHtml);

    if (opp.amount) rows += oppRowHtml('trend', 'Stipend', esc(opp.amount));
    if (opp.mode) rows += oppRowHtml('target', 'Mode', esc(opp.mode));

    var url = safeUrl(opp.link);
    var linkHtml = url
      ? '<a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + esc(prettyLink(url)) + '</a>'
      : oppMissing('No application link in the notice');
    rows += oppRowHtml('link', 'Apply', linkHtml);

    return rows;
  }

  function oppCardHtml(opp, options) {
    var opts = options || {};
    var typeLabel = opp.label || 'Opportunity';

    var footer;
    if (opts.mode === 'result') {
      footer = '<div class="opp-foot">' +
        '<span style="font-size:11.5px;color:var(--muted-2)">Detected in this notice</span>' +
        '<button class="mini-btn" type="button" data-action="track-opp" data-index="' + opts.index + '">' +
          icon('plus') + 'Track</button>' +
      '</div>';
    } else {
      footer = '<div class="opp-foot">' +
        '<span style="font-size:11.5px;color:var(--muted-2)">' +
          esc(opp.sourceTitle ? 'From “' + U.truncate(opp.sourceTitle, 34) + '”' : 'Saved opportunity') +
        '</span>' +
        '<button class="task-del" type="button" aria-label="Remove opportunity" data-action="delete-opp" data-id="' + esc(opp.id) + '">' +
          icon('trash') +
        '</button>' +
      '</div>';
    }

    return '<article class="opp-card" data-type="' + esc(opp.type) + '">' +
      '<div class="opp-head">' +
        '<span class="opp-type">' + esc(typeLabel) + '</span>' +
      '</div>' +
      '<div>' +
        '<h3 class="opp-title">' + esc(opp.title) + '</h3>' +
        (opp.evidence ? '<p class="opp-sub">' + esc(U.truncate(opp.evidence, 96)) + '</p>' : '') +
      '</div>' +
      '<div class="opp-rows">' + oppRowsHtml(opp) + '</div>' +
      footer +
    '</article>';
  }

  function renderOpportunities() {
    qsa('[data-opp-filter]').forEach(function (button) {
      button.classList.toggle('is-active', button.getAttribute('data-opp-filter') === state.oppFilter);
    });

    var list = state.opportunities.filter(function (opp) {
      return state.oppFilter === 'all' || opp.type === state.oppFilter;
    });

    var grid = $('oppGrid');

    if (!list.length) {
      var message = state.opportunities.length
        ? 'Nothing saved in this category yet.'
        : 'Analyze a notice with an internship, placement, scholarship or event and track it here.';
      grid.innerHTML = '<div class="empty-state">' +
        '<div class="empty-orb">' + icon('briefcase') + '</div>' +
        '<h3>' + (state.opportunities.length ? 'No matches in this filter' : 'No opportunities tracked yet') + '</h3>' +
        '<p>' + esc(message) + '</p>' +
        '<button class="btn btn-soft" type="button" data-demo>' + icon('wand') + '<span>Try the demo</span></button>' +
      '</div>';
      return;
    }

    grid.innerHTML = list.map(function (opp) { return oppCardHtml(opp); }).join('');
  }

  function trackOpportunity(opp, sourceTitle, silent) {
    var key = oppKey(opp);
    var exists = state.opportunities.some(function (saved) { return oppKey(saved) === key; });
    if (exists) {
      if (!silent) toast('That opportunity is already in your tracker.', 'warn');
      return false;
    }

    state.opportunities.unshift({
      id: U.uid('opp'),
      type: opp.type,
      label: opp.label || 'Opportunity',
      title: opp.title,
      organization: opp.organization || null,
      role: opp.role || null,
      eligibility: opp.eligibility || null,
      link: opp.link || null,
      deadline: opp.deadline && opp.deadline.iso ? { iso: opp.deadline.iso, time: opp.deadline.time || null } : null,
      amount: opp.amount || null,
      mode: opp.mode || null,
      evidence: opp.evidence || null,
      sourceTitle: sourceTitle || null,
      savedAt: Date.now()
    });

    persist();
    renderOpportunities();
    updateBadges();
    if (!silent) toast('Opportunity saved to your tracker.');
    return true;
  }

  function deleteOpportunity(id) {
    var before = state.opportunities.length;
    state.opportunities = state.opportunities.filter(function (opp) { return opp.id !== id; });
    if (state.opportunities.length === before) return;
    persist();
    renderOpportunities();
    updateBadges();
    toast('Opportunity removed.');
  }

  /* =======================================================================
     Library
     ======================================================================= */
  function renderLibrary() {
    var grid = $('libraryGrid');

    if (!state.notices.length) {
      grid.innerHTML = '<div class="empty-state">' +
        '<div class="empty-orb">' + icon('bookmark') + '</div>' +
        '<h3>No saved notices yet</h3>' +
        '<p>Analyze an announcement and press “Save notice”. It stays in this browser, even after a refresh.</p>' +
        '<button class="btn btn-soft" type="button" data-goto="analyzer">' + icon('sparkles') + '<span>Analyze a notice</span></button>' +
      '</div>';
      return;
    }

    grid.innerHTML = state.notices.map(function (notice) {
      var counts = notice.counts || { dates: 0, actions: 0, opportunities: 0 };
      return '<article class="lib-card">' +
        '<div class="lib-top">' +
          '<h3 class="lib-title">' + esc(notice.title) + '</h3>' +
          '<span class="lib-time">' + esc(U.relativeTime(notice.savedAt)) + '</span>' +
        '</div>' +
        '<p class="lib-excerpt">' + esc(U.truncate(notice.text.replace(/\s+/g, ' '), 185)) + '</p>' +
        '<div class="task-meta">' +
          badge(counts.dates + (counts.dates === 1 ? ' deadline' : ' deadlines'), 'indigo', 'calendar') +
          badge(counts.actions + (counts.actions === 1 ? ' task' : ' tasks'), 'amber', 'check-square') +
          (counts.opportunities ? badge(counts.opportunities + ' opp.', 'green', 'briefcase') : '') +
        '</div>' +
        '<div class="lib-foot">' +
          '<button class="mini-btn" type="button" data-action="open-notice" data-id="' + esc(notice.id) + '">' +
            icon('sparkles') + 'Open &amp; re-analyze</button>' +
          '<button class="link-btn link-btn--muted" type="button" data-action="delete-notice" data-id="' + esc(notice.id) + '">Delete</button>' +
        '</div>' +
      '</article>';
    }).join('');
  }

  function saveNotice(title, text, result, silent) {
    var existing = state.notices.filter(function (notice) { return notice.text === text; })[0];
    if (existing) {
      if (!silent) toast('This notice is already saved in your library.', 'warn');
      return existing;
    }

    var fallbackTitle = X.splitSentences(text)[0] || 'Untitled notice';
    var notice = {
      id: U.uid('note'),
      title: String(title || U.truncate(fallbackTitle, 64)),
      text: text,
      savedAt: Date.now(),
      counts: {
        dates: result.dates.length,
        actions: result.actionItems.length,
        opportunities: result.opportunities.length
      },
      dates: result.dates.map(function (date) {
        return { iso: date.iso, kind: date.kind, time: date.time, raw: date.raw };
      })
    };

    state.notices.unshift(notice);
    persist();
    renderLibrary();
    renderDashboard();
    updateBadges();
    if (!silent) toast('Notice saved. It will still be here after a refresh.');
    return notice;
  }

  function deleteNotice(id) {
    var before = state.notices.length;
    state.notices = state.notices.filter(function (notice) { return notice.id !== id; });
    if (state.notices.length === before) return;
    persist();
    renderLibrary();
    renderDashboard();
    updateBadges();
    toast('Notice removed from your library.');
  }

  function openNotice(id) {
    var notice = state.notices.filter(function (item) { return item.id === id; })[0];
    if (!notice) return;
    $('noticeInput').value = notice.text;
    updateCharCount();
    go('analyzer');
    analyzeCurrent(true);
  }

  /* =======================================================================
     Notice analyzer
     ======================================================================= */
  var HL_RE = /(\b(?:deadline|deadlines|last date|submit|submission|register|registration|apply|application|applications|mandatory|compulsory|must|required|important|urgent|exam|examination|test|viva|quiz|assessment|fee|fees|fine|penalty|stipend|salary|package|eligibility|eligible|cgpa|gpa|percentage|aggregate|criteria|internship|placement|scholarship|fellowship|hiring|closing|closes|due|link|portal|form|venue|auditorium|attendance)\b)/gi;

  /** Escape first, then wrap the words that made the sentence matter. */
  function highlight(text) {
    return String(text == null ? '' : text).split(HL_RE).map(function (part, index) {
      return index % 2 === 1 ? '<mark class="hl">' + esc(part) + '</mark>' : esc(part);
    }).join('');
  }

  function summaryCardHtml(result) {
    var stats = result.stats;
    var pills =
      '<span class="pill">' + icon('calendar') + result.dates.length + ' deadlines</span>' +
      '<span class="pill">' + icon('check-square') + result.actionItems.length + ' action items</span>' +
      '<span class="pill">' + icon('briefcase') + result.opportunities.length + ' opportunities</span>';

    if (result.invalidDates.length) {
      pills += '<span class="pill pill--warn">' + icon('alert') + result.invalidDates.length + ' unreadable date' +
        (result.invalidDates.length === 1 ? '' : 's') + '</span>';
    }

    return '<article class="card card-pad result-card">' +
      '<div class="result-head">' +
        '<span class="result-icon">' + icon('sparkles') + '</span>' +
        '<div class="result-head-text">' +
          '<h2>What this notice says</h2>' +
          '<p>' + stats.words + ' words · ' + stats.sentences + ' sentences · read on your device</p>' +
        '</div>' +
        '<div class="result-head-actions">' +
          '<button class="btn btn-ghost btn-sm" type="button" data-action="save-notice">' +
            icon('bookmark') + '<span>Save notice</span></button>' +
        '</div>' +
      '</div>' +
      '<p class="summary-text">' + esc(result.summary.text) + '</p>' +
      '<div class="result-pills">' + pills + '</div>' +
    '</article>';
  }

  function keyCardHtml(result) {
    var body;
    if (!result.keySentences.length) {
      body = '<p class="summary-text" style="color:var(--muted)">No sentence scored high enough to call out. That usually means the notice is short or purely informational.</p>';
    } else {
      body = '<ul class="key-list">' + result.keySentences.map(function (item, index) {
        return '<li>' +
          '<span class="key-rank">' + (index + 1) + '</span>' +
          '<div>' +
            '<p class="key-text">' + highlight(item.text) + '</p>' +
            (item.labels.length
              ? '<div class="tag-row">' + item.labels.map(function (label) {
                  return '<span class="tag">' + esc(label) + '</span>';
                }).join('') + '</div>'
              : '') +
          '</div>' +
        '</li>';
      }).join('') + '</ul>';
    }

    return '<article class="card card-pad result-card">' +
      '<div class="result-head">' +
        '<span class="result-icon">' + icon('target') + '</span>' +
        '<div class="result-head-text">' +
          '<h2>Sentences that matter</h2>' +
          '<p>Ranked by deadline, obligation and money keywords.</p>' +
        '</div>' +
      '</div>' +
      body +
    '</article>';
  }

  function deadlineCardHtml(result) {
    var body;

    if (!result.dates.length) {
      body = '<p class="summary-text" style="color:var(--muted)">No date was found in this text. CampusPulse leaves deadlines empty rather than guessing one — add it yourself if you know it.</p>';
    } else {
      body = '<div class="dl-table">' + result.dates.map(function (date) {
        var parsed = U.fromISODate(date.iso);
        var weekday = parsed ? U.DAY_SHORT[parsed.getDay()] : '';
        return '<div class="dl-row">' +
          '<div class="dl-date">' +
            '<strong>' + esc(U.formatDate(date.iso)) + '</strong>' +
            '<small>' + esc(weekday) + (date.inferredYear ? ' · year assumed' : '') + '</small>' +
          '</div>' +
          '<div class="dl-time' + (date.time ? '' : ' is-empty') + '">' + esc(date.time || '—') + '</div>' +
          '<div>' + badge(date.kind, toneForCategory(date.kind)) + '</div>' +
          '<div class="dl-source">' + esc(U.truncate(date.sentence || date.raw, 96)) + '</div>' +
          '<div class="dl-action">' +
            '<button class="mini-btn" type="button" data-action="deadline-task" data-iso="' + esc(date.iso) + '" data-kind="' + esc(date.kind) + '">' +
              icon('plus') + 'Task</button>' +
          '</div>' +
        '</div>';
      }).join('') + '</div>';
    }

    if (result.invalidDates.length) {
      var raws = result.invalidDates.map(function (date) { return date.raw; }).join(', ');
      body += '<div class="warn-box">' + icon('alert') +
        '<span><strong>Ignored:</strong> ' + esc(raws) + ' — not a real calendar date, so it was not added anywhere.</span>' +
      '</div>';
    }

    return '<article class="card card-pad result-card">' +
      '<div class="result-head">' +
        '<span class="result-icon result-icon--amber">' + icon('calendar') + '</span>' +
        '<div class="result-head-text">' +
          '<h2>Deadlines</h2>' +
          '<p>Only dates written in the text. Nothing is invented.</p>' +
        '</div>' +
      '</div>' +
      body +
    '</article>';
  }

  function actionCardHtml(result) {
    var body;
    if (!result.actionItems.length) {
      body = '<p class="summary-text" style="color:var(--muted)">No direct instruction was detected. If the notice asks you to do something in unusual wording, add the task manually.</p>';
    } else {
      body = '<ul class="action-list">' + result.actionItems.map(function (item, index) {
        var due = U.dueLabel(item.dueDate);
        return '<li class="action-item">' +
          '<span class="action-num">' + (index + 1) + '</span>' +
          '<div class="action-body">' +
            '<p class="action-title">' + esc(item.title) + '</p>' +
            '<div class="action-meta">' +
              badge(item.category, toneForCategory(item.category)) +
              badge(due.text, due.tone, 'calendar') +
              badge(item.priority + ' priority', item.priority === 'High' ? 'rose' : item.priority === 'Low' ? 'slate' : 'indigo') +
            '</div>' +
          '</div>' +
          '<div class="action-side">' +
            '<button class="mini-btn" type="button" data-action="add-action" data-index="' + index + '">' +
              icon('plus') + 'Add</button>' +
          '</div>' +
        '</li>';
      }).join('') + '</ul>';
    }

    return '<article class="card card-pad result-card">' +
      '<div class="result-head">' +
        '<span class="result-icon result-icon--teal">' + icon('check-square') + '</span>' +
        '<div class="result-head-text">' +
          '<h2>Action items</h2>' +
          '<p>Turn each one into a task with its due date.</p>' +
        '</div>' +
        (result.actionItems.length
          ? '<div class="result-head-actions"><button class="btn btn-soft btn-sm" type="button" data-action="add-all-actions">' +
              icon('plus') + '<span>Add all ' + result.actionItems.length + '</span></button></div>'
          : '') +
      '</div>' +
      body +
    '</article>';
  }

  function oppResultCardHtml(result) {
    if (!result.opportunities.length) return '';
    return '<article class="card card-pad result-card">' +
      '<div class="result-head">' +
        '<span class="result-icon result-icon--green">' + icon('briefcase') + '</span>' +
        '<div class="result-head-text">' +
          '<h2>Opportunities</h2>' +
          '<p>Missing details are shown as missing, not filled in.</p>' +
        '</div>' +
      '</div>' +
      '<div class="opp-grid">' + result.opportunities.map(function (opp, index) {
        return oppCardHtml(opp, { mode: 'result', index: index });
      }).join('') + '</div>' +
    '</article>';
  }

  function renderResults(result) {
    var empty = $('resultsEmpty');
    if (empty) empty.hidden = true;
    $('resultsMount').innerHTML =
      summaryCardHtml(result) +
      keyCardHtml(result) +
      deadlineCardHtml(result) +
      actionCardHtml(result) +
      oppResultCardHtml(result);
  }

  function updateCharCount() {
    var textarea = $('noticeInput');
    var value = textarea.value;
    $('charCount').textContent = value.length + ' chars';
    $('inputHint').textContent = value.trim()
      ? U.wordCount(value) + ' words · processed locally'
      : 'Nothing leaves your browser.';
  }

  function analyzeCurrent(silent) {
    var textarea = $('noticeInput');
    var text = textarea.value;

    if (!text.trim()) {
      toast('Paste an announcement first — there is nothing to analyze yet.', 'warn');
      textarea.focus();
      return;
    }

    var result = X.analyzeNotice(text);
    if (!result.ok) {
      toast(result.message, 'warn');
      textarea.focus();
      return;
    }

    state.lastResult = result;
    state.lastText = text;
    renderResults(result);

    if (!silent) {
      var parts = [];
      if (result.dates.length) parts.push(result.dates.length + ' deadline' + (result.dates.length === 1 ? '' : 's'));
      if (result.actionItems.length) parts.push(result.actionItems.length + ' action item' + (result.actionItems.length === 1 ? '' : 's'));
      if (result.opportunities.length) parts.push(result.opportunities.length + ' opportunit' + (result.opportunities.length === 1 ? 'y' : 'ies'));
      toast(parts.length
        ? 'Analyzed — found ' + parts.join(', ') + '.'
        : 'Analyzed. No deadlines or action items were found in this text.');
    }

    if (window.innerWidth < 1180) {
      var column = $('resultsCol');
      if (column && column.scrollIntoView) column.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function clearInput() {
    $('noticeInput').value = '';
    updateCharCount();
    state.lastResult = null;
    state.lastText = '';
    $('resultsMount').innerHTML = '';
    $('resultsEmpty').hidden = false;
    $('noticeInput').focus();
  }

  function loadSample(id) {
    var sample = D.byId(id) || D.all[0];
    if (!sample) return;
    $('noticeInput').value = sample.text;
    updateCharCount();
    analyzeCurrent();
  }

  function markAdded(button) {
    if (!button) return;
    button.classList.add('is-added');
    button.innerHTML = icon('check') + 'Added';
    button.disabled = true;
  }

  function runDemo() {
    var sample = D.all[0];
    $('noticeInput').value = sample.text;
    updateCharCount();
    go('analyzer');

    var result = X.analyzeNotice(sample.text);
    if (!result.ok) {
      toast(result.message, 'warn');
      return;
    }

    state.lastResult = result;
    state.lastText = sample.text;
    renderResults(result);

    saveNotice(sample.title, sample.text, result, true);

    var saveButton = document.querySelector('[data-action="save-notice"]');
    if (saveButton) {
      saveButton.classList.add('is-added');
      saveButton.innerHTML = icon('check') + '<span>Saved</span>';
      saveButton.disabled = true;
    }

    var addedTasks = 0;
    result.actionItems.forEach(function (item) {
      if (addTask({
        title: item.title,
        dueDate: item.dueDate,
        category: item.category,
        priority: item.priority,
        source: item.source
      }, true)) addedTasks++;
    });

    var addedOpps = 0;
    result.opportunities.forEach(function (opp) {
      if (trackOpportunity(opp, sample.title, true)) addedOpps++;
    });

    renderAll();

    if (addedTasks || addedOpps) {
      toast('Demo loaded: ' + addedTasks + ' task' + (addedTasks === 1 ? '' : 's') +
        ' and ' + addedOpps + ' opportunit' + (addedOpps === 1 ? 'y' : 'ies') + ' saved.');
    } else {
      toast('Demo notice analyzed. Those tasks are already on your list.');
    }
  }

  /* =======================================================================
     Events
     ======================================================================= */
  function showTaskError(message) {
    var box = $('taskError');
    box.textContent = message;
    box.hidden = false;
  }

  function hideTaskError() {
    var box = $('taskError');
    box.hidden = true;
    box.textContent = '';
  }

  function handleAction(action) {
    var name = action.getAttribute('data-action');
    var id = action.getAttribute('data-id');
    var index = Number(action.getAttribute('data-index'));
    var result = state.lastResult;

    if (name === 'clear-input') return clearInput();
    if (name === 'toggle-task') return toggleTask(id);
    if (name === 'delete-task') return deleteTask(id);
    if (name === 'clear-completed') return clearCompleted();
    if (name === 'delete-opp') return deleteOpportunity(id);
    if (name === 'delete-notice') return deleteNotice(id);
    if (name === 'open-notice') return openNotice(id);
    if (name === 'analyze') return analyzeCurrent();

    if (name === 'save-notice') {
      if (!result) return toast('Analyze a notice first.', 'warn');
      var alreadySaved = state.notices.some(function (notice) { return notice.text === state.lastText; });
      saveNotice(null, state.lastText, result, alreadySaved);
      if (!alreadySaved) {
        action.classList.add('is-added');
        action.innerHTML = icon('check') + '<span>Saved</span>';
        action.disabled = true;
      }
      return;
    }

    if (name === 'add-action') {
      if (!result || !result.actionItems[index]) return;
      var item = result.actionItems[index];
      var added = addTask({
        title: item.title,
        dueDate: item.dueDate,
        category: item.category,
        priority: item.priority,
        source: item.source
      });
      if (added) markAdded(action);
      return;
    }

    if (name === 'add-all-actions') {
      if (!result) return;
      var count = 0;
      result.actionItems.forEach(function (entry) {
        if (addTask({
          title: entry.title,
          dueDate: entry.dueDate,
          category: entry.category,
          priority: entry.priority,
          source: entry.source
        }, true)) count++;
      });
      qsa('[data-action="add-action"]').forEach(markAdded);
      toast(count
        ? count + ' task' + (count === 1 ? '' : 's') + ' added to your list.'
        : 'Those tasks are already on your list.', count ? null : 'warn');
      return;
    }

    if (name === 'deadline-task') {
      var iso = action.getAttribute('data-iso');
      var kind = action.getAttribute('data-kind') || 'Deadline';
      var label = kind === 'General' ? 'Deadline' : kind;
      var created = addTask({
        title: label + ' — ' + U.formatDate(iso),
        dueDate: iso,
        category: CATEGORIES.indexOf(kind) >= 0 ? kind : 'General',
        priority: 'High',
        source: 'Deadline extracted from a notice'
      });
      if (created) markAdded(action);
      return;
    }

    if (name === 'track-opp') {
      if (!result || !result.opportunities[index]) return;
      var title = X.splitSentences(state.lastText)[0] || null;
      var tracked = trackOpportunity(result.opportunities[index], title, false);
      if (tracked) markAdded(action);
      return;
    }
  }

  function onClick(event) {
    var target = event.target;
    if (!target || !target.closest) return;

    var goto = target.closest('[data-goto]');
    if (goto) {
      event.preventDefault();
      go(goto.getAttribute('data-goto'));
      return;
    }

    if (target.closest('[data-demo]')) {
      event.preventDefault();
      runDemo();
      return;
    }

    var sample = target.closest('[data-sample]');
    if (sample) {
      event.preventDefault();
      loadSample(sample.getAttribute('data-sample'));
      return;
    }

    var taskFilter = target.closest('[data-task-filter]');
    if (taskFilter) {
      state.taskFilter = taskFilter.getAttribute('data-task-filter');
      renderTasks();
      return;
    }

    var oppFilter = target.closest('[data-opp-filter]');
    if (oppFilter) {
      state.oppFilter = oppFilter.getAttribute('data-opp-filter');
      renderOpportunities();
      return;
    }

    var action = target.closest('[data-action]');
    if (action) {
      event.preventDefault();
      handleAction(action);
    }
  }

  function bindEvents() {
    document.addEventListener('click', onClick);

    $('taskForm').addEventListener('submit', function (event) {
      event.preventDefault();
      var titleInput = $('taskTitle');
      var title = titleInput.value.trim();
      if (!title) {
        showTaskError('Please describe the task before adding it.');
        titleInput.focus();
        return;
      }
      var due = $('taskDue').value;
      if (due && !U.fromISODate(due)) {
        showTaskError('That due date is not a real date. Pick another day or leave it empty.');
        return;
      }
      hideTaskError();
      if (addTask({
        title: title,
        dueDate: due,
        category: $('taskCategory').value,
        priority: $('taskPriority').value
      })) {
        titleInput.value = '';
        $('taskDue').value = '';
        titleInput.focus();
      }
    });

    $('taskTitle').addEventListener('input', hideTaskError);

    $('noticeInput').addEventListener('input', updateCharCount);
    $('noticeInput').addEventListener('keydown', function (event) {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        analyzeCurrent();
      }
    });

    $('analyzeBtn').addEventListener('click', function () { analyzeCurrent(); });
    $('clearInputBtn').addEventListener('click', clearInput);
    $('clearCompletedBtn').addEventListener('click', clearCompleted);

    $('menuBtn').addEventListener('click', function () {
      if ($('sidebar').classList.contains('is-open')) closeSidebar();
      else openSidebar();
    });

    $('scrim').addEventListener('click', closeSidebar);

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') closeSidebar();
    });

    window.addEventListener('resize', function () {
      if (window.innerWidth > 900) closeSidebar();
    });
  }

  /* =======================================================================
     Boot
     ======================================================================= */
  function renderSamples() {
    $('sampleChips').innerHTML = D.all.map(function (sample) {
      return '<button class="chip" type="button" data-sample="' + esc(sample.id) + '">' +
        icon('file') + '<span>' + esc(sample.label) + '</span>' +
      '</button>';
    }).join('');
  }

  function setStaticLabels() {
    var now = new Date();
    var hour = now.getHours();
    $('greeting').textContent = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
    $('topbarDate').textContent = U.formatLongDate(now);
  }

  function renderAll() {
    renderDashboard();
    renderTasks();
    renderOpportunities();
    renderLibrary();
    updateBadges();
  }

  function init() {
    state.tasks = S.loadTasks();
    state.notices = S.loadNotices();
    state.opportunities = S.loadOpportunities();

    setStaticLabels();
    renderSamples();
    bindEvents();
    updateCharCount();
    renderAll();
    go('dashboard');

    if (!S.available) {
      toast('This browser blocked local storage, so changes will not survive a refresh.', 'warn');
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
