// Fastest Top-10 Word Frequency Sprint in Node
//
// The bounty text names main.mjs, but the program/v1 harness looks for
// its entrypoint as main.ts at the repository root and runs it with
// Node 22's type stripping, so this file is the entrypoint. The type
// annotations below are erasable only -- nothing here needs a compile
// step, and only the Node standard library is used.
//
// Contract: the input is lowercase ASCII words (a-z) separated by
// whitespace. The output is the ten most frequent words, one
// "<word> <count>" per line, ordered by count descending and then by
// word lexicographically ascending. With fewer than ten distinct
// words, all of them are printed.
//
// How it stays fast: the input is scanned once as raw bytes and no
// string is built for any word occurrence. A word is remembered as an
// (offset, length) pair into the input buffer, and occurrences are
// counted in a small open-addressing hash table whose columns are
// typed arrays. A probe first compares the stored 32-bit hash and the
// length, then confirms equality byte for byte, so a hash collision
// can never merge two different words. The winners are picked by
// bounded insertion into a ten-slot list -- the vocabulary as a whole
// is never sorted -- and only those ten words become strings.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// One hash-table slot per distinct word, split across parallel arrays.
// A zero count marks an empty slot.
interface WordTable {
  capacity: number;
  mask: number;
  hashes: Int32Array;
  offsets: Int32Array;
  lengths: Int32Array;
  counts: Int32Array;
  distinct: number;
  growAt: number;
}

function newTable(inputBytes: number): WordTable {
  // Distinct words are normally far fewer than tokens, so start small
  // enough to stay cache-hot and let growth handle the rare big
  // vocabulary. The input size still hints at a sensible starting cap.
  let capacity = 1024;
  const hint = inputBytes >> 5;
  while (capacity < hint && capacity < 262144) capacity <<= 1;
  return {
    capacity,
    mask: capacity - 1,
    hashes: new Int32Array(capacity),
    offsets: new Int32Array(capacity),
    lengths: new Int32Array(capacity),
    counts: new Int32Array(capacity),
    distinct: 0,
    growAt: (capacity / 10) * 7,
  };
}

// Double the table and reinsert every live entry by its stored hash;
// the words themselves are never re-read from the buffer.
function growTable(table: WordTable): void {
  const old = {
    hashes: table.hashes,
    offsets: table.offsets,
    lengths: table.lengths,
    counts: table.counts,
  };
  table.capacity <<= 1;
  table.mask = table.capacity - 1;
  table.hashes = new Int32Array(table.capacity);
  table.offsets = new Int32Array(table.capacity);
  table.lengths = new Int32Array(table.capacity);
  table.counts = new Int32Array(table.capacity);
  table.growAt = (table.capacity / 10) * 7;
  for (let i = 0; i < old.counts.length; i++) {
    if (old.counts[i] === 0) continue;
    let slot = old.hashes[i] & table.mask;
    while (table.counts[slot] !== 0) slot = (slot + 1) & table.mask;
    table.hashes[slot] = old.hashes[i];
    table.offsets[slot] = old.offsets[i];
    table.lengths[slot] = old.lengths[i];
    table.counts[slot] = old.counts[i];
  }
}

// Finish a word's rolling hash: fold the length in and avalanche the
// bits, because the table index uses the low bits and similar words
// must not cluster there.
function mixHash(hash: number, length: number): number {
  hash ^= length * 0x9e3779b1;
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x45d9f3b);
  hash ^= hash >>> 16;
  return hash;
}

// Count every word in the buffer. Separators are any byte up to and
// including space (32), which covers space, tab, LF and CR runs.
function countWords(buf: Buffer): WordTable {
  const table = newTable(buf.length);
  // The scan below is the hot loop, so the table columns live in
  // locals while it runs; they are refreshed after a grow and the
  // counters are written back at the end.
  let hashes = table.hashes;
  let offsets = table.offsets;
  let lengths = table.lengths;
  let counts = table.counts;
  let mask = table.mask;
  let distinct = 0;
  let growAt = table.growAt;
  const n = buf.length;
  let i = 0;
  while (i < n) {
    if (buf[i] <= 32) {
      i++;
      continue;
    }
    const start = i;
    // Polynomial rolling hash over the word's bytes, accumulated while
    // scanning for the word's end so each byte is touched once.
    let hash = buf[i];
    i++;
    while (i < n && buf[i] > 32) {
      hash = ((hash << 5) - hash + buf[i]) | 0;
      i++;
    }
    const length = i - start;
    hash = mixHash(hash, length);

    let slot = hash & mask;
    for (;;) {
      const count = counts[slot];
      if (count === 0) {
        hashes[slot] = hash;
        offsets[slot] = start;
        lengths[slot] = length;
        counts[slot] = 1;
        distinct++;
        if (distinct > growAt) {
          growTable(table);
          hashes = table.hashes;
          offsets = table.offsets;
          lengths = table.lengths;
          counts = table.counts;
          mask = table.mask;
          growAt = table.growAt;
        }
        break;
      }
      if (hashes[slot] === hash && lengths[slot] === length) {
        const other = offsets[slot];
        let same = true;
        for (let k = 0; k < length; k++) {
          if (buf[other + k] !== buf[start + k]) {
            same = false;
            break;
          }
        }
        if (same) {
          counts[slot] = count + 1;
          break;
        }
      }
      slot = (slot + 1) & mask;
    }
  }
  table.distinct = distinct;
  return table;
}

