import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

// Regression: factory CSP is script-src 'self' https://auth.productbyronee.me
// with no 'unsafe-inline'. Any inline <script> body or inline event handler
// is silently blocked live, even though it runs in local no-CSP harnesses.
test('no inline scripts or handlers (CSP script-src self)', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const scripts = [...html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)];
  assert.ok(scripts.length >= 3, 'theme, app and walkthrough scripts present');
  for (const m of scripts) {
    assert.match(m[1], /\bsrc=/, 'script tag must load an external file');
    assert.equal(m[2].trim(), '', 'inline script body would be blocked by CSP');
  }
  assert.doesNotMatch(html, /\son(?:click|input|change|submit|load)=/i);
  for (const f of ['assets/theme.js', 'assets/app.js', 'assets/logic.js', 'assets/walkthrough.js', 'assets/styles.css']) {
    assert.ok(existsSync(new URL('../' + f, import.meta.url)), f + ' exists');
    assert.ok(html.includes(f) || f.endsWith('logic.js'), f + ' referenced from index.html');
  }
  // No payment code: enquiry-only, per standing rule.
  assert.doesNotMatch(html, /razorpay|stripe|checkout|pay now/i);
});
