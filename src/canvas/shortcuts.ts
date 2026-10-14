// The key a shortcut means (a lower-case Latin letter or «/»; null: none),
// whatever the keyboard layout. On a Latin layout it is the key's own letter
// (AZERTY's A is A); on another script's (Cyrillic…) the US letter on the
// same key — «к» is R, so R draws a rectangle as the tooltips promise. «/»
// is also the US «/» key where Cyrillic layouts have «.».
export function shortcutKey(event: Pick<KeyboardEvent, "key" | "code">): string | null {
  const char = event.key.length === 1 ? event.key.toLowerCase() : null;
  if (char && /^[a-z/]$/.test(char)) return char;
  // Another script's letter, a symbol ⌥ makes on macOS («®» for R), a dead key.
  const latin = char !== null && /^[\x20-\x7e]$/.test(char);
  const letter = latin ? undefined : /^Key([A-Z])$/.exec(event.code)?.[1];
  if (letter) return letter.toLowerCase();
  return event.code === "Slash" && (char === "." || !latin) ? "/" : null;
}
