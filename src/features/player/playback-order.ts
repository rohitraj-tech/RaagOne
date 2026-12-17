export function shuffleOrder(
  ids: readonly string[],
  random: () => number,
): string[] {
  const order = [...ids];

  for (let end = order.length - 1; end > 0; end -= 1) {
    const index = Math.floor(random() * (end + 1));
    const last = order[end];
    const chosen = order[index];
    if (last !== undefined && chosen !== undefined) {
      order[end] = chosen;
      order[index] = last;
    }
  }

  return order;
}
