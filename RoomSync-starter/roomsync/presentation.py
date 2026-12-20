"""Authorized read projections for product tasks and navigation; never writes money."""
from urllib.parse import urlencode

from . import groups

ACTION_LABELS = {"VOTE": "Vote on a household proposal", "CONSENT": "Review your proposed increase", "ACCEPTANCE": "Review your resolution terms"}


def address(group_id, active, expense_id, share_id=None, proposal_id=None, action=None, payment_id=None, extension_id=None):
    base = f"/groups/{group_id}" if group_id and active else "/history"
    params = {"expense": expense_id}
    if share_id is not None: params["share"] = share_id
    if proposal_id is not None:
        params.update(view="resolution", proposal=proposal_id)
    elif action == "resolution": params["view"] = "resolution"
    if action: params["action"] = action
    if payment_id is not None: params["payment"] = payment_id
    if extension_id is not None: params["extension"] = extension_id
    return base + "?" + urlencode(params)


def proposal_actions(cur, actor_id):
    cur.execute("""
      WITH context AS (
        SELECT p.id,p.expense_id,e.group_id,e.description AS expense_name,g.name AS group_name,
               d.share_id,s.debtor_id,s.recipient_id,dm.display_name AS debtor,rm.display_name AS recipient
        FROM proposals p JOIN active_proposals a ON a.proposal_id=p.id
        JOIN expenses e ON e.id=p.expense_id JOIN groups g ON g.id=e.group_id
        JOIN disputes d ON d.id=p.dispute_id JOIN payable_shares s ON s.id=d.share_id
        JOIN members dm ON dm.id=s.debtor_id JOIN members rm ON rm.id=s.recipient_id
        JOIN group_memberships m ON m.group_id=e.group_id AND m.member_id=%s AND m.status='active'
        JOIN expense_viewers v ON v.expense_id=e.id AND v.member_id=%s
      )
      SELECT c.*,'VOTE' AS kind,NULL::bigint AS amount_minor FROM context c
      WHERE EXISTS(SELECT 1 FROM proposal_electorate e WHERE e.proposal_id=c.id AND e.member_id=%s)
        AND NOT EXISTS(SELECT 1 FROM proposal_events e WHERE e.proposal_id=c.id AND e.kind='VOTE_APPROVED')
        AND NOT EXISTS(SELECT 1 FROM proposal_votes v WHERE v.proposal_id=c.id AND v.voter_id=%s)
      UNION ALL
      SELECT c.*,'CONSENT',t.delta_minor FROM context c JOIN proposal_terms t ON t.proposal_id=c.id
        JOIN payable_shares s ON s.id=t.share_id WHERE s.debtor_id=%s AND t.delta_minor>0
        AND NOT EXISTS(SELECT 1 FROM proposal_consents k WHERE k.proposal_id=c.id AND k.member_id=%s AND k.accepted)
      UNION ALL
      SELECT c.*,'ACCEPTANCE',NULL::bigint FROM context c WHERE c.debtor_id=%s
        AND NOT EXISTS(SELECT 1 FROM proposal_acceptances a WHERE a.proposal_id=c.id)
      ORDER BY id,kind LIMIT 201
    """, (actor_id,actor_id,actor_id,actor_id,actor_id,actor_id,actor_id))
    result = cur.fetchall()
    for row in result:
        row.update(label=ACTION_LABELS[row["kind"]], proposal_id=row["id"], action=row["kind"].lower())
        row["href"] = address(row["group_id"], True, row["expense_id"], row["share_id"], row["id"], row["action"])
    return result


