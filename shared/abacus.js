/**
 * Virtual soroban: bead state, value logic and practice sums (shared/abacus.js).
 *
 * A soroban rod has one upper bead (worth 5) and four lower beads (worth 1 each).
 * A bead "counts" when it is pushed to the beam. Rods are stored left (highest place)
 * to right (ones): rods[i] = { upper: 0|1, lower: 0..4 }.
 *
 * Lower beads are numbered 1..4 from the beam outwards. Tapping lower bead k:
 *   - if it already counts (lower >= k), it and every bead further out drop: lower = k - 1
 *   - otherwise it and every bead between it and the beam go up:          lower = k
 * which is exactly what a finger does on a real soroban.
 */

export const ABACUS_MIN_RODS = 5;
export const ABACUS_MAX_RODS = 13;
export const ABACUS_DEFAULT_RODS = 7;

export function clampRods(n) {
  const v = Math.round(Number(n));
  if (!Number.isFinite(v)) return ABACUS_DEFAULT_RODS;
  return Math.max(ABACUS_MIN_RODS, Math.min(ABACUS_MAX_RODS, v));
}

export function emptyRods(count = ABACUS_DEFAULT_RODS) {
  return Array.from({ length: clampRods(count) }, () => ({ upper: 0, lower: 0 }));
}

export function rodDigit(rod) {
  return (rod?.upper ? 5 : 0) + Math.max(0, Math.min(4, Number(rod?.lower) || 0));
}

export function digitToRod(d) {
  const n = Math.max(0, Math.min(9, Math.trunc(Number(d) || 0)));
  return { upper: n >= 5 ? 1 : 0, lower: n % 5 };
}

/** Largest number the frame can show. */
export function maxAbacusValue(rodCount) {
  return 10 ** clampRods(rodCount) - 1;
}

export function abacusValue(rods) {
  let v = 0;
  for (const rod of rods || []) v = v * 10 + rodDigit(rod);
  return v;
}

/** Rods that show `n`. Returns null when n is negative, not whole, or too big for the frame. */
export function rodsForValue(n, rodCount = ABACUS_DEFAULT_RODS) {
  const count = clampRods(rodCount);
  const v = Number(n);
  if (!Number.isInteger(v) || v < 0 || v > maxAbacusValue(count)) return null;
  const digits = String(v).padStart(count, '0').split('');
  return digits.map((d) => digitToRod(d));
}

/** Rods after tapping a bead. bead: 'upper' or 1..4 (lower beads from the beam). */
export function tapBead(rods, rodIndex, bead) {
  return rods.map((rod, i) => {
    if (i !== rodIndex) return { ...rod };
    if (bead === 'upper') return { ...rod, upper: rod.upper ? 0 : 1 };
    const k = Math.max(1, Math.min(4, Number(bead) || 1));
    return { ...rod, lower: rod.lower >= k ? k - 1 : k };
  });
}

/**
 * Rods after dragging a bead. toBeam true = pushed towards the beam (counts),
 * false = pulled away. Dragging a bead that is already there changes nothing.
 */
export function dragBead(rods, rodIndex, bead, toBeam) {
  return rods.map((rod, i) => {
    if (i !== rodIndex) return { ...rod };
    if (bead === 'upper') return { ...rod, upper: toBeam ? 1 : 0 };
    const k = Math.max(1, Math.min(4, Number(bead) || 1));
    if (toBeam) return { ...rod, lower: Math.max(rod.lower, k) };
    return { ...rod, lower: Math.min(rod.lower, k - 1) };
  });
}

export function setRodDigit(rods, rodIndex, digit) {
  return rods.map((rod, i) => (i === rodIndex ? digitToRod(digit) : { ...rod }));
}

/** +1 / -1 on one rod, wrapping 9 -> 0 and 0 -> 9 (keyboard arrows). No carrying. */
export function stepRod(rods, rodIndex, delta) {
  const d = (rodDigit(rods[rodIndex]) + (delta > 0 ? 1 : -1) + 10) % 10;
  return setRodDigit(rods, rodIndex, d);
}

/** Keeps the value (right-aligned) when the frame grows or shrinks; drops the highest rods if needed. */
export function resizeRods(rods, rodCount) {
  const count = clampRods(rodCount);
  const cur = rods || [];
  if (cur.length >= count) return cur.slice(cur.length - count).map((r) => ({ ...r }));
  return [...emptyRods(count).slice(0, count - cur.length), ...cur.map((r) => ({ ...r }))];
}

export function formatAbacusValue(n) {
  return Number(n).toLocaleString('en-IN');
}

/** Accessible label for a rod: "Thousands rod: 7". */
const PLACE_NAMES = [
  'Ones', 'Tens', 'Hundreds', 'Thousands', 'Ten thousands', 'Lakhs', 'Ten lakhs', 'Crores',
  'Ten crores', 'Hundred crores', 'Thousand crores', 'Ten thousand crores', 'Lakh crores',
];
export function placeName(rodIndex, rodCount) {
  return PLACE_NAMES[rodCount - 1 - rodIndex] || `Rod ${rodIndex + 1}`;
}

/* ------------------------------------------------------------------ practice */

function int(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1));
}

/** Practice settings per KA level: rows of 1- or 2-digit numbers, answers never negative. */
export const KA_SUM_SPECS = Object.freeze({
  'KA-1': Object.freeze({ rows: [2, 3], digits: 1, subtract: 0.3 }),
  'KA-2': Object.freeze({ rows: [3, 4], digits: 1, subtract: 0.4 }),
  'KA-3': Object.freeze({ rows: [3, 4], digits: 2, subtract: 0.4 }),
});

export function kaSumSpec(level) {
  return KA_SUM_SPECS[level] || KA_SUM_SPECS['KA-1'];
}

/** One sum for "solve on the abacus": { rows: [3, -1, 5], answer }. */
export function generateAbacusSum(level = 'KA-1', rng = Math.random) {
  const spec = kaSumSpec(level);
  const count = int(rng, spec.rows[0], spec.rows[1]);
  const lo = spec.digits === 1 ? 1 : 10;
  const hi = spec.digits === 1 ? 9 : 99;
  const rows = [];
  let total = 0;
  for (let i = 0; i < count; i += 1) {
    let n = int(rng, lo, hi);
    if (i > 0 && total > lo && rng() < spec.subtract) {
      n = -int(rng, lo, Math.min(hi, total));
    }
    rows.push(n);
    total += n;
  }
  return { rows, answer: total };
}

/** A number to set, with at most `digits` digits (and never more than the frame holds). */
export function generateTargetNumber(digits, rodCount, rng = Math.random) {
  const d = Math.max(1, Math.min(clampRods(rodCount), Math.trunc(Number(digits) || 1)));
  const min = d === 1 ? 0 : 10 ** (d - 1);
  return int(rng, min, 10 ** d - 1);
}

/**
 * Anzan fade: how visible the abacus is for question `index` (0-based) when it should
 * disappear over `fadeOver` questions. 1 = fully shown, 0 = imagined only.
 */
export function anzanOpacity(index, fadeOver) {
  const n = Math.max(1, Math.trunc(Number(fadeOver) || 1));
  const i = Math.max(0, Math.trunc(Number(index) || 0));
  if (i >= n) return 0;
  return Math.round((1 - i / n) * 100) / 100;
}

export function formatSumRows(rows) {
  return rows.map((n, i) => (i === 0 ? String(n) : n < 0 ? `− ${-n}` : `+ ${n}`)).join(' ');
}
