// Pip helpers. JPY-quoted pairs use 0.01 per pip, everything else 0.0001.
export function pipSize(pair: string): number {
  return pair.toUpperCase().endsWith("JPY") ? 0.01 : 0.0001;
}

export function pipsBetween(
  pair: string,
  direction: "LONG" | "SHORT",
  entry: number,
  exit: number,
): number {
  const diff = direction === "LONG" ? exit - entry : entry - exit;
  return Math.round((diff / pipSize(pair)) * 10) / 10;
}
