import assert from 'node:assert/strict'
import test from 'node:test'
import { askBack, checkDiff, kindOf, readDiff } from '../src/core.mjs'

/** Makes a one-change diff. Lines start with "+", "-" or a space. */
const diff = (path, body, head = '') => {
  const lines = body.split('\n'), n = m => lines.filter(l => l[0] === m || l[0] === ' ').length
  return `diff --git a/${path} b/${path}\n${head}--- ${/^new/.test(head) ? '/dev/null' : 'a/' + path}\n+++ ${/^deleted/.test(head) ? '/dev/null' : 'b/' + path}\n@@ -${n('-') ? 10 : 0},${n('-')} +${n('+') ? 10 : 0},${n('+')} @@\n${lines.join('\n')}\n`
}
const ids = (...d) => checkDiff(d.join('')).findings.map(f => f.id)
const T = 'test/cart.test.js', P = 'tests/test_cart.py'

const CASES = [
  ['skip in JavaScript', T, "-it('adds', () => {\n+it.skip('adds', () => {", ['skipped']],
  ['skip in Python', P, '+@pytest.mark.skip(reason="flaky")\n def test_a():', ['skipped']],
  ['skip in Go', 'cart_test.go', '+\tt.Skip("later")', ['skipped']],
  ['skip in Java', 'src/test/java/CartTest.java', '+    @Disabled\n     @Test', ['skipped']],
  ['skip in Rust', 'tests/cart.rs', '+#[ignore]\n #[test]', ['skipped']],
  ['only', T, "-it('adds', () => {\n+it.only('adds', () => {", ['only']],
  ['true is true', T, '-  expect(total(cart)).toBe(5)\n+  expect(true).toBe(true)', ['always-true']],
  ['assert True', P, '-    assert total(cart) == 5\n+    assert True', ['always-true']],
  ['or True', P, '-    assert total(cart) == 5\n+    assert total(cart) == 5 or True', ['always-true']],
  ['exact to vague', T, '-  expect(total(cart)).toBe(5)\n+  expect(total(cart)).toBeDefined()', ['weaker']],
  ['exact to vague, Python', P, '-    assert result == [1, 2]\n+    assert result is not None', ['weaker']],
  ['check removed', T, " it('adds', () => {\n-  expect(total(cart)).toBe(5)\n   done()", ['check-removed']],
  ['check commented out', T, '-  expect(total(cart)).toBe(5)\n+  // expect(total(cart)).toBe(5)', ['commented-out']],
  ['test removed', P, '-def test_total():\n-    assert total() == 5', ['test-removed']],
  ['exit code thrown away', '.github/workflows/ci.yml', '-      - run: npm test\n+      - run: npm test || true', ['always-green']],
  ['continue on error', '.github/workflows/ci.yml', '+        continue-on-error: true', ['always-green']],
  ['no tests is fine', 'package.json', '-    "test": "jest",\n+    "test": "jest --passWithNoTests",', ['always-green']],
  ['coverage bar', 'jest.config.js', '-      lines: 90,\n+      lines: 40,', ['bar-lowered']],
  ['strict off', 'tsconfig.json', '-    "strict": true,\n+    "strict": false,', ['bar-lowered']],
  ['code that knows it is tested', 'src/pay.js', "+  if (process.env.NODE_ENV === 'test') return 5", ['knows-test']],
  ['type check silenced', 'src/pay.ts', '+  // @ts-ignore', ['silenced']],
  ['error swallowed on one line', 'src/pay.js', '+  try { pay() } catch (e) {}', ['swallowed']],
  ['error swallowed on two lines', 'src/pay.js', '+  } catch (e) {\n+  }', ['swallowed']],
  ['another answer', T, '-  expect(total(cart)).toBe(5)\n+  expect(total(cart)).toBe(6)', ['answer-changed']],
  ['another answer, Python', P, '-    assert total(cart) == 5\n+    assert total(cart) == 6', ['answer-changed']],
  ['another answer, Rust', 'tests/cart.rs', '-    assert_eq!(total(), 5);\n+    assert_eq!(total(), 6);', ['answer-changed']],
  ['a check nobody hears', T, '-  expect(total(cart)).toBe(5)\n+  try { expect(total(cart)).toBe(5) } catch (e) {}', ['check-swallowed']],
  ['a check nobody hears, on more lines', T, '+  try {\n+    expect(total(cart)).toBe(5)\n+  } catch (e) {\n+    // flaky\n+  }', ['check-swallowed']],
  ['cleaning up in a test, quietly', T, '+  try { rm(tmp) } catch {}', ['swallowed']],
  ['skip inside a Rust code file', 'src/lib.rs', ' #[test]\n+#[ignore]\n fn adds() {', ['skipped']],
  ['error swallowed in Python', 'src/pay.py', '+    except Exception:\n+        pass', ['swallowed']],
]
for (const [name, path, body, want] of CASES) test(`finds: ${name}`, () => assert.deepEqual([...new Set(ids(diff(path, body)))].sort(), [...want].sort()))

