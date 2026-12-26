#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { parseArgs } from 'node:util'
import { askBack, checkDiff } from '../src/core.mjs'

const HELP = `fake-green: did the tests get easier instead of the code getting better?

  fake-green                 checks what you changed since the last commit
  fake-green main            checks everything since your branch left main
  git diff | fake-green -    reads a diff from a pipe
  fake-green --file a.diff   reads a saved diff

  --ask       also print a message to paste back to your coding agent
  --json      answer as JSON
  --github    mark the lines in a GitHub pull request
  -h, --help

Exit codes: 0 nothing serious, 1 tests were made easier, 2 it could not run.`

const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] })
const FLAGS = ['--no-color', '--no-ext-diff', '-M', '--src-prefix=a/', '--dst-prefix=b/']

try {
  const { values: v, positionals: [ref] } = parseArgs({ allowPositionals: true, options: { file: { type: 'string' }, ask: { type: 'boolean' }, json: { type: 'boolean' }, github: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } } })
  if (v.help) { console.log(HELP); process.exit(0) }
  let diff
  if (v.file) diff = readFileSync(v.file, 'utf8')
  else if (ref === '-') diff = readFileSync(0, 'utf8')
  else if (ref?.startsWith('-')) throw new Error('That is not a branch name')
  else if (ref) diff = git('diff', ...FLAGS, git('merge-base', ref, 'HEAD').trim(), '--')
  else diff = git('diff', ...FLAGS, 'HEAD', '--')
  if (diff.trim() && !/^(?:diff --git|--- |@@ )/m.test(diff)) throw new Error('That does not look like a git diff')

  const r = checkDiff(diff), red = r.findings.filter(f => f.level === 'red')
  if (v.json) console.log(JSON.stringify(r, null, 2))
  else {
    let last = ''
    for (const f of r.findings) {
      if (f.file !== last) console.log(`\n${last = f.file}`)
      console.log(`  ${f.level === 'red' ? 'RED   ' : 'yellow'} ${f.line ? `line ${f.line}: ` : ''}${f.title}\n         ${f.detail}${f.code ? `\n         > ${f.code}` : ''}`)
    }
    const files = `${r.files} ${r.files === 1 ? 'file' : 'files'} read, ${r.tests} of them tests.`
    console.log(r.findings.length ? `\n${red.length} red, ${r.findings.length - red.length} yellow. ${files}` : `Nothing found. ${files}`)
    if (v.ask && red.length) console.log(`\n--- paste this to your agent ---\n${askBack(r)}`)
  }
  if (v.github) {
    const safe = s => String(s).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A'), prop = s => safe(s).replace(/:/g, '%3A').replace(/,/g, '%2C')
    for (const f of r.findings) console.log(`::${f.level === 'red' ? 'error' : 'warning'} file=${prop(f.file)}${f.line ? `,line=${f.line}` : ''},title=${prop(f.title)}::${safe(f.detail)}`)
  }
  process.exitCode = red.length ? 1 : 0
} catch (e) { console.error(String(e.stderr || e.message).trim()); process.exitCode = 2 }
