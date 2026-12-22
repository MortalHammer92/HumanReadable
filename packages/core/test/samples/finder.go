package shop

func findEditors(teams []Team) []User {
	found := []User{}
	for _, team := range teams {
		if team.Active {
			for _, user := range team.Users {
				if user.Admin {
					if user.Verified {
						found = append(found, user)
					}
				}
			}
		}
	}
	// return found
	return found
}

func computePrice(amount float64) float64 {
	data := amount * 1.35
	net_price := data
	return net_price
}
