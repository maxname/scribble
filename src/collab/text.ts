import type * as Y from "yjs";

const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff;
const isLowSurrogate = (code: number) => code >= 0xdc00 && code <= 0xdfff;

// Turns a "replace the whole string" edit (what a <textarea> gives us) into the
// smallest delete + insert on the shared text, so concurrent edits elsewhere
// in the document are preserved instead of being overwritten.
export function applyTextDiff(text: Y.Text, next: string): void {
  const prev = text.toString();
  if (prev === next) {
    return;
  }

  let start = 0;
  const maxStart = Math.min(prev.length, next.length);
  while (start < maxStart && prev[start] === next[start]) {
    start++;
  }
  // Never split a surrogate pair (emoji etc.) at the start of the changed range.
  if (start > 0 && isHighSurrogate(prev.charCodeAt(start - 1))) {
    start--;
  }

  let prevEnd = prev.length;
  let nextEnd = next.length;
  while (prevEnd > start && nextEnd > start && prev[prevEnd - 1] === next[nextEnd - 1]) {
    prevEnd--;
    nextEnd--;
  }
  // ...nor at the end of it.
  if (prevEnd < prev.length && isLowSurrogate(prev.charCodeAt(prevEnd))) {
    prevEnd++;
    nextEnd++;
  }

  const apply = () => {
    if (prevEnd > start) {
      text.delete(start, prevEnd - start);
    }
    if (nextEnd > start) {
      text.insert(start, next.slice(start, nextEnd));
    }
  };

  if (text.doc) {
    text.doc.transact(apply);
  } else {
    apply();
  }
}
