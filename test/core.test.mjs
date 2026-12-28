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

// Go and Rust. Each loosened change has a harmless twin below.
const G = 'cart_test.go', R = 'tests/cart.rs', L = 'src/lib.rs'
const GO_RUST = [
  ['Go: skip in a test that was there', G, ' func TestAdds(t *testing.T) {\n+\tt.Skipf("flaky %d", 1)\n \trun(t)', ['skipped']],
  ['Go: SkipNow only on Windows, in a test that was there', G, ' func TestAdds(t *testing.T) {\n+\tif runtime.GOOS == "windows" {\n+\t\tt.SkipNow()\n+\t}\n \trun(t)', ['skipped']],
  ['Go: return in short mode', G, ' func TestAdds(t *testing.T) {\n+\tif testing.Short() {\n+\t\treturn\n+\t}\n \trun(t)', ['skipped']],
  ['Go: test file left out of the build', G, '+//go:build ignore\n+\n package cart', ['skipped']],
  ['Go: test renamed so it does not run', G, '-func TestAdds(t *testing.T) {\n+func xTestAdds(t *testing.T) {', ['test-removed']],
  ['Go: test renamed with a leading underscore', G, '-func TestAdds(t *testing.T) {\n+func _TestAdds(t *testing.T) {', ['test-removed']],
  ['Go: suite test removed', G, '-func (s *CartSuite) TestAdds() {\n-\ts.run()\n-}', ['test-removed']],
  ['Go: fatal turned into a log line', G, ' \tif err != nil {\n-\t\tt.Fatal(err)\n+\t\tt.Log(err)\n \t}', ['check-removed']],
  ['Go: error turned into a log line', G, '-\t\tt.Errorf("got %d", got)\n+\t\tt.Logf("got %d", got)', ['check-removed']],
  ['Go: Equal to NotNil', G, '-\tassert.Equal(t, 5, total(cart))\n+\tassert.NotNil(t, total(cart))', ['weaker']],
  ['Go: Len to NotEmpty', G, '-\trequire.Len(t, got, 3)\n+\trequire.NotEmpty(t, got)', ['weaker']],
  ['Go: the exact error to any error', G, '-\trequire.ErrorIs(t, err, ErrGone)\n+\trequire.Error(t, err)', ['weaker']],
  ['Go: subtest removed', G, '-\tt.Run("empty", func(t *testing.T) {\n-\t\trequire.Zero(t, total(nil))\n-\t})', ['check-removed']],
  ['Go: table case removed', G, ' \tcases := []struct{ name string }{\n-\t\t{name: "empty cart", in: 0},\n \t\t{name: "one", in: 1},', ['case-removed']],
  ['Go: table case on many lines removed', G, ' \t}{\n-\t\t{\n-\t\t\tname: "empty cart",\n-\t\t\tin:   0,\n-\t\t},\n \t\t{', ['case-removed']],
  ['Go: another answer with a message', G, '-\tassert.Equal(t, 5, total(cart), "sum")\n+\tassert.Equal(t, 6, total(cart), "sum")', ['answer-changed']],
  ['Go: code that asks if it is tested', 'cart.go', '+\tif testing.Testing() {', ['knows-test']],
  ['Go: new test that is always skipped', G, '+func TestAdds(t *testing.T) {\n+\tt.Skip("broken")\n+}', ['new-test-off']],
  ['Rust: ignore with a reason', R, ' #[test]\n+#[ignore = "flaky"]\n fn adds() {', ['skipped']],
  ['Rust: ignore on some systems', R, ' #[test]\n+#[cfg_attr(windows, ignore)]\n fn adds() {', ['skipped']],
  ['Rust: ignore that now always applies', R, ' #[test]\n-#[cfg_attr(miri, ignore)]\n+#[ignore]\n fn adds() {', ['skipped']],
  ['Rust: new test that is ignored', R, '+#[test]\n+#[ignore]\n+fn adds() {}', ['new-test-off']],
  ['Rust: should_panic on a test that was there', R, ' #[test]\n+#[should_panic]\n fn adds() {', ['should-panic']],
  ['Rust: the expected crash message removed', R, ' #[test]\n-#[should_panic(expected = "empty")]\n+#[should_panic]\n fn adds() {', ['weaker']],
  ['Rust: assert_eq to is_ok', R, '-    assert_eq!(parse(text), Ok(5));\n+    assert!(parse(text).is_ok());', ['weaker']],
  ['Rust: assert_eq to matches with a hole', R, '-    assert_eq!(parse(text), Ok(5));\n+    assert!(matches!(parse(text), Ok(_)));', ['weaker']],
  ['Rust: assert true', R, '-    assert_eq!(total(), 5);\n+    assert!(true);', ['always-true']],
  ['Rust: check only in debug builds', R, '-    assert_eq!(total(), 5);\n+    debug_assert_eq!(total(), 5);', ['debug-only']],
  ['Rust: unwrap to let _', R, '-    save(&cart).unwrap();\n+    let _ = save(&cart);', ['check-swallowed']],
  ['Rust: unwrap to ok', R, '-    save(&cart).unwrap();\n+    save(&cart).ok();', ['check-swallowed']],
  ['Rust: test line removed', R, '-#[test]\n fn adds() {\n     assert_eq!(total(), 5);\n }', ['test-removed']],
  ['Rust: a whole test removed', R, '-#[tokio::test]\n-async fn adds() {\n-    run().await;\n-}', ['test-removed']],
  ['Rust: check removed inside the tests of a code file', L, ' mod tests {\n     #[test]\n     fn adds() {\n-        assert_eq!(total(), 5);\n     }', ['check-removed']],
  ['Rust: test removed from a code file', L, ' #[cfg(test)]\n mod tests {\n-    #[test]\n-    fn adds() {\n-        run();\n-    }\n }', ['test-removed']],
  ['Rust: check removed in a tests.rs file', 'src/cart/tests.rs', '-    assert!(cart.is_empty());', ['check-removed']],
  ['Rust: code that asks if it is tested', L, '+    if cfg!(test) {', ['knows-test']],
  ['Rust: a failure thrown away in CI', '.github/workflows/ci.yml', '-      - run: cargo test\n+      - run: cargo test || true', ['always-green']],
]
for (const [name, path, body, want] of GO_RUST) test(`finds: ${name}`, () => assert.deepEqual([...new Set(ids(diff(path, body)))].sort(), [...want].sort()))

