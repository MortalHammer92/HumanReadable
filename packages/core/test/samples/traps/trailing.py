def f(xs):
    r = []
    for x in xs:
        if x > 0:
            for y in range(x):
                if y % 2:
                    if y > 1: r.append(y)
        else:
            r.append(-1)
    for x in xs:
        if x:
            if x > 1:
                r.append(x)
            # tail comment
    for x in xs:
        if x: r.append("s")
    try:
        for x in xs:
            if x:
                if x == 3:
                    raise ValueError(x)
    except ValueError as e:
        r.append(str(e))
    return r
print(f([0, 1, 2, 3, 5]))
