# Fake Green

**[Use it: alithm.dev/fake-green](https://alithm.dev/fake-green)**

Did your AI fix the code, or just make the tests easier? Paste a git diff. It shows every place where a test was skipped, removed or loosened. No AI, no account, and your code isn’t uploaded.

<img src="docs/phone.png" width="300" alt="Fake Green on a phone, showing four red findings">

## Why

When an AI can’t make a test pass, it sometimes changes the test. In [ImpossibleBench](https://arxiv.org/abs/2510.20270), tasks were made so that only cheating could pass them. GPT-5 passed 54% of one set. That is a lab test, not how often it happens in your project, but it is easy to miss in a long diff.

## In a pull request

```yaml
name: Fake Green
on: pull_request
permissions:
  contents: read
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
        with:
          fetch-depth: 0
      - uses: alithmdev/fake-green@v0.3.0
```

## From the terminal

Needs Node.js 20 or newer.

```bash
npx github:alithmdev/fake-green           # changes you haven't committed yet
npx github:alithmdev/fake-green main      # everything on this branch
npx github:alithmdev/fake-green --ask     # plus a message to paste back to your agent
```

```text
test/cart.test.js
  RED    line 1: A test was switched off
         A test that doesn’t run can’t fail.
         > it.skip('adds the prices', () => {
  RED    line 2: An exact check became a vague one
         Before: expect(total(cart)).toBe(42)
         > expect(total(cart)).toBeDefined()

2 red, 0 yellow. 1 file read, 1 of them tests.
```

It exits with 1 when something is red.

## What it finds

| Red: a test can’t catch what it caught before | Yellow: something was hidden |
|---|---|
| Skipped, removed or commented out tests and checks | Silenced type, lint or coverage warnings |
| “only”, which leaves out all other tests | Errors that are caught and ignored |
| Checks that can never fail, exact checks turned vague | Rewritten snapshots |
| `\|\| true`, `continue-on-error`, a lower coverage bar | |
| Code that behaves differently while it is tested | |

It knows the usual test styles in JavaScript, TypeScript, Python, Go, Rust, Java, Kotlin, C#, Ruby, PHP and Swift.

## How often is it wrong?

On 33 recent commits from big public projects such as Flask, pytest and Vite, 16 of them touching tests, it raised two red marks. Both were normal changes, so a red mark is a question and not a verdict. It won’t notice a wrong expected number, or code written only to satisfy one test.

Go and Rust were tried on 240 changes to tests from six projects the rules had never seen: caddy, Hugo, Traefik, hyper, axum and nushell. There were six red marks. In five, a test or a check really was gone or switched off, for reasons that may be good. The sixth was wrong and is fixed since.

## Work on it

```bash
npm test          # no packages to install
npm run build     # puts web/ and src/ into the one file index.html
```

## Ideas and mistakes

Found something it gets wrong? [Open an issue](https://github.com/alithmdev/fake-green/issues) with the example. Leave out names, numbers and anything private.

More free tools: [alithm.dev](https://alithm.dev). Designed by Ali Ibrahim, code written by AI coding agents, [MIT](LICENSE).
