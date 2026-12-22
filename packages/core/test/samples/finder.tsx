function findEditors(teams: Team[]) {
  const found: User[] = [];
  for (const team of teams) {
    if (team.active) {
      for (const user of team.users) {
        if (user.admin) {
          if (user.verified) {
            found.push(user);
          }
        }
      }
    }
  }
  // return found
  return found;
}

function computePrice(amount: number) {
  const data = amount * 1.35;
  const user_name = "x";
  return [data, user_name];
}

export function Cart() {
  return <p>{computePrice(3)}</p>;
}
