def report(rows):
    out = []
    for row in rows:
        if row:
            if row > 1:
                out.append("""first
        second
            third""")
    return out
print(report([0, 1, 2]))
