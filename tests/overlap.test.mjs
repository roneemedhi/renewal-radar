import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

// Overlap fix regression: the 3D renewal-orbit walkthrough was removed
// entirely (urgency bands do not need 3D exploration), the status message
// must stay in normal flow so it can never overlay cards, and the filter
// selects must wrap rather than truncate their text.
test('no walkthrough or orbit markup, code or asset remains', () => {
  for (const f of ['index.html', 'assets/app.js', 'assets/styles.css']) {
    const src = readFileSync(new URL('../' + f, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /walkthrough|walk-|orbit/i, f);
  }
  assert.equal(existsSync(new URL('../assets/walkthrough.js', import.meta.url)), false);
});

test('status is an in-flow dismissible region, never a fixed overlay', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../assets/styles.css', import.meta.url), 'utf8');
  assert.match(html, /class="status-region"/);
  assert.match(html, /id="statusDismiss"/);
  assert.ok(html.indexOf('status-region') < html.indexOf('summaryBand'), 'status region sits in flow above the summary');
  assert.doesNotMatch(css, /position\s*:\s*fixed/i);
  assert.match(css, /\.status-region \{[^}]*min-height:/, 'reserved space so messages cause no overlap or shift');
});

test('filter selects wrap to their own rows instead of truncating', () => {
  const css = readFileSync(new URL('../assets/styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.filters \{[^}]*repeat\(auto-fit, minmax\(min\(210px, 100%\), 1fr\)\)/);
});
