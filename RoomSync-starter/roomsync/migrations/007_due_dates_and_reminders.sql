CREATE TABLE extension_requests (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    share_id bigint NOT NULL REFERENCES payable_shares,
    actor_id bigint NOT NULL REFERENCES members,
    proposed_due_at timestamptz NOT NULL,
    reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 1 AND 500),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE extension_decisions (
    request_id bigint PRIMARY KEY REFERENCES extension_requests,
    actor_id bigint NOT NULL REFERENCES members,
    accepted boolean NOT NULL,
    reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 1 AND 500),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE pending_extensions (
    share_id bigint PRIMARY KEY REFERENCES payable_shares,
    request_id bigint NOT NULL UNIQUE REFERENCES extension_requests
);
CREATE FUNCTION index_extension_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_TABLE_NAME = 'extension_requests' THEN
        INSERT INTO pending_extensions VALUES (NEW.share_id,NEW.id);
    ELSE
        DELETE FROM pending_extensions WHERE request_id=NEW.request_id;
        IF NOT FOUND THEN RAISE EXCEPTION 'Extension is not pending' USING ERRCODE='23514'; END IF;
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER index_new_extension AFTER INSERT ON extension_requests FOR EACH ROW EXECUTE FUNCTION index_extension_history();
CREATE TRIGGER index_extension_decision AFTER INSERT ON extension_decisions FOR EACH ROW EXECUTE FUNCTION index_extension_history();
CREATE TRIGGER protected_pending_extensions BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON pending_extensions
FOR EACH STATEMENT EXECUTE FUNCTION protect_open_disputes_index();
CREATE TABLE share_due_events (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    share_id bigint NOT NULL REFERENCES payable_shares,
    actor_id bigint NOT NULL REFERENCES members,
    due_at timestamptz NOT NULL,
    reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 1 AND 500),
    extension_id bigint UNIQUE REFERENCES extension_requests,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE VIEW share_schedules AS
SELECT s.id, COALESCE(d.due_at,e.created_at+interval '7 days') AS due_at
FROM payable_shares s JOIN expenses e ON e.id=s.expense_id
LEFT JOIN LATERAL (SELECT due_at FROM share_due_events WHERE share_id=s.id ORDER BY id DESC LIMIT 1) d ON true;
CREATE TABLE reminder_preferences (
    member_id bigint PRIMARY KEY REFERENCES members,
    collection_enabled boolean NOT NULL DEFAULT true
);
CREATE TABLE reminder_jobs (
    job_key text PRIMARY KEY,
    member_id bigint NOT NULL REFERENCES members,
    kind text NOT NULL CHECK (kind IN ('COLLECTION','VOTE','CONSENT','ACCEPTANCE')),
    share_id bigint REFERENCES payable_shares,
    proposal_id bigint REFERENCES proposals,
    next_run_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    active boolean NOT NULL DEFAULT true,
    CHECK ((kind='COLLECTION' AND share_id IS NOT NULL AND proposal_id IS NULL)
        OR (kind<>'COLLECTION' AND proposal_id IS NOT NULL AND share_id IS NULL))
);
CREATE INDEX reminder_jobs_due_idx ON reminder_jobs (next_run_at) WHERE active;
CREATE TABLE notifications (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    member_id bigint NOT NULL REFERENCES members,
    job_key text REFERENCES reminder_jobs,
    scheduled_for timestamptz,
    kind text NOT NULL,
    expense_id bigint REFERENCES expenses,
    group_id bigint REFERENCES groups,
    proposal_id bigint REFERENCES proposals,
    body text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (job_key,scheduled_for)
);
CREATE TABLE notification_reads (
    notification_id bigint NOT NULL REFERENCES notifications,
    member_id bigint NOT NULL REFERENCES members,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (notification_id,member_id)
);
DO $$ DECLARE item text; BEGIN
    FOREACH item IN ARRAY ARRAY['extension_requests','extension_decisions','share_due_events','notifications','notification_reads'] LOOP
        EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE OR TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION protect_financial_history()', 'immutable_' || item,item);
    END LOOP;
END $$;
