"""Example: deeply nested code, a common shape in AI-generated functions.

HumanReadable should flag the `if` on the line `if permission.level >= required_level:`
with HR002 deep-nesting: it is the 4th level inside `can_edit`.
"""


def can_edit(user, document, required_level):
    for team in user.teams:
        if not team.is_active:
            continue
        for permission in team.permissions:
            if permission.level >= required_level:  # noqa: SIM102
                if permission.document_id == document.id:
                    return True
    return False


def can_read(user, document):
    if document.is_public:
        return True
    return any(team.id in document.team_ids for team in user.teams)
