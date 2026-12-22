function f() {
  const r = [];
  outer: for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      if (j) {
        if (i === j) {
          continue outer;
        }
        r.push([i, j]);
      }
    }
  }
  for (const k in { a: 1, b: 2 }) if (k !== "a") { r.push(k); }
  let n = 3;
  do { if (n % 2) { if (n > 1) { r.push(n); } } n--; } while (n);
  return r;
}
console.log(JSON.stringify(f()));
