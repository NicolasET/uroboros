// The run marker, `.uroboros/active-run.json`, as the plugin's hooks read it —
// one place, so the three hooks read it the same way. Node standard library only.

'use strict';

const fs = require('fs');
const path = require('path');

/** Where the marker of the repo at `cwd` lives. */
function markerPath(cwd) {
  return path.join(cwd, '.uroboros', 'active-run.json');
}

/**
 * The marker's JSON. A leading byte-order mark is dropped first: a shell or an
 * editor may write one (Windows PowerShell 5.1's `Set-Content -Encoding utf8`
 * does), and JSON.parse refuses it. Throws when the file is missing or is not
 * JSON, so each hook keeps its own rule for doubt.
 */
function readMarker(cwd) {
  return JSON.parse(fs.readFileSync(markerPath(cwd), 'utf8').replace(/^﻿/, ''));
}

module.exports = { markerPath, readMarker };
