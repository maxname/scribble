// A stable colour per user (avatars, presence, live cursors): a pastel
// background with deep text, and a solid tone for cursors and name chips.
export interface UserColor {
  bg: string;
  fg: string;
  solid: string;
}

const COLORS: readonly UserColor[] = [
  { bg: "#e3f2ea", fg: "#14532d", solid: "#2fa757" },
  { bg: "#fdebdd", fg: "#7c3a0e", solid: "#c2611f" },
  { bg: "#e6eefb", fg: "#1e3a6e", solid: "#1d4ed8" },
  { bg: "#fbe4e2", fg: "#7f1d1d", solid: "#c2362e" },
  { bg: "#fcf3d2", fg: "#5c4500", solid: "#a17a00" },
  { bg: "#eee7fb", fg: "#4c1d95", solid: "#7c3aed" },
  { bg: "#e0f2f1", fg: "#134e4a", solid: "#0f8a80" },
];

export function userColor(id: string): UserColor {
  let hash = 0;
  for (const char of id) {
    hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  }
  return COLORS[hash % COLORS.length] as UserColor;
}
