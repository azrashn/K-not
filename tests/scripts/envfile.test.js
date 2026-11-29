import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, test } from 'vitest'
import { duplicateEnvKeys, getEnv } from '../../scripts/lib/envfile.mjs'

test('E2E E2: a key written twice reads its last value (as dotenv) and is reported', () => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'knot-env-')), '.env')
  writeFileSync(file, 'UNIFIED_LLM_MODEL=\nOTHER=1\nUNIFIED_LLM_MODEL=qwen3:4b-instruct   # appended\n')
  expect(getEnv(file, 'UNIFIED_LLM_MODEL')).toBe('qwen3:4b-instruct')
  expect(duplicateEnvKeys(file)).toEqual(['UNIFIED_LLM_MODEL'])
  expect(getEnv(file, 'MISSING')).toBeNull()
})
