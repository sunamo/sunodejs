"use strict";
// JavaScript that runs inside the pages of the internal browser. Kept as text: the package compiles without the DOM types.
Object.defineProperty(exports, "__esModule", { value: true });
exports.GUARD_OFF_SCRIPT = exports.GUARD_SCRIPT = exports.ELEMENT_ACTIONS = exports.SNAPSHOT_SCRIPT = void 0;
/** Returns { url, title, text, elements } and remembers the elements in `window.__sgElements` under their ids. */
exports.SNAPSHOT_SCRIPT = `(() => {
  const found = [];
  window.__sgElements = found;
  const SELECTOR = 'a[href],button,input,textarea,select,summary,[role=button],[role=checkbox],[role=radio],[role=option],[role=combobox],[contenteditable=""],[contenteditable=true],[onclick]';
  const clean = (s, max) => String(s || '').replace(/\\s+/g, ' ').trim().slice(0, max);
  const shown = (el) => {
    const r = el.getBoundingClientRect();
    const s = el.ownerDocument.defaultView.getComputedStyle(el);
    return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.display !== 'none';
  };
  // Fields that only robots fill in (honeypots) are never offered to the AI.
  const trap = (el) => el.closest('[aria-hidden=true]') || el.tabIndex === -1 || /(^|[\\[_-])hp[_-]|honeypot/i.test((el.name || '') + ' ' + (el.id || ''));
  const labelOf = (el) => {
    const parts = [el.getAttribute('aria-label')];
    if (el.labels) for (const l of el.labels) parts.push(l.innerText);
    const by = el.getAttribute('aria-labelledby');
    if (by) for (const id of by.split(' ')) parts.push(el.getRootNode().getElementById?.(id)?.innerText);
    if (!parts.some(Boolean)) parts.push(el.getAttribute('placeholder'), el.tagName === 'INPUT' && /submit|button/.test(el.type) ? el.value : el.innerText, el.getAttribute('title'), el.name, el.id);
    if (el.type === 'file' || el.type === 'checkbox' || el.type === 'radio') parts.push(el.parentElement?.innerText);
    if (el.required) parts.push('(required)');
    return clean([...new Set(parts.filter(Boolean))].join(' | '), 200);
  };
  const valueOf = (el) => {
    if (el.type === 'password') return el.value ? '(filled)' : '';
    if (el.type === 'checkbox' || el.type === 'radio') return el.checked ? 'checked' : 'not checked';
    if (el.type === 'file') return clean([...el.files].map((f) => f.name).join(', '), 200);
    if (el.tagName === 'SELECT') return clean(el.selectedOptions[0]?.text, 80) + ' [options: ' + clean([...el.options].map((o) => o.text.trim()).join(' / '), 500) + ']';
    if (el.tagName === 'A') return clean(el.href, 200);
    return clean(el.value ?? (el.isContentEditable ? el.innerText : ''), 300);
  };
  const walk = (root) => {
    for (const el of root.querySelectorAll('*')) {
      if (el.shadowRoot) walk(el.shadowRoot);
      if (el.tagName === 'IFRAME') { try { if (el.contentDocument) walk(el.contentDocument); } catch (e) { console.debug('cross-origin frame', e); } }
      if (found.length >= 250 || !el.matches(SELECTOR) || el.type === 'hidden' || el.disabled) continue;
      // A file input is often visually hidden behind a drop zone, so it is offered even then.
      if (el.type !== 'file' && (trap(el) || !shown(el))) continue;
      found.push(el);
    }
  };
  walk(document);
  return {
    url: location.href,
    title: document.title,
    text: (document.body?.innerText || '').replace(/\\n{3,}/g, '\\n\\n').slice(0, 7000),
    elements: found.map((el, i) => ({ id: i + 1, tag: el.tagName.toLowerCase() + (el.tagName === 'INPUT' ? ':' + el.type : ''), label: labelOf(el), value: valueOf(el) })),
  };
})()`;
/** Function declarations for `Runtime.callFunctionOn` / `evaluate` on a remembered element; each returns "" or the reason it cannot be done. */
exports.ELEMENT_ACTIONS = `({
  get(id) { const el = window.__sgElements?.[id - 1]; return el && el.isConnected ? el : null; },
  setValue(el, value) {
    let proto = Object.getPrototypeOf(el);
    while (proto && !Object.getOwnPropertyDescriptor(proto, 'value')) proto = Object.getPrototypeOf(proto);
    const setter = proto && Object.getOwnPropertyDescriptor(proto, 'value').set;
    if (setter) setter.call(el, value); else el.value = value;
  },
  fire(el, type) { el.dispatchEvent(new Event(type, { bubbles: true, composed: true })); },
  type(id, text) {
    const el = this.get(id);
    if (!el) return 'the element is gone';
    if (el.type === 'password' || /cc-|card/i.test(el.autocomplete || '')) return 'passwords and payment details are filled in only by the user';
    if (el.type === 'file') return 'a file cannot be typed, use select with a file key';
    el.scrollIntoView({ block: 'center' });
    el.focus();
    if (el.isContentEditable) el.innerText = text; else this.setValue(el, text);
    this.fire(el, 'input'); this.fire(el, 'change'); el.blur();
    return '';
  },
  select(id, text) {
    const el = this.get(id);
    if (!el || el.tagName !== 'SELECT') return 'the element is not a list';
    const norm = (s) => String(s).trim().toLowerCase();
    const option = [...el.options].find((o) => norm(o.text) === norm(text)) || [...el.options].find((o) => norm(o.value) === norm(text));
    if (!option) return 'there is no such option';
    this.setValue(el, option.value); this.fire(el, 'input'); this.fire(el, 'change');
    return '';
  },
  // Says why a click would send something; "" = the click sends nothing.
  wouldSend(el) {
    const label = [el.innerText, el.value, el.getAttribute('aria-label'), el.title].filter(Boolean).join(' ').trim();
    const target = el.closest('button,input,a,[role=button]') || el;
    const form = target.form || target.closest('form');
    const fields = (root) => root.querySelector('textarea,input[type=file],input[type=email],input[type=tel]');
    const submitter = (target.tagName === 'BUTTON' && target.type === 'submit') || (target.tagName === 'INPUT' && /submit|image/.test(target.type));
    if (submitter && form && fields(form)) return 'it submits a filled form';
    if (/(^|\\s)(odeslat|odoslať|odošli|submit|send)(\\s|$)/i.test(label)) return 'its label says it sends';
    if (/(odpov[eě]d|reagovat|reagova[tť]|apply|poslat|posla[tť]|přihlásit se k pozici)/i.test(label) && fields(document)) return 'it could send the filled form';
    return '';
  },
  click(id, allowSubmit) {
    const el = this.get(id);
    if (!el) return 'the element is gone';
    if (el.type === 'file') return 'use select with a file key to attach a file';
    const why = allowSubmit ? '' : this.wouldSend(el);
    if (why) return 'the app does not send here (' + why + '); the user sends it himself';
    el.scrollIntoView({ block: 'center' });
    el.click();
    return '';
  },
  scroll(direction, id) {
    const el = id ? this.get(id) : null;
    if (el) el.scrollIntoView({ block: 'center' });
    else window.scrollBy(0, (direction === 'up' ? -1 : 1) * window.innerHeight * 0.8);
    return '';
  },
})`;
/** Blocks every way of submitting a form while the agent works on a task that must not send anything. */
exports.GUARD_SCRIPT = `(() => {
  if (window.__sgGuard) { window.__sgGuard.on = true; return; }
  const guard = (window.__sgGuard = { on: true });
  window.addEventListener('submit', (e) => { if (guard.on) { e.preventDefault(); e.stopImmediatePropagation(); console.warn('form submit blocked'); } }, true);
  for (const name of ['submit', 'requestSubmit']) {
    const original = HTMLFormElement.prototype[name];
    HTMLFormElement.prototype[name] = function (...args) { if (guard.on) console.warn('form submit blocked'); else return original.apply(this, args); };
  }
})()`;
exports.GUARD_OFF_SCRIPT = `window.__sgGuard && (window.__sgGuard.on = false)`;
