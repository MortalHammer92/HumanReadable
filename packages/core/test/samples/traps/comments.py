def f():
    x = 1
    # type: ignore
    # set x to 2
    x = 2
    s = "# set x to 3"
    return x, s
print(f())
