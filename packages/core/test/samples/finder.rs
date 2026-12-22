fn find_editors(teams: &[Team]) -> Vec<User> {
    let mut found = Vec::new();
    for team in teams {
        if team.active {
            for user in &team.users {
                if user.admin {
                    if user.verified {
                        found.push(user.clone());
                    }
                }
            }
        }
    }
    // return found
    return found;
}

fn compute_price(amount: f64) -> f64 {
    let data = amount * 1.35;
    data
}
