export const graphFont = "-apple-system,BlinkMacSystemFont,'Segoe UI',system-ui,sans-serif";
const context = document.createElement('canvas').getContext('2d');
let currentFont;

export function textWidth(text, size, weight = 400) {
  const font = `${weight} ${size}px ${graphFont}`;
  if (currentFont !== font) {
    context.font = font;
    currentFont = font;
  }
  return context.measureText(text).width;
}

export function fitText(text, width, size, weight = 400) {
  if (textWidth(text, size, weight) <= width) return text;
  const chars = Array.from(text);
  let low = 0;
  let high = chars.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (textWidth(chars.slice(0, middle).join('') + '…', size, weight) <= width) low = middle;
    else high = middle - 1;
  }
  return chars.slice(0, low).join('') + '…';
}

export function wrapText(text, { width, size, weight = 400, maxLines }) {
  const measure = value => textWidth(value, size, weight);
  const lines = [];
  let line = '';
  for (const word of text.trim().split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (measure(next) <= width) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    line = word;
    if (measure(line) <= width) continue;
    // A long identifier can wrap even when it contains no spaces.
    line = '';
    for (const char of word) {
      if (line && measure(line + char) > width) {
        lines.push(line);
        line = '';
      }
      line += char;
    }
  }
  if (line) lines.push(line);
  if (lines.length <= maxLines) return lines;

  const tail = Array.from(lines.at(-1));
  while (measure(`… ${tail.join('')}`) > width && tail.length) tail.shift();
  return [...lines.slice(0, maxLines - 1), `… ${tail.join('')}`];
}
