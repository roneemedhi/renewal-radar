/* Set theme before first paint: saved choice wins, else OS preference.
   External file only, live CSP is script-src 'self' with no unsafe-inline. */
try {
  var t = localStorage.getItem('renewal-radar-theme');
  if (t !== 'light' && t !== 'dark') {
    t = matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }
  document.documentElement.dataset.theme = t;
} catch (e) { document.documentElement.dataset.theme = 'dark'; }
