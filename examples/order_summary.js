// Example: names that say nothing about what they hold, a common habit of AI-generated code.
//
// HumanReadable should flag `processData`, `data`, `res` and `temp2` with HR003 vague-name.
// It should accept `order` (a clear loop variable) and the short `a, b` of the one-line sort callback.

export function processData(data) {
  const res = [];
  let temp2 = 0;
  for (const order of data) {
    temp2 += order.total;
    res.push(order.id);
  }
  const sortedIds = res.sort((a, b) => a - b);
  return { ids: sortedIds, grandTotal: temp2 };
}
