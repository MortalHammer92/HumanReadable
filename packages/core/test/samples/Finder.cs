class Finder {
  List<User> findEditors(List<Team> teams) {
    List<User> found = new List<User>();
    foreach (Team team in teams) {
      if (team.active) {
        foreach (User user in team.users) {
          if (user.admin) {
            if (user.verified) {
              found.Add(user);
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
    double net_price = data;
    return net_price;
  }
}
