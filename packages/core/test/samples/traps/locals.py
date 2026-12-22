def f(amount):
    userName = "x"
    text = "{userName}".format(**locals())
    return text, f"{userName}", eval("userName")
print(f(1))
