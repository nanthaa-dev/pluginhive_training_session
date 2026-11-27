import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const repositoryRoot = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));

test('ignores environment-specific secret files but tracks the example template', () => {
  const ignored = spawnSync(
    'git',
    ['check-ignore', '--no-index', '-q', '--', '.env.production'],
    { cwd: repositoryRoot }
  );
  assert.equal(ignored.status, 0, '.env.production should be ignored');

  const example = spawnSync(
    'git',
    ['check-ignore', '--no-index', '-q', '--', '.env.example'],
    { cwd: repositoryRoot }
  );
  assert.equal(example.status, 1, '.env.example should remain trackable');
});
