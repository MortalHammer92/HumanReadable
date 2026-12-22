def find_editors(teams)
  found = []
  teams.each do |team|
    if team.active
      team.users.each do |user|
        if user.admin
          if user.verified
            found << user
          end
        end
      end
    end
  end
  # return found
  return found
end

def compute_price(amount)
  data = amount * 1.35
  userName = "x"
  [data, userName]
end
