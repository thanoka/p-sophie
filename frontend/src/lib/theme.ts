export type Theme = "light" | "dark";

export const themeStorageKey = "stocksophie-theme";

// Apply the saved palette before the first paint, including on static routes.
export const themeStartupScript = `(() => {
  const key = ${JSON.stringify(themeStorageKey)};
  function applyPreference() {
    try {
      document.documentElement.dataset.theme = localStorage.getItem(key) === "dark" ? "dark" : "light";
    } catch {}
  }
  applyPreference();
  window.addEventListener("storage", event => {
    if (event.key === key || event.key === null) applyPreference();
  });
})();`;
