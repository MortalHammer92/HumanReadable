def find_editors(teams):
    found = []
    for team in teams:
        if team.active:
            for user in team.users:
                if user.admin:
                    if user.verified:
                        found.append(user)
    # return found
    return found


def compute_price(amount):
    data = amount * 1.35
    userName = "x"
    return data, userName
