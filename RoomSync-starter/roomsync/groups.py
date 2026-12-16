from fastapi import HTTPException
from . import coordination


def list_groups(cur, actor_id):
    cur.execute("""
        SELECT g.id, g.name, g.creator_id, m.status,
               (SELECT max(x.id) FROM membership_events x WHERE x.group_id=g.id
                AND x.member_id=m.member_id AND x.kind='INVITED') AS invitation_id
        FROM groups g JOIN group_memberships m ON m.group_id = g.id
        WHERE m.member_id = %s ORDER BY g.id
    """, (actor_id,))
    return cur.fetchall()


def create_group(cur, actor_id, name):
    cur.execute("INSERT INTO groups (name, creator_id) VALUES (%s, %s) RETURNING id", (name, actor_id))
    group_id = cur.fetchone()["id"]
    cur.execute("""
        INSERT INTO group_memberships (group_id, member_id, status) VALUES (%s, %s, 'active')
    """, (group_id, actor_id))
    membership_event(cur, group_id, actor_id, actor_id, "CREATED")
    return {"id": group_id}


def require_group(cur, group_id, actor_id):
    cur.execute("""
        SELECT g.id, g.name, g.creator_id
        FROM groups g JOIN group_memberships m ON m.group_id = g.id
        WHERE g.id = %s AND m.member_id = %s AND m.status = 'active'
    """, (group_id, actor_id))
    group = cur.fetchone()
    if group is None:
        raise HTTPException(404, "Group not found.")
    return group


def group_detail(cur, group_id, actor_id):
    group = require_group(cur, group_id, actor_id)
    cur.execute("SELECT status FROM group_memberships WHERE group_id=%s AND member_id=%s", (group_id, group["creator_id"]))
    creator = cur.fetchone()
    group["creator_active"] = creator is not None and creator["status"] == "active"
    group["can_invite"] = group["creator_id"] == actor_id or not group["creator_active"]
    cur.execute("""
        SELECT u.id, u.display_name
        FROM group_memberships m JOIN members u ON u.id = m.member_id
        WHERE m.group_id = %s AND m.status = 'active' ORDER BY u.id
    """, (group_id,))
    return {**group, "members": cur.fetchall()}


def invite(cur, group_id, actor_id, username):
    coordination.lock_group(cur, group_id)
    group = require_group(cur, group_id, actor_id)
    cur.execute("SELECT id FROM members WHERE username = %s AND demo_member", (username,))
    member = cur.fetchone()
    if member is None:
        raise HTTPException(404, "Account not found.")
    if group["creator_id"] != actor_id:
        cur.execute("SELECT status FROM group_memberships WHERE group_id=%s AND member_id=%s", (group_id, group["creator_id"]))
        creator = cur.fetchone()
        if member["id"] != group["creator_id"] or creator is None or creator["status"] not in ("left", "invited"):
            raise HTTPException(403, "Only the active creator invites members; active members may re-invite the departed creator.")
    cur.execute("""
        INSERT INTO group_memberships (group_id, member_id, status) VALUES (%s, %s, 'invited')
        ON CONFLICT (group_id, member_id) DO UPDATE SET status='invited'
        WHERE group_memberships.status='left' RETURNING member_id
    """, (group_id, member["id"]))
    if cur.fetchone():
        membership_event(cur, group_id, member["id"], actor_id, "INVITED")


def join(cur, group_id, actor_id, invitation_id=None):
    coordination.lock_group(cur, group_id)
    cur.execute("SELECT status FROM group_memberships WHERE group_id=%s AND member_id=%s",(group_id,actor_id))
    membership=cur.fetchone()
    if membership is None or membership["status"] == "left":
        raise HTTPException(404,"Invitation not found.")
    if membership["status"] == "active":
        return
    cur.execute("""SELECT max(id) FILTER (WHERE kind='INVITED') AS invitation_id,
                   COALESCE(bool_or(kind='EXITED'),false) AS departed
                   FROM membership_events WHERE group_id=%s AND member_id=%s""",(group_id,actor_id))
    current=cur.fetchone()
    if (current["departed"] and invitation_id is None) or (invitation_id is not None and invitation_id != current["invitation_id"]):
        raise HTTPException(409,"This invitation changed. Refresh and accept the current invitation.")
    cur.execute("""
        UPDATE group_memberships SET status = 'active'
        WHERE group_id = %s AND member_id = %s AND status='invited' RETURNING member_id
    """, (group_id, actor_id))
    if cur.fetchone() is None:
        raise HTTPException(409,"This invitation changed. Refresh and accept the current invitation.")
    membership_event(cur, group_id, actor_id, actor_id, "JOINED")


def membership_event(cur, group_id, member_id, actor_id, kind):
    cur.execute("INSERT INTO membership_events (group_id,member_id,actor_id,kind) VALUES (%s,%s,%s,%s)",
                (group_id, member_id, actor_id, kind))


def authorize_exit(cur, group_id, actor_id):
    cur.execute("SELECT 1 FROM group_memberships WHERE group_id=%s AND member_id=%s AND status IN ('active','left')", (group_id, actor_id))
    if cur.fetchone() is None:
        raise HTTPException(404, "Group membership not found.")


def exit_group(cur, group_id, actor_id):
    coordination.lock_group(cur, group_id)
    group = require_group(cur, group_id, actor_id)
    from .proposals import cancel_for_exit
    cancel_for_exit(cur, group_id, actor_id)
    cur.execute("UPDATE group_memberships SET status='left' WHERE group_id=%s AND member_id=%s", (group_id, actor_id))
    membership_event(cur, group_id, actor_id, actor_id, "EXITED")
    cur.execute("SELECT display_name FROM members WHERE id=%s", (actor_id,))
    name = cur.fetchone()["display_name"]
    cur.execute("""INSERT INTO notifications (member_id,kind,group_id,body)
                   SELECT member_id,'MEMBER_EXITED',%s,%s FROM group_memberships
                   WHERE group_id=%s AND status='active'""", (group_id, f"{name} left {group['name']}. Existing obligations are unchanged.", group_id))
    return {"id": group_id, "status": "left"}
