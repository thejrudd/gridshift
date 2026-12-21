import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';

const SRC = new URL('../../src/', import.meta.url);

async function sourceFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = await Promise.all(entries.map(entry => {
    const url = new URL(entry.name + (entry.isDirectory() ? '/' : ''), dir);
    if (entry.isDirectory()) return sourceFiles(url);
    return entry.name.endsWith('.jsx') ? [url] : [];
  }));
  return files.flat();
}

// An invisible full-screen button behind a menu only closes the menu. If it gets
// press feedback, a tap outside the menu shades and shrinks the whole screen.
test('every full-screen menu backdrop button opts out of press feedback', async () => {
  const backdrops = [];
  for (const file of await sourceFiles(SRC)) {
    const source = await readFile(file, 'utf8');
    // Brace-aware, so an `=>` inside an attribute does not end the tag early.
    for (const match of source.matchAll(/<button\b(?:[^>{}]|\{(?:[^{}]|\{[^{}]*\})*\})*>/gs)) {
      const tag = match[0];
      if (!/\bfixed inset-0\b|[\w-]*__scrim\b|aria-label="Close [^"]* menu"/.test(tag)) continue;
      backdrops.push({ file: file.pathname.split('/src/')[1], optedOut: tag.includes('data-press="none"') });
    }
  }
  assert.ok(backdrops.length >= 5, `found only ${backdrops.length} backdrop buttons`);
  assert.deepEqual(backdrops.filter(backdrop => !backdrop.optedOut), []);
});
