// Reads a git diff and points at every place where the tests got easier instead of the code getting better.
// Pure functions: no network, no dependencies, no AI. It runs the same in Node and in a browser.

const TEST_FILE = /(?:^|\/)(?:tests?|__tests__|specs?|e2e|cypress|testing)\/|(?:^|\/)test_[^/]+\.py$|(?:_test|_spec|\.test|\.spec|\.cy|\.e2e)\.[a-z]+$|(?:Tests?|Spec|IT)\.(?:java|kt|cs|swift|scala|php)$|(?:^|\/)conftest\.py$|(?:^|\/)tests?\.rs$/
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
  const start = path => { files.push(file = { path, oldPath: path, status: 'changed', added: [], removed: [], kept: [], heads: [], hunks: 0 }); oldLeft = newLeft = 0 }
  for (const raw of String(text).replace(/\r\n?/g, '\n').split('\n')) {
    if (oldLeft > 0 || newLeft > 0) {
      // Inside a change the line counts say what a line is, so "--- text" is never taken for a new file.
      const mark = raw[0], words = raw.slice(1)
      if (mark === '+') { file.added.push({ line: newLine++, text: words, hunk: file.hunks }); newLeft--; continue }
      if (mark === '-') { file.removed.push({ line: oldLine++, text: words, hunk: file.hunks }); oldLeft--; continue }
      if (mark === ' ' || raw === '') { file.kept.push({ line: newLine++, old: oldLine++, text: words, hunk: file.hunks, kept: true }); oldLeft--; newLeft--; continue }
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
    } else if ((m = raw.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)/)) && file) {
      oldLine = +m[1]; newLine = +m[3]; oldLeft = +(m[2] ?? 1); newLeft = +(m[4] ?? 1); file.heads[++file.hunks] = m[5]
    }
  }
  return files
}