// Lexicographic (byte) order of two words still inside the buffer:
// negative when A sorts first, positive when B does.
function compareWords(
  buf: Buffer,
  aOffset: number,
  aLength: number,
  bOffset: number,
  bLength: number,
): number {
  const shared = aLength < bLength ? aLength : bLength;
  for (let k = 0; k < shared; k++) {
    const diff = buf[aOffset + k] - buf[bOffset + k];
    if (diff !== 0) return diff;
  }
  return aLength - bLength;
}

// Pick the ten winners by insertion into a short sorted list. A
// candidate only enters when it beats the current tenth place on
// count, or ties it and sorts earlier.
function renderTopTen(buf: Buffer, table: WordTable): string {
  const topOffsets = new Int32Array(10);
  const topLengths = new Int32Array(10);
  const topCounts = new Int32Array(10);
  let topSize = 0;

  for (let slot = 0; slot < table.capacity; slot++) {
    const count = table.counts[slot];
    if (count === 0) continue;
    const offset = table.offsets[slot];
    const length = table.lengths[slot];

    if (topSize === 10) {
      if (count < topCounts[9]) continue;
      if (
        count === topCounts[9] &&
        compareWords(buf, offset, length, topOffsets[9], topLengths[9]) >= 0
      ) {
        continue;
      }
    }
    // Walk up from the tail to the insertion point: everything above
    // it has a higher count, or the same count and an earlier word.
    let pos = topSize < 10 ? topSize : 9;
    while (pos > 0) {
      const prevCount = topCounts[pos - 1];
      if (prevCount > count) break;
      if (
        prevCount === count &&
        compareWords(buf, topOffsets[pos - 1], topLengths[pos - 1], offset, length) < 0
      ) {
        break;
      }
      pos--;
    }
    const last = topSize < 10 ? topSize : 9;
    for (let k = last; k > pos; k--) {
      topOffsets[k] = topOffsets[k - 1];
      topLengths[k] = topLengths[k - 1];
      topCounts[k] = topCounts[k - 1];
    }
    topOffsets[pos] = offset;
    topLengths[pos] = length;
    topCounts[pos] = count;
    if (topSize < 10) topSize++;
  }

  let out = '';
  for (let k = 0; k < topSize; k++) {
    out += buf.toString('latin1', topOffsets[k], topOffsets[k] + topLengths[k]);
    out += ' ' + topCounts[k] + '\n';
  }
  return out;
}

function solve(buf: Buffer): string {
  if (buf.length === 0) return '';
  const table = countWords(buf);
  if (table.distinct === 0) return '';
  return renderTopTen(buf, table);
}

// ---- I/O modes -------------------------------------------------------
// 1. node main.ts <input-file> [output-file]
// 2. Harness mode: every /input/<id>.in -> /output/<id>.out
//    (directories overridable via MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR)
// 3. stdin -> stdout (the public sample check uses this)

// The harness drops one <id>.in per case into the input directory.
// When a caller points MAKEFUN_INPUT_DIR somewhere explicit, every
// file there counts, not just the .in ones.
function listInputFiles(inDir: string): string[] {
  if (!existsSync(inDir)) return [];
  try {
    const all = readdirSync(inDir).sort();
    const inputs = all.filter((f) => f.endsWith('.in'));
    if (inputs.length === 0 && process.env.MAKEFUN_INPUT_DIR) return all;
    return inputs;
  } catch {
    return [];
  }
}

function main(): void {
  const argv = process.argv.slice(2);
  if (argv.length >= 1) {
    const result = solve(readFileSync(argv[0]));
    if (argv.length >= 2) writeFileSync(argv[1], result);
    else process.stdout.write(result);
    return;
  }
  const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
  const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
  const files = listInputFiles(inDir);
  if (files.length === 0) {
    process.stdout.write(solve(readFileSync(0)));
    return;
  }
  mkdirSync(outDir, { recursive: true });
  for (const f of files) {
    const outName = f.endsWith('.in') ? f.slice(0, -3) + '.out' : f + '.out';
    writeFileSync(join(outDir, outName), solve(readFileSync(join(inDir, f))));
  }
}

main();