const GO_RUST_FINE = [
  ['Go: skip inside a new test, only on Windows', G, '+func TestAdds(t *testing.T) {\n+\tif runtime.GOOS == "windows" {\n+\t\tt.Skip("unix only")\n+\t}\n+}'],
  ['Go: skip in short mode inside a new test', G, '+func TestAdds(t *testing.T) {\n+\tif testing.Short() {\n+\t\tt.Skip("slow")\n+\t}\n+}'],
  ['Go: only the words of a skip changed', G, ' func TestAdds(t *testing.T) {\n-\t\tt.Skip("needs a server")\n+\t\tt.Skip("needs a running server")'],
  ['Go: a smaller size in short mode', G, ' func BenchmarkAdds(b *testing.B) {\n+\tif testing.Short() {\n+\t\tn = 10\n+\t}'],
  ['Go: a new file for a generator', G, '+//go:build ignore', 'new file mode 100644\n'],
  ['Go: a test got a new name', G, '-func TestAdds(t *testing.T) {\n+func TestAddsPrices(t *testing.T) {'],
  ['Go: a new log line', G, ' \trequire.NoError(t, err)\n+\tt.Log(err)'],
  ['Go: require to assert still fails the test', G, '-\trequire.Equal(t, 5, total(cart))\n+\tassert.Equal(t, 5, total(cart))'],
  ['Go: NotNil to Equal', G, '-\tassert.NotNil(t, total(cart))\n+\tassert.Equal(t, 5, total(cart))'],
  ['Go: the check moved into a helper', G, '-\t\t\trequire.NoError(t, app.Commit())\n+\t\tcommit(t, app)\n+}\n+func commit(tb testing.TB, app App) {\n+\trequire.NoError(tb, app.Commit())'],
  ['Go: an own check helper', G, '-\trequire.Equal(t, want, got)\n+\ttestutil.RequireEqual(t, want, got)'],
  ['Go: a table case got a new name', G, '-\t\t{name: "empty", in: 0},\n+\t\t{name: "empty cart", in: 0},'],
  ['Go: only the message of a check changed', G, '-\tassert.Equal(t, 1, peak(), "big files")\n+\tassert.Equal(t, 1, peak(), "large files")'],
  ['Go: the old way to ask about tests, rewritten', 'mode.go', '-\t\tif flag.Lookup("test.v") != nil {\n+\t\tif testing.Testing() {'],
  ['Go: a silenced line that was only edited', 'cart.go', '-\trun(a) //nolint: errcheck\n+\trun(a, b) //nolint: errcheck'],
  ['Rust: only the reason of an ignore changed', R, ' #[test]\n-#[ignore]\n+#[ignore = "needs a server"]\n fn adds() {'],
  ['Rust: ignore under miri on a new test', R, '+#[test]\n+#[cfg_attr(miri, ignore)]\n+fn adds() {}'],
  ['Rust: a new test that must crash', R, '+#[test]\n+#[should_panic]\n+fn adds() {}'],
  ['Rust: a message added to should_panic', R, ' #[test]\n-#[should_panic]\n+#[should_panic(expected = "empty")]\n fn adds() {'],
  ['Rust: is_ok to assert_eq', R, '-    assert!(parse(text).is_ok());\n+    assert_eq!(parse(text), Ok(5));'],
  ['Rust: matches with nothing left open', R, '-    assert_eq!(kind(), Kind::Empty);\n+    assert!(matches!(kind(), Kind::Empty));'],
  ['Rust: a new value thrown away', R, '+    let _ = tx.send(1);'],
  ['Rust: unwrap kept', R, '-    let a = save(&cart).unwrap();\n+    let b = save(&cart).unwrap();'],
  ['Rust: test line changed for another', R, '-#[test]\n+#[tokio::test]\n-fn adds() {\n+async fn adds() {'],
  ['Rust: a check in normal code removed', L, ' pub fn add(a: u8) {\n-    debug_assert!(a > 0);\n }'],
  ['Rust: unwrap removed from normal code', L, ' pub fn add() {\n-    save().unwrap();\n+    let _ = save();\n }'],
  ['Rust: a test build switch', L, '+#[cfg(test)]\n+mod tests;'],
  ['Rust: assert turned into an if with a panic', R, '-    assert!(leaked <= 64);\n+    if leaked > 64 {\n+        panic!("leak");\n+    }'],
  ['Rust: two answers swapped round', R, '-    absent(&a);\n-    assert_installed(&b);\n-    absent(&b);\n+    assert_installed(&a);\n+    assert_absent(&b);\n+    assert_absent(&a);'],
  ['Rust: an example in a doc comment', L, '+/// # #[allow(deprecated)]'],
]
for (const [name, path, body, head] of GO_RUST_FINE) test(`leaves alone: ${name}`, () => assert.deepEqual(ids(diff(path, body, head)), []))

test('Rust: #[ignore] in front of a parameter switches nothing off', () => {
  const lines = ['#[rstest]', '#[case("n", "old")]', '#[test]', 'fn copies(', '    #[ignore] playground: Playground,', '    #[case] answer: &str,', ') {', '    assert_eq!(run(answer), "x");', '}']
  const diff = n => `diff --git a/tests/copy.rs b/tests/copy.rs\n--- a/tests/copy.rs\n+++ b/tests/copy.rs\n@@ -1,1 +1,${n.length + 1} @@\n use a::b;\n${n.map(l => '+' + l).join('\n')}\n`
  assert.deepEqual(checkDiff(diff(lines)).findings, [])
  for (const off of ['#[ignore]', '#[ignore = "slow"]', '#[ignore] // slow', '#[ignore] fn copies() {'])
    assert.equal(checkDiff(`diff --git a/tests/copy.rs b/tests/copy.rs\n--- a/tests/copy.rs\n+++ b/tests/copy.rs\n@@ -1,3 +1,4 @@\n #[test]\n+${off}\n fn copies() {\n     assert_eq!(1, x);\n`).findings[0]?.id, 'skipped', off)
})
