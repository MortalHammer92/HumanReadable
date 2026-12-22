fun findEditors(teams: List<Team>): List<User> {
    val found = mutableListOf<User>()
    for (team in teams) {
        if (team.active) {
            for (user in team.users) {
                if (user.admin) {
                    if (user.verified) {
                        found.add(user)
                    }
                }
            }
        }
    }
    // return found
    return found
}

fun computePrice(amount: Double): Double {
    val data = amount * 1.35
    return data
}