def share_tasks(cur, actor_id):
    cur.execute("""
      SELECT b.*,e.description AS expense_name,e.group_id,g.name AS group_name,
             m.status='active' AS active,dm.display_name AS debtor,rm.display_name AS recipient,
             d.due_at,x.request_id,o.dispute_id,p.id AS payment_id,p.amount_minor AS reported_minor
      FROM share_balances b JOIN expenses e ON e.id=b.expense_id
      JOIN expense_viewers v ON v.expense_id=e.id AND v.member_id=%s
      JOIN members dm ON dm.id=b.debtor_id JOIN members rm ON rm.id=b.recipient_id
      LEFT JOIN groups g ON g.id=e.group_id
      LEFT JOIN group_memberships m ON m.group_id=e.group_id AND m.member_id=%s
      JOIN share_schedules d ON d.id=b.id
      LEFT JOIN pending_extensions x ON x.share_id=b.id LEFT JOIN open_disputes o ON o.share_id=b.id
      LEFT JOIN LATERAL (SELECT p.id,p.amount_minor FROM payments p LEFT JOIN payment_decisions k ON k.payment_id=p.id
        WHERE p.share_id=b.id AND k.payment_id IS NULL ORDER BY p.id DESC LIMIT 1) p ON true
      WHERE (b.debtor_id=%s OR b.recipient_id=%s) AND (b.outstanding_minor>0 OR b.payment_pending OR x.request_id IS NOT NULL OR o.dispute_id IS NOT NULL)
      ORDER BY e.id DESC,b.id LIMIT 201
    """, (actor_id,actor_id,actor_id,actor_id))
    rows = cur.fetchall()
    tasks = []
    def add(row, kind, label, action, amount=None, payment_id=None, extension_id=None):
        tasks.append({"id":f"{kind}:{payment_id or extension_id or row['id']}", "kind":kind,"label":label,
          "expense_id":row["expense_id"],"expense_name":row["expense_name"],"group_id":row["group_id"],"group_name":row["group_name"],
          "share_id":row["id"],"debtor":row["debtor"],"recipient":row["recipient"],"amount_minor":amount,"action":action,
          "href":address(row["group_id"],row["active"],row["expense_id"],row["id"],action=action,payment_id=payment_id,extension_id=extension_id)})
    for row in rows[:200]:
        if row["recipient_id"] == actor_id:
            if row["payment_id"]: add(row,"RECEIPT",f"Review {row['debtor']}'s payment report","receipt",row["reported_minor"],payment_id=row["payment_id"])
            if row["request_id"]: add(row,"EXTENSION",f"Review {row['debtor']}'s extension request","extension",extension_id=row["request_id"])
        if row["dispute_id"]:
            add(row,"RESOLUTION",f"Review {row['debtor']}'s open issue","resolution",row["outstanding_minor"])
        elif row["debtor_id"] == actor_id and row["outstanding_minor"]>0 and not row["payment_pending"]:
            add(row,"PAYMENT","Review your outstanding share","payment",row["outstanding_minor"])
    return tasks,len(rows)>200


def home(cur, actor_id):
    tasks,truncated = share_tasks(cur,actor_id)
    proposals = proposal_actions(cur,actor_id)
    tasks += [{**row,"id":f"proposal:{row['id']}:{row['kind']}"} for row in proposals[:200]]
    cur.execute("""SELECT count(*) AS count FROM notifications n WHERE n.member_id=%s
       AND NOT EXISTS(SELECT 1 FROM notification_reads r WHERE r.notification_id=n.id AND r.member_id=%s)
       AND (n.expense_id IS NULL OR EXISTS(SELECT 1 FROM expense_viewers v WHERE v.expense_id=n.expense_id AND v.member_id=%s))""",(actor_id,actor_id,actor_id))
    unread = cur.fetchone()["count"]
    return {"groups":groups.list_groups(cur,actor_id),"tasks":tasks,"tasks_truncated":truncated or len(proposals)>200,"unread_count":unread}


def attach_notice_targets(cur, actor_id, notices):
    """Batch resolve real persisted identities; ambiguous old updates stay Expense-scoped."""
    if not notices: return
    ids = [n["id"] for n in notices]
    cur.execute("""SELECT n.id,js.id AS job_share,p.id AS target_proposal,d.share_id AS proposal_share,
       own.id AS own_share,e.description AS expense_name,g.name AS group_name
       FROM notifications n LEFT JOIN expenses e ON e.id=n.expense_id
       LEFT JOIN groups g ON g.id=COALESCE(e.group_id,n.group_id)
       LEFT JOIN reminder_jobs j ON j.job_key=n.job_key AND j.member_id=n.member_id
       LEFT JOIN payable_shares js ON js.id=j.share_id AND js.expense_id=n.expense_id AND js.debtor_id=n.member_id
       LEFT JOIN proposals p ON p.id=n.proposal_id AND p.expense_id=n.expense_id
       LEFT JOIN disputes d ON d.id=p.dispute_id
       LEFT JOIN payable_shares own ON own.expense_id=n.expense_id AND own.debtor_id=n.member_id
       WHERE n.id=ANY(%s) AND n.member_id=%s""",(ids,actor_id))
    contexts = {r["id"]:r for r in cur.fetchall()}
    for notice in notices:
        c=contexts[notice["id"]]
        notice.update(expense_name=c["expense_name"],group_name=c["group_name"],share_id=None,action=None,label="Review expense update")
        gid=notice["expense_group_id"]
        active=notice["membership_status"]=="active"
        if notice["expense_id"]:
            share_id=c["proposal_share"] if c["target_proposal"] else c["job_share"] if notice["kind"]=="COLLECTION" else c["own_share"] if notice["kind"] in ("DUE_DATE_CHANGED","EXTENSION_DECIDED") else None
            action=notice["kind"].lower() if c["target_proposal"] and notice["kind"] in ACTION_LABELS else "payment" if notice["kind"]=="COLLECTION" and share_id else "extension" if share_id else None
            label=ACTION_LABELS.get(notice["kind"],"Review an overdue share" if notice["kind"]=="COLLECTION" and share_id else "Review share update" if share_id else "Review expense update")
            notice.update(share_id=share_id,action=action,label=label,href=address(gid,active,notice["expense_id"],share_id,c["target_proposal"],action))
        elif notice["group_id"]:
            notice.update(label="Review household membership",href=f"/groups/{notice['group_id']}?view=people" if active else f"/history?history_group={notice['group_id']}")
