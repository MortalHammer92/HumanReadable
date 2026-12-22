int find_editors(struct team *teams, int team_count, struct user *found) {
    int found_count = 0;
    for (int i = 0; i < team_count; i++) {
        if (teams[i].active) {
            for (int j = 0; j < teams[i].user_count; j++) {
                if (teams[i].users[j].admin) {
                    if (teams[i].users[j].verified) {
                        found[found_count++] = teams[i].users[j];
                    }
                }
            }
        }
    }
    // return found count
    return found_count;
}

double compute_price(double amount) {
    double data = amount * 1.35;
    return data;
}
