function f(a, b, c) {
  const r = [];
  let q;
  for (let x = 0; x < 3; x++) {
    if (a || x) {
      if (b ? c : x) {
        if ((q = x) || c) {
          if (a, b ?? c) {
            r.push([x, q]);
          }
        }
      }
    }
  }
  if (a) { if (b) r.push("nobrace"); }
  if (a) if (b) r.push("nb2"); else r.push("dangling");
  if (a) { if (b) { r.push("p"); } else { r.push("q"); } }
  return r;
}
for (const a of [0, 1]) for (const b of [0, 1, null]) for (const c of [0, 1]) console.log(JSON.stringify(f(a, b, c)));
