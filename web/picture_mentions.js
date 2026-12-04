// Shared cursor-following @picture picker for the director console.
// Both the final prompt editor and the "本段怎么拍" editor use this module so
// typing @ opens the same floating menu right next to the caret.
import { api } from "../../scripts/api.js";

export function caretPosition(textarea, position = textarea.selectionStart) {
  const div = document.createElement("div");
  const style = getComputedStyle(textarea);
  const copy = ["boxSizing", "width", "fontFamily", "fontSize", "fontWeight",
    "lineHeight", "letterSpacing", "paddingTop", "paddingRight", "paddingBottom",
    "paddingLeft", "borderTopWidth", "borderLeftWidth", "whiteSpace",
    "wordWrap", "wordBreak", "tabSize"];
  for (const key of copy) div.style[key] = style[key];
  div.style.position = "absolute";
  div.style.visibility = "hidden";
  div.style.left = "-9999px";
  div.style.top = "0";
  div.style.whiteSpace = "pre-wrap";
  div.style.wordWrap = "break-word";
  div.style.height = "auto";
  div.textContent = textarea.value.slice(0, position);
  const marker = document.createElement("span");
  marker.textContent = textarea.value.slice(position) || ".";
  div.append(marker);
  document.body.append(div);
  const rect = textarea.getBoundingClientRect();
  const left = marker.offsetLeft - textarea.scrollLeft;
  const top = marker.offsetTop - textarea.scrollTop;
  div.remove();
  return {left: rect.left + left, top: rect.top + top, line: parseFloat(style.lineHeight) || 20};
}

export function referencePreviewUrl(projectId, name) {
  return api.apiURL(`/fmh3lv/project/${encodeURIComponent(projectId)}/refs/${encodeURIComponent(name)}`);
}

