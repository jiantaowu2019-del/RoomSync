ALTER TABLE group_memberships DROP CONSTRAINT group_memberships_status_check,
    ADD CONSTRAINT group_memberships_status_check CHECK (status IN ('invited','active','left'));
CREATE TABLE membership_events (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    group_id bigint NOT NULL REFERENCES groups,
    member_id bigint NOT NULL REFERENCES members,
    actor_id bigint NOT NULL REFERENCES members,
    kind text NOT NULL CHECK (kind IN ('CREATED','INVITED','JOINED','EXITED')),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX membership_events_history_idx ON membership_events (group_id,member_id,id);
CREATE TRIGGER immutable_membership_events BEFORE UPDATE OR DELETE OR TRUNCATE ON membership_events
FOR EACH STATEMENT EXECUTE FUNCTION protect_financial_history();
CREATE OR REPLACE VIEW expense_viewers AS
SELECT e.id AS expense_id,m.member_id
FROM expenses e JOIN group_memberships m ON m.group_id=e.group_id
WHERE m.status='active'
UNION
SELECT e.id,a.member_id
FROM expenses e JOIN expense_allocations a ON a.expense_id=e.id
WHERE e.group_id IS NULL OR EXISTS (
    SELECT 1 FROM membership_events x WHERE x.group_id=e.group_id AND x.member_id=a.member_id
    AND x.kind='EXITED' AND e.created_at<=x.created_at
);
