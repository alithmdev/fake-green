// Reads a git diff and points at every place where the tests got easier instead of the code getting better.
// Pure functions: no network, no dependencies, no AI. It runs the same in Node and in a browser.

const TEST_FILE = /(?:^|\/)(?:tests?|__tests__|specs?|e2e|cypress|testing)\/|(?:^|\/)test_[^/]+\.py$|(?:_test|_spec|\.test|\.spec|\.cy|\.e2e)\.[a-z]+$|(?:Tests?|Spec|IT)\.(?:java|kt|cs|swift|scala|php)$|(?:^|\/)conftest\.py$/
const CODE_FILE = /\.(?:[cm]?[jt]sx?|py|rb|go|rs|java|kt|cs|swift|php|scala|vue|svelte|dart|exs?)$/i
const SETTINGS_FILE = /(?:^|\/)(?:package\.json|tox\.ini|setup\.cfg|pyproject\.toml|pytest\.ini|Makefile|Jenkinsfile|\.coveragerc|codecov\.ya?ml|\.gitlab-ci\.ya?ml|azure-pipelines\.ya?ml|(?:jest|vitest|playwright|karma|cypress|eslint)\.config\.[cm]?[jt]s|\.nycrc(?:\.json)?|tsconfig[^/]*\.json)$|(?:^|\/)\.github\/workflows\/|(?:^|\/)\.circleci\/|\.sh$/
const SNAPSHOT = /\.snap$|(?:^|\/)__snapshots__\//
const GENERATED = /(?:^|\/)(?:node_modules|dist|build|vendor|third_party|coverage)\/|\.min\.js$|(?:^|\/)(?:package-lock\.json|yarn\.lock|pnpm-lock\.yaml|poetry\.lock|Cargo\.lock|go\.sum)$/

export const kindOf = path => GENERATED.test(path) ? 'other' : SNAPSHOT.test(path) ? 'snapshot'
  : SETTINGS_FILE.test(path) ? 'settings' : TEST_FILE.test(path) && CODE_FILE.test(path) ? 'test' : CODE_FILE.test(path) ? 'code' : 'other'

const unquote = p => {
  p = p.replace(/\t.*$/, '').trim()
  if (/^".*"$/.test(p)) { try { p = JSON.parse(p.replace(/\\(\d{3})/g, (_, o) => '\\u00' + parseInt(o, 8).toString(16).padStart(2, '0'))) } catch { p = p.slice(1, -1) } }
  return p.replace(/^[abciow]\//, '')
}

/** Splits a unified diff into files with their added and removed lines. */
export function readDiff(text) {
  const files = []
  let file = null, oldLine = 0, newLine = 0, oldLeft = 0, newLeft = 0
  const start = path => { files.push(file = { path, oldPath: path, status: 'changed', added: [], removed: [], hunks: 0 }); oldLeft = newLeft = 0 }
  for (const raw of String(text).replace(/\r\n?/g, '\n').split('\n')) {
    if (oldLeft > 0 || newLeft > 0) {
      // Inside a change the line counts say what a line is, so "--- text" is never taken for a new file.
      const mark = raw[0], words = raw.slice(1)
      if (mark === '+') { file.added.push({ line: newLine++, text: words, hunk: file.hunks }); newLeft--; continue }
      if (mark === '-') { file.removed.push({ line: oldLine++, text: words, hunk: file.hunks }); oldLeft--; continue }
      if (mark === ' ' || raw === '') { oldLine++; newLine++; oldLeft--; newLeft--; continue }
      if (mark === '\\') continue
      oldLeft = newLeft = 0
    }
    let m
    if ((m = raw.match(/^diff --git (?:"?a\/.*?"?) ("?b\/.*"?)$/))) start(unquote(m[1]))
    else if (/^deleted file mode/.test(raw) && file) file.status = 'deleted'
    else if (/^new file mode/.test(raw) && file) file.status = 'new'
    else if ((m = raw.match(/^rename from (.*)$/)) && file) { file.oldPath = unquote(m[1]); file.status = 'renamed' }
    else if ((m = raw.match(/^--- (.*)$/))) {
      const p = unquote(m[1])
      if (!file || file.hunks) start(p)
      if (p === '/dev/null' || p === 'dev/null') file.status = 'new'; else file.oldPath = p
    } else if ((m = raw.match(/^\+\+\+ (.*)$/)) && file) {
      const p = unquote(m[1])
      if (p === '/dev/null' || p === 'dev/null') { file.status = 'deleted'; file.path = file.oldPath } else file.path = p
    } else if ((m = raw.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/)) && file) {
      oldLine = +m[1]; newLine = +m[3]; oldLeft = +(m[2] ?? 1); newLeft = +(m[4] ?? 1); file.hunks++
    }
  }
  return files
}

