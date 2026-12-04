import { api } from "../../scripts/api.js";
import {insertImageMention, mentionedImageNumbers, remapImageMentions} from "./material_mentions.js";
import {shotRequestText} from './shot_request.js';
import {attachPictureMentionMenu} from './picture_mentions.js?v=picture-token-clickfix-20261204';
import {attachReferenceZoom} from './progress.js?v=reference-zoom-20261201';

function el(tag, parent, text) {
  const item = document.createElement(tag);
  if (text !== undefined) item.textContent = text;
  parent.append(item); return item;
}

const AI_EXPAND_HEADS = ['subject_definitions', 'summary', 'retention_analysis', 'detailed_description', 'overall_soundscape', 'non_diegetic_music'];
const toAiPicture = text => String(text || '').replace(/@图\s*(\d+)/g, (m, n) => '<Picture ' + n + '>');

function buildAiExpandInstruction({request, note, visualType, audioRole, brief, frames, pictureCount}) {
  request = toAiPicture(request);
  note = toAiPicture(note);
  brief = toAiPicture(brief);
  const visualRules = {
    performance: 'A visible performer who follows the supplied vocal reference with natural mouth articulation, pauses and breathing. Define <Audio 1> in subject_definitions and reference it in summary.',
    atmosphere: 'A visible performer who stays closed-mouth and never sings or speaks. Use natural physical action, gaze and breathing. Do NOT define <Audio 1> and do NOT add lip synchronization.',
    environment: 'Only the declared environment is visible. Do NOT add any performer, speaker, mouth articulation or <Audio 1>.',
  };
  const lines = [];
  lines.push('You are a prompt writer for MiniMax H3 Ref2VA. Expand the shot plan below into exactly ONE English shot prompt. Return ONLY the six sections, plain text, no markdown fence, no extra commentary.');
  lines.push('');
  lines.push('Use these six headings with ASCII colons, in this exact order:');
  AI_EXPAND_HEADS.forEach(h => lines.push(h + ':'));
  lines.push('');
  lines.push('Hard rules:');
  lines.push('- One continuous shot. Write [Shot 1] exactly once, at the very start of detailed_description. No shot label anywhere else.');
  lines.push('- Use <Picture N> to refer to each supplied reference image, keeping the given numbers. State the role of every picture in subject_definitions and keep the same mapping in retention_analysis.');
  lines.push('- Define stable <Subject N> labels from the declared roles and visible evidence, then use those subjects in the shot. Picture and Subject numbers are independent.');
  lines.push('- Preserve identity, body proportions, original garment base colors, worn or handheld items and the assigned environment. Follow the resolved action, camera operation/direction and ending composition. Do not add an unrelated camera move or an extra cut.');
  lines.push('- Keep the result free of added subtitles, captions, lyrics, watermarks or graphic overlays. If reference images contain writing, do not quote or transcribe it; call it unreadable background text.');
  lines.push('- Set BOTH overall_soundscape and non_diegetic_music to the literal N/A. The workflow restores the original soundtrack.');
  lines.push('- The very last sentence of detailed_description must be: Every frame stays free of added subtitles, captions, lyrics, watermarks and graphic overlays.');
  lines.push('');
  lines.push('Runtime facts (fixed, do not override):');
  lines.push('- visual_type: ' + (visualType || 'performance') + '. ' + (visualRules[visualType] || visualRules.performance));
  lines.push('- audio_role: ' + (audioRole || 'unknown') + '.');
  lines.push('- available pictures: ' + (pictureCount || 0) + ' (numbered <Picture 1> .. <Picture ' + (pictureCount || 0) + '>).');
  if (frames) lines.push('- target duration: about ' + (frames / 24).toFixed(1) + ' seconds.');
  lines.push('');
  if (brief && brief.trim()) {
    lines.push('Director brief (baseline for opening framing, subject action, camera movement and ending composition; preserve anything the request does not explicitly change):');
    lines.push(brief.trim());
    lines.push('');
  }
  if (note && note.trim()) {
    lines.push('Reference image roles / material note (this assigns identity and scene, not a new camera plan):');
    lines.push(note.trim());
    lines.push('');
  }
  lines.push('What this segment should show (user request, overrides only the fields it explicitly specifies):');
  lines.push((request && request.trim()) || '(no extra request; follow the director brief)');
  return lines.join('\n');
}

