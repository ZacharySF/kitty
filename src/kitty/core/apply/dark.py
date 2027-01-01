"""The form, dark: what the owner looks at before he presses Submit.

When a filled tab is handed over, the company's own page goes black. Lit is only what
rika! wrote in it, in its place, and every required question that is still empty. Tab goes
from one to the next and ends on the page's Submit button; only the owner presses it.
Escape, or pressing Submit, gives the page its own look back, and Escape again makes it dark.

It changes how the page looks and nothing else. Every look is a script animation
(`element.animate`, filling forwards) made in kitty's private sandbox: no element, class,
attribute or style sheet is added to the page, and cancelling the animations is the whole
way back. What a site's script could still see: `document.getAnimations()`, computed
styles and sizes, and where the focus goes.

Greenhouse, Lever and Ashby forms only (`_KNOWN`); every other page, and an unclear one,
stays as the company made it: no field, no Submit button, a form in an iframe, a sign-in
or challenge, a required field that is not shown, a rule marked !important that keeps a
surface light, or any error. Never half dark.
"""

from __future__ import annotations

from collections.abc import Sequence
from contextlib import suppress

from kitty.core.apply.bidi import BidiError, Tab
from kitty.core.apply.guard import RULES_JS
from kitty.core.apply.page import _DOM_HELPERS_JS, _READ_FIELDS_JS, form_frames, read_fields
from kitty.core.apply.preflight import inspect_page

_LIFT_JS = "() => { globalThis.kittyDark?.end(); return true; }"

#: The application forms this look knows: Greenhouse, Lever, Ashby.
_KNOWN = ("form#application, form#application_form, form#application-form, "
          ".ashby-application-form, .ashby-application-form-container")

