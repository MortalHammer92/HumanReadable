class Finder {
  List<User> findEditors(List<Team> teams) {
    List<User> found = new ArrayList<>();
    for (Team team : teams) {
      if (team.active) {
        for (User user : team.users) {
          if (user.admin) {
            if (user.verified) {
              found.add(user);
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
