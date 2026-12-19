// The Stop hook's relaunch cap (hooks/goal-gate.js): every marker has one.
// Run with `node --test` from the repository root. Node standard library only.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const HOOK = path.resolve(__dirname, '..', 'hooks', 'goal-gate.js');
const SESSION = 'session-1';

/** Runs the Stop hook in a fresh project whose marker is `marker`; returns its decision and the marker it left. */
function stop(marker) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'uroboros-cap-'));
  const file = path.join(cwd, '.uroboros', 'active-run.json');
  fs.mkdirSync(path.dirname(file));
  fs.writeFileSync(file, JSON.stringify({ mode: 'goal', feature: 'f', dir: '.uroboros/f', session_id: SESSION, status: 'active', ...marker }));
  const result = spawnSync(process.execPath, [HOOK], { input: JSON.stringify({ cwd, session_id: SESSION, background_tasks: [] }), encoding: 'utf8' });
  const after = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.rmSync(cwd, { recursive: true, force: true });
  assert.equal(result.status, 0);
  return { blocked: result.stdout ? JSON.parse(result.stdout).decision === 'block' : false, reason: result.stdout, relaunches: after.relaunches };
}

test('a numeric cap relaunches until it is reached', () => {
  assert.deepEqual([stop({ rounds_max: 4, relaunches: 3 }).blocked, stop({ rounds_max: 4, relaunches: 4 }).blocked], [true, false]);
});

test('a relaunch is counted in the marker and named in the reason', () => {
  const { relaunches, reason } = stop({ rounds_max: 6, relaunches: 2 });
  assert.equal(relaunches, 3);
  assert.match(reason, /relaunch 3\/6/);
});

test('a marker without rounds_max is capped at 3', () => {
  assert.deepEqual([stop({ relaunches: 2, rounds_used: 0 }).blocked, stop({ relaunches: 3, rounds_used: 0 }).blocked], [true, false]);
});

test('rounds_max null, written by --auto before it had a cap, is capped at 6', () => {
  const early = stop({ rounds_max: null, relaunches: 5 });
  assert.equal(early.blocked, true);
  assert.match(early.reason, /relaunch 6\/6/);
  assert.equal(stop({ rounds_max: null, relaunches: 6 }).blocked, false);
  assert.equal(stop({ rounds_max: null, relaunches: 500 }).blocked, false);
});
