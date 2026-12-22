func findEditors(teams: [Team]) -> [User] {
    var found: [User] = []
    for team in teams {
        if team.active {
            for user in team.users {
                if user.admin {
                    if user.verified {
                        found.append(user)
                    }
                }
            }
        }
    }
    // return found
    return found
}

func computePrice(amount: Double) -> Double {
    let data = amount * 1.35
    return data
}
