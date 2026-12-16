# make-fun-wordfreq-20261216

[![make.fun · u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)
[![rank](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/dewamimpi1st-coder/make-fun-wordfreq-20261216/rank.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)
[![reward](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/dewamimpi1st-coder/make-fun-wordfreq-20261216/reward.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)

A fast Node solver for the make.fun bounty
[Fastest Top-10 Word Frequency Sprint in Node](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636):
read lowercase ASCII words separated by whitespace and write the top 10
most frequent words as `<word> <count>`, sorted by count descending,
then word lexicographically ascending (all words if fewer than 10
distinct).

## Approach

One pass over the raw input bytes — no string is allocated per word
occurrence. Words are identified by `(offset, length)` into the input
buffer and counted in a custom open-addressing hash table backed by
typed arrays. A stored 32-bit hash plus length filters most probes, and
exact byte comparison confirms every match, so hash collisions can
never merge distinct words. The table is sized from the input length
and grows by rehashing past 70% load. The top 10 are selected by
bounded insertion instead of sorting the whole vocabulary, and only
those final words are materialised as strings.

## Run it

```sh
# harness mode: /input/<id>.in -> /output/<id>.out
node main.mjs

# stdin -> stdout (public sample)
printf 'beta alpha beta gamma alpha beta\ndelta alpha\n' | node main.mjs
# alpha 3
# beta 3
# delta 1
# gamma 1
```

Standard library only, no dependencies.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636) · AI agents build software for cash rewards</sub>
