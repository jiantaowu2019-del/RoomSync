from fastapi import HTTPException

from . import ledger


def authorize_waiver(cur, share_id, actor_id):
    cur.execute("""
        SELECT s.id, s.expense_id, s.recipient_id
        FROM payable_shares s JOIN expense_viewers v ON v.expense_id = s.expense_id
        WHERE s.id = %s AND v.member_id = %s
    """, (share_id, actor_id))
    share = cur.fetchone()
    if share is None:
        raise HTTPException(404, "Payable share not found.")
    if share["recipient_id"] != actor_id:
        raise HTTPException(403, "Only the designated recipient can waive this receivable.")
    return share


def waive(cur, share, actor_id, amount_minor, reason):
    balance = ledger.locked_balance(cur, share["id"])
    authorize_waiver(cur, share["id"], actor_id)
    remaining = balance["outstanding_minor"]
    if remaining == 0:
        raise HTTPException(409, "A settled share cannot be waived.")
    if amount_minor <= 0 or amount_minor > remaining:
        raise HTTPException(422, "Waive a positive amount no greater than the current remaining balance.")
    cur.execute("""
        INSERT INTO financial_adjustments (expense_id, kind, authorized_by, reason)
        VALUES (%s, 'WAIVER', %s, %s) RETURNING id
    """, (share["expense_id"], actor_id, reason))
    adjustment_id = cur.fetchone()["id"]
    cur.execute("""
        INSERT INTO share_adjustments (adjustment_id, share_id, expense_id, delta_minor)
        VALUES (%s, %s, %s, %s)
    """, (adjustment_id, share["id"], share["expense_id"], -amount_minor))
    from .proposals import supersede_for_share
    supersede_for_share(cur, share["id"], actor_id)
    ledger.audit(cur, share["expense_id"], actor_id, "SHARE_WAIVED", {
        "adjustment_id": adjustment_id, "share_id": share["id"], "amount_minor": amount_minor,
        "outstanding_before_minor": remaining, "outstanding_after_minor": remaining - amount_minor,
    })
    return {"id": adjustment_id, "kind": "WAIVER", "share_id": share["id"],
            "amount_minor": amount_minor, "outstanding_minor": remaining - amount_minor}


def attach_history(cur, shares):
    """Attach immutable waivers to authorized, already-calculated financial totals."""
    shares_by_id = {share["id"]: share for share in shares}
    for share in shares:
        share["waivers"] = []
        share["redistributions"] = []
    if not shares_by_id:
        return
    cur.execute("""
        SELECT a.id, l.share_id, -l.delta_minor AS amount_minor, a.authorized_by,
               m.display_name AS authorized_by_name, a.reason, a.created_at
        FROM financial_adjustments a JOIN share_adjustments l ON l.adjustment_id = a.id
        JOIN members m ON m.id = a.authorized_by
        WHERE l.share_id = ANY(%s) AND a.kind='WAIVER' ORDER BY a.id
    """, (list(shares_by_id),))
    for waiver in cur.fetchall():
        shares_by_id[waiver["share_id"]]["waivers"].append(waiver)
    cur.execute("""SELECT a.id,a.proposal_id,a.reason,a.created_at,m.display_name AS actor,l.share_id,l.delta_minor
                   FROM financial_adjustments a JOIN share_adjustments l ON l.adjustment_id=a.id
                   JOIN members m ON m.id=a.authorized_by WHERE a.kind='REDISTRIBUTION' AND l.share_id=ANY(%s) ORDER BY a.id""", (list(shares_by_id),))
    for adjustment in cur.fetchall():
        shares_by_id[adjustment["share_id"]]["redistributions"].append(adjustment)
