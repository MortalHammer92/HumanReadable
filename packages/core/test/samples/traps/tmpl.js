function f(rows) {
  const out = [];
  for (const row of rows) {
    if (row) {
      if (row > 1) {
        out.push(`first
        second
            third ${row}`);
      }
    }
  }
  return out;
}
console.log(JSON.stringify(f([0, 1, 2, 3])));