_DARK_JS = r"""(derivedKeys) => {
  globalThis.kittyDark?.end();
  """ + _DOM_HELPERS_JS + r"""
  const rules = """ + RULES_JS + r""";
  const readRows = (""" + _READ_FIELDS_JS + r""");
  const DARK = 0.16, ASKED = 0.32, FADE = 400, MOVE = 200;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ink = s => `rgba(245, 245, 247, ${s})`;
  const derived = new Set(derivedKeys);
  const html = document.documentElement;
  const SKIP = 'head, script, style, template, link, meta, noscript, option, optgroup';
  const GRAPHIC = 'img, svg, canvas, video, picture, iframe, object, embed';
  const CAPTCHA = /captcha|turnstile|challenges\.cloudflare|arkoselabs|funcaptcha/i;
  const byKey = key => globalThis.kittyByKey.get(key);
  const clean = s => (s || '').replace(/\s+/g, ' ').trim();
  const shown = e => !!e?.isConnected && !!e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden';
  const alpha = color => color === 'transparent' ? 0 : Number(color.match(/^rgba?\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)/)?.[1] ?? 1);

  let on = false, first = false, pending = 0;
  let known = new WeakMap();        // element -> its own look before it went dark
  let painted = new Map();          // element -> {slot: spec now shown}
  let running = [];                 // every animation made, for the way back
  let shapes = new Map();           // element -> size of a lit answer, fixed when the page goes dark
  let layers = new Set();           // lists, calendars and dialogs the site opened since: their own look
  let fields = [], stops = [], submit = null, host = html, here = null, line = null, mover = 0;
  const watched = new WeakSet();

  // ------------------------------------------------------------ painting

  const animate = (element, frames, ms, pseudoElement) => {
    const animation = element.animate(frames, {duration: still ? 0 : ms, easing: 'ease-out', fill: 'forwards',
      ...(pseudoElement ? {pseudoElement} : {})});
    running.push(animation);
    return animation;
  };
  const put = (element, slot, spec, ms, from) => {
    const slots = painted.get(element) || {};
    const now = JSON.stringify(spec);
    if (slots[slot] === now) return null;
    slots[slot] = now;
    painted.set(element, slots);
    return animate(element, from ? [from, spec] : [spec], ms, slot.startsWith('::') ? slot : null);
  };
  const own = element => {
    let found = known.get(element);
    if (!found) {
      const style = getComputedStyle(element);
      found = {color: style.color, opacity: Number(style.opacity), surface: alpha(style.backgroundColor) > 0.5,
        canvas: style.backgroundColor, over: /^(?:fixed|sticky|absolute)$/.test(style.position),
        away: /^(?:fixed|absolute)$/.test(style.position), fresh: true,
        parts: ['::before', '::after'].filter(part => !/^(?:none|normal)$/.test(getComputedStyle(element, part).content))};
      known.set(element, found);
    }
    return found;
  };

  // ------------------------------------------------------------ what is on the page

  const scrollerOf = element => {
    for (let n = parentOf(element); n && n !== document.body && n !== html; n = parentOf(n))
      if (/^(?:auto|scroll)$/.test(getComputedStyle(n).overflowY) && n.scrollHeight > n.clientHeight + 1) return n;
    return null;
  };
  const hostOf = element => {
    for (let n = parentOf(element); n && n !== document.body && n !== html; n = parentOf(n)) {
      const style = getComputedStyle(n);
      if (/^(?:auto|scroll)$/.test(style.overflowY) && n.scrollHeight > n.clientHeight + 1) return n;
      if (own(n).over && own(n).surface) return n;
    }
    return html;
  };
  const outer = element => {
    let n = element;
    while (n.getRootNode() !== document && n.getRootNode().host) n = n.getRootNode().host;
    return n;
  };
  const before = (a, b) => {
    const x = a.getRootNode() === b.getRootNode() ? a : outer(a), y = a.getRootNode() === b.getRootNode() ? b : outer(b);
    return x === y ? 0 : x.compareDocumentPosition(y) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
  };
  const read = () => {
    const groups = new Map();
    for (const row of readRows()) {
      const choice = row.kind === 'radio' || row.kind === 'checkbox';
      const id = choice && row.asks?.length ? row.kind + row.asks.join() : row.key;
      if (!groups.has(id)) groups.set(id, []);
      groups.get(id).push(row);
    }
    const all = [...groups.values()].map(rows => ({
      kind: rows[0].kind, rows, els: rows.map(row => byKey(row.key)),
      asks: (rows[0].asks || []).map(byKey).filter(Boolean),
      blank: rows.every(row => row.blank), refused: rows.some(row => row.refused),
      gap: (rows.some(row => row.required) && rows.every(row => row.blank)) || rows.some(row => row.invalid),
      derived: rows.some(row => derived.has(row.key)),
    }));
    const controls = all.flatMap(field => field.els);
    for (const field of all) {
      // Lever's upload button carries a label of its own; the question stands beside it.
      const beside = field.kind === 'file' && closest(field.els[0], '.application-question')?.querySelector('.application-label');
      if (beside) field.asks = [beside];
      // The boxes drawn around the control: every wrapper that holds neither the question nor another field.
      const mine = new Set(field.els), el = field.els[0];
      field.boxes = [];
      for (let n = parentOf(el), depth = 0; n && n !== document.body && depth < 7; n = parentOf(n), depth++) {
        if (field.asks.some(ask => contains(n, ask)) || (submit && contains(n, submit)) ||
            controls.some(other => !mine.has(other) && contains(n, other)) ||
            (field.kind !== 'radio' && field.kind !== 'checkbox' ? false : !field.els.every(e => contains(n, e)))) break;
        field.boxes.push(n);
      }
      field.around = field.boxes.at(-1) || el;
    }
    return all.sort((a, b) => before(a.els[0], b.els[0]));
  };
  const findSubmit = all => {
    const last = all.at(-1)?.els[0], form = all.map(field => rules.formOf(field.els[0])).find(Boolean);
    const buttons = queryAll('button, input[type=submit], [role=button]').filter(shown);
    const ends = buttons.filter(button => rules.final(button) && (form ? rules.formOf(button) === form ||
      !rules.formOf(button) : true) && (!last || before(last, button) <= 0));
    return ends.at(-1) || buttons.filter(button =>
      button.matches('[data-automation-id=bottom-navigation-next-button], [data-automation-id=pageFooterNextButton]') ||
      /^(?:next|continue|save and continue|weiter)$/i.test(clean(button.innerText || button.value))).at(-1) || null;
  };
  const captchas = () => queryAll('iframe').filter(frame => {
    const r = frame.getBoundingClientRect();
    return CAPTCHA.test(frame.src) && shown(frame) && r.width > 40 && r.height > 40 && !closest(frame, '.grecaptcha-badge');
  });
  const errors = () => queryAll('[role=alert], [data-automation-id=errorMessage], .field-error, [class*="error" i], [id*="error" i]')
    .filter(e => shown(e) && clean(e.textContent) && clean(e.textContent).length < 400 &&
      !fields.some(field => field.els.some(el => contains(e, el))) && !(submit && contains(e, submit)));
  const optionText = el => {
    const label = labelsOf(el).find(shown);
    if (label) return label;
    if (!el.matches('input')) return el;
    const box = parentOf(el);
    return box && queryAll('input', box).length === 1 ? box : null;
  };
  // Elements with text of their own, outside an open list.
  const texts = root => queryAll('*', root).filter(e => shown(e) && !e.matches(SKIP) && !closest(e, '[role=listbox], svg') &&
    Array.from(e.childNodes).some(n => n.nodeType === Node.TEXT_NODE && n.nodeValue.trim()));
  const typed = field => ['text', 'textarea', 'select'].includes(field.kind) ||
    (field.kind === 'combobox' && field.els[0].matches('input') && !!field.els[0].value);
  const shownValue = field => field.kind === 'combobox' ? texts(field.around).filter(e => !labelsOf(field.els[0]).includes(e)) : [];
  const shownFile = field => {
    const name = field.els[0].files?.[0]?.name;
    const around = parentOf(field.around) && !fields.some(f => f !== field && contains(parentOf(field.around), f.els[0]))
      ? parentOf(field.around) : field.around;
    return texts(around).filter(e => !field.asks.some(ask => contains(ask, e)) &&
      (name ? clean(e.textContent).includes(name) : /\.(?:pdf|docx?|rtf|txt|odt)\b/i.test(e.textContent)));
  };
  const active = () => {
    let e = document.activeElement;
    while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement;
    return e === document.body || e === html ? null : e;
  };
  const fieldOf = e => e && fields.find(field => field.els.some(el => contains(el, e))) ||
    (e && fields.find(field => field.boxes.some(box => contains(box, e)))) || null;
  const stateOf = field => {
    const mine = here === field;
    if (field.gap || (mine && field.wasGap)) { field.wasGap = true; return 'gap'; }
    return field.blank ? mine ? 'open' : 'dark' : 'answer';
  };

  // ------------------------------------------------------------ the look

  const measure = (element, text) => {
    const style = getComputedStyle(element), pen = new OffscreenCanvas(1, 1).getContext('2d');
    pen.font = `${style.fontStyle} ${style.fontWeight} 19px ${style.fontFamily}`;
    return Math.ceil(pen.measureText(text).width);
  };
  const dots = (element, text) => {
    const left = Number.parseFloat(shapes.get(element)?.paddingLeft ?? getComputedStyle(element).paddingLeft) || 0;
    const end = left + Math.ceil(measure(element, text) / 6) * 6;
    return {backgroundImage: `linear-gradient(90deg, #000 ${left}px, transparent ${left}px, transparent ${end}px, #000 ${end}px), ` +
        `radial-gradient(circle at 3px 3px, ${ink(1)} 1px, transparent 1.35px)`,
      backgroundPosition: `0px 0px, ${left}px 100%`, backgroundSize: 'auto auto, 6px 6px', backgroundRepeat: 'no-repeat, repeat-x',
      backgroundOrigin: 'padding-box, padding-box'};
  };
  const textOfControl = el => el.matches('select') ? clean(el.selectedOptions[0]?.textContent) : el.value || '';

  /** How far the question above is set in from the control: its answer starts under it. */
  const inset = (field, element) => {
    const ask = field.asks.find(shown);
    if (!ask) return '0px';
    const words = document.createRange();
    words.selectNodeContents(ask);
    const by = words.getBoundingClientRect().left - element.getBoundingClientRect().left;
    return (by > 0 && by <= 24 ? Math.round(by) : 0) + 'px';
  };
  /** Sizes of the lit answers, once per going dark: nothing moves under his hand later. */
  const shape = () => {
    const big = {fontSize: '19px', lineHeight: '28px'};
    for (const field of fields) {
      const state = stateOf(field), el = field.els[0], dotted = field.derived ? 6 : 0;
      if (state !== 'answer' && state !== 'gap') continue;
      if (typed(field)) {
        const style = getComputedStyle(el), left = Number.parseFloat(style.paddingLeft) > 24 ? {} : {paddingLeft: inset(field, el)};
        const border = Number.parseFloat(style.borderTopWidth) + Number.parseFloat(style.borderBottomWidth);
        const inner = 28 + dotted + (style.boxSizing === 'border-box' ? border : 0);
        if (!el.matches('textarea') && measure(el, textOfControl(el)) > el.clientWidth) continue;    // larger, it would be cut off
        shapes.set(el, el.matches('textarea') ? {...big, ...left, paddingTop: '2px', paddingBottom: '2px'} :
          {...big, ...left, paddingTop: '0px', paddingBottom: dotted + 'px', minHeight: '0px', height: inner + 'px',
            ...(el.matches('select') ? {appearance: 'none'} : {})});
        if (field.kind !== 'combobox') for (const box of field.boxes.slice(0, -1).concat(field.boxes.slice(-1)))
          if (getComputedStyle(box).borderTopStyle !== 'none' && Number.parseFloat(getComputedStyle(box).paddingLeft) <= 24)
            shapes.set(box, {paddingLeft: '0px', minHeight: '0px'});
      } else if (field.kind === 'combobox' && state === 'answer') {
        for (const value of shownValue(field)) {
          shapes.set(value, {...big, marginLeft: inset(field, field.around), paddingLeft: '0px', paddingBottom: dotted + 'px'});
          for (let n = parentOf(value); n && contains(field.around, n); n = parentOf(n))
            shapes.set(n, {paddingLeft: '0px', paddingTop: '0px', paddingBottom: '0px', marginLeft: '0px', minHeight: '0px'});
        }
      } else if (field.kind === 'file' && state === 'answer') {
        for (const value of shownFile(field)) shapes.set(value, big);
      } else if ((field.kind === 'radio' || field.kind === 'checkbox') && state === 'answer' && field.els.length > 1) {
        field.els.forEach((option, i) => { const text = !field.rows[i].blank && optionText(option); if (text) shapes.set(text, big); });
      }
    }
  };

  /** What each part of a field looks like now: element -> {s: strength, ...}. */
  const roles = () => {
    const map = new Map(), lit = new Set();
    const give = (element, role) => { if (element) { map.set(element, role); if (role.s === 1) lit.add(element); } };
    for (const error of errors()) give(error, {s: 1});
    for (const field of fields) {
      const state = stateOf(field), need = state === 'gap' || state === 'open', el = field.els[0];
      if (state === 'dark') {
        if (typed(field) || field.kind === 'file') give(el, {s: 1, dim: DARK, edge: 1});
        else if (field.kind === 'radio' || field.kind === 'checkbox') for (const e of field.els) give(e, {glyph: DARK});
        continue;
      }
      const edge = state === 'open' ? ASKED : 0;
      for (const ask of field.asks) give(ask, {s: need ? 1 : ASKED});
      if (need) for (const e of field.els) for (const id of (e.getAttribute('aria-describedby') || '').split(/\s+/))
        give(reference(e, id), {s: 1});
      if (field.kind === 'radio' || field.kind === 'checkbox') {
        field.els.forEach((option, i) => {
          const chosen = !field.rows[i].blank, text = optionText(option), alone = field.els.length === 1;
          const s = need ? 1 : !chosen ? DARK : alone ? ASKED : 1;
          if (text && text !== option && !field.asks.includes(text)) give(text, {s, option: true, glyphs: need || alone ? 1 : chosen ? ASKED : DARK});
          if (text === option) give(option, {s, edge: need ? ASKED : 0});
          else give(option, {glyph: need || (chosen && alone) ? 1 : chosen ? ASKED : DARK});
        });
      } else if (field.kind === 'file') {
        if (need) { give(field.around, {s: 1}); continue; }
        const names = shownFile(field);
        for (const value of names) give(value, {s: 1, edge: 0});
        if (shown(el)) give(el, {s: 1, edge: 0});
        else if (!names.length) for (const ask of field.asks) give(ask, {s: 1});
      } else if (field.kind === 'unsupported') {
        give(el, {s: 1, graphics: 1});
      } else {
        for (const box of field.boxes) give(box, {s: field.kind === 'combobox' ? 1 : DARK, edge, graphics: need ? 1 : DARK});
        give(el, {s: 1, edge, dots: field.derived && state === 'answer' && typed(field) ? textOfControl(el) : ''});
        if (field.derived && state === 'answer' && !typed(field))
          for (const value of shownValue(field)) give(value, {s: 1, edge: 0, dots: clean(value.textContent)});
      }
    }
    for (const frame of captchas()) { map.set(frame, {keep: true}); lit.add(frame); }
    give(submit, {submit: true});
    return {map, lit};
  };

  const specOf = (element, role, was) => {
    if (role.keep) return {opacity: was.opacity, colorScheme: 'normal'};
    if (role.glyph !== undefined) return {opacity: was.opacity * role.glyph, accentColor: ink(1)};
    if (element.matches(GRAPHIC) || (role.option && (() => {
      const r = element.getBoundingClientRect();
      return r.width && r.width < 32 && r.height < 32 && !clean(element.textContent);
    })())) return {opacity: was.opacity * (element.matches('iframe') ? DARK : role.glyphs ?? role.graphics ?? DARK), color: ink(1)};
    if (role.submit) return {opacity: here === submit ? 1 : DARK, backgroundColor: ink(1), backgroundImage: 'none',
      color: '#000', borderColor: 'transparent', boxShadow: 'none', textShadow: 'none', outlineStyle: 'none'};
    if (role.inSubmit) return {color: '#000', backgroundColor: 'transparent', borderColor: 'transparent'};
    return {
      color: ink(role.s), webkitTextFillColor: 'currentcolor', caretColor: ink(1), borderColor: ink(role.edge ?? role.s),
      backgroundColor: element === html || (was.over && was.surface) ? '#000' : element.matches('select') ? 'rgba(0, 0, 0, 0)' : 'transparent',
      boxShadow: 'none', textShadow: 'none', outlineStyle: 'none',
      ...(element === host ? {} : role.dots ? dots(element, role.dots) : {backgroundImage: 'none'}),
      ...(role.dim !== undefined || element.matches('input, select, textarea') ? {opacity: was.opacity * (role.dim ?? 1)} : {}),
      ...(element === html ? {colorScheme: 'dark'} : {}),
    };
  };

  /** Reads the whole page first, then paints: one layout, one restyle. */
  const collect = map => {
    const work = [];
    const visit = (element, inherited) => {
      if (element.matches(SKIP)) return;
      const style = getComputedStyle(element);
      if (style.display === 'none') return;
      const fresh = !known.has(element), was = own(element);
      if (fresh && !first && was.away && (was.surface || element.matches('[role=listbox], [role=menu], [role=dialog], [role=grid]'))) layers.add(element);
      if (layers.has(element)) {
        // A list, a calendar or a dialog he opened stays the site's own; only what it inherits is put right.
        const parent = parentOf(element), look = parent && known.get(parent);
        if (/^rgba?\(245, 245, 247/.test(style.color) && look) work.push([element, 'ink', {color: look.color, colorScheme: 'normal'}, 0]);
        return;
      }
      if (style.visibility === 'hidden') known.delete(element);
      let role = map.get(element) || inherited;
      if (style.visibility !== 'hidden') {
        const ms = first ? FADE : fresh ? 0 : MOVE;
        work.push([element, 'ink', specOf(element, role, was), role.submit ? FADE : ms,
          first && element === html ? {backgroundColor: page()} : null]);
        if (shapes.has(element)) work.push([element, 'shape', shapes.get(element), 0]);
        if (!role.keep && role.glyph === undefined && !role.submit && !role.inSubmit && !element.matches(GRAPHIC))
          for (const part of was.parts) if (!role.option) work.push([element, part, {color: ink(role.s ?? DARK), backgroundColor: 'transparent',
            backgroundImage: 'none', borderColor: ink(role.edge ?? role.s ?? DARK), boxShadow: 'none'}, ms]);
      }
      if (element.matches(GRAPHIC) || element.matches('input, textarea, select')) return;
      if (role.submit) role = {inSubmit: true};
      else if (role.glyph !== undefined || role.keep) role = {s: DARK};
      else if (role.edge !== undefined || role.dots || role.dim) role = {s: role.s, graphics: role.graphics};
      for (const child of (element.shadowRoot || element).children) visit(child, role);
      if (element.matches('slot')) for (const child of element.assignedElements()) visit(child, role);
    };
    visit(html, {s: DARK});
    return work;
  };
  const page = () => [html, document.body].map(e => own(e)).find(look => alpha(look.canvas) > 0)?.canvas || '#fff';

  // ------------------------------------------------------------ where he is

  const bounds = field => {
    const rects = [...field.asks, ...field.els.map(e => shown(e) && !['combobox', 'file'].includes(field.kind) ? e : field.around), ...(field.els.length > 1 ? field.els.map(optionText) : [])]
      .filter(e => e && shown(e)).map(e => e.getBoundingClientRect()).filter(r => r.width && r.height);
    if (!rects.length) return null;
    const left = Math.min(...rects.map(r => r.left)), top = Math.min(...rects.map(r => r.top));
    return {left, top, height: Math.max(...rects.map(r => r.bottom)) - top};
  };
  /** The white line at the left: one where he is, one at every required question that is still empty. */
  const drawLine = glide => {
    const box = host.getBoundingClientRect(), root = host === html;
    const at = field => {
      const r = field && bounds(field);
      return r ? [Math.max(2, Math.round(r.left - box.left - host.clientLeft + (root ? 0 : host.scrollLeft)) - 24),
        Math.round(r.top - box.top - host.clientTop + (root ? 0 : host.scrollTop)), Math.round(r.height)] : null;
    };
    const mine = here && here !== submit && here.els ? at(here) : null;
    const rest = fields.filter(field => field !== here && field.gap).map(at).filter(Boolean);
    const spec = top => {
      const all = [top || [0, 0, 0], ...rest];
      return {backgroundImage: all.map(() => `linear-gradient(${ink(1)}, ${ink(1)})`).join(', '),
        backgroundPosition: all.map(([x, y]) => `${x}px ${y}px`).join(', '),
        backgroundSize: all.map(([, , h]) => `2px ${h}px`).join(', '),
        backgroundRepeat: 'no-repeat', backgroundAttachment: root ? 'scroll' : 'local'};
    };
    put(host, 'line', spec(mine), glide && line && mine ? MOVE : 0, glide && line && mine ? spec(line) : null);
    line = mine;
  };
  const follow = target => {
    const r = target.els ? bounds(target) : target.getBoundingClientRect();
    if (!r) return;
    const el = target.els ? target.els[0] : target, pane = scrollerOf(el) || document.scrollingElement;
    const box = pane === document.scrollingElement ? {top: 0} : pane.getBoundingClientRect();
    const from = pane.scrollTop, to = from + r.top + r.height / 2 - box.top - pane.clientHeight * 0.518;
    const began = performance.now(), turn = ++mover;
    const step = now => {
      if (turn !== mover || !on) return;
      const t = still ? 1 : Math.min(1, Math.max(0, now - began) / MOVE);
      pane.scrollTo({top: from + (to - from) * (1 - (1 - t) ** 2), behavior: 'instant'});
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
  const focusable = field => {
    if (!field.els) return field;
    const el = field.els[0];
    if (field.kind === 'radio' || field.kind === 'checkbox') return field.els.find((e, i) => !field.rows[i].blank) || el;
    if (field.kind === 'file') return !field.blank ? null : shown(el) ? el : queryAll('button, [role=button], a[href]', field.around).find(shown) || null;
    if (field.kind === 'unsupported') return queryAll('button, input, [role=button], [tabindex]', el).find(shown) || null;
    return el;
  };
  const go = index => {
    here = stops[Math.max(0, Math.min(stops.length - 1, index))];
    const el = focusable(here);
    if (!el) active()?.blur();
    else {
      el.focus({preventScroll: true});
      try {
        if (el.matches('input, textarea') && here.els && typed(here)) {
          if (here.blank || el.matches('textarea')) el.setSelectionRange(el.value.length, el.value.length);
          else el.select();
        }
      } catch {}                    // an email or number box has no caret to place
    }
    repaint(true);
    follow(here);
  };
  const next = way => {
    const e = active(), field = e === submit ? submit : fieldOf(e) || (stops.includes(e) ? e : null);
    const at = field || (e ? null : here);
    let index = stops.indexOf(at);
    if (index < 0 && field) {       // a dark field he clicked into: from there
      index = stops.findIndex(stop => before(field.els[0], stop.els ? stop.els[0] : stop) < 0);
      if (index < 0) index = stops.length - 1;
      return go(way > 0 ? index : index - 1);
    }
    go(index < 0 ? 0 : index + way);
  };

  // ------------------------------------------------------------ keeping up with the page

  const watcher = new MutationObserver(() => later());
  const watch = () => {
    const roots = [document, ...queryAll('*').map(e => e.shadowRoot).filter(Boolean)];
    for (const root of roots) if (!watched.has(root)) {
      watched.add(root);
      watcher.observe(root, {subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style', 'hidden',
        'open', 'role', 'aria-invalid', 'aria-expanded', 'aria-checked', 'aria-pressed', 'aria-selected']});
    }
  };
  const later = () => {
    if (!on || pending) return;
    pending = requestAnimationFrame(() => { pending = 0; if (on) repaint(false); });
  };
  const look = () => {
    fields = read();
    submit = findSubmit(fields);
    for (const field of fields) if (here?.els && field.els[0] === here.els[0]) { field.wasGap = here.wasGap; here = field; break; }
    const seen = captchas();
    stops = [...fields.filter(field => stateOf(field) !== 'dark' && stateOf(field) !== 'open'), ...seen]
      .sort((a, b) => before(a.els ? a.els[0] : a, b.els ? b.els[0] : b));
    if (submit) stops.push(submit);
    return fields.length > 0 && !!submit && !fields.some(field => field.refused) &&
      !queryAll('input[type=password]').some(shown);
  };
  const repaint = glide => {
    try {
      if (!look()) return lift();
      for (const [element, slot, spec, ms, from] of collect(roles().map)) put(element, slot, spec, ms, from);
      grow();
      drawLine(glide);
      watch();
    } catch { lift(); }
  };
  /** A long answer is shown whole: without its box it would just be cut off. */
  const grow = () => {
    for (const element of shapes.keys()) if (element.matches('textarea') && element.isConnected && element.scrollHeight > element.clientHeight + 1)
      put(element, 'tall', {height: element.scrollHeight + 4 + 'px'}, 0);
  };
  /** False when a surface or an answer kept the site's own colour (an !important rule). */
  const holds = (work, made) => {
    const {lit} = roles();
    for (const animation of made) animation.currentTime = FADE;
    const inside = element => [...lit].some(e => contains(element, e));
    let fine = true;
    for (const [element, slot, spec] of work) {
      if (slot !== 'ink' || spec.opacity < 0.2 || spec.colorScheme === 'normal') continue;
      const style = getComputedStyle(element), wanted = spec.backgroundColor;
      if (known.get(element).surface && wanted !== undefined && alpha(style.backgroundColor) > 0.05 &&
          !/^rgba?\((?:0, 0, 0|245, 245, 247)/.test(style.backgroundColor)) {
        if (inside(element) || element === html || element === document.body) { fine = false; break; }
        made.push(animate(element, [{opacity: DARK}], FADE));
      }
      if (lit.has(element) && spec.color && !/^rgba?\((?:245, 245, 247|0, 0, 0)/.test(style.color)) { fine = false; break; }
    }
    for (const animation of made) animation.currentTime = still ? FADE : 0;
    return fine;
  };
  const dark = again => {
    known = new WeakMap(); painted = new Map(); shapes = new Map(); layers = new Set(); line = null; here = null;
    if (!look()) return false;
    here = again ? fieldOf(active()) : null;      // the first time the focus is only what the filling left behind
    host = hostOf(fields[0].els[0]);
    on = first = true;
    try {
      for (const field of fields) stateOf(field);
      shape();
      const work = collect(roles().map), made = [];
      for (const [element, slot, spec, ms, from] of work) {
        const animation = put(element, slot, spec, ms, from);
        if (animation && ms) made.push(animation);
      }
      if (!still && !holds(work, made)) { lift(); return false; }
      first = false;
      grow();
      drawLine(false);
      watch();
      const gap = stops.findIndex(stop => stop.els && stop.gap);
      if (here) follow(here); else if (gap >= 0) setTimeout(() => { if (on && !here) go(gap); }, still ? 0 : FADE);
      return true;
    } catch (error) { lift(); return false; }
  };
  const lift = () => {
    const e = active(), top = e?.getBoundingClientRect().top;
    on = first = false;
    mover++;
    for (const animation of running) animation.cancel();
    running = [];
    painted = new Map();
    if (e?.isConnected) (scrollerOf(e) || document.scrollingElement).scrollBy({top: e.getBoundingClientRect().top - top, behavior: 'instant'});
    return false;
  };

  // ------------------------------------------------------------ his hands

  const hands = new AbortController();
  const listen = (type, heard, capture) => window.addEventListener(type, heard, {capture, signal: hands.signal});
  const popup = () => active()?.getAttribute('aria-expanded') === 'true' ||
    [...layers].some(layer => shown(layer) && Number(getComputedStyle(layer).opacity) > 0) ||
    queryAll('dialog[open], [role=dialog], [role=listbox]').some(e => shown(e) && own(e).away && e.childElementCount);
  let swallowed = false;
  listen('keydown', event => {
    if (event.key !== 'Escape' || !event.isTrusted || event.ctrlKey || event.altKey || event.metaKey || popup()) return;
    if (on) lift(); else if (!dark(true)) return;
    swallowed = true;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
  listen('keyup', event => {
    if (event.key !== 'Escape' || !swallowed) return;
    swallowed = false;
    event.stopImmediatePropagation();
  }, true);
  // After the site's own handlers: a list that takes Tab or Enter for itself keeps it.
  listen('keydown', event => {
    if (!on || !event.isTrusted || event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey) return;
    const e = active();
    if ([...layers].some(layer => e && contains(layer, e))) return;
    // Enter in a single-line box would send the form: it goes on to the next answer instead.
    const ends = event.key === 'Enter' && !event.shiftKey && e?.matches('input') && !popup() &&
      !['submit', 'button', 'image', 'reset', 'file'].includes(e.type);
    if (event.key !== 'Tab' && !ends) return;
    event.preventDefault();
    next(event.key === 'Tab' && event.shiftKey ? -1 : 1);
  }, false);
  listen('click', event => {
    if (!on) return;
    const target = rules.targetOf(event.composedPath());
    if (target && (target === submit || rules.final(target))) lift();
  }, true);
  listen('submit', () => { if (on) lift(); }, true);
  listen('focusin', () => {
    if (!on) return;
    const e = active(), field = e === submit ? submit : fieldOf(e);
    if (!field || field === here) return;
    here = field;
    later();
  }, true);
  listen('input', event => {
    if (!on) return;
    const e = event.composedPath()[0], field = fieldOf(e);
    if (field) for (const row of field.rows) if (derived.delete(row.key)) later();     // his own words now
    if (e.matches?.('textarea')) grow();
  }, true);
  listen('change', later, true);
  listen('resize', () => { if (on) drawLine(false); }, false);
  const sizes = new ResizeObserver(() => { if (on && !first) drawLine(false); });
  if (document.body) sizes.observe(document.body);

  globalThis.kittyDark = {end() {
    lift();
    hands.abort();
    watcher.disconnect();
    sizes.disconnect();
    delete globalThis.kittyDark;
  }};
  if (dark(false)) return true;
  globalThis.kittyDark.end();
  return false;
}"""


def darken(page: Tab, derived: Sequence[str]) -> bool:
    """Make a handed-over form dark; False when the page is unclear and stays as the company made it.

    `derived`: the sandbox keys of answers kitty worked out rather than took word for
    word; they get dots. Call it only after the submit guard is released.
    """
    try:
        fields = read_fields(form_frames(page))
        if not fields or any(field.frame for field in fields) or inspect_page(page).blocker:
            return False
        if not page.main.call("selector => !!document.querySelector(selector)", _KNOWN):
            return False
        return page.main.call(_DARK_JS, list(derived)) is True
    except BidiError:
        lift(page)
        return False


def lift(page: Tab) -> None:
    """Give the page its own look back for good: before kitty fills in it again."""
    with suppress(BidiError):
        page.main.call(_LIFT_JS)
