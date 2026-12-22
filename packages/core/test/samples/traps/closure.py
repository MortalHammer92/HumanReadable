def f():
    totalCount = 0
    def add():
        nonlocal totalCount
        totalCount += 1
        return totalCount
    add()
    return dict(totalCount=totalCount), {"totalCount": totalCount}, [totalCount for _ in range(2)]
print(f())
