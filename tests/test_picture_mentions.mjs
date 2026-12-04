// Regression coverage for the shared @ picture picker.
// The "本段怎么拍" editor stores text in an external shotRequest variable whose
// own oninput listener runs after the picker's listener, so caret detection
// must read textarea.value rather than getValue().
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

function createElement(tag) {
  return {
    tag, children: [], style: {}, hidden: true, className: '', textContent: '',
    append(...nodes) { this.children.push(...nodes); },
    replaceChildren(...nodes) { this.children = nodes; },
    contains(node) { return this === node || this.children.some(child => child.contains?.(node)); },
  };
}

function createTextarea(initial = '') {
  const listeners = {};
  return {
    value: initial, selectionStart: initial.length, selectionEnd: initial.length,
    disabled: false, scrollLeft: 0, scrollTop: 0, listeners,
    addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
    dispatchEvent(event) {
      for (const fn of listeners[event.type] || []) fn(event);
      if (event.type === 'input') this.oninput?.(event);
    },
    focus() {},
    setSelectionRange(start, end) { this.selectionStart = start; this.selectionEnd = end; },
    getBoundingClientRect() { return {left: 0, top: 0}; },
  };
}

async function loadPickerModule() {
  const source = await readFile(new URL('../web/picture_mentions.js', import.meta.url), 'utf8');
  const body = source.replace(/^import[^\n]*\n/gm, '').replace(/^export /gm, '');
  const document = {
    body: createElement('body'), createElement,
    addEventListener() {}, removeEventListener() {},
  };
  const window = {innerWidth: 1200, innerHeight: 800, addEventListener() {}};
  const api = {apiURL: url => url};
  const factory = new Function('api', 'document', 'window', 'getComputedStyle',
    body + '\ncaretPosition = () => ({left: 10, top: 10, line: 20});\nreturn {attachPictureMentionMenu};');
  return {attachPictureMentionMenu: factory(api, document, window, () => ({})).attachPictureMentionMenu, document};
}

test('本段怎么拍: @ opens the picker when getValue lags one keystroke', async () => {
  const {attachPictureMentionMenu, document} = await loadPickerModule();
  const textarea = createTextarea('图1为主角。');
  let shotRequest = textarea.value;
  // Mirrors materials.js: its oninput writes shotRequest and is registered
  // after attachPictureMentionMenu's input listener.
  textarea.oninput = () => { shotRequest = textarea.value; };
  attachPictureMentionMenu(textarea, {
    projectId: 'p1', names: () => ['ref-a.png', 'ref-b.png'],
    token: n => `<Picture ${n}>`, // unified with the full prompt editor
    getValue: () => shotRequest,
    setValue: value => { shotRequest = value; textarea.value = value; },
  });
  const picker = document.body.children[0];
  textarea.value += '@';
  textarea.selectionStart = textarea.selectionEnd = textarea.value.length;
  textarea.dispatchEvent({type: 'input'});
  assert.equal(picker.hidden, false, '@ must open the menu even with a stale getValue');
  assert.equal(picker.children.length, 2);
  // Simulate a mouse press on the choice: pointerdown must insert immediately,
  // and a subsequent click must not insert twice.
  picker.children[0].onpointerdown({preventDefault() {}});
  assert.equal(textarea.value, '图1为主角。<Picture 1>');
  assert.equal(shotRequest, textarea.value, 'insert must sync the lagging external state');
  picker.children[0].onclick({preventDefault() {}});
  assert.equal(textarea.value, '图1为主角。<Picture 1>', 'click after pointerdown must be a no-op');
});

test('鼠标点选: a delayed click no longer loses the menu to blur', async () => {
  const {attachPictureMentionMenu, document} = await loadPickerModule();
  const textarea = createTextarea('');
  attachPictureMentionMenu(textarea, {
    projectId: 'p3', names: () => ['ref-a.png'],
    token: n => `<Picture ${n}>`,
  });
  const picker = document.body.children[0];
  textarea.value = '@';
  textarea.selectionStart = textarea.selectionEnd = 1;
  textarea.dispatchEvent({type: 'input'});
  assert.equal(picker.hidden, false);
  let blurred = false;
  textarea.onblur = () => { blurred = true; };
  // pointerdown inserts and prevents the default focus transfer, so blur
  // never fires and the old 120ms delayed close cannot hide the picker.
  picker.children[0].onpointerdown({preventDefault() { blurred = false; }});
  assert.equal(blurred, false);
  assert.equal(textarea.value, '<Picture 1>');
  assert.equal(picker.hidden, true);
});

test('完整提示词: @ still opens the picker and typed text filters the list', async () => {
  const {attachPictureMentionMenu, document} = await loadPickerModule();
  const textarea = createTextarea('');
  attachPictureMentionMenu(textarea, {
    projectId: 'p2', names: () => ['lead.png', 'street.png'],
    token: n => `<Picture ${n}>`,
  });
  const picker = document.body.children[0];
  textarea.value = '@';
  textarea.selectionStart = textarea.selectionEnd = 1;
  textarea.dispatchEvent({type: 'input'});
  assert.equal(picker.hidden, false);
  assert.equal(picker.children.length, 2);
  textarea.value = '@街';
  textarea.selectionStart = textarea.selectionEnd = textarea.value.length;
  textarea.dispatchEvent({type: 'input'});
  assert.equal(picker.hidden, false);
  assert.equal(picker.children[0].className, 'fmh3lv-mention-empty', 'unmatched query shows the empty state');
});
