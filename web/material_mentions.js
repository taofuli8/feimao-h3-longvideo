// Both editor spellings are accepted so old projects keep working while new
// mentions use the same <Picture N> token as the full prompt editor.
const IMAGE_MENTION = /@图\s*(\d+)|<\s*Picture\s+(\d+)\s*>/g;

function tokenNumber(match) {
  return Number(match[1] || match[2]);
}

function pictureToken(number, style) {
  return style === 'at' ? `@图${number}` : `<Picture ${number}>`;
}

export function mentionedImageNumbers(text) {
  const numbers = new Set();
  for (const match of String(text || "").matchAll(IMAGE_MENTION)) numbers.add(tokenNumber(match));
  return numbers;
}

export function remapImageMentions(text, before, after) {
  return String(text || "").replace(IMAGE_MENTION, (token, atNumber, pictureNumber) => {
    const number = Number(atNumber || pictureNumber);
    const name = before[number - 1];
    if (!name) return token;
    const next = after.indexOf(name);
    return next < 0 ? token : pictureToken(next + 1, atNumber ? 'at' : 'picture');
  });
}

export function insertImageMention(text, start, end, number) {
  const value = String(text || "");
  const left = Math.max(0, Math.min(Number(start) || 0, value.length));
  const right = Math.max(left, Math.min(Number(end) || left, value.length));
  const token = pictureToken(number, 'at');
  return {value: value.slice(0, left) + token + value.slice(right), cursor: left + token.length};
}
