export type Theme = "light" | "dark";

export const defaultTheme: Theme = "dark";

export const themeStorageKey = "stocksophie-theme";

// Use the original dark/gold palette unless the user explicitly saved Light mode.
// Apply before first paint, including when storage is unavailable.
export const themeStartupScript = `(() => {
  const key = ${JSON.stringify(themeStorageKey)};
  function applyPreference() {
    document.documentElement.dataset.theme = ${JSON.stringify(defaultTheme)};
    try {
      document.documentElement.dataset.theme = localStorage.getItem(key) === "light" ? "light" : "dark";
    } catch {}
  }
  applyPreference();
  window.addEventListener("storage", event => {
    if (event.key === key || event.key === null) applyPreference();
  });
})();`;
