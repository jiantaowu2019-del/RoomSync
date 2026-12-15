CREATE TABLE financial_adjustments (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    expense_id bigint NOT NULL REFERENCES expenses,
    kind text NOT NULL CHECK (kind = 'WAIVER'),
    authorized_by bigint NOT NULL REFERENCES members,
    reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 1 AND 500),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (id, expense_id)
);

ALTER TABLE payable_shares ADD CONSTRAINT share_expense_identity UNIQUE (id, expense_id);

CREATE TABLE share_adjustments (
    adjustment_id bigint NOT NULL,
    share_id bigint NOT NULL,
    expense_id bigint NOT NULL,
    delta_minor bigint NOT NULL CHECK (delta_minor < 0 AND delta_minor >= -9007199254740991),
    PRIMARY KEY (adjustment_id, share_id),
    FOREIGN KEY (adjustment_id, expense_id) REFERENCES financial_adjustments (id, expense_id),
    FOREIGN KEY (share_id, expense_id) REFERENCES payable_shares (id, expense_id)
);
CREATE INDEX share_adjustments_share_idx ON share_adjustments (share_id, adjustment_id);

CREATE TRIGGER immutable_financial_adjustments BEFORE UPDATE OR DELETE OR TRUNCATE ON financial_adjustments
FOR EACH STATEMENT EXECUTE FUNCTION protect_financial_history();
CREATE TRIGGER immutable_share_adjustments BEFORE UPDATE OR DELETE OR TRUNCATE ON share_adjustments
FOR EACH STATEMENT EXECUTE FUNCTION protect_financial_history();

-- Aggregate each independent history before joining: receipts must never multiply.
-- Keep the original view columns/order and append the two explicit financial totals.
CREATE OR REPLACE VIEW share_balances AS
SELECT s.id, s.expense_id, s.debtor_id, s.recipient_id, s.amount_minor,
       s.amount_minor - COALESCE(p.confirmed_minor, 0) - COALESCE(a.waived_minor, 0)
           AS outstanding_minor,
       COALESCE(p.payment_pending, false) AS payment_pending,
       COALESCE(p.confirmed_minor, 0) AS confirmed_minor,
       COALESCE(a.waived_minor, 0) AS waived_minor
FROM payable_shares s
LEFT JOIN (
    SELECT p.share_id,
           COALESCE(sum(d.amount_minor) FILTER (WHERE d.kind = 'CONFIRMED'), 0)::bigint AS confirmed_minor,
           COALESCE(bool_or(d.payment_id IS NULL), false) AS payment_pending
    FROM payments p LEFT JOIN payment_decisions d ON d.payment_id = p.id
    GROUP BY p.share_id
) p ON p.share_id = s.id
LEFT JOIN (
    SELECT share_id, (-sum(delta_minor))::bigint AS waived_minor
    FROM share_adjustments GROUP BY share_id
) a ON a.share_id = s.id;
