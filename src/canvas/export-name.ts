// The file name a PNG export is saved under: the page name with characters
// file systems reject turned into spaces (so "a/b" stays two words),
// whitespace (line breaks…) collapsed.
export function pngFileName(pageName: string | undefined): string {
  const base = (pageName ?? "")
    .replace(/[\\/:*?"<>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 100);
  return `${base || "scribble"}.png`;
}
