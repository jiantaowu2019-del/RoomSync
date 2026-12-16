CREATE TABLE proposals (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    dispute_id bigint NOT NULL REFERENCES disputes,
    expense_id bigint NOT NULL REFERENCES expenses,
    recipient_id bigint NOT NULL REFERENCES members,
    author_id bigint NOT NULL REFERENCES members,
    reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 1 AND 500),
    required_yes_votes integer NOT NULL CHECK (required_yes_votes > 0),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (id, expense_id)
);
CREATE TABLE proposal_terms (
    proposal_id bigint NOT NULL,
    expense_id bigint NOT NULL,
    share_id bigint NOT NULL,
    delta_minor bigint NOT NULL CHECK (delta_minor <> 0 AND abs(delta_minor) <= 9007199254740991),
    balance_at_publication_minor bigint NOT NULL CHECK (balance_at_publication_minor >= 0),
    PRIMARY KEY (proposal_id, share_id),
    FOREIGN KEY (proposal_id, expense_id) REFERENCES proposals (id, expense_id),
    FOREIGN KEY (share_id, expense_id) REFERENCES payable_shares (id, expense_id)
);
CREATE TABLE proposal_electorate (
    proposal_id bigint NOT NULL REFERENCES proposals,
    member_id bigint NOT NULL REFERENCES members,
    PRIMARY KEY (proposal_id, member_id)
);
CREATE TABLE proposal_votes (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    proposal_id bigint NOT NULL,
    voter_id bigint NOT NULL,
    choice text NOT NULL CHECK (choice IN ('YES', 'NO', 'ABSTAIN')),
    FOREIGN KEY (proposal_id, voter_id) REFERENCES proposal_electorate (proposal_id, member_id),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX proposal_votes_latest_idx ON proposal_votes (proposal_id, voter_id, id DESC);
CREATE TABLE proposal_consents (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    proposal_id bigint NOT NULL REFERENCES proposals,
    member_id bigint NOT NULL REFERENCES members,
    accepted boolean NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE proposal_acceptances (
    proposal_id bigint PRIMARY KEY REFERENCES proposals,
    actor_id bigint NOT NULL REFERENCES members,
    accepted boolean NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE proposal_events (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    proposal_id bigint NOT NULL REFERENCES proposals,
    actor_id bigint NOT NULL REFERENCES members,
    kind text NOT NULL CHECK (kind IN ('VOTE_APPROVED','VOTE_REJECTED','WITHDRAWN','CANCELLED','SUPERSEDED','CONSENT_REFUSED','EXECUTED')),
    details jsonb NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE UNIQUE INDEX proposal_one_vote_result ON proposal_events (proposal_id)
    WHERE kind IN ('VOTE_APPROVED','VOTE_REJECTED');
CREATE UNIQUE INDEX proposal_one_terminal_event ON proposal_events (proposal_id)
    WHERE kind NOT IN ('VOTE_APPROVED');
CREATE TABLE active_proposals (
    dispute_id bigint PRIMARY KEY REFERENCES disputes,
    proposal_id bigint NOT NULL UNIQUE REFERENCES proposals
);
CREATE FUNCTION index_proposal_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_TABLE_NAME = 'proposals' THEN
        INSERT INTO active_proposals VALUES (NEW.dispute_id, NEW.id);
    ELSIF NEW.kind <> 'VOTE_APPROVED' THEN
        DELETE FROM active_proposals WHERE proposal_id = NEW.proposal_id;
        IF NOT FOUND THEN RAISE EXCEPTION 'Proposal is not active' USING ERRCODE = '23514'; END IF;
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER index_new_proposal AFTER INSERT ON proposals FOR EACH ROW EXECUTE FUNCTION index_proposal_history();
CREATE TRIGGER index_proposal_event AFTER INSERT ON proposal_events FOR EACH ROW EXECUTE FUNCTION index_proposal_history();
CREATE TRIGGER protected_active_proposals BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON active_proposals
FOR EACH STATEMENT EXECUTE FUNCTION protect_open_disputes_index();
DO $$ DECLARE item text; BEGIN
    FOREACH item IN ARRAY ARRAY['proposals','proposal_terms','proposal_electorate','proposal_votes','proposal_consents','proposal_acceptances','proposal_events'] LOOP
        EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE OR TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION protect_financial_history()', 'immutable_' || item, item);
    END LOOP;
END $$;

ALTER TABLE financial_adjustments DROP CONSTRAINT financial_adjustments_kind_check,
    ADD CONSTRAINT financial_adjustments_kind_check CHECK (kind IN ('WAIVER','REDISTRIBUTION')),
    ADD COLUMN proposal_id bigint UNIQUE REFERENCES proposals,
    ADD CONSTRAINT adjustment_proposal_expense FOREIGN KEY (proposal_id,expense_id) REFERENCES proposals (id,expense_id),
    ADD CONSTRAINT adjustment_proposal_kind CHECK ((kind = 'REDISTRIBUTION') = (proposal_id IS NOT NULL));
ALTER TABLE share_adjustments DROP CONSTRAINT share_adjustments_delta_minor_check,
    ADD CONSTRAINT share_adjustments_delta_minor_check CHECK (delta_minor <> 0 AND abs(delta_minor) <= 9007199254740991);
CREATE FUNCTION check_adjustment_history() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE item financial_adjustments; line_count integer; total numeric; recipients integer;
BEGIN
    IF TG_TABLE_NAME = 'financial_adjustments' THEN
        SELECT * INTO item FROM financial_adjustments WHERE id = NEW.id;
    ELSE
        SELECT * INTO item FROM financial_adjustments WHERE id = NEW.adjustment_id;
    END IF;
    SELECT count(*), sum(l.delta_minor), count(DISTINCT s.recipient_id)
      INTO line_count, total, recipients FROM share_adjustments l JOIN payable_shares s ON s.id = l.share_id WHERE l.adjustment_id = item.id;
    IF item.kind = 'WAIVER' AND (line_count <> 1 OR total >= 0) THEN
        RAISE EXCEPTION 'Waiver requires one negative line' USING ERRCODE = '23514';
    ELSIF item.kind = 'REDISTRIBUTION' AND (line_count < 2 OR total <> 0 OR recipients <> 1) THEN
        RAISE EXCEPTION 'Redistribution must balance within one recipient' USING ERRCODE = '23514';
    END IF;
    IF item.kind = 'REDISTRIBUTION' AND (
        EXISTS (SELECT 1 FROM share_adjustments l LEFT JOIN proposal_terms t
                ON t.proposal_id=item.proposal_id AND t.share_id=l.share_id
                WHERE l.adjustment_id=item.id AND (t.share_id IS NULL OR t.delta_minor<>l.delta_minor))
        OR EXISTS (SELECT 1 FROM proposal_terms t LEFT JOIN share_adjustments l
                   ON l.adjustment_id=item.id AND l.share_id=t.share_id
                   WHERE t.proposal_id=item.proposal_id AND l.share_id IS NULL)
        OR EXISTS (SELECT 1 FROM share_adjustments l JOIN payable_shares s ON s.id=l.share_id
                   JOIN proposals p ON p.id=item.proposal_id WHERE l.adjustment_id=item.id AND s.recipient_id<>p.recipient_id)
    ) THEN
        RAISE EXCEPTION 'Execution must preserve exact immutable proposal terms' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
END;
$$;
CREATE CONSTRAINT TRIGGER checked_adjustment AFTER INSERT ON financial_adjustments
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_adjustment_history();
CREATE CONSTRAINT TRIGGER checked_adjustment_line AFTER INSERT ON share_adjustments
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_adjustment_history();

CREATE OR REPLACE VIEW share_balances AS
SELECT s.id, s.expense_id, s.debtor_id, s.recipient_id, s.amount_minor,
       s.amount_minor - COALESCE(p.confirmed_minor,0) - COALESCE(a.waived_minor,0) + COALESCE(a.redistributed_minor,0) AS outstanding_minor,
       COALESCE(p.payment_pending,false) AS payment_pending,
       COALESCE(p.confirmed_minor,0) AS confirmed_minor,
       COALESCE(a.waived_minor,0) AS waived_minor,
       COALESCE(a.redistributed_minor,0) AS redistributed_minor
FROM payable_shares s
LEFT JOIN (
    SELECT p.share_id, COALESCE(sum(d.amount_minor) FILTER (WHERE d.kind='CONFIRMED'),0)::bigint AS confirmed_minor,
           COALESCE(bool_or(d.payment_id IS NULL),false) AS payment_pending
    FROM payments p LEFT JOIN payment_decisions d ON d.payment_id=p.id GROUP BY p.share_id
) p ON p.share_id=s.id
LEFT JOIN (
    SELECT l.share_id, COALESCE(-sum(l.delta_minor) FILTER (WHERE a.kind='WAIVER'),0)::bigint AS waived_minor,
           COALESCE(sum(l.delta_minor) FILTER (WHERE a.kind='REDISTRIBUTION'),0)::bigint AS redistributed_minor
    FROM share_adjustments l JOIN financial_adjustments a ON a.id=l.adjustment_id GROUP BY l.share_id
) a ON a.share_id=s.id;