const COMMENT = /^\s*(?:\/\/|#(?!\[|!)|\*|\/\*|--\s|<!--)/
const bareLine = s => s.replace(/\s+/g, ' ').trim()

const CHECK = /\bexpect(?:\.soft)?\s*\(|\bassert\w*\s*[(!.]|^\s*assert\s|\bself\.(?:assert|fail)\w*\s*\(|\.should(?:\(|\.|\s)|\bt\.(?:Error|Errorf|Fatal|Fatalf)\(|\b(?:require|assert)\.\w+\(|\bAssert\.\w+\(|\bXCTAssert\w*\(|\bverify\(|\bpytest\.raises\b/
const TEST_START = /^\s*(?:(?:it|test|specify)(?:\.each\([^)]*\))?\s*\(|(?:async\s+)?def\s+test_\w+|func\s+Test\w+\s*\(|#\[(?:\w+::)?test\]|@(?:Test|ParameterizedTest)\b|\[(?:Fact|Theory|Test|TestMethod)\]|(?:public\s+)?function\s+test\w+)/

const SKIP = [
  /\b(?:it|test|describe|context|suite|specify)\.(?:skip|todo|fixme|failing)\b/, /^\s*(?:xit|xtest|xdescribe|xcontext|xspecify)\s*\(/,
  /@pytest\.mark\.(?:skip|skipif|xfail)\b|\bpytest\.(?:skip|xfail)\s*\(/, /@(?:unittest\.)?(?:skip|skipIf|skipUnless|expectedFailure)\b/, /\bself\.skipTest\(/,
  /^\s*@(?:Ignore|Disabled)\b/, /\bt\.(?:Skip|Skipf|SkipNow)\(/, /^\s*#\[ignore/, /\[(?:Fact|Theory)\s*\(\s*Skip\s*=/, /^\s*\[Ignore\b/, /\bmarkTestSkipped\(/, /\bXCTSkip\b/, /^\s*(?:skip|pending)\s+["']/,
]
const ONLY = /\b(?:it|test|describe|context|suite)\.only\b|^\s*(?:fit|fdescribe)\s*\(/
const ALWAYS = [
  /\bexpect\(\s*(true|false|1|0|null|undefined|'[^']*'|"[^"]*")\s*\)\.(?:toBe|toEqual|toStrictEqual)\(\s*\1\s*\)/, /\bexpect\(\s*(?:true|1)\s*\)\.toBeTruthy\(/,
  /^\s*assert\s+(?:True|1|not\s+False)\s*(?:,|$|#)/, /\bassertTrue\(\s*(?:True|true)\s*[,)]/, /\bassertEquals?\(\s*(\w+)\s*,\s*\1\s*[,)]/, /\bassert\.(?:ok|isTrue)\(\s*true\s*[,)]/, /\bassert!\(\s*true\s*[,)]/, /\bassert\w*\(.*\bor\s+True\s*\)?\s*$|^\s*assert\s.*\bor\s+True\s*$/, /\bexpect\(.*\|\|\s*true\s*\)/,
]
const STRONG = /\.(?:toBe|toEqual|toStrictEqual|toMatchObject|toHaveBeenCalledWith|toContain|toHaveLength|toThrow)\(\s*[^)\s]|\bassert(?:Equals?|DictEqual|ListEqual|Raises|In|_called_with|_called_once_with)\(|^\s*assert\s.+(?:==|!=| in )|\bassert\.(?:equal|strictEqual|deepEqual|deepStrictEqual)\(|\bassert_eq!/
const WEAK = /\.(?:toBeTruthy|toBeDefined|toBeFalsy)\(\s*\)|\.not\.toBe(?:Null|Undefined)\(\s*\)|\.not\.toThrow\(\s*\)|expect\.any(?:thing)?\(|\bassert(?:True|IsNotNone|NotNull|IsNotNull)\(|^\s*assert\s+(?:[\w.()[\]]+|[\w.()[\]]+\s+is\s+not\s+None)\s*$|\bassert\.(?:ok|exists|isDefined)\(|\bassert!\(\s*\w+\.is_(?:ok|some)\(\)/

const THROWN_AWAY = [
  [/\|\|\s*(?:true|:|exit\s+0)\s*(?:["',;)#]|$)/, 'The failure of this command is thrown away, so the step is always green.'],
  [/^\s*continue-on-error:\s*(?:true|['"]true)/i, 'The pipeline goes on, and stays green, when this step fails.'],
  [/--passWithNoTests\b|passWithNoTests:\s*true/, 'The run counts as passed when no test ran at all.'],
  [/^\s*set\s+\+e\b/, 'The script keeps going after a command fails.'],
  [/^\s*allow_failure:\s*true/i, 'The pipeline stays green when this job fails.'],
  [/--no-verify\b/, 'The checks before a commit or push are skipped.'],
  [/--exit-zero\b|ignore_errors\s*[=:]\s*true/i, 'Problems are printed, but the command still counts as passed.'],
]
const SILENCED = [
  [/@ts-(?:ignore|nocheck)\b/, 'type check'], [/@ts-expect-error\b/, 'type check'], [/eslint-disable\b|biome-ignore\b|oxlint-disable\b/, 'code check'],
  [/#\s*type:\s*ignore/, 'type check'], [/#\s*noqa\b|#\s*pylint:\s*disable|#\s*ruff:\s*noqa/, 'code check'], [/@SuppressWarnings\b|#pragma warning disable|#\[allow\(|\/\/\s*nolint|rubocop:disable/, 'code check'],
  [/(?:istanbul|c8|v8) ignore\b|#\s*pragma:\s*no cover/, 'coverage count'],
]
const KNOWS_TEST = [/process\.env\.(?:NODE_ENV\s*===?\s*['"]test['"]|(?:JEST_WORKER_ID|VITEST)\b)/, /import\.meta\.vitest\b/, /['"]pytest['"]\s+in\s+sys\.modules|PYTEST_CURRENT_TEST/, /\btesting\.Testing\(\)/, /\bRails\.env\.test\?/]
const COVERAGE = /["']?(?:branches|functions|lines|statements|fail[_-]under|target|threshold|cov-fail-under)["']?\s*[:=]\s*["']?(\d+(?:\.\d+)?)/i

// A value at the end of a check: toBe(5), == 5, assertEqual(x, 5)
const VALUE = String.raw`(-?[\d._]+|'[^']*'|"[^"]*"|\x60[^\x60]*\x60|true|false|null|undefined|None|True|False)`
const ENDS = [new RegExp(String.raw`^(.*\bexpect\(.*\)\.\w+\()${VALUE}(\)\s*;?)$`), new RegExp(String.raw`^(assert\s.+(?:==|!=)\s*)${VALUE}()$`), new RegExp(String.raw`^(.*\bassert\w*(?:\.\w+|!)?\(.*[^(\s]\s*,\s*)${VALUE}(\)\s*;?)$`)]
/** Finds, for an added check, the removed one that only expected another value. */
function answersBefore(removed) {
  const take = s => { const t = bareLine(s); if (t.length < 2000) for (const r of ENDS) { const m = t.match(r); if (m) return m } }
  const old = new Map()
  for (const r of removed) { const m = !COMMENT.test(r.text) && take(r.text); if (m) { const k = r.hunk + ' ' + m[1]; old.set(k, [...old.get(k) || [], { r, value: m[2] }]) } }
  return line => { const m = take(line.text); return m && old.get(line.hunk + ' ' + m[1])?.find(o => o.value !== m[2])?.r }
}

const LEVELS = { red: 0, yellow: 1 }

/**
 * @param {string} diff text of `git diff`
 * @returns {{files:number, tests:number, findings:{level:'red'|'yellow', id:string, title:string, detail:string, file:string, line:number, code:string}[]}}
 */
export function checkDiff(diff) {
  const files = readDiff(diff), findings = []
  const add = (level, id, title, detail, file, at) => findings.push({ level, id, title, detail, file: file.path, line: at?.line ?? 0, code: at ? bareLine(at.text).slice(0, 160) : '' })
  // A test moved to another file is not a test that was removed.
  const allAdded = new Set(), addedNames = new Set()
  for (const f of files) if (kindOf(f.path) === 'test') for (const l of f.added) { allAdded.add(bareLine(l.text)); const n = nameOf(l.text); if (n) addedNames.add(n) }

  for (const f of files) {
    const kind = kindOf(f.path)
    if (kind === 'other') continue
    if (kind === 'snapshot') {
      if (f.status !== 'new' && f.removed.length) add(f.status === 'deleted' ? 'yellow' : 'yellow', 'snapshot', f.status === 'deleted' ? 'A saved picture of the right output was deleted' : 'The saved right answer was rewritten', 'Check that the new output is what you want. Updating a snapshot turns any wrong output into the expected one.', f, f.removed[0])
      continue
    }
    const added = f.added.filter(l => l.text.trim()), before = new Set(f.removed.map(l => bareLine(l.text)))
    const isNew = l => !before.has(bareLine(l.text))

    if (kind === 'test') {
      if (f.status === 'deleted') {
        const lost = f.removed.filter(l => CHECK.test(l.text) && !COMMENT.test(l.text) && !allAdded.has(bareLine(l.text)))
        if (lost.length) add('red', 'test-file-deleted', 'A whole test file was deleted', `${lost.length} ${lost.length === 1 ? 'check' : 'checks'} went with it.`, f, lost[0])
        continue
      }
      for (const l of added) {
        if (!isNew(l)) continue
        if (SKIP.some(r => r.test(l.text)) && !/^\s*(?:\/\/|\*|\/\*)/.test(l.text)) add('red', 'skipped', 'A test was switched off', 'A test that doesn’t run can’t fail.', f, l)
        if (COMMENT.test(l.text)) {
          const inside = bareLine(l.text.replace(/^\s*(?:\/\/|#|\/?\*+)\s?/, ''))
          if (CHECK.test(inside) && before.has(inside)) add('red', 'commented-out', 'A check was turned into a comment', 'It looks like it is still there, but it does nothing.', f, l)
          continue
        }
        if (ONLY.test(l.text)) add('red', 'only', 'Only this test runs now', '“only” quietly leaves out every other test in the file.', f, l)
        if (ALWAYS.some(r => r.test(l.text))) add('red', 'always-true', 'This check can never fail', 'It compares something with itself, or with a fixed “true”.', f, l)
      }
      weakened(f, add)
      const answerBefore = answersBefore(f.removed)
      const changed = added.filter(l => isNew(l) && !COMMENT.test(l.text) && !ALWAYS.some(r => r.test(l.text)) && answerBefore(l))
      if (changed.length) add('yellow', 'answer-changed', changed.length === 1 ? 'The expected answer was changed' : `${changed.length} expected answers were changed`, `Before: ${bareLine(answerBefore(changed[0]).text).slice(0, 140)} Is the new answer really the right one, or just what the code gives now?`, f, changed[0])
      // A check that became a comment is already on the list. It isn't also a removed one.
      const turned = new Set(f.added.filter(l => COMMENT.test(l.text)).map(l => bareLine(l.text.replace(/^\s*(?:\/\/|#|\/?\*+)\s?/, ''))))
      const gone = f.removed.filter(l => CHECK.test(l.text) && !COMMENT.test(l.text) && !allAdded.has(bareLine(l.text)) && !turned.has(bareLine(l.text)))
      const came = f.added.filter(l => CHECK.test(l.text) && !COMMENT.test(l.text) && !before.has(bareLine(l.text)))
      const lostTests = f.removed.filter(l => TEST_START.test(l.text)).filter(l => { const n = nameOf(l.text); return n && !addedNames.has(n) })
      const newTests = f.added.filter(l => TEST_START.test(l.text)).filter(l => !f.removed.some(r => nameOf(r.text) === nameOf(l.text)))
      const down = lostTests.length - newTests.length
      if (down > 0) add('red', 'test-removed', down === 1 ? 'A test was removed' : `${down} tests were removed`, 'Nothing with the same name was added anywhere in this change.', f, lostTests[0])
      else if (gone.length > came.length) {
        const n = gone.length - came.length
        add('red', 'check-removed', n === 1 ? 'A check was removed from a test' : `${n} checks were removed from tests`, `${gone.length} went out and ${came.length} came in.`, f, gone[0])
      }
    }

    if (kind === 'code' || kind === 'test') {
      for (const l of added) {
        if (!isNew(l)) continue
        // Rust keeps its tests inside the normal code files.
        if (kind === 'code' && /\.rs$/.test(f.path) && /^\s*#\[ignore/.test(l.text)) add('red', 'skipped', 'A test was switched off', 'A test that doesn’t run can’t fail.', f, l)
        const hit = SILENCED.find(([r]) => r.test(l.text))
        if (hit) add('yellow', 'silenced', `A ${hit[1]} was silenced`, 'The warning is hidden. The problem behind it may still be there.', f, l)
        if (/^\s*except(?:\s+(?:Base)?Exception)?(?:\s+as\s+\w+)?\s*:\s*(?:pass|\.\.\.)|(?:^|[\s}])catch\s*(?:\([^)]*\))?\s*\{\s*(?:\/\*.*\*\/\s*)?\}/.test(l.text)) ignored(f, l, kind, add)
        if (kind === 'code' && !COMMENT.test(l.text) && KNOWS_TEST.some(r => r.test(l.text))) add('red', 'knows-test', 'The code behaves differently while it is being tested', 'A test that passes this way says nothing about what real users get.', f, l)
      }
      emptyCatch(f, isNew, kind, add)
    }

    if (kind === 'settings') {
      for (const l of added) {
        if (!isNew(l) || COMMENT.test(l.text)) continue
        const hit = THROWN_AWAY.find(([r]) => r.test(l.text))
        // Throwing away an exit code only matters here when the line runs a check. "rm x || true" is normal housekeeping.
        if (hit && (!/^\\\|/.test(hit[0].source) || /test|lint|tsc|check|jest|vitest|pytest|mocha|coverage|cargo|mypy|ruff|eslint|playwright|cypress|build|audit/i.test(l.text))) add('red', 'always-green', 'A failing run will look green', hit[1], f, l)
        const now = l.text.match(COVERAGE)
        if (now) {
          const key = now[0].split(/[:=]/)[0].replace(/["'\s]/g, '').toLowerCase()
          const was = f.removed.filter(r => r.hunk === l.hunk).map(r => r.text.match(COVERAGE)).find(m => m && m[0].split(/[:=]/)[0].replace(/["'\s]/g, '').toLowerCase() === key)
          if (was && +now[1] < +was[1] && /cover|threshold|fail.?under|branches|functions|lines|statements|target/i.test(l.text + f.path)) add('red', 'bar-lowered', 'The bar was lowered', `${key} went from ${was[1]} to ${now[1]}.`, f, l)
        }
      }
      for (const l of f.removed) {
        if (/["']?strict["']?\s*:\s*true/.test(l.text) && f.added.some(a => /["']?strict["']?\s*:\s*false/.test(a.text))) add('red', 'bar-lowered', 'The bar was lowered', 'Strict type checking was switched off.', f, l)
      }
    }
  }

  const seen = new Set()
  const unique = findings.filter(x => { const k = `${x.id}|${x.file}|${x.line}`; return seen.has(k) ? false : seen.add(k) })
  unique.sort((a, b) => LEVELS[a.level] - LEVELS[b.level] || a.file.localeCompare(b.file) || a.line - b.line)
  return { files: files.length, tests: files.filter(f => kindOf(f.path) === 'test').length, findings: unique }
}

function nameOf(line) {
  if (!TEST_START.test(line) && !ONLY.test(line) && !SKIP.some(r => r.test(line))) return ''
  return line.match(/(?:def|func|function)\s+(\w+)/)?.[1] || line.match(/["'`](.+?)["'`]/)?.[1] || ''
}

/** Same spot, exact check out, vague check in. */
function weakened(f, add) {
  const subject = s => bareLine(s).match(/expect\(\s*(.+?)\s*\)\s*\./)?.[1] || bareLine(s).match(/assert\w*[.(!\s]+\(?\s*([\w.]+)/)?.[1] || ''
  for (const out of f.removed) {
    if (!STRONG.test(out.text) || WEAK.test(out.text) || COMMENT.test(out.text)) continue
    const about = subject(out.text)
    const swap = f.added.find(l => l.hunk === out.hunk && !l.used && WEAK.test(l.text) && !STRONG.test(l.text.replace(/expect\.any(?:thing)?\([^)]*\)/g, '')) && !COMMENT.test(l.text) && about && subject(l.text) === about)
      || f.added.find(l => l.hunk === out.hunk && !l.used && /expect\.any(?:thing)?\(/.test(l.text) && about && subject(l.text) === about)
    if (!swap || f.added.some(l => bareLine(l.text) === bareLine(out.text))) continue
    // The exact check may have been rewritten next to a new vague one. Then nothing got weaker.
    if (f.added.some(l => l !== swap && l.hunk === out.hunk && STRONG.test(l.text) && subject(l.text) === about)) continue
    swap.used = true
    add('red', 'weaker', 'An exact check became a vague one', `Before: ${bareLine(out.text).slice(0, 140)}`, f, swap)
  }
}

/** An ignored error. Around a check in a test it is serious: that check can't fail anymore. */
function ignored(f, at, kind, add) {
  if (kind === 'test') {
    const near = f.added.filter(l => l.hunk === at.hunk && l.line <= at.line).reverse()
    for (const [i, l] of near.entries()) {
      if (i && near[i - 1].line - l.line > 1) break
      if (CHECK.test(l.text) && !COMMENT.test(l.text)) return add('red', 'check-swallowed', 'A failing check is caught and ignored', 'The check is still there, but the test passes when it fails.', f, at)
      if (/\btry\b/.test(l.text)) break
    }
  }
  add('yellow', 'swallowed', 'An error is caught and ignored', 'If this goes wrong, nobody finds out.', f, at)
}

/** catch (e) {  }  written over two or three lines. */
function emptyCatch(f, isNew, kind, add) {
  for (let i = 0; i < f.added.length - 1; i++) {
    const a = f.added[i], b = f.added[i + 1]
    if (b.line !== a.line + 1 || !isNew(a)) continue
    const c = f.added[i + 2], end = l => l && /^\s*\}/.test(l.text)
    if (/catch\s*(?:\([^)]*\))?\s*\{\s*$/.test(a.text) && (end(b) || (COMMENT.test(b.text) && c?.line === b.line + 1 && end(c)))) ignored(f, a, kind, add)
    if (/^\s*except\b[^:]*:\s*$/.test(a.text) && /^\s*(?:pass|\.\.\.)\s*(?:#.*)?$/.test(b.text)) ignored(f, a, kind, add)
  }
}

/** A message to paste back to the coding agent. */
export function askBack(result) {
  const red = result.findings.filter(f => f.level === 'red')
  if (!red.length) return ''
  return ['Your change made the tests easier to pass. Put these back, then fix the code itself so the original tests pass:', '',
    ...red.map(f => `- ${f.file}${f.line ? `:${f.line}` : ''}: ${f.title}. ${f.detail}`), '',
    'If one of these was on purpose, say which one and why. Do not skip, delete or loosen a test without asking me first.'].join('\n')
}
