ALTER TABLE disputes
    DROP CONSTRAINT disputes_share_id_key,
    ADD COLUMN previous_dispute_id bigint,
    ADD CONSTRAINT dispute_share_identity UNIQUE (id, share_id),
    ADD CONSTRAINT previous_dispute_same_share FOREIGN KEY (previous_dispute_id, share_id)
        REFERENCES disputes (id, share_id);
CREATE INDEX disputes_share_history_idx ON disputes (share_id, id);

CREATE TABLE dispute_lifecycle_events (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    dispute_id bigint NOT NULL UNIQUE REFERENCES disputes,
    actor_id bigint NOT NULL REFERENCES members,
    kind text NOT NULL CHECK (kind IN ('RESOLVED', 'WITHDRAWN')),
    outcome jsonb NOT NULL CHECK (jsonb_typeof(outcome) = 'object'),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TRIGGER immutable_dispute_lifecycle_events
BEFORE UPDATE OR DELETE OR TRUNCATE ON dispute_lifecycle_events
FOR EACH STATEMENT EXECUTE FUNCTION protect_financial_history();

-- This is a constraint index, not historical truth. Closing state comes from
-- the immutable lifecycle event. Only the history triggers maintain this index.
CREATE TABLE open_disputes (
    share_id bigint PRIMARY KEY,
    dispute_id bigint NOT NULL UNIQUE,
    FOREIGN KEY (dispute_id, share_id) REFERENCES disputes (id, share_id)
);
INSERT INTO open_disputes (share_id, dispute_id) SELECT share_id, id FROM disputes;

CREATE FUNCTION maintain_open_disputes() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_TABLE_NAME = 'disputes' THEN
        INSERT INTO open_disputes (share_id, dispute_id) VALUES (NEW.share_id, NEW.id);
    ELSE
        DELETE FROM open_disputes WHERE dispute_id = NEW.dispute_id;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Dispute is not Open' USING ERRCODE = '23514';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER index_open_dispute AFTER INSERT ON disputes
FOR EACH ROW EXECUTE FUNCTION maintain_open_disputes();
CREATE TRIGGER index_closed_dispute AFTER INSERT ON dispute_lifecycle_events
FOR EACH ROW EXECUTE FUNCTION maintain_open_disputes();

CREATE FUNCTION protect_open_disputes_index() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF pg_trigger_depth() < 2 THEN
        RAISE EXCEPTION 'Open dispute index is maintained by history events' USING ERRCODE = '55000';
    END IF;
    RETURN NULL;
END;
$$;
CREATE TRIGGER protected_open_disputes_index
BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON open_disputes
FOR EACH STATEMENT EXECUTE FUNCTION protect_open_disputes_index();
