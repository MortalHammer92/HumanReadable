"""Example: comments that only repeat the code.

HumanReadable should flag the two comments that repeat the code with HR005 redundant-comment,
and keep the one that explains why.
"""


def count_active(users):
    # set count to zero
    count = 0
    for user in users:
        if user.active:
            count += 1  # increment count
    # The old export still marks archived users as active, so they are removed here.
    return count - sum(1 for user in users if user.archived)
