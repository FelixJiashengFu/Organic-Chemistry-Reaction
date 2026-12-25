// 用 Python 跑 tests/test_api.py：类型化接口、常驻进程、ochem()、命令入口和 skill 安装。没有 Python ≥ 3.10 时跳过。
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('../', import.meta.url));
const python = [process.env.OCG_RDKIT_PYTHON, 'python3', 'python'].filter(Boolean)
  .find(p => spawnSync(p, ['-c', 'import sys; sys.exit(sys.version_info < (3, 10))'], { windowsHide: true }).status === 0);

test('Python 接口：python tests/test_api.py', { skip: !python && '需要 Python ≥ 3.10' }, () => {
  const r = spawnSync(python, ['-W', 'error', path.join(repo, 'tests/test_api.py')], {
    encoding: 'utf8', cwd: repo, env: { ...process.env, PYTHONPATH: path.join(repo, 'python'), PYTHONDONTWRITEBYTECODE: '1' },
  });
  assert.equal(r.status, 0, r.stderr.slice(-6000));
  assert.match(r.stderr, /Ran \d+ tests/);
});
