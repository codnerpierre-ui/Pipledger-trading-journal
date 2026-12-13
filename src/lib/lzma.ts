// A small LZMA ("LZMA alone" / .lzma) decoder, following the LZMA SDK's reference decoder
// (LzmaSpec). Used for the compressed history files of the replay's older candles.

const TOP = 1 << 24;
const BIT_MODEL_TOTAL = 1 << 11;
const MOVE_BITS = 5;
const POS_BITS_MAX = 4;
const NUM_STATES = 12;
const END_POS_MODEL_INDEX = 14;
const NUM_FULL_DISTANCES = 1 << (END_POS_MODEL_INDEX >>> 1);
const NUM_ALIGN_BITS = 4;
const MATCH_MIN_LEN = 2;

const probs = (n: number) => new Uint16Array(n).fill(BIT_MODEL_TOTAL >>> 1);

/** Decompress an .lzma ("alone" format) buffer: 13-byte header, then the range-coded stream. */
export function lzmaDecode(input: Uint8Array): Uint8Array {
  if (input.length < 13) throw new Error("LZMA: too short");
  let d = input[0];
  if (d >= 9 * 5 * 5) throw new Error("LZMA: bad properties");
  const lc = d % 9;
  d = Math.floor(d / 9);
  const lp = d % 5;
  const pb = Math.floor(d / 5);
  let sizeKnown = false;
  let size = 0;
  for (let i = 0; i < 8; i++) {
    const b = input[5 + i];
    if (b !== 0xff) sizeKnown = true;
    size += b * 2 ** (8 * i);
  }
  if (sizeKnown && size > 256 * 1024 * 1024) throw new Error("LZMA: output too large");

  // Range decoder.
  let pos = 13;
  const next = () => (pos < input.length ? input[pos++] : 0);
  if (next() !== 0) throw new Error("LZMA: corrupted stream");
  let range = 0xffffffff;
  let code = 0;
  for (let i = 0; i < 4; i++) code = ((code * 256) + next()) >>> 0;
  if (code === range) throw new Error("LZMA: corrupted stream");

  const normalize = () => {
    if (range < TOP) {
      range = (range * 256) >>> 0;
      code = ((code * 256) + next()) >>> 0;
    }
  };
  const bit = (p: Uint16Array, i: number): number => {
    const v = p[i];
    const bound = (range >>> 11) * v;
    let b: number;
    if (code < bound) {
      range = bound;
      p[i] = v + ((BIT_MODEL_TOTAL - v) >>> MOVE_BITS);
      b = 0;
    } else {
      range -= bound;
      code -= bound;
      p[i] = v - (v >>> MOVE_BITS);
      b = 1;
    }
    normalize();
    return b;
  };
  const direct = (n: number): number => {
    let res = 0;
    for (; n > 0; n--) {
      range = range >>> 1;
      let b = 0;
      if (code >= range) { code -= range; b = 1; }
      res = res * 2 + b;
      normalize();
    }
    return res;
  };
  const tree = (p: Uint16Array, base: number, n: number): number => {
    let m = 1;
    for (let i = 0; i < n; i++) m = (m << 1) + bit(p, base + m);
    return m - (1 << n);
  };
  const reverse = (p: Uint16Array, base: number, n: number): number => {
    let m = 1;
    let sym = 0;
    for (let i = 0; i < n; i++) {
      const b = bit(p, base + m);
      m = (m << 1) + b;
      sym |= b << i;
    }
    return sym;
  };
  const lenDecoder = () => {
    const choice = probs(2);
    const low = probs((1 << POS_BITS_MAX) << 3);
    const mid = probs((1 << POS_BITS_MAX) << 3);
    const high = probs(1 << 8);
    return (posState: number): number => {
      if (bit(choice, 0) === 0) return tree(low, posState << 3, 3);
      if (bit(choice, 1) === 0) return 8 + tree(mid, posState << 3, 3);
      return 16 + tree(high, 0, 8);
    };
  };

  const literal = probs(0x300 << (lc + lp));
  const posSlot = probs(4 << 6);
  const posDec = probs(1 + NUM_FULL_DISTANCES - END_POS_MODEL_INDEX);
  const align = probs(1 << NUM_ALIGN_BITS);
  const isMatch = probs(NUM_STATES << POS_BITS_MAX);
  const isRep = probs(NUM_STATES);
  const isRepG0 = probs(NUM_STATES);
  const isRepG1 = probs(NUM_STATES);
  const isRepG2 = probs(NUM_STATES);
  const isRep0Long = probs(NUM_STATES << POS_BITS_MAX);
  const len = lenDecoder();
  const repLen = lenDecoder();

  let out = new Uint8Array(sizeKnown ? size : Math.max(1024, input.length * 4));
  let n = 0;
  const put = (b: number) => {
    if (n >= out.length) {
      if (sizeKnown) throw new Error("LZMA: data after the end");
      const bigger = new Uint8Array(out.length * 2);
      bigger.set(out);
      out = bigger;
    }
    out[n++] = b;
  };

  const pbMask = (1 << pb) - 1;
  const lpMask = (1 << lp) - 1;
  let state = 0;
  let rep0 = 0, rep1 = 0, rep2 = 0, rep3 = 0;

  for (;;) {
    if (sizeKnown && n === size) break;
    const posState = n & pbMask;
    if (bit(isMatch, (state << POS_BITS_MAX) + posState) === 0) {
      const prev = n > 0 ? out[n - 1] : 0;
      const base = 0x300 * (((n & lpMask) << lc) + (prev >>> (8 - lc)));
      let sym = 1;
      if (state >= 7) {
        let matchByte = out[n - rep0 - 1];
        do {
          const matchBit = (matchByte >>> 7) & 1;
          matchByte <<= 1;
          const b = bit(literal, base + ((1 + matchBit) << 8) + sym);
          sym = (sym << 1) | b;
          if (matchBit !== b) break;
        } while (sym < 0x100);
      }
      while (sym < 0x100) sym = (sym << 1) | bit(literal, base + sym);
      put(sym - 0x100);
      state = state < 4 ? 0 : state < 10 ? state - 3 : state - 6;
      continue;
    }

    let l: number;
    if (bit(isRep, state) !== 0) {
      if (n === 0) throw new Error("LZMA: corrupted stream");
      if (bit(isRepG0, state) === 0) {
        if (bit(isRep0Long, (state << POS_BITS_MAX) + posState) === 0) {
          state = state < 7 ? 9 : 11;
          put(out[n - rep0 - 1]);
          continue;
        }
      } else {
        let dist: number;
        if (bit(isRepG1, state) === 0) dist = rep1;
        else {
          if (bit(isRepG2, state) === 0) dist = rep2;
          else { dist = rep3; rep3 = rep2; }
          rep2 = rep1;
        }
        rep1 = rep0;
        rep0 = dist;
      }
      l = repLen(posState);
      state = state < 7 ? 8 : 11;
    } else {
      rep3 = rep2;
      rep2 = rep1;
      rep1 = rep0;
      l = len(posState);
      state = state < 7 ? 7 : 10;
      // Distance.
      const lenState = Math.min(l, 3);
      const slot = tree(posSlot, lenState << 6, 6);
      let dist: number;
      if (slot < 4) dist = slot;
      else {
        const nd = (slot >>> 1) - 1;
        dist = (2 + (slot & 1)) * 2 ** nd;
        if (slot < END_POS_MODEL_INDEX) dist += reverse(posDec, dist - slot, nd);
        else dist += direct(nd - NUM_ALIGN_BITS) * 16 + reverse(align, 0, NUM_ALIGN_BITS);
      }
      if (dist === 0xffffffff) break; // end marker
      rep0 = dist;
      if (rep0 >= n) throw new Error("LZMA: corrupted stream");
    }
    l += MATCH_MIN_LEN;
    if (sizeKnown && n + l > size) throw new Error("LZMA: data after the end");
    for (let i = 0; i < l; i++) put(out[n - rep0 - 1]);
  }
  return out.subarray(0, n);
}
