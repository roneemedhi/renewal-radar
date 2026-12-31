import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// walkthrough.js is a classic script (CSP external file); load its pure
// helpers in a sandbox without a document.
const src = readFileSync(new URL('../assets/walkthrough.js', import.meta.url), 'utf8');
const sandbox = { module: { exports: {} } };
vm.runInNewContext(src, sandbox);
const { STATIONS, clamp, nextIndex, targetYaw, shortestTurn, projectPoint, stationPoint } = sandbox.module.exports;

test('orbit stations cover core plus every urgency band', () => {
  assert.equal(STATIONS.map(s => s.id).join(','), 'core,overdue,due-soon,watch,safe');
  assert.equal(STATIONS.slice(1).map(s => s.band).join(','), 'notice-passed,act-now,watch,safe');
});

test('station navigation wraps and turns the short way', () => {
  assert.equal(nextIndex(4, 1, 5), 0);
  assert.equal(nextIndex(0, -1, 5), 4);
  assert.equal(targetYaw(90), 0);
  assert.equal(shortestTurn(350, 10), 20);
  assert.equal(shortestTurn(10, 350), -20);
  assert.equal(clamp(99, 0.65, 2.2), 2.2);
  assert.equal(clamp(NaN, 0.65, 2.2), 0.65);
});

test('projection stays finite at zoom and pitch extremes', () => {
  for (const view of [{ yaw: 0, pitch: 24, zoom: 0.65 }, { yaw: 270, pitch: 72, zoom: 2.2 }]) {
    for (const s of STATIONS) {
      const p = projectPoint(stationPoint(s), view, { w: 390, h: 320 });
      assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && p.scale > 0, s.id);
    }
  }
});

test('walkthrough markup has accessible fallback controls', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  for (const id of ['walkStage', 'walkNext', 'walkPrev', 'walkCalm', 'walkLive', 'walkPanelTitle', 'themeToggle']) {
    assert.ok(html.includes(`id="${id}"`), id + ' present');
  }
  assert.match(html, /aria-live="polite"/);
  assert.match(src, /prefers-reduced-motion/);
});
