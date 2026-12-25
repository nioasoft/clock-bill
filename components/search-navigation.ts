/** Next highlighted index for a wrapping list; -1 when the list is empty. */
export function moveActiveIndex(index: number, delta: number, count: number): number {
  if (count === 0) return -1;
  return (index + delta + count) % count;
}
