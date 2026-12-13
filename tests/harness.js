/* =========================================================================
   tests/harness.js
   A tiny DOM + localStorage shim. It is deliberately minimal: it lets the
   real app.js run in Node so we can catch runtime errors, broken element
   lookups and wrong persistence, without installing a browser or jsdom.
   ========================================================================= */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

function makeClassList() {
  const set = new Set();
  return {
    add() { for (const c of arguments) set.add(c); },
    remove() { for (const c of arguments) set.delete(c); },
    contains(c) { return set.has(c); },
    toggle(c, force) {
      const on = force === undefined ? !set.has(c) : Boolean(force);
      if (on) set.add(c); else set.delete(c);
      return on;
    },
    toString() { return Array.from(set).join(' '); }
  };
}

function makeElement(tag, id) {
  const el = {
    tagName: String(tag || 'div').toUpperCase(),
    id: id || null,
    className: '',
    textContent: '',
    value: '',
    hidden: false,
    disabled: false,
    checked: false,
    children: [],
    parentNode: null,
    attributes: {},
    listeners: {},
    _html: '',
    style: { setProperty() {}, removeProperty() {} },
    classList: makeClassList(),
    get innerHTML() { return this._html; },
    set innerHTML(value) { this._html = String(value); this.children = []; },
    addEventListener(type, handler) {
      (this.listeners[type] = this.listeners[type] || []).push(handler);
    },
    removeEventListener() {},
    dispatch(type, event) {
      (this.listeners[type] || []).forEach((fn) => fn(event || { preventDefault() {} }));
    },
    appendChild(child) { child.parentNode = this; this.children.push(child); return child; },
    removeChild(child) {
      const index = this.children.indexOf(child);
      if (index >= 0) this.children.splice(index, 1);
      child.parentNode = null;
      return child;
    },
    setAttribute(name, value) { this.attributes[name] = String(value); },
    getAttribute(name) { return this.attributes[name] === undefined ? null : this.attributes[name]; },
    removeAttribute(name) { delete this.attributes[name]; },
    closest() { return null; },
    querySelectorAll() { return []; },
    querySelector() { return null; },
    scrollIntoView() {},
    focus() {},
    blur() {},
    contains() { return false; }
  };
  return el;
}

function createLocalStorage() {
  const store = new Map();
  return {
    _store: store,
    getItem(key) { return store.has(String(key)) ? store.get(String(key)) : null; },
    setItem(key, value) { store.set(String(key), String(value)); },
    removeItem(key) { store.delete(String(key)); },
    clear() { store.clear(); },
    get length() { return store.size; }
  };
}

/**
 * Boot a fresh copy of the app against the real index.html ids.
 * Returns handles the tests need.
 */
function boot(options) {
  const opts = options || {};
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

  const elements = new Map();
  const idMatches = html.matchAll(/\bid="([^"]+)"/g);
  for (const match of idMatches) {
    elements.set(match[1], makeElement('div', match[1]));
  }

  const views = Array.from(html.matchAll(/data-view="([^"]+)"/g), (m) => {
    const el = makeElement('section');
    el.setAttribute('data-view', m[1]);
    return el;
  });

  const navItems = Array.from(html.matchAll(/data-goto="([^"]+)"/g), (m) => {
    const el = makeElement('button');
    el.setAttribute('data-goto', m[1]);
    return el;
  });

  const documentListeners = {};
  const document = {
    readyState: 'complete',
    title: '',
    documentElement: makeElement('html'),
    body: makeElement('body'),
    getElementById(id) { return elements.get(id) || null; },
    createElement(tag) { return makeElement(tag); },
    querySelectorAll(selector) {
      if (selector === '.view') return views;
      if (selector === '.nav-item') return navItems;
      return [];
    },
    querySelector() { return null; },
    addEventListener(type, handler) {
      (documentListeners[type] = documentListeners[type] || []).push(handler);
    },
    dispatch(type, event) {
      (documentListeners[type] || []).forEach((fn) => fn(event));
    }
  };

  const localStorage = createLocalStorage();
  if (opts.seed) {
    for (const pair of opts.seed) localStorage.setItem(pair[0], pair[1]);
  }
  const savedGlobals = {
    window: global.window,
    document: global.document,
    localStorage: global.localStorage,
    setTimeout: global.setTimeout,
    location: global.location
  };

  global.window = global;
  global.addEventListener = () => {};
  global.removeEventListener = () => {};
  global.document = document;
  global.localStorage = localStorage;
  global.location = { href: 'http://localhost/', reload() {} };
  global.innerWidth = opts.width || 1440;
  global.scrollY = 0;
  global.scrollTo = () => {};
  // Toasts schedule a 3.8s dismissal; run timers immediately so tests stay fast.
  global.setTimeout = (fn) => { if (typeof fn === 'function') fn(); return 0; };
  global.clearTimeout = () => {};

  const modulePaths = ['js/utils.js', 'js/extract.js', 'js/data.js', 'js/storage.js', 'js/app.js'];
  for (const modulePath of modulePaths) {
    delete require.cache[require.resolve(path.join(ROOT, modulePath))];
    require(path.join(ROOT, modulePath));
  }

  function restore() {
    global.window = savedGlobals.window;
    global.document = savedGlobals.document;
    global.localStorage = savedGlobals.localStorage;
    global.setTimeout = savedGlobals.setTimeout;
    global.location = savedGlobals.location;
  }

  /** Build a clickable stub so we can drive data-action buttons. */
  function clickable(attrs) {
    const el = makeElement('button');
    Object.keys(attrs || {}).forEach((key) => el.setAttribute(key, attrs[key]));
    el.closest = function (selector) {
      const match = /^\[([a-z-]+)(?:="([^"]*)")?\]$/.exec(selector);
      if (!match) return null;
      const key = match[1];
      if (el.getAttribute(key) === null) return null;
      if (match[2] !== undefined && el.getAttribute(key) !== match[2]) return null;
      return el;
    };
    return el;
  }

  function click(attrs) {
    const target = clickable(attrs);
    document.dispatch('click', { target, preventDefault() {} });
    return target;
  }

  function element(id) {
    const el = elements.get(id);
    if (!el) throw new Error('Missing element in index.html: #' + id);
    return el;
  }

  function readStore(key) {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : [];
  }

  return {
    document,
    elements,
    views,
    localStorage,
    element,
    click,
    clickable,
    readStore,
    restore,
    api: {
      utils: global.CPUtils,
      extract: global.CampusPulseExtract,
      storage: global.CPStorage,
      samples: global.CPSamples
    }
  };
}

module.exports = { boot, ROOT };
