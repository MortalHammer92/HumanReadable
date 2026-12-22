sharedCount = 5
def f():
    global sharedCount
    sharedCount = 7
f()
print(sharedCount)
