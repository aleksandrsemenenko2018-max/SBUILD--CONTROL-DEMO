import { roundUpQuantity } from './material-request-draft.js';

const divideUp = (numerator, denominator) => (numerator + denominator - 1n) / denominator;

export function membraneCutPlan({ spanWidth, stripLength, rollWidth, rollLength, sideOverlap, multiplier }) {
  if (sideOverlap >= rollWidth) throw new Error('Нахлест має бути меншим за ширину рулону.');
  if (stripLength > rollLength) throw new Error('Для цілої смуги потрібен довший рулон.');

  const extraWidth = BigInt(Math.max(0, spanWidth - rollWidth));
  const repeatWidth = BigInt(rollWidth - sideOverlap);
  const strips = Number(1n + divideUp(extraWidth, repeatWidth));
  const stripsWithReserve = roundUpQuantity(strips * multiplier);
  const cutsPerRoll = Number(BigInt(rollLength) / BigInt(stripLength));
  if (!Number.isSafeInteger(stripsWithReserve)) throw new Error('Кількість смуг поза допустимим діапазоном.');
  const rolls = Number(divideUp(BigInt(stripsWithReserve), BigInt(cutsPerRoll)));
  return { strips, stripsWithReserve, cutsPerRoll, rolls };
}
