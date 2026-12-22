const ok = true;
function f(xs) {
  const r = [];
  for (const x of xs) {
    if (x && ok) {
      const ok = x * 2;
      r.push(ok);
    }
  }
  for (const x of xs) {
    if (x) {
      const x = 9;
      r.push(x);
    }
  }
  for (var i = 0; i < 3; i++) {
    if (i) {
      let y = i;
      r.push(() => y);
    }
  }
  return r.map((v) => (typeof v === "function" ? v() : v));
}
console.log(JSON.stringify(f([0, 1, 2])));
