function f(user) {
  const user_name = user.user_name;
  const last_item = 1;
  const obj = { last_item: last_item, k: user_name };
  const { first_item } = { first_item: 4 };
  const { a: other_item } = { a: 5 };
  const g = function (last_item) { return last_item; };
  return [user_name, last_item, obj.last_item, obj, first_item, other_item, g(8), eval("last_item")];
}
console.log(JSON.stringify(f({ user_name: "z" })));
function h() { const last_item = 3; return { last_item }; }
console.log(JSON.stringify(h()));
