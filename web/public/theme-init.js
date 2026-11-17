// Applies the saved (or system) colour theme before the app renders, so there is no flash.
(() => {
  try {
    const saved = localStorage.getItem('m28-theme');
    const theme = saved === 'light' || saved === 'dark' ? saved : window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    document.documentElement.dataset.theme = theme;
  } catch {
    document.documentElement.dataset.theme = 'light';
  }
})();