export function materialEditor(parent, {projectId, index = 0, refs = [], note = "", defaults, source = "default", changed, reorder, extraReferences, unified = false, shotRequest, legacyIntent = '', expandContext}) {
  const box = el("section", parent); box.className = "fmh3lv-material-editor";
  const value = [...refs];
  let sourceSelect, copy;
  if (defaults) {
    const controls = el("div", box); controls.className = "fmh3lv-actions";
    const sourceLabel = el("label", controls, "参考图来源 ");
    sourceSelect = el("select", sourceLabel);
    for (const [id, title] of [["default", "使用项目默认"], ["custom", "本段自定义"]]) el("option", sourceSelect, title).value = id;
    sourceSelect.value = source;
  }
  const list = el("div", box); list.className = "fmh3lv-reference-list";
  const actions = el("div", box); actions.className = "fmh3lv-actions";
  const upload = el("input", box); upload.type = "file"; upload.accept = "image/*"; upload.multiple = true; upload.hidden = true;
  const add = el("button", actions, "＋ 上传图片（最多 6 张）"); add.type = "button"; add.className = "fmh3lv-button";
  add.onclick = () => upload.click();
  // unified 模式下：参考图留在外层，本段怎么拍抽成独立折叠块（由 h3lv.js 决定最终位置）
  const shotFold = unified ? el("details", box) : null;
  const shotParent = shotFold || box;
  if (shotFold) {
    shotFold.className = "fmh3lv-shot-foldable";
    const shotSummary = el("summary", shotFold); shotSummary.textContent = "本段怎么拍（辅助创作，可选）";
  }
  if (unified) {
    const shotHead = el('div', shotParent);
    shotHead.className = 'fmh3lv-actions fmh3lv-shot-head';
    const shotTitle = el('span', shotHead, '本段怎么拍（可选）');
    shotTitle.className = 'fmh3lv-help';
    const copyForAi = el('button', shotHead, '复制给 AI 扩写');
    copyForAi.type = 'button';
    copyForAi.className = 'fmh3lv-button fmh3lv-copy-ai';
    copyForAi.title = '把本段怎么拍、素材说明和画面约束拼成一段指令，粘贴到外部 AI 扩写；结果填到下方「高级设置 → 手写提示词」。';
    copyForAi.onclick = async () => {
      const ctx = typeof expandContext === 'function' ? (expandContext() || {}) : {};
      const noteText = inheritedSafeNote();
      const text = buildAiExpandInstruction({
        request: currentText(),
        note: noteText,
        visualType: ctx.visualType,
        audioRole: ctx.audioRole,
        brief: ctx.brief,
        frames: ctx.frames,
        pictureCount: currentNames().length,
      });
      try {
        await navigator.clipboard.writeText(text);
        copyForAi.textContent = '已复制 ✓';
      } catch (error) {
        window.prompt('自动复制被浏览器拦截，请手动复制下面的指令：', text);
        copyForAi.textContent = '复制给 AI 扩写';
        return;
      }
      setTimeout(() => {copyForAi.textContent = '复制给 AI 扩写';}, 1800);
    };
    function inheritedSafeNote() { return defaults && sourceSelect && sourceSelect.value === 'default' ? (defaults().note || '') : (customNote || ''); }
  }
  const textarea = el("textarea", shotParent); textarea.className = unified ? "fmh3lv-material-note fmh3lv-shot-request" : "fmh3lv-material-note"; textarea.value = note;
  textarea.setAttribute('aria-label', unified ? '本段怎么拍' : '默认图片说明');
  textarea.placeholder = unified ? '例如：女人起身向左走，镜头平稳跟随。直接写即可；多图需要区分时可写 <Picture 1>是人物、<Picture 2>是环境。留空则自动安排。' : '默认图片说明（可选）：例如 <Picture 1>是人物、<Picture 2>是环境。单张图可留空。';
  const hint = el("p", shotParent, unified ? "直接写动作和运镜即可，@图片引用可选。输入 @ 在光标处弹出可搜索菜单，↑↓ 选择、回车插入；插入的是 <Picture N>，与「完整提示词」一致；填写后不使用导演简报，留空才自动安排；图片重排时引用会跟随原图。" : "输入 @ 在光标处弹出可搜索菜单，↑↓ 选择、回车插入；插入的是 <Picture N>，图片重排时引用会跟随原图。"); hint.className = "fmh3lv-help";
  let customNote = note;
  let uploading = false;
  const currentNames = () => inherited() ? defaults().refs : value;
  const currentText = () => unified ? shotRequestText(shotRequest, inherited() ? defaults().note : customNote, legacyIntent) : customNote;
  function setText(text) {if (unified) shotRequest = text; else customNote = text;}
  const mentionMenu = attachPictureMentionMenu(textarea, {
    projectId, names: currentNames, token: position => `<Picture ${position}>`,
    getValue: currentText,
    setValue: text => {setText(text); textarea.value = text;},
    onChange: changed,
  });
  textarea.oninput = () => {setText(textarea.value); changed();};
  const inherited = () => defaults && sourceSelect.value === "default";
  function render() {
    const linked = inherited();
    const names = linked ? defaults().refs : value;
    textarea.value = unified ? currentText() : (linked ? defaults().note : customNote);
    textarea.disabled = Boolean(linked) && !unified; add.disabled = uploading;
    add.classList.toggle("is-inherited", Boolean(linked));
    add.title = linked ? "上传将切换到本段自定义，不修改项目默认图片" : "";
    if (copy) {
      const hasDefaults = Boolean(defaults().refs.length);
      copy.disabled = !linked || !hasDefaults;
      copy.classList.toggle("is-unavailable", copy.disabled);
      copy.title = !linked ? "当前已经是本段自定义" : (!hasDefaults ? "项目默认参考图尚未上传" : "复制项目默认图片和素材说明到本段");
    }
    upload.disabled = uploading;
    mentionMenu.close();
    list.replaceChildren();
    if (!names.length) el("p", list, linked ? "项目默认图尚未上传。" : "请为本段上传参考图。");
    names.forEach((name, position) => {
      const item = el("figure", list); item.className = "fmh3lv-reference-item";
      const image = el("img", item); image.src = api.apiURL(`/fmh3lv/project/${projectId}/refs/${encodeURIComponent(name)}`); image.alt = `图${position+1}`; image.loading = "lazy";
      attachReferenceZoom(image, `图${position+1}`);
      el("figcaption", item, `图${position+1}`);
      if (linked) return;
      const tools = el("div", item); tools.className = "fmh3lv-reference-tools";
      for (const [title, step] of [["←", -1], ["→", 1], ["移除", 0]]) {
        const button = el("button", tools, title); button.type = "button"; button.className = "fmh3lv-reference-tool";
        button.disabled = step !== 0 && (position+step < 0 || position+step >= value.length);
        button.onclick = () => {
          const before = [...value];
          if (!step) {
            if (mentionedImageNumbers(currentText()).has(position+1) || mentionedImageNumbers(extraReferences?.()).has(position+1)) {
              window.alert(`本段要求正在引用 <Picture ${position+1}>，请先删除该引用再移除图片。`);
              return;
            }
            value.splice(position, 1);
          }
          else [value[position], value[position+step]] = [value[position+step], value[position]];
          setText(remapImageMentions(currentText(), before, value));
          reorder?.(before,value);
          render(); changed();
        };
      }
    });
  }
  if (sourceSelect) {
    sourceSelect.onchange = () => {render(); changed();};
    copy = el("button", actions, "复制默认图到本段"); copy.type = "button"; copy.className = "fmh3lv-button";
    copy.onclick = () => {value.splice(0, value.length, ...defaults().refs); customNote = defaults().note; sourceSelect.value = "custom"; render(); changed();};
  }
  upload.onchange = async () => {
    const files = [...upload.files]; upload.value = "";
    if (!files.length) return;
    if (inherited()) {sourceSelect.value='custom'; render();}
    if (value.length + files.length > 6) {window.alert("每段最多 6 张图片，请减少所选文件。"); return;}
    uploading = true; add.disabled = true;
    try {
      for (const file of files) {
        const form = new FormData(); form.append("index", String(index)); form.append("image", file, file.name);
        const response = await api.fetchApi(`/fmh3lv/project/${projectId}/refs`, {method:"POST", body:form});
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "上传失败");
        value.push(result.name); changed(); render();
      }
    } catch (error) {window.alert(error.message);}
    finally {uploading = false; render();}
  };
  render();
  return {refs:value, note:textarea, source:sourceSelect, renderRefs:render, shotFold,
    currentNames, getNote: () => customNote, getRequest: () => shotRequest};
}