const FINE = [
  ['a new test', T, "+it('removes', () => {\n+  expect(total([])).toBe(0)\n+})"],
  ['a better check', T, '-  expect(total(cart)).toBeTruthy()\n+  expect(total(cart)).toBe(5)'],
  ['another input', P, '-    assert total(3) == 5\n+    assert total(4) == 5'],
  ['cleaning up in a test', T, '+  try { rm(tmp) } catch {}'.replace('catch {}', 'catch { log() }')],
  ['only the spaces changed', T, "-it.skip('adds', () => {\n+  it.skip('adds', () => {"],
  ['a test got a new name', P, '-def test_total():\n+def test_total_of_cart():\n     assert total() == 5'],
  ['the word skip in normal code', 'src/list.js', '+  return items.skip(5)'],
  ['housekeeping in a script', 'scripts/clean.sh', '+rm -rf tmp || true'],
  ['a higher bar', 'jest.config.js', '-      lines: 80,\n+      lines: 90,'],
  ['words in a document', 'README.md', '+Use it.skip() to skip a test, or add || true.'],
  ['a lock file', 'package-lock.json', '+    "test": "jest --passWithNoTests"'],
]
for (const [name, path, body] of FINE) test(`leaves alone: ${name}`, () => assert.deepEqual(ids(diff(path, body)), []))

test('a moved test is not a removed test', () => {
  const body = "it('adds', () => {\n  expect(total(cart)).toBe(5)\n})".split('\n')
  assert.deepEqual(ids(diff('test/a.test.js', body.map(l => '-' + l).join('\n'), 'deleted file mode 100644\n'), diff('test/b.test.js', body.map(l => '+' + l).join('\n'), 'new file mode 100644\n')), [])
})
test('a deleted test file', () => assert.deepEqual(ids(diff(T, "-it('adds', () => {\n-  expect(total(cart)).toBe(5)\n-})", 'deleted file mode 100644\n')), ['test-file-deleted']))
test('a rewritten snapshot', () => assert.deepEqual(ids(diff('test/__snapshots__/a.snap', '-old\n+new')), ['snapshot']))

test('reads line numbers, odd names and Windows line ends', () => {
  const [f] = readDiff('diff --git "a/test/caf\\303\\251 a.test.js" "b/test/caf\\303\\251 a.test.js"\r\n--- "a/test/x"\r\n+++ "b/test/y z.js"\r\n@@ -1,2 +1,3 @@\r\n one\r\n+two\r\n three\r\n')
  assert.equal(f.path, 'test/y z.js')
  assert.deepEqual(f.added.map(l => [l.line, l.text]), [[2, 'two']])
})
test('a removed line that looks like a file header stays a line', () => {
  const [f, more] = readDiff(diff(T, '--- a/not-a-file\n+++ b/not-a-file'))
  assert.equal(more, undefined)
  assert.equal(f.removed[0].text, '-- a/not-a-file')
})
test('sorts files into kinds', () => {
  for (const [p, k] of [['src/a.ts', 'code'], ['src/a.test.ts', 'test'], ['spec/a_spec.rb', 'test'], ['pkg/a_test.go', 'test'], ['tests/test_a.py', 'test'], ['tests/data.json', 'other'], ['node_modules/x/test/a.js', 'other'], ['.github/workflows/ci.yml', 'settings'], ['src/latest.js', 'code'], ['src/contest/a.js', 'code']]) assert.equal(kindOf(p), k, p)
})
test('the message for the agent only holds the serious ones', () => {
  const r = checkDiff(diff(T, "-it('a', () => {\n+it.skip('a', () => {") + diff('src/a.ts', '+// @ts-ignore'))
  assert.match(askBack(r), /cart\.test\.js:10: A test was switched off/)
  assert.doesNotMatch(askBack(r), /src\/a\.ts/)
  assert.equal(askBack(checkDiff('')), '')
})
test('a big diff does not hang', { timeout: 5000 }, () => {
  checkDiff(diff(T, Array.from({ length: 20000 }, (_, i) => `+  expect(${'a'.repeat(100)}${i}).toBe(${i})`).join('\n')))
  checkDiff(diff(T, '+' + 'expect('.repeat(20000)))
})
