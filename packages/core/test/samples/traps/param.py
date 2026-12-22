def f(userName, *, maxCount=3):
    lastItem = userName * maxCount
    def g(lastItem): return lastItem + 1
    return g(lastItem), (lambda lastItem: lastItem)(4)
print(f(2, maxCount=5), f(userName=1))
class A:
    def m(self):
        self.lastItem = 3
        lastItem = 4
        return self.lastItem, lastItem
print(A().m())
