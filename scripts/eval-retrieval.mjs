// `npm run eval:retrieval -- --chroma-path <dir> --label baseline`
// Runs ai-service/evaluation/retrieval_eval.py with the service's own virtualenv (see that file's docstring).
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const aiDir = path.join(root, 'ai-service')
const win = process.platform === 'win32'
const venvPython = path.join(aiDir, '.venv', win ? 'Scripts' : 'bin', win ? 'python.exe' : 'python')
const python = process.env.KNOT_PYTHON || (existsSync(venvPython) ? venvPython : win ? 'python' : 'python3')

const result = spawnSync(
  python,
  ['-X', 'utf8', path.join('evaluation', 'retrieval_eval.py'), ...process.argv.slice(2)],
  { cwd: aiDir, stdio: 'inherit', env: { ...process.env, PYTHONPATH: path.join(aiDir, 'src') } },
)
process.exit(result.status ?? 1)
