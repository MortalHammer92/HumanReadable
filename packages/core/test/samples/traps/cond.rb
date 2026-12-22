def f(a, b, c)
  r = []
  [0, 1, 2].each do |x|
    if not a
      if b
        r << x
      end
    end
  end
  [0, 1, 2].each do |x|
    if y = b
      if c
        r << [x, y]
      end
    end
  end
  [0, 1].each do |x|
    if a or b
      if c and x
        r << [:o, x]
      end
    end
  end
  [0, 1].each { |x| if a then r << x end }
  m = [1, 2, 3].map do |x|
    if x > 1
      x * 2
    end
  end
  s = [1, 2].select do |x|
    if a
      x > 1
    end
  end
  r + m + s
end
[nil, 1].each { |a| [nil, 1].each { |b| [nil, 1].each { |c| p f(a, b, c) } } }
