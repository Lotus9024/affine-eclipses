// EclipSes: server-side order keys compatible with the client.
//
// The first part is a TypeScript port of `fractional-indexing` 3.2.0
// (License: CC0, no rights reserved), based on
// https://observablehq.com/@dgreensp/implementing-fractional-indexing
// The second part mirrors `generateFractionalIndexingKeyBetween` from
// `@toeverything/infra`, so keys written here sort and split like the ones the
// AFFiNE client writes.
import { randomBytes } from 'node:crypto';

const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

function midpoint(a: string, b: string | null): string {
  const zero = DIGITS[0];
  if (b != null && a >= b) {
    throw new Error(a + ' >= ' + b);
  }
  if (a.slice(-1) === zero || (b && b.slice(-1) === zero)) {
    throw new Error('trailing zero');
  }
  if (b) {
    let n = 0;
    while ((a[n] || zero) === b[n]) {
      n++;
    }
    if (n > 0) {
      return b.slice(0, n) + midpoint(a.slice(n), b.slice(n));
    }
  }
  const digitA = a ? DIGITS.indexOf(a[0]) : 0;
  const digitB = b != null ? DIGITS.indexOf(b[0]) : DIGITS.length;
  if (digitB - digitA > 1) {
    const midDigit = Math.round(0.5 * (digitA + digitB));
    return DIGITS[midDigit];
  }
  if (b && b.length > 1) {
    return b.slice(0, 1);
  }
  return DIGITS[digitA] + midpoint(a.slice(1), null);
}

function getIntegerLength(head: string): number {
  if (head >= 'a' && head <= 'z') {
    return head.charCodeAt(0) - 'a'.charCodeAt(0) + 2;
  } else if (head >= 'A' && head <= 'Z') {
    return 'Z'.charCodeAt(0) - head.charCodeAt(0) + 2;
  }
  throw new Error('invalid order key head: ' + head);
}

function validateInteger(int: string) {
  if (int.length !== getIntegerLength(int[0])) {
    throw new Error('invalid integer part of order key: ' + int);
  }
}

function getIntegerPart(key: string): string {
  const integerPartLength = getIntegerLength(key[0]);
  if (integerPartLength > key.length) {
    throw new Error('invalid order key: ' + key);
  }
  return key.slice(0, integerPartLength);
}

function validateOrderKey(key: string) {
  if (key === 'A' + DIGITS[0].repeat(26)) {
    throw new Error('invalid order key: ' + key);
  }
  const i = getIntegerPart(key);
  const f = key.slice(i.length);
  if (f.slice(-1) === DIGITS[0]) {
    throw new Error('invalid order key: ' + key);
  }
}

function incrementInteger(x: string): string | null {
  validateInteger(x);
  const [head, ...digs] = x.split('');
  let carry = true;
  for (let i = digs.length - 1; carry && i >= 0; i--) {
    const d = DIGITS.indexOf(digs[i]) + 1;
    if (d === DIGITS.length) {
      digs[i] = DIGITS[0];
    } else {
      digs[i] = DIGITS[d];
      carry = false;
    }
  }
  if (carry) {
    if (head === 'Z') {
      return 'a' + DIGITS[0];
    }
    if (head === 'z') {
      return null;
    }
    const h = String.fromCharCode(head.charCodeAt(0) + 1);
    if (h > 'a') {
      digs.push(DIGITS[0]);
    } else {
      digs.pop();
    }
    return h + digs.join('');
  }
  return head + digs.join('');
}

function decrementInteger(x: string): string | null {
  validateInteger(x);
  const [head, ...digs] = x.split('');
  let borrow = true;
  for (let i = digs.length - 1; borrow && i >= 0; i--) {
    const d = DIGITS.indexOf(digs[i]) - 1;
    if (d === -1) {
      digs[i] = DIGITS.slice(-1);
    } else {
      digs[i] = DIGITS[d];
      borrow = false;
    }
  }
  if (borrow) {
    if (head === 'a') {
      return 'Z' + DIGITS.slice(-1);
    }
    if (head === 'A') {
      return null;
    }
    const h = String.fromCharCode(head.charCodeAt(0) - 1);
    if (h < 'Z') {
      digs.push(DIGITS.slice(-1));
    } else {
      digs.pop();
    }
    return h + digs.join('');
  }
  return head + digs.join('');
}

function generateKeyBetween(a: string | null, b: string | null): string {
  if (a != null) validateOrderKey(a);
  if (b != null) validateOrderKey(b);
  if (a != null && b != null && a >= b) {
    throw new Error(a + ' >= ' + b);
  }
  if (a == null) {
    if (b == null) {
      return 'a' + DIGITS[0];
    }
    const ib = getIntegerPart(b);
    const fb = b.slice(ib.length);
    if (ib === 'A' + DIGITS[0].repeat(26)) {
      return ib + midpoint('', fb);
    }
    if (ib < b) {
      return ib;
    }
    const res = decrementInteger(ib);
    if (res == null) {
      throw new Error('cannot decrement any more');
    }
    return res;
  }
  if (b == null) {
    const ia = getIntegerPart(a);
    const fa = a.slice(ia.length);
    const i = incrementInteger(ia);
    return i == null ? ia + midpoint(fa, null) : i;
  }
  const ia = getIntegerPart(a);
  const fa = a.slice(ia.length);
  const ib = getIntegerPart(b);
  const fb = b.slice(ib.length);
  if (ia === ib) {
    return ia + midpoint(fa, fb);
  }
  const i = incrementInteger(ia);
  if (i == null) {
    throw new Error('cannot increment any more');
  }
  if (i < b) {
    return i;
  }
  return ia + midpoint(fa, null);
}

const RANDOM_SIZE = 32;
const POSTFIX_CHARS =
  '123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

function postfix() {
  const values = randomBytes(RANDOM_SIZE);
  let result = '';
  for (let i = 0; i < RANDOM_SIZE; i++) {
    result += POSTFIX_CHARS.charAt(values[i] % POSTFIX_CHARS.length);
  }
  return result;
}

function subkey(key: string | null) {
  if (key === null) return null;
  if (key.length <= RANDOM_SIZE + 1) return key;
  return key.substring(0, key.length - RANDOM_SIZE - 1);
}

/** A key that sorts strictly between `a` and `b` (null = open end). */
export function orderKeyBetween(a: string | null, b: string | null): string {
  if (a !== null && b !== null && a >= b) {
    throw new Error('a should be smaller than b');
  }
  const aSub = subkey(a);
  const bSub = subkey(b);
  if (aSub !== null && bSub !== null && a !== null && b !== null) {
    if (aSub.startsWith(bSub) || bSub.startsWith(aSub)) {
      return generateKeyBetween(a, b) + '0' + postfix();
    }
  }
  return generateKeyBetween(aSub, bSub) + '0' + postfix();
}
