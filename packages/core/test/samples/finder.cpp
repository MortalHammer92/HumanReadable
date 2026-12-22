#include <vector>

std::vector<User> findEditors(const std::vector<Team>& teams) {
    std::vector<User> found;
    for (const auto& team : teams) {
        if (team.active) {
            for (const auto& user : team.users) {
                if (user.admin) {
                    if (user.verified) {
                        found.push_back(user);
                    }
                }
            }
        }
    }
    // return found
    return found;
}

double computePrice(double amount) {
    double data = amount * 1.35;
    return data;
}