// Attach a floating @ picture menu to a textarea.
// options:
//   projectId - project id used to build thumbnail URLs
//   names - () => [fileName,...] current reference names
//   token - (index) => string inserted at the caret, default "@图N"
//   getValue - () => current text (defaults to textarea.value)
//   setValue - (next) => write text back (defaults to textarea.value = next)
//   onChange - optional callback fired after insertion
export function attachPictureMentionMenu(textarea, options) {
  const {projectId, names, getValue, setValue, onChange} = options;
  const makeToken = options.token || (position => `@图${position}`);
  const read = getValue || (() => textarea.value);
  const write = setValue || (value => {textarea.value = value;});
  const picker = document.createElement("div");
  picker.className = "fmh3lv-mention-picker";
  picker.hidden = true;
  document.body.append(picker);
  let range = null, query = "", filtered = [], active = 0;

  // While the picker is open, clicking anywhere outside it (including another
  // part of the prompt editor) or pressing Esc dismisses the @ state.
  function onDocumentPointerDown(event) {
    if (!picker.hidden && !picker.contains(event.target)) close();
  }
  function onDocumentKeyDown(event) {
    if (event.key !== "Escape" || picker.hidden) return;
    event.preventDefault();
    event.stopPropagation();
    close();
  }
  function show() {
    picker.hidden = false;
    document.addEventListener("pointerdown", onDocumentPointerDown, true);
    document.addEventListener("keydown", onDocumentKeyDown, true);
    place();
  }
  function close() {
    picker.hidden = true;
    document.removeEventListener("pointerdown", onDocumentPointerDown, true);
    document.removeEventListener("keydown", onDocumentKeyDown, true);
    range = null; query = ""; filtered = []; active = 0;
  }
  function updateFiltered() {
    const q = query.trim().toLowerCase();
    filtered = (names() || []).map((name, position) => ({name, position}))
      .filter(item => !q || `图${item.position + 1}`.includes(q) || String(item.name).toLowerCase().includes(q));
    active = 0;
  }
  function place() {
    if (!range) return;
    const caret = caretPosition(textarea, range.start);
    picker.style.left = `${Math.max(8, Math.min(caret.left, window.innerWidth - 220))}px`;
    picker.style.top = `${Math.max(8, Math.min(caret.top + caret.line, window.innerHeight - 250))}px`;
  }
  function render() {
    picker.replaceChildren();
    if (!filtered.length) {
      const empty = document.createElement("p");
      empty.className = "fmh3lv-mention-empty";
      empty.textContent = "没有匹配的图片";
      picker.append(empty);
    } else {
      filtered.forEach((item, index) => {
        const choice = document.createElement("button");
        choice.type = "button";
        choice.className = "fmh3lv-mention-choice" + (index === active ? " is-active" : "");
        const image = document.createElement("img");
        image.src = referencePreviewUrl(projectId, item.name);
        image.alt = `图${item.position + 1}`;
        const label = document.createElement("span");
        label.textContent = `图${item.position + 1} · ${makeToken(item.position + 1)}`;
        choice.append(image, label);
        // Pick on pointerdown, not click: clicking the menu blurs the textarea,
        // and the delayed blur-close can hide the picker before "click" fires.
        // preventDefault keeps focus in the editor; the guard avoids a second
        // insert if the browser also emits a click for the same press.
        let handled = false;
        const pick = event => {
          if (handled) return;
          handled = true;
          event?.preventDefault?.();
          insert(item.position);
        };
        choice.onpointerdown = pick;
        choice.onclick = pick;
        picker.append(choice);
      });
    }
    show();
  }
  function insert(position) {
    // The textarea is the live source of truth. getValue() may be backed by an
    // external variable ("本段怎么拍" keeps text in shotRequest) whose own
    // input listener runs after this module's listener, so read() can lag by
    // one keystroke. Sync it first, otherwise the inserted token lands at the
    // wrong offset (or drops the just-typed @).
    const live = String(textarea.value || "");
    if (live !== String(read() || "")) write(live);
    const current = live;
    const r = range || {start: textarea.selectionStart, end: textarea.selectionEnd};
    const left = Math.max(0, Math.min(r.start, current.length));
    const right = Math.max(left, Math.min(r.end, current.length));
    const token = makeToken(position + 1);
    const next = current.slice(0, left) + token + current.slice(right);
    write(next);
    close();
    const caret = left + token.length;
    textarea.focus();
    textarea.setSelectionRange(caret, caret);
    onChange?.();
    textarea.dispatchEvent(new Event("input", {bubbles: true}));
  }
  function open(typedAt = false) {
    if (textarea.disabled || !(names() || []).length) return;
    const end = textarea.selectionStart;
    range = {start: typedAt ? Math.max(0, end - 1) : end, end: textarea.selectionEnd};
    query = ""; updateFiltered(); render();
  }
  textarea.addEventListener("input", () => {
    const cursor = textarea.selectionStart;
    // Caret detection must use the live DOM value, not read(): for the
    // "本段怎么拍" editor read() is fed by shotRequest, which is updated by a
    // later oninput handler. Using read() here makes the freshly typed "@"
    // invisible and the picker never opens.
    const live = String(textarea.value || "");
    const before = live.slice(0, cursor);
    const match = before.match(/@([^\s@<>]*)$/);
    if (match && !picker.hidden) {
      range = {start: cursor - match[0].length, end: cursor};
      query = match[1]; updateFiltered(); render();
    } else if (cursor > 0 && live[cursor - 1] === "@") {
      open(true);
    } else close();
  });
  textarea.addEventListener("keydown", event => {
    if (picker.hidden) {if (event.key === "Escape") close(); return;}
    if (event.key === "Escape") {event.preventDefault(); close(); return;}
    if (event.key === "ArrowDown") {event.preventDefault(); if (filtered.length) {active = (active + 1) % filtered.length; render();} return;}
    if (event.key === "ArrowUp") {event.preventDefault(); if (filtered.length) {active = (active - 1 + filtered.length) % filtered.length; render();} return;}
    if (event.key === "Enter" || event.key === "Tab") {
      if (filtered.length) {event.preventDefault(); insert(filtered[active].position);}
      return;
    }
  });
  // No blur-close here: clicking a choice blurs the textarea before "click"
  // fires, and a delayed close used to hide the picker mid-click. Outside
  // clicks are already handled by onDocumentPointerDown (capture phase), and
  // Escape is handled by onDocumentKeyDown.
  textarea.addEventListener("scroll", () => {if (!picker.hidden) place();});
  window.addEventListener("resize", () => {if (!picker.hidden) place();});
  return {close, open};
}
