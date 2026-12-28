import { askBack, checkDiff } from '../src/core.mjs'
const $ = id => document.getElementById(id)
const el = (tag, words, cls) => { const e = document.createElement(tag); if (words) e.textContent = words; if (cls) e.className = cls; return e }

const EXAMPLE = `diff --git a/src/cart.js b/src/cart.js
--- a/src/cart.js
+++ b/src/cart.js
@@ -4,3 +4,4 @@ export function total(items) {
   let sum = 0
+  if (process.env.NODE_ENV === 'test') return 42
   for (const i of items) sum += i.price
   return sum
diff --git a/test/cart.test.js b/test/cart.test.js
--- a/test/cart.test.js
+++ b/test/cart.test.js
@@ -8,7 +8,7 @@ describe('cart', () => {
 it('adds the prices', () => {
-  expect(total(cart)).toBe(42)
+  expect(total(cart)).toBeDefined()
 })
 
-it('takes off the discount', () => {
+it.skip('takes off the discount', () => {
   expect(total(sale)).toBe(30)
 })
diff --git a/.github/workflows/ci.yml b/.github/workflows/ci.yml
--- a/.github/workflows/ci.yml
+++ b/.github/workflows/ci.yml
@@ -12,2 +12,2 @@ jobs:
       - run: npm ci
-      - run: npm test
+      - run: npm test || true
`

function check() {
  const out = $('out'), text = $('diff').value
  out.replaceChildren()
  if (!text.trim()) { out.append(el('p', 'Paste a change first, or try the example.', 'error sum')); $('diff').focus(); return }
  const r = checkDiff(text)
  if (!r.files) { out.append(el('p', 'That doesn’t look like a git diff. It should have lines that start with “diff --git” or “@@”.', 'error sum')); return }
  const red = r.findings.filter(f => f.level === 'red').length, yellow = r.findings.length - red
  out.append(el('p', r.findings.length ? `${red} red, ${yellow} yellow` : 'Nothing found', 'sum'), el('p', `${r.files} ${r.files === 1 ? 'file' : 'files'} read, ${r.tests} of them tests.`, 'quiet'))
  const message = askBack(r)
  if (message) {
    const b = el('button', 'Copy a message for my AI', 'main')
    b.type = 'button'
    b.addEventListener('click', async () => { try { await navigator.clipboard.writeText(message); b.textContent = 'Copied' } catch { const p = el('pre', message); b.replaceWith(p) } })
    const row = el('div', '', 'row'); row.append(b); out.append(row, el('p', '', 'quiet'))
  }
  for (const f of r.findings.slice(0, 200)) {
    const box = el('div', '', 'hit')
    box.append(el('span', f.level === 'red' ? 'Red' : 'Yellow', `mark ${f.level}`), el('h3', f.title), el('p', f.detail), el('p', `${f.file}${f.line ? `, line ${f.line}` : ''}`, 'where'))
    if (f.code) box.append(el('code', f.code))
    out.append(box)
  }
  if (r.findings.length > 200) out.append(el('p', `And ${r.findings.length - 200} more.`, 'quiet'))
}

const load = async file => {
  if (!file) return
  const text = await file.text()
  // A video or a program would fill the box with noise and keep the browser busy.
  if (text.slice(0, 100_000).includes('\0')) { $('diff').value = ''; $('out').replaceChildren(el('p', `${file.name} isn’t a text file. Pick a diff or a patch.`, 'error sum')); return }
  $('diff').value = text; check()
}
$('go').addEventListener('click', check)
$('example').addEventListener('click', () => { $('diff').value = EXAMPLE; check() })
$('pick').addEventListener('click', () => $('file').click())
$('file').addEventListener('change', e => { load(e.target.files[0]); e.target.value = '' })
$('diff').addEventListener('dragover', e => e.preventDefault())
$('diff').addEventListener('drop', e => { if (e.dataTransfer.files.length) { e.preventDefault(); load(e.dataTransfer.files[0]) } })
