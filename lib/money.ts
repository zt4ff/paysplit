// All money is held as integer kobo in a bigint; naira decimals only exist at the edges.

export function nairaToKobo(naira: number): bigint {
  if (!Number.isFinite(naira)) throw new RangeError("Amount must be a finite number.");
  const kobo = Math.round(naira * 100);
  if (!Number.isSafeInteger(kobo) || Math.abs(kobo / 100 - naira) > 1e-6) {
    throw new RangeError("Amount must have at most two decimal places.");
  }
  return BigInt(kobo);
}

export function percentToBasisPoints(percent: number): number {
  const basisPoints = Math.round(percent * 100);
  if (!Number.isFinite(percent) || basisPoints < 0 || basisPoints > 10000 || Math.abs(basisPoints / 100 - percent) > 1e-6) {
    throw new RangeError("Percentage must be between 0 and 100 with at most two decimal places.");
  }
  return basisPoints;
}

export function formatKobo(kobo: bigint): string {
  const absolute = kobo < BigInt(0) ? -kobo : kobo;
  const naira = (absolute / BigInt(100)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const fraction = (absolute % BigInt(100)).toString().padStart(2, "0");
  return `${kobo < BigInt(0) ? "-" : ""}₦${naira}.${fraction}`;
}
