def f(rows)
  out = []
  rows.each do |row|
    if row
      if row > 1
        out << <<~T
          a
            b
        T
        out << <<-T
          c
        T
        out << "x
        y"
      end
    end
  end
  lastItem = 3
  h = { lastItem: lastItem }
  out << h << binding.local_variable_defined?(:last_item) << "#{lastItem}"
  v = [1, 2].each do |z|
    if z
      return [z, out] if z == 2
    end
  end
  v
end
p f([nil, 1, 2])
