# Changelog

## Unreleased

On a phone or tablet held sideways, or a page at 200 percent, the drawing stands
beside the words. Before, it lay behind them and made them hard to read.

## 0.3.0, December 28, 2026

Go and Rust got a closer look, checked against 480 real changes and then against 240 from projects it had never seen.

New in Go: an exact check turned vague (Equal to NotNil), a test that returns in short mode, a test file left out with //go:build ignore, and a test case taken out of a table (yellow).

New in Rust: tests inside normal code files are now checked like any other test. Also a removed #[test] line, a new #[should_panic] or a lost expected message, assert_eq! turned vague, an .unwrap() that is now thrown away, a check that only runs in debug builds (yellow), a conditional ignore, and cfg!(test).

Fewer wrong red marks: a new test that skips on some systems, a skip or ignore with only new words, a check moved into a helper or to another file, two answers that swapped places, and a silenced line that was only edited. A new test that is always switched off is now yellow.

## 0.2.1, December 28, 2026

A video or a program picked by mistake gets a plain answer at once. Before, the page was busy for many seconds.

## 0.2.0, December 28, 2026

New look: the scene on top, one clear box for what you put in, and it stays readable with a dark mode add-on.

New: a failing check that is caught and ignored, an expected answer that changed, and #[ignore] in Rust code files. A check turned into a comment counts once.

## 0.1.0, December 26, 2026

First version.
