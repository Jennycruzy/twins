// The command line must at least load and print its usage.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

test('the twins command loads', () => {
  const r = spawnSync(process.execPath, [join(import.meta.dirname, '..', 'bin', 'twins.ts'), 'help'], { encoding: 'utf8' });
  assert.match(r.stdout, /usage: twins verify/);
  assert.doesNotMatch(r.stderr, /SyntaxError/);
});
