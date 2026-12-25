import { appendFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import type { ToolOp } from '../shared/protocol'

export const RUNS_DIR = path.resolve(process.cwd(), 'runs')

export async function ensureRunsDir(): Promise<void> {
  await mkdir(RUNS_DIR, { recursive: true })
}

/** Append one full tool call — arguments, result, timing — to runs/<runId>.jsonl. */
export async function logOp(runId: string, op: ToolOp): Promise<void> {
  await ensureRunsDir()
  const file = path.join(RUNS_DIR, `${runId}.jsonl`)
  await appendFile(file, JSON.stringify(op) + '\n', 'utf8')
}
