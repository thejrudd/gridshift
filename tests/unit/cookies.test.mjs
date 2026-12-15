import assert from 'node:assert/strict';
import test from 'node:test';

import { parseCookies } from '../../server/cookies.js';

test('parseCookies reads named values and decodes them', () => {
  assert.deepEqual(
    parseCookies('gridshift_live=abc%3D%3D; theme=dark'),
    { gridshift_live: 'abc==', theme: 'dark' },
  );
});

test('parseCookies skips empty and malformed parts', () => {
  assert.deepEqual(parseCookies(' ; novalue; =orphan; a=1'), { a: '1' });
  assert.deepEqual(parseCookies(), {});
});