const COMMENT = /^\s*(?:\/\/|#(?!\[|!)|\*|\/\*|--\s|<!--)/
const bareLine = s => s.replace(/\s+/g, ' ').trim()

const CHECK = /\bexpect(?:\.soft)?\s*\(|\bassert\w*\s*[(!.]|^\s*assert\s|\bself\.(?:assert|fail)\w*\s*\(|\.should(?:\(|\.|\s)|\bt\.(?:Error|Errorf|Fatal|Fatalf)\(|\b(?:require|assert)\.\w+\(|\bAssert\.\w+\(|\bXCTAssert\w*\(|\bverify\(|\bpytest\.raises\b/
const TEST_START = /^\s*(?:(?:it|test|specify)(?:\.each\([^)]*\))?\s*\(|(?:async\s+)?def\s+test_\w+|func\s+(?:\([^)]*\)\s*)?(?:Test|Fuzz)\w*\s*\(|#\[(?:\w+::)?test\]|@(?:Test|ParameterizedTest)\b|\[(?:Fact|Theory|Test|TestMethod)\]|(?:public\s+)?function\s+test\w+)/

const SKIP = [
  /\b(?:it|test|describe|context|suite|specify)\.(?:skip|todo|fixme|failing)\b/, /^\s*(?:xit|xtest|xdescribe|xcontext|xspecify)\s*\(/,
  /@pytest\.mark\.(?:skip|skipif|xfail)\b|\bpytest\.(?:skip|xfail)\s*\(/, /@(?:unittest\.)?(?:skip|skipIf|skipUnless|expectedFailure)\b/, /\bself\.skipTest\(/,
  /^\s*@(?:Ignore|Disabled)\b/, /\bt\.(?:Skip|Skipf|SkipNow)\(/, /^\s*#\[ignore\b(?!\]\s*(?:mut\s+)?\w+\s*:)/, /^\s*#\[(?:cfg_attr|rustversion::attr)\(.*,\s*ignore\b/, /\[(?:Fact|Theory)\s*\(\s*Skip\s*=/, /^\s*\[Ignore\b/, /\bmarkTestSkipped\(/, /\bXCTSkip\b/, /^\s*(?:skip|pending)\s+["']/,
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
const KNOWS_TEST = [/process\.env\.(?:NODE_ENV\s*===?\s*['"]test['"]|(?:JEST_WORKER_ID|VITEST)\b)/, /import\.meta\.vitest\b/, /['"]pytest['"]\s+in\s+sys\.modules|PYTEST_CURRENT_TEST/, /\btesting\.Testing\(\)|\bflag\.Lookup\("test\.v"\)/, /\bcfg!\(\s*test\s*\)/, /\bRails\.env\.test\?/]
const COVERAGE = /["']?(?:branches|functions|lines|statements|fail[_-]under|target|threshold|cov-fail-under)["']?\s*[:=]\s*["']?(\d+(?:\.\d+)?)/i

// A value at the end of a check: toBe(5), == 5, assertEqual(x, 5)
const VALUE = String.raw`(-?[\d._]+|'[^']*'|"[^"]*"|\x60[^\x60]*\x60|true|false|null|undefined|None|True|False)`
const ENDS = [new RegExp(String.raw`^(.*\bexpect\(.*\)\.\w+\()${VALUE}(\)\s*;?)$`), new RegExp(String.raw`^(assert\s.+(?:==|!=)\s*)${VALUE}()$`), new RegExp(String.raw`^(.*\bassert\w*(?:\.\w+|!)?\(.*[^(\s]\s*,\s*)${VALUE}(\)\s*;?)$`)]
/** Finds, for an added check, the removed one that only expected another value. */
function answersBefore(removed, path, added) {
  // Go and Rust checks can end in a message, so the expected value is picked by its place, not by being last.
  const placed = t => {
    const c = GO.test(path) ? callIn(t, GO_CALL) : RUST.test(path) ? callIn(t, /\b(assert_eq|assert_ne)!\(/) : null
    if (!c || GO.test(path) && !/^(?:Equal|EqualValues|Exactly|JSONEq|Len)$/.test(c.name)) return
    const fixed = a => new RegExp(`^${VALUE}$`).test(a || '')
    const at = GO.test(path) ? (c.name === 'Len' ? 2 : 1) : fixed(c.args[1]) ? 1 : 0
    return fixed(c.args[at]) ? [t, c.name + ' ' + c.args.slice(0, GO.test(path) ? 3 : 2).filter((_, i) => i !== at).join(', '), c.args[at]] : null
  }
  const take = s => { const t = bareLine(s); if (t.length >= 2000) return; const m = placed(t); if (m !== undefined) return m; for (const r of ENDS) { const m = t.match(r); if (m) return m } }
  // A check that is still there, only further down, was not answered differently.
  const stayed = new Set(GO.test(path) || RUST.test(path) ? added.map(l => bareLine(l.text)) : [])
  const old = new Map()
  for (const r of removed) { const m = !COMMENT.test(r.text) && !stayed.has(bareLine(r.text)) && take(r.text); if (m) { const k = r.hunk + ' ' + m[1]; old.set(k, [...old.get(k) || [], { r, value: m[2] }]) } }
  return line => { const m = take(line.text); return m && old.get(line.hunk + ' ' + m[1])?.find(o => o.value !== m[2])?.r }
}

// Go and Rust need a closer look than one line at a time.
const GO = /\.go$/, RUST = /\.rs$/
const GO_CHECK = /^(?!\s*func\b).*(?:\b(?:b|tb)\.(?:Error|Errorf|Fatal|Fatalf)\(|\b(?:\w+\.)?(?:[Rr]equire|[Aa]ssert|[Cc]heck|[Ee]xpect|[Vv]erify)[A-Z_]\w*\(\s*(?:t|b|tb)\b)/
const RUST_CHECK = /\b(?:panic|unreachable|eqnice|\w*assert\w*)!\s*[([{]/
const isCheck = (path, text) => CHECK.test(text) || GO.test(path) && GO_CHECK.test(text) || RUST.test(path) && RUST_CHECK.test(text)
/** A line as it is compared between places. A Go helper takes "tb" where the test had "t". */
const sameAs = (path, text) => GO.test(path) ? bareLine(text).replace(/\((?:b|tb)\b/g, '(t') : bareLine(text)
/** Works something out once for each file or list, so a very long diff does not take minutes. */
const once = make => { const made = new WeakMap(); return key => made.get(key) ?? made.set(key, make(key)).get(key) }
/** The first line under each name. */
const firstBy = (lines, name) => { const found = new Map(); for (const l of lines) { const k = name(l); if (k !== undefined && !found.has(k)) found.set(k, l) } return found }
/** One side of a change in file order: the lines that stayed, with what came in or what went out. */
const inOrder = (kept, changed) => [...kept, ...changed].sort((a, b) => a.hunk - b.hunk || a.line - b.line)
const newSide = once(f => inOrder(f.kept, f.added)), oldSide = once(f => inOrder(f.kept.map(l => ({ ...l, line: l.old })), f.removed))

/** The part of a Rust code file that is its tests. */
function rustTests(f) {
  const pick = lines => {
    let hunk = 0, inside = false
    return lines.filter(l => {
      if (l.hunk !== hunk) { hunk = l.hunk; inside = /\bmod\s+\w*tests?\b/.test(f.heads[hunk]) }
      if (/^\s*#\[(?:cfg\((?:all\()?\s*test\b|(?:\w+::)?(?:test|cargo_test|rstest)\b)|^\s*(?:pub\s+)?mod\s+\w*tests?\b(?!\s*;)|^rgtest!/.test(l.text)) inside = true
      else if (/^\}|^[^\s#/].*;\s*$/.test(l.text)) inside = false
      return inside
    })
  }
  const now = pick(newSide(f))
  return { ...f, added: now.filter(l => !l.kept), removed: pick(oldSide(f)).filter(l => !l.kept), kept: now.filter(l => l.kept) }
}

const RUST_TEST = /^\s*#\[(?:\w+::)?(?:test|cargo_test|rstest|test_case)\b|^rgtest!/
/** The functions on one side of a Rust change, each with the #[...] lines above it. */
function rustFns(lines) {
  const fns = []
  let attrs = [], hunk = 0
  for (const l of lines) {
    if (l.hunk !== hunk) { hunk = l.hunk; attrs = [] }
    const name = l.text.match(/^\s*(?:#\[.*\]\s*)?(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?(?:unsafe\s+)?fn\s+(\w+)|^rgtest!\((\w+)/)
    if (name) { fns.push({ name: name[1] || name[2], at: l, attrs, test: RUST_TEST.test(l.text) || attrs.some(a => RUST_TEST.test(a.text)) }); attrs = [] }
    else if (/^\s*#\[/.test(l.text)) attrs.push(l)
    else if (l.text.trim() && !COMMENT.test(l.text)) attrs = []
  }
  return fns
}

/** The arguments of a call, from just after its "(". Null when the call goes on to the next line. */
function argsFrom(s, from) {
  const out = ['']
  for (let i = from, depth = 0, quoted = false; i < s.length; i++) {
    const c = s[i]
    if (quoted) { if (c === '\\') { out[out.length - 1] += c + s[++i]; continue } if (c === '"') quoted = false }
    else if (c === '"') quoted = true
    else if ('([{'.includes(c)) depth++
    else if (')]}'.includes(c)) { if (!depth--) return out.map(a => a.trim()) }
    else if (c === ',' && !depth) { out.push(''); continue }
    out[out.length - 1] += c
  }
  return null
}
const callIn = (s, start) => { const m = s.length < 2000 && s.match(start), args = m && argsFrom(s, m.index + m[0].length); return args ? { name: m[1], args } : null }
const GO_CALL = /\b(?:assert|require)\.(\w+?)f?\(/

/** What an exact check looks at. */
function exactAbout(path, text) {
  if (GO.test(path)) {
    const c = callIn(text, GO_CALL)
    if (!c || !/^(?:Equal|EqualValues|Exactly|JSONEq|YAMLEq|ElementsMatch|Len|Contains|ErrorIs|ErrorAs|EqualError|ErrorContains)$/.test(c.name)) return null
    return { error: /Error/.test(c.name), about: c.args.slice(1, /^(?:Equal|EqualValues|Exactly|JSONEq|YAMLEq|ElementsMatch)$/.test(c.name) ? 3 : 2).map(a => a.replace(/^len\((.*)\)$/, '$1')) }
  }
  const c = callIn(text, /\b(assert_eq)!\(/)
  return c && { about: c.args.slice(0, 2) }
}
/** What a check that accepts almost anything looks at. */
function vagueAbout(path, text) {
  if (GO.test(path)) {
    const c = callIn(text, GO_CALL)
    return c && /^(?:NotNil|NotEmpty|NotZero|Error)$/.test(c.name) ? { anyError: c.name === 'Error', about: c.args[1] } : null
  }
  const first = callIn(text, /\b(assert)!\(/)?.args[0]
  if (!first) return null
  const is = first.match(/^(.+)\.is_(?:ok|some|err)\(\)$/)
  if (is) return { about: is[1] }
  const m = first.startsWith('matches!(') && argsFrom(first, 9)
  return m && /(?:^|[^\w])_(?!\w)|\.\./.test(m[1] || '') ? { about: m[0] } : null
}
/** "a.b.c" being checked means "a.b" and "a" are still looked at. */
const andAbove = a => a.split('.').map((_, i, all) => all.slice(0, i + 1).join('.'))

/** Go and Rust: an exact check out, one that accepts almost anything in. */
function loosened(f, add) {
  const vague = new Map(), still = new Set(), checked = new Set()
  for (const l of f.added) {
    still.add(bareLine(l.text))
    if (COMMENT.test(l.text)) continue
    const v = vagueAbout(f.path, l.text), e = exactAbout(f.path, l.text)
    if (v) { const k = l.hunk + ' ' + v.about; if (!vague.has(k)) vague.set(k, []); vague.get(k).push({ l, anyError: v.anyError }) }
    for (const a of e?.about || []) for (const part of andAbove(a)) checked.add(l.hunk + ' ' + part)
  }
  for (const out of f.removed) {
    if (!vague.size || COMMENT.test(out.text) || still.has(bareLine(out.text))) continue
    const exact = exactAbout(f.path, out.text)
    if (!exact) continue
    let swap
    for (const about of exact.about.flatMap(andAbove)) {
      const k = out.hunk + ' ' + about, list = !checked.has(k) && vague.get(k)
      if (!list) continue
      while (list[0]?.l.used) list.shift()
      swap = list.find(x => !x.l.used && (!x.anyError || exact.error))
      if (swap) break
    }
    if (!swap) continue
    swap.l.used = true
    add('red', 'weaker', 'An exact check became a vague one', `Before: ${bareLine(out.text).slice(0, 140)}`, f, swap.l)
  }
}

/** Rust: what can change around a test without a single check changing. */
function rustLoosened(f, add) {
  const before = new Set(rustFns(oldSide(f)).map(t => t.name))
  const hadPanic = new Set(f.removed.filter(r => /should_panic/.test(r.text)).map(r => r.hunk))
  for (const t of rustFns(newSide(f))) {
    const crash = t.attrs.find(a => !a.kept && /^\s*#\[should_panic/.test(a.text))
    if (crash && (t.at.kept || before.has(t.name)) && !hadPanic.has(crash.hunk)) add('red', 'should-panic', 'A test now passes when the code crashes', 'Before, a crash made it fail.', f, crash)
  }
  const lines = firstBy(f.added, l => l.hunk + ' ' + bareLine(l.text))
  const anyCrash = firstBy(f.added.filter(l => /^\s*#\[should_panic\]/.test(l.text)), l => l.hunk)
  const debugOnly = firstBy(f.added.filter(l => /\bdebug_assert(?:_eq|_ne)?!/.test(l.text) && !COMMENT.test(l.text)), l => l.hunk)
  for (const out of f.removed) {
    const was = `Before: ${bareLine(out.text).slice(0, 140)}`
    if (/should_panic\s*(?:\(\s*expected|=)/.test(out.text) && anyCrash.has(out.hunk)) add('red', 'weaker', 'Any crash passes this test now', was, f, anyCrash.get(out.hunk))
    const call = out.text.match(/^\s*([^=]+?)(?:\.unwrap\(\)|\.expect\("(?:[^"\\]|\\.)*"\)|\?)\s*;\s*$/)?.[1]
    if (call) {
      const dropped = [`let _ = ${call};`, `${call}.ok();`, `let _ = ${call}.ok();`].map(t => lines.get(out.hunk + ' ' + bareLine(t))).find(Boolean)
      if (dropped) add('red', 'check-swallowed', 'An error that failed the test is now ignored', was, f, dropped)
    }
    if (debugOnly.has(out.hunk) && /(?<!\w)assert(?:_eq|_ne)?!/.test(out.text) && !COMMENT.test(out.text)) add('yellow', 'debug-only', 'A check now only runs in debug builds', 'A release test run skips it.', f, debugOnly.get(out.hunk))
  }
}

const CASE = /^\s*(?:\{\s*)?(?:name|desc|description)\s*:\s*("(?:[^"\\]|\\.)*")/
/** Go: entries that left a table of test cases. */
function casesRemoved(f, add) {
  const entries = lines => lines.filter((l, i) => CASE.test(l.text) && (/^\s*\{/.test(l.text) || lines[i - 1]?.hunk === l.hunk && lines[i - 1].line === l.line - 1 && /^\s*\{\s*$/.test(lines[i - 1].text)))
  const came = entries(f.added), names = new Set(f.added.map(l => l.text.match(CASE)?.[1]))
  const gone = entries(f.removed).filter(l => !names.has(l.text.match(CASE)[1]))
  const n = Math.min(gone.length, entries(f.removed).length - came.length)
  if (n > 0) add('yellow', 'case-removed', n === 1 ? 'A test case was removed from a table' : `${n} test cases were removed from tables`, 'The test now tries fewer things.', f, gone[0])
}

// In rstest, #[ignore] in front of a parameter says something about the parameter.
const IGNORE = /^\s*#\[(?:ignore\b(?!\]\s*(?:mut\s+)?\w+\s*:)|(?:cfg_attr|rustversion::attr)\(.*,\s*ignore\b)/
const unworded = s => bareLine(s).replace(/"(?:[^"\\]|\\.)*"|`[^`]*`/g, '""')
const indent = s => s.length - s.trimStart().length
/** The switches a file had before: in Go the words are left out, in Rust it matters whether it was always off. */
const switches = once(f => new Set(f.removed.flatMap(r => !RUST.test(f.path) ? [r.hunk + ' ' + unworded(r.text)] : !IGNORE.test(r.text) ? [] : /attr\(/.test(r.text) ? [r.hunk + ' sometimes'] : [r.hunk + ' sometimes', r.hunk + ' always'])))
/** Go: for each line, the added "func" or t.Run it sits in, when that whole test is new. */
const newOpeners = once(f => {
  const found = new Map()
  let open = [], hunk = 0
  for (const l of newSide(f)) {
    if (l.hunk !== hunk) { hunk = l.hunk; open = [] }
    if (!l.text.trim()) continue
    const depth = indent(l.text)
    while (open.length && open.at(-1).depth >= depth) open.pop()
    const around = open.at(-1)
    if (around) found.set(l, around)
    if (/^func\b|\.Run\(/.test(l.text)) open.push({ depth, at: l, func: /^func\b/.test(l.text), around })
  }
  return found
})
/** Rust: for each line, the next function below it. */
const nextFns = once(f => {
  const found = new Map(), lines = newSide(f), fns = new Map(rustFns(lines).map(t => [t.at, t]))
  let next
  for (let i = lines.length - 1; i >= 0; i--) {
    if (next && next.at.hunk !== lines[i].hunk) next = undefined
    next = fns.get(lines[i]) || next
    if (next) found.set(lines[i], next)
  }
  return found
})

/** A switched-off test in Go or Rust. Red when it ran before, not when it only arrives switched off. */
function switchedOff(f, l, add, was, onlySometimes) {
  const rust = RUST.test(f.path)
  // The same switch with other words is not a new one.
  if (switches(f).has(l.hunk + ' ' + (!rust ? unworded(l.text) : /attr\(/.test(l.text) ? 'sometimes' : 'always'))) return
  let opener
  if (rust) {
    const next = nextFns(f).get(l)
    if (next && !next.at.kept && !was.names.has(next.name)) opener = next.at
    onlySometimes = /attr\(/.test(l.text)
  } else {
    for (let o = newOpeners(f).get(l); o && !opener; o = o.func ? undefined : o.around) if (!o.at.kept && !was.names.has(nameOf(o.at.text))) opener = o.at
    onlySometimes ||= !!opener && indent(l.text) > indent(opener.text) + 1
  }
  // A test that was renamed and switched off in one go is not a new test.
  if (!opener || was.lost) add('red', 'skipped', 'A test was switched off', 'A test that doesn’t run can’t fail.', f, l)
  else if (!onlySometimes) add('yellow', 'new-test-off', 'A new test is switched off', 'It never runs, so it catches nothing yet.', f, l)
}

const LEVELS = { red: 0, yellow: 1 }

/**
 * @param {string} diff text of `git diff`
 * @returns {{files:number, tests:number, findings:{level:'red'|'yellow', id:string, title:string, detail:string, file:string, line:number, code:string}[]}}
 */
export function checkDiff(diff) {
  const files = readDiff(diff), findings = []
  const add = (level, id, title, detail, file, at) => findings.push({ level, id, title, detail, file: file.path, line: at?.line ?? 0, code: at ? bareLine(at.text).slice(0, 160) : '' })
  // Rust keeps its tests inside the normal code files too.
  const tests = new Map()
  for (const f of files) {
    const kind = kindOf(f.path)
    if (kind === 'test') tests.set(f, f)
    else if (kind === 'code' && RUST.test(f.path) && f.status !== 'deleted') tests.set(f, rustTests(f))
  }
  // A test moved to another file is not a test that was removed.
  const allAdded = new Set(), addedNames = new Set(), removedNames = new Set()
  for (const t of tests.values()) {
    for (const l of t.added) { allAdded.add(sameAs(t.path, l.text)); const n = nameOf(l.text); if (n) addedNames.add(n) }
    for (const l of t.removed) { const n = nameOf(l.text); if (n) removedNames.add(n) }
    if (RUST.test(t.path)) {
      for (const x of rustFns(newSide(t))) if (x.test) addedNames.add(x.name)
      for (const x of rustFns(oldSide(t))) removedNames.add(x.name)
    }
  }

  for (const f of files) {
    const kind = kindOf(f.path)
    if (kind === 'other') continue
    if (kind === 'snapshot') {
      if (f.status !== 'new' && f.removed.length) add(f.status === 'deleted' ? 'yellow' : 'yellow', 'snapshot', f.status === 'deleted' ? 'A saved picture of the right output was deleted' : 'The saved right answer was rewritten', 'Check that the new output is what you want. Updating a snapshot turns any wrong output into the expected one.', f, f.removed[0])
      continue
    }
    const added = f.added.filter(l => l.text.trim()), before = new Set(f.removed.map(l => bareLine(l.text)))
    const isNew = l => !before.has(bareLine(l.text))

    const part = tests.get(f), go = GO.test(f.path), rust = RUST.test(f.path)
    if (part) {
      if (f.status === 'deleted') {
        const lost = f.removed.filter(l => isCheck(f.path, l.text) && !COMMENT.test(l.text) && !allAdded.has(sameAs(f.path, l.text)))
        if (lost.length) add('red', 'test-file-deleted', 'A whole test file was deleted', `${lost.length} ${lost.length === 1 ? 'check' : 'checks'} went with it.`, f, lost[0])
        continue
      }
      // The test functions this file had and has, to tell a new test from one that was there.
      const names = (lines, inSide) => rust ? rustFns(inSide(part)).filter(t => t.test).map(t => t.name) : lines.filter(l => TEST_START.test(l.text)).map(l => nameOf(l.text))
      const has = new Set(go || rust ? names(part.added, newSide) : [])
      const was = { names: removedNames, lost: (go || rust) && names(part.removed, oldSide).some(n => !has.has(n) && !addedNames.has(n)) }
      for (const [i, l] of part.added.entries()) {
        if (!l.text.trim() || !isNew(l)) continue
        if (SKIP.some(r => r.test(l.text)) && !/^\s*(?:\/\/|\*|\/\*)/.test(l.text)) {
          if (go || rust) switchedOff(part, l, add, was)
          else add('red', 'skipped', 'A test was switched off', 'A test that doesn’t run can’t fail.', f, l)
        }
        if (go && /\btesting\.Short\(\)/.test(l.text) && (/\{\s*return\s*\}/.test(l.text) || /\{\s*$/.test(l.text) && part.added[i + 1]?.line === l.line + 1 && /^\s*return\s*$/.test(part.added[i + 1].text))) switchedOff(part, l, add, was, true)
        if (go && f.status !== 'new' && /^\/\/\s*(?:go:build|\+build)\s+ignore\b/.test(l.text)) add('red', 'skipped', 'A test file is left out of the build', 'None of its tests run, so none can fail.', f, l)
        if (COMMENT.test(l.text)) {
          const inside = bareLine(l.text.replace(/^\s*(?:\/\/|#|\/?\*+)\s?/, ''))
          if (isCheck(f.path, inside) && before.has(inside)) add('red', 'commented-out', 'A check was turned into a comment', 'It looks like it is still there, but it does nothing.', f, l)
          continue
        }
        if (ONLY.test(l.text)) add('red', 'only', 'Only this test runs now', '“only” quietly leaves out every other test in the file.', f, l)
        if (ALWAYS.some(r => r.test(l.text))) add('red', 'always-true', 'This check can never fail', 'It compares something with itself, or with a fixed “true”.', f, l)
      }
      weakened(part, add)
      if (go || rust) loosened(part, add)
      if (rust) rustLoosened(part, add)
      const answerBefore = answersBefore(part.removed, f.path, part.added)
      const changed = part.added.filter(l => l.text.trim()).filter(l => isNew(l) && !COMMENT.test(l.text) && !ALWAYS.some(r => r.test(l.text)) && answerBefore(l))
      if (changed.length) add('yellow', 'answer-changed', changed.length === 1 ? 'The expected answer was changed' : `${changed.length} expected answers were changed`, `Before: ${bareLine(answerBefore(changed[0]).text).slice(0, 140)} Is the new answer really the right one, or just what the code gives now?`, f, changed[0])
      // A check that became a comment is already on the list. It isn't also a removed one.
      const turned = new Set(part.added.filter(l => COMMENT.test(l.text)).map(l => bareLine(l.text.replace(/^\s*(?:\/\/|#|\/?\*+)\s?/, ''))))
      // Go and Rust: the checks of a test that now lives in another file went with it.
      const movedAway = new Set()
      if (go || rust) {
        const stays = new Set(part.added.map(l => nameOf(l.text)))
        let inside = ''
        for (const l of part.removed) {
          inside = l.text.match(/^\s*(?:pub\s+)?(?:async\s+)?(?:func|fn)\s+(?:\([^)]*\)\s*)?(\w+)/)?.[1] ?? (/^\}/.test(l.text) ? '' : inside)
          if (inside && addedNames.has(inside) && !stays.has(inside)) movedAway.add(l)
        }
      }
      const out = part.removed.filter(l => isCheck(f.path, l.text) && !COMMENT.test(l.text) && !movedAway.has(l))
      const gone = out.filter(l => !allAdded.has(sameAs(f.path, l.text)) && !turned.has(bareLine(l.text)))
      const came = part.added.filter(l => isCheck(f.path, l.text) && !COMMENT.test(l.text) && !before.has(bareLine(l.text)))
      // Go and Rust: there must also be fewer checks when all of them are counted. Swapped answers are not removals.
      const fewer = !(go || rust) || out.filter(l => !turned.has(bareLine(l.text))).length > part.added.filter(l => isCheck(f.path, l.text) && !COMMENT.test(l.text)).length
      let lostTests = part.removed.filter(l => TEST_START.test(l.text)).filter(l => { const n = nameOf(l.text); return n && !addedNames.has(n) })
      let newTests = part.added.filter(l => TEST_START.test(l.text)).filter(l => !part.removed.some(r => nameOf(r.text) === nameOf(l.text)))
      let off = []
      if (rust) {
        const old = rustFns(oldSide(part)).filter(t => t.test), now = rustFns(newSide(part))
        const went = old.filter(t => (!t.at.kept || t.attrs.some(a => !a.kept && RUST_TEST.test(a.text))) && !now.some(x => x.test && x.name === t.name))
        // The function is still there, but the line that made it a test is gone.
        off = went.filter(t => now.some(x => x.name === t.name && bareLine(x.at.text) === bareLine(t.at.text))).map(t => t.attrs.find(a => !a.kept && RUST_TEST.test(a.text)) || t.at)
        lostTests = went.filter(t => !addedNames.has(t.name) && !now.some(x => x.name === t.name)).map(t => t.at)
        newTests = now.filter(t => t.test && !old.some(o => o.name === t.name) && (!t.at.kept || t.attrs.some(a => !a.kept)))
      }
      const down = lostTests.length - newTests.length
      if (off.length) add('red', 'test-removed', off.length === 1 ? 'A test no longer runs' : `${off.length} tests no longer run`, 'The line that marked it as a test was removed.', f, off[0])
      else if (down > 0) add('red', 'test-removed', down === 1 ? 'A test was removed' : `${down} tests were removed`, 'Nothing with the same name was added anywhere in this change.', f, lostTests[0])
      else if (gone.length > came.length && fewer) {
        const n = gone.length - came.length
        add('red', 'check-removed', n === 1 ? 'A check was removed from a test' : `${n} checks were removed from tests`, `${gone.length} went out and ${came.length} came in.`, f, gone[0])
      }
      if (go && down <= 0) casesRemoved(part, add)
    }

    if (kind === 'code' || kind === 'test') {
      for (const l of added) {
        if (!isNew(l)) continue
        // An #[ignore] far from anything that says "test" still switches one off.
        if (kind === 'code' && rust && IGNORE.test(l.text) && !part?.added.includes(l)) switchedOff(f, l, add, { names: removedNames })
        const hit = SILENCED.find(([r]) => r.test(l.text))
        if (hit && !((go || rust) && alreadySilenced(f, l))) add('yellow', 'silenced', `A ${hit[1]} was silenced`, 'The warning is hidden. The problem behind it may still be there.', f, l)
        if (/^\s*except(?:\s+(?:Base)?Exception)?(?:\s+as\s+\w+)?\s*:\s*(?:pass|\.\.\.)|(?:^|[\s}])catch\s*(?:\([^)]*\))?\s*\{\s*(?:\/\*.*\*\/\s*)?\}/.test(l.text)) ignored(f, l, kind, add)
        const asked = x => !COMMENT.test(x.text) && KNOWS_TEST.some(r => r.test(x.text))
        // Go and Rust: not inside the tests themselves, and not when the code already asked in another way.
        if (kind === 'code' && asked(l) && !((go || rust) && (part?.added.includes(l) || f.removed.some(asked)))) add('red', 'knows-test', 'The code behaves differently while it is being tested', 'A test that passes this way says nothing about what real users get.', f, l)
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
  const fn = line.match(/func\s+(?:\([^)]*\)\s*)?(\w+)|(?:def|function)\s+(\w+)/)
  return fn?.[1] || fn?.[2] || line.match(/["'`](.+?)["'`]/)?.[1] || ''
}

/** Go and Rust: a silenced line that was only edited or moved a little is not a new one. */
function alreadySilenced(f, at) {
  if (RUST.test(f.path) && /^\s*\/\//.test(at.text)) return true
  const which = at.text.match(SILENCER)?.[0].replace(/\s/g, '')
  if (!which) return false
  const key = at.hunk + ' ' + which
  return (silencers(f.added).get(key) || 0) <= (silencers(f.removed).get(key) || 0)
}
const SILENCER = /nolint(?::\s*[\w,-]+)?|#\[allow\([^)]*/
const silencers = once(lines => {
  const count = new Map()
  for (const l of lines) { const which = l.text.match(SILENCER)?.[0].replace(/\s/g, ''); if (which) count.set(l.hunk + ' ' + which, (count.get(l.hunk + ' ' + which) || 0) + 1) }
  return count
})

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
