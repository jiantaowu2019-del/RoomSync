"""One lock order for group membership, financial writes and proposal execution."""


def lock_group(cur, group_id):
    if group_id is not None:
        cur.execute("SELECT id FROM groups WHERE id = %s FOR NO KEY UPDATE", (group_id,))


def lock_expense(cur, expense_id):
    cur.execute("SELECT group_id FROM expenses WHERE id = %s", (expense_id,))
    expense = cur.fetchone()
    if expense:
        lock_group(cur, expense["group_id"])
