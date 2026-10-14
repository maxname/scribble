// Runs before the app's modules (a classic script in index.html's head). A file
// rather than an inline script, so the page's CSP allows scripts from this
// origin only, with no 'unsafe-inline' or 'unsafe-eval' (docker/web-config.sh).

// The saved theme, so dark mode never flashes light. next-themes (storageKey
// "scribble-theme") takes over once React runs.
try {
  const theme = localStorage.getItem("scribble-theme") || "system";
  const dark =
    theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.add(dark ? "dark" : "light");
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
} catch {
  // Storage unavailable (private mode etc.): next-themes falls back to the system theme.
}

// Zod without its eval-compiled object parsers: the CSP forbids eval anyway, and
// Zod's probe for it (when the first schema is built) would be reported as a
// violation. Zod reads this object when it loads, before any schema module runs.
globalThis.__zod_globalConfig = { ...globalThis.__zod_globalConfig, jitless: true };
