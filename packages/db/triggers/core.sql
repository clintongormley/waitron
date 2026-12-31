CREATE TRIGGER collection_schedule_cancelled_update
BEFORE UPDATE ON collection_schedule
WHEN (old.cancelled_at IS NOT NULL AND
      (old.cancelled_at IS NOT new.cancelled_at OR old.order_id IS NOT new.order_id))
  OR (new.cancelled_at IS NOT NULL AND old.released_at IS NOT new.released_at)
BEGIN
  SELECT raise(abort, 'collection cancellation time cannot change');
END;
--> statement-breakpoint
CREATE TRIGGER collection_schedule_cancelled_delete
BEFORE DELETE ON collection_schedule
WHEN old.cancelled_at IS NOT NULL
BEGIN
  SELECT raise(abort, 'collection cancellation time cannot change');
END;
--> statement-breakpoint
-- A seating can commit after a scan even when its timestamp is earlier.
CREATE TRIGGER party_tables_join_number
AFTER INSERT ON party_tables
BEGIN
  UPDATE dining_tables SET join_count = join_count + 1 WHERE id = new.table_id;
  UPDATE party_tables SET join_number = (SELECT join_count FROM dining_tables WHERE id = new.table_id)
    WHERE id = new.id;
END;
--> statement-breakpoint
CREATE TRIGGER invoice_deliveries_customer_insert
BEFORE INSERT ON invoice_deliveries
WHEN new.medium = 'email' AND new.person_id IS NULL
BEGIN
  SELECT raise(abort, 'CHECK constraint failed: invoice_deliveries_person_ck')
  WHERE NOT EXISTS (
    SELECT 1 FROM sales s LEFT JOIN sale_settlements st ON st.sale_id = s.id
    WHERE s.id = new.sale_id AND s.corrects_sale_id IS NULL
      AND ((s.source = 'customer' AND s.operator_id IS NULL AND st.sale_id IS NOT NULL)
        OR (s.source = 'business_day_close' AND s.counterparty_tax_id IS NULL))
      AND ((s.source = 'customer' AND EXISTS (
        SELECT 1 FROM tenders t JOIN bill_payments b ON b.id = t.bill_payment_id
        WHERE t.sale_id = s.id AND b.source = 'customer' AND b.receipt_email = new.recipient
          AND ((b.phone_id IS NOT NULL AND b.id = new.request_key AND
            (b.remaining_after = 0 OR EXISTS (
              SELECT 1 FROM bill_advances a
              WHERE a.bill_payment_id = b.id AND a.advance_sale_id = s.id)))
            OR (b.phone_id IS NULL AND NOT EXISTS (
              SELECT 1 FROM tenders other JOIN bill_payments p ON p.id = other.bill_payment_id
              WHERE other.sale_id = s.id AND p.source IS NOT 'customer')))))
      OR (new.request_key, new.recipient) = (
        SELECT b.id, d.recipient FROM sale_lines l
        JOIN bill_advances a ON a.advance_sale_id = l.deducts_sale_id
        JOIN bill_payments b ON b.id = a.bill_payment_id
        LEFT JOIN invoice_deliveries d ON d.sale_id = a.advance_sale_id
          AND d.request_key = b.id AND d.generation = 1 AND d.person_id IS NULL
        WHERE l.sale_id = s.id AND b.source = 'customer'
          AND b.phone_id IS NOT NULL AND b.state = 'received'
        ORDER BY b.received_at DESC, b.rowid DESC LIMIT 1))
      AND NOT EXISTS (
        SELECT 1 FROM tenders t LEFT JOIN bill_payments b ON b.id = t.bill_payment_id
        WHERE t.sale_id = s.id AND b.state IS NOT 'received')
    UNION ALL
    SELECT 1 FROM sales s JOIN invoice_deliveries d ON d.sale_id = s.corrects_sale_id
    WHERE s.id = new.sale_id AND s.source = 'customer' AND s.operator_id IS NULL
      AND d.medium = 'email' AND d.designation = 'original' AND d.recipient = new.recipient
  ) AND new.generation = 1;
  -- The payment address is cleared once the original is queued.
  SELECT raise(abort, 'CHECK constraint failed: invoice_deliveries_person_ck')
  WHERE new.generation > 1 AND NOT EXISTS (
    SELECT 1 FROM invoice_deliveries d WHERE d.sale_id = new.sale_id
      AND d.generation = new.generation - 1 AND d.medium = 'email'
      AND d.person_id IS NULL AND d.status = 'failed' AND d.recipient = new.recipient
  );
END;
--> statement-breakpoint
CREATE TRIGGER invoice_deliveries_customer_update
BEFORE UPDATE ON invoice_deliveries
WHEN ((new.medium = 'email' AND new.person_id IS NULL)
    OR (old.medium = 'email' AND old.person_id IS NULL))
  AND (old.medium IS NOT new.medium OR old.person_id IS NOT new.person_id
    OR old.sale_id IS NOT new.sale_id OR old.recipient IS NOT new.recipient
    OR old.generation IS NOT new.generation OR old.request_key IS NOT new.request_key
    OR (old.status <> 'queued' AND new.status IN ('queued', 'sending') AND old.status <> new.status)
    OR (old.status = 'sent' AND new.status <> 'sent'))
BEGIN
  SELECT raise(abort, 'CHECK constraint failed: invoice_deliveries_person_ck');
END;
--> statement-breakpoint
CREATE TRIGGER activity_log_refuse_update
BEFORE UPDATE ON activity_log
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'activity_log entries cannot be updated');
END;
--> statement-breakpoint
CREATE TRIGGER tenders_reject_post_settlement
BEFORE INSERT ON tenders
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'tender rejected: the sale is already settled')
  WHERE exists (SELECT 1 FROM sale_settlements WHERE sale_id = new.sale_id);
END;
--> statement-breakpoint
CREATE TRIGGER products_variant_one_level_insert
BEFORE INSERT ON products
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'a variant''s parent must be a product with no parent, and a variant cannot have variants of its own')
  WHERE new.parent_id IS NOT NULL
    AND (new.parent_id = new.id
      OR (SELECT parent_id FROM products WHERE id = new.parent_id) IS NOT NULL
      OR exists (SELECT 1 FROM products WHERE parent_id = new.id));
  SELECT raise(abort, 'a variant''s parent is fixed when it is created')
  WHERE exists (SELECT 1 FROM products WHERE id = new.id AND parent_id IS NOT new.parent_id);
END;
--> statement-breakpoint
CREATE TRIGGER products_variant_parent_fixed_update
BEFORE UPDATE OF parent_id ON products
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'a variant''s parent is fixed when it is created')
  WHERE new.parent_id IS NOT old.parent_id;
END;
--> statement-breakpoint
CREATE TRIGGER products_id_fixed_update
BEFORE UPDATE OF id ON products
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'a product''s id never changes')
  WHERE new.id IS NOT old.id;
END;
--> statement-breakpoint
CREATE TRIGGER bill_payments_guard_update
BEFORE UPDATE ON bill_payments
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'bill payment cannot make that change')
  WHERE NOT (
    new.id IS old.id
    AND (new.working_order_id IS old.working_order_id
      -- Reopen bill carries a received payment to the bill reopened from its abandoned one.
      OR (old.state = 'received' AND new.state = 'received'
        AND (SELECT status FROM working_orders WHERE id = old.working_order_id) = 'abandoned'
        AND exists (SELECT 1 FROM working_orders
          WHERE id = new.working_order_id AND status = 'open'
            AND reopened_from = old.working_order_id)
        -- The one tender allowed is the advance's own: no trigger stops a bill_advances row
        -- naming a bill's own receipt, so the sale must be on no bill.
        AND NOT exists (SELECT 1 FROM tenders
          WHERE tenders.bill_payment_id = old.id
            AND NOT exists (SELECT 1 FROM bill_advances
              INNER JOIN sales ON sales.id = bill_advances.advance_sale_id
              WHERE bill_advances.bill_payment_id = old.id
                AND bill_advances.advance_sale_id = tenders.sale_id
                AND sales.working_order_id IS NULL))
        AND NOT exists (SELECT 1 FROM refunds
          WHERE bill_payment_id = old.id AND state = 'pending')))
    AND new.submission_id IS old.submission_id
    AND new.fingerprint IS old.fingerprint
    AND new.phone_id IS old.phone_id
    AND new.kind IS old.kind
    AND new.share_of IS old.share_of
    AND new.method IS old.method
    AND ((new.applied IS old.applied AND new.tip IS old.tip AND new.held IS old.held)
      OR (old.state = 'pending' AND new.state = 'received' AND old.method = 'card' AND new.held IS old.held)
      OR (old.state = 'received' AND new.state = 'received'
        AND new.applied = old.applied AND new.held < old.held
        AND new.tip + new.held = old.tip + old.held
        AND ((SELECT status FROM working_orders WHERE id = old.working_order_id) = 'settled'
          OR exists (SELECT 1 FROM bill_reopenings
            WHERE working_order_id = old.working_order_id AND closed_at IS NULL))
        AND new.applied + new.held >=
          (SELECT coalesce(sum(applied_amount), 0) FROM refunds
            WHERE bill_payment_id = old.id AND state IN ('pending', 'completed'))
          + (SELECT coalesce(sum(amount - tip_amount), 0) FROM tenders
            WHERE bill_payment_id = old.id))
      OR (old.state = 'received' AND new.state = 'received'
        AND new.applied + new.tip + new.held = old.applied + old.tip + old.held
        AND ((new.tip > old.tip AND new.held = old.held)
          OR (new.held > old.held AND (new.tip = old.tip
            -- A cancelled bill's tip goes back to the guest with the rest of its money.
            OR (new.tip < old.tip AND new.applied = old.applied
              AND exists (SELECT 1 FROM order_amendments
                WHERE working_order_id = old.working_order_id AND kind = 'order_cancelled')
              AND new.tip >= (SELECT coalesce(sum(tip_amount - kept_tip_amount), 0) FROM refunds
                  WHERE state IN ('pending', 'completed')
                    AND (bill_payment_id = old.id OR tender_id IN
                      (SELECT id FROM tenders WHERE bill_payment_id = old.id)))
                + (SELECT coalesce(sum(amount), 0) FROM bill_kept_tips
                  WHERE bill_payment_id = old.id)))))
        AND new.applied + CASE WHEN new.held = old.held THEN new.held ELSE 0 END >= (SELECT coalesce(sum(applied_amount), 0) FROM refunds
          WHERE state IN ('pending', 'completed')
            AND (bill_payment_id = old.id OR tender_id IN
              (SELECT id FROM tenders WHERE bill_payment_id = old.id)))
        AND (exists (SELECT 1 FROM bill_kept_tips k
            -- An advance's money becomes a tip only beside the correction that takes it off its receipt.
            JOIN invoice_corrections c ON c.id = k.invoice_correction_id AND c.state = 'open'
            JOIN bill_advances a ON a.advance_sale_id = c.original_sale_id
              AND a.bill_payment_id = k.bill_payment_id
            WHERE k.bill_payment_id = old.id AND k.amount = new.tip - old.tip
              -- Each kept tip moves its money once.
              AND new.tip = (SELECT coalesce(sum(tip_amount), 0) FROM tenders WHERE sale_id = a.advance_sale_id)
                + (SELECT sum(amount) FROM bill_kept_tips WHERE bill_payment_id = old.id))
          OR (NOT exists (SELECT 1 FROM tenders JOIN sales ON sales.id = tenders.sale_id
          WHERE tenders.bill_payment_id = old.id AND sales.working_order_id IS NOT old.working_order_id)
        AND exists (SELECT 1 FROM working_orders WHERE id = old.working_order_id
          AND (status IN ('open', 'placed')
            OR (status = 'settled' AND new.tip > old.tip AND old.method IN ('cash', 'card')
              AND exists (SELECT 1 FROM bill_reopenings
                WHERE working_order_id = old.working_order_id AND closed_at IS NOT NULL))))))))
    AND (new.remaining_after IS old.remaining_after
      OR (old.state = 'pending' AND new.state = 'received' AND old.method = 'card'))
    AND (new.received_after_row IS old.received_after_row
      OR (old.state = 'pending' AND new.state = 'received'))
    AND new.tendered IS old.tendered
    AND new.requested_by IS old.requested_by
    AND new.waiter_float_id IS old.waiter_float_id
    AND new.source IS old.source
    AND new.device_id IS old.device_id
    AND new.created_at IS old.created_at
    AND (new.receipt_email IS old.receipt_email
      OR (new.receipt_email IS NULL AND new.state IN ('received', 'failed')))
    AND new.own_receipt IS old.own_receipt
    AND new.recipient_tax_id IS old.recipient_tax_id
    AND new.recipient_legal_name IS old.recipient_legal_name
    AND new.recipient_address IS old.recipient_address
    AND new.recipient_country_code IS old.recipient_country_code
    AND new.recipient_identifier_type IS old.recipient_identifier_type
    AND new.recipient_identifier_country_code IS old.recipient_identifier_country_code
    AND new.invoice_delivery IS old.invoice_delivery
    AND new.invoice_type IS old.invoice_type
    AND (
      (new.state IS old.state
        AND new.received_at IS old.received_at
        AND new.failed_at IS old.failed_at
        AND new.attested_by IS old.attested_by
        AND new.attestation_note IS old.attestation_note)
      OR (old.state = 'pending' AND new.state IN ('received', 'failed'))
      OR (old.state = 'received' AND new.state = 'declined'
        AND new.received_at IS old.received_at
        AND new.attested_by IS old.attested_by
        AND new.attestation_note IS old.attestation_note
        AND NOT exists (SELECT 1 FROM tenders WHERE bill_payment_id = old.id))
    )
  );
END;
--> statement-breakpoint
CREATE TRIGGER bill_payments_invoice_choice_insert
BEFORE INSERT ON bill_payments
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'a payer''s invoice customer is incomplete')
  WHERE NOT (
    (new.recipient_tax_id IS NULL AND new.recipient_legal_name IS NULL
      AND new.recipient_address IS NULL AND new.recipient_country_code IS NULL
      AND new.recipient_identifier_type IS NULL AND new.recipient_identifier_country_code IS NULL)
    OR (new.recipient_tax_id IS NOT NULL AND new.recipient_legal_name IS NOT NULL
      AND new.recipient_address IS NOT NULL AND new.recipient_country_code IS NOT NULL
      AND length(trim(new.recipient_tax_id, char(9, 10, 11, 12, 13, 32))) > 0
      AND ((new.recipient_identifier_type IS NULL AND new.recipient_identifier_country_code IS NULL)
        OR (new.recipient_identifier_type IS NOT NULL
          AND new.recipient_identifier_country_code IS NOT NULL
          AND new.recipient_identifier_type IN ('vat-number', 'passport', 'residence-country-id', 'residence-certificate', 'other-document')
          AND new.recipient_identifier_country_code GLOB '[A-Z][A-Z]')))
  );
  SELECT raise(abort, 'a payer''s invoice choice needs their own receipt')
  WHERE new.own_receipt = 0
    AND (new.recipient_tax_id IS NOT NULL OR new.invoice_delivery IS NOT NULL
      OR new.invoice_type IS NOT NULL);
  SELECT raise(abort, 'a payer''s delivery with no customer is only their plain receipt')
  WHERE new.recipient_tax_id IS NULL AND new.invoice_delivery IS NOT NULL
    AND (json_extract(new.invoice_delivery, '$.medium') IS NOT 'receipt'
      OR json_type(new.invoice_delivery, '$.printerId') IS NOT NULL);
  SELECT raise(abort, 'a payer''s own receipt needs the invoice type its customer gives')
  WHERE new.own_receipt = 1
    AND NOT ((new.invoice_type IS 'F1' AND new.recipient_tax_id IS NOT NULL)
      OR (new.invoice_type IS 'F2' AND new.recipient_tax_id IS NULL));
END;
--> statement-breakpoint
CREATE TRIGGER bill_payments_no_delete
BEFORE DELETE ON bill_payments
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'a bill payment is never deleted');
END;
--> statement-breakpoint
CREATE TRIGGER waiter_floats_guard_update
BEFORE UPDATE ON waiter_floats
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'waiter float cannot make that change')
  WHERE old.settled_at IS NOT NULL
    OR new.id IS NOT old.id
    OR new.person_id IS NOT old.person_id
    OR new.opened_at IS NOT old.opened_at
    OR (old.first_count IS NOT NULL AND new.first_count IS NOT old.first_count)
    OR (old.recount IS NOT NULL AND new.recount IS NOT old.recount);
END;
--> statement-breakpoint
CREATE TRIGGER waiter_floats_no_delete
BEFORE DELETE ON waiter_floats
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'a waiter float is never deleted');
END;
--> statement-breakpoint
CREATE TRIGGER sale_settlements_check_coverage
BEFORE INSERT ON sale_settlements
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'tenders do not cover the sale')
  WHERE exists (SELECT 1 FROM sales WHERE id = new.sale_id)
    AND (SELECT coalesce(sum(amount), 0) FROM tenders WHERE sale_id = new.sale_id)
        <> (SELECT total FROM sales WHERE id = new.sale_id)
           + (SELECT coalesce(sum(total), 0) FROM sales
              WHERE ((corrects_sale_id = new.sale_id AND replaces_original = 0)
                 OR corrects_sale_id IN (SELECT id FROM sales
                   WHERE corrects_sale_id = new.sale_id AND replaces_original = 1)
                 OR (corrects_sale_id IN (SELECT invoice_sale_id FROM sale_reissues
                       WHERE original_sale_id = new.sale_id)
                     AND replaces_original = 0)
                 OR corrects_sale_id IN (SELECT r.id FROM sale_reissues ri
                   JOIN sales r ON r.corrects_sale_id = ri.invoice_sale_id AND r.replaces_original = 1
                   WHERE ri.original_sale_id = new.sale_id))
                AND NOT exists (SELECT 1 FROM sale_reissues WHERE credit_sale_id = sales.id))
           + (SELECT coalesce(sum(tip_amount), 0) FROM tenders WHERE sale_id = new.sale_id);
END;
--> statement-breakpoint
CREATE TRIGGER sales_returned_issue
BEFORE INSERT ON sales
WHEN (new.credits_sale_id IS NOT NULL OR new.replaces_original = 1 OR new.repeats_sale_id IS NOT NULL)
  AND NOT EXISTS (
    SELECT 1 FROM handover_activations a WHERE a.source_node_id = new.node_id
      AND NOT EXISTS (SELECT 1 FROM handover_activations b
                      WHERE b.destination_node_id = new.node_id AND b.rowid > a.rowid))
BEGIN
  SELECT raise(abort, 'only a taken-over box can return another issue')
  WHERE EXISTS (SELECT 1 FROM sales WHERE credits_sale_id = new.credits_sale_id AND node_id <> new.node_id)
     OR EXISTS (SELECT 1 FROM sales WHERE repeats_sale_id = new.repeats_sale_id AND node_id <> new.node_id)
     OR (new.replaces_original = 1 AND EXISTS (
       SELECT 1 FROM sales WHERE corrects_sale_id = new.corrects_sale_id AND replaces_original = 1
         AND node_id <> new.node_id));
END;
--> statement-breakpoint
-- The original is the sale first invoiced again, never a corrective: every later move names it too, and so does
-- the move of a replacement. A full invoice's credit names the customer on the newest version of the
-- document it corrects, its own box's first; one issued by a box now taken over, on any version, since
-- another box's rename may be one it never saw.
CREATE TRIGGER sale_reissues_check_pair
BEFORE INSERT ON sale_reissues
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'a reissue names an original, its credit and a full invoice')
  WHERE new.invoice_sale_id = new.original_sale_id
    OR exists (SELECT 1 FROM sale_reissues WHERE original_sale_id = new.invoice_sale_id)
    OR NOT exists (
      SELECT 1 FROM sales WHERE id = new.invoice_sale_id AND counterparty_tax_id IS NOT NULL
        AND corrects_sale_id IS NULL AND credits_sale_id IS NULL)
    OR NOT (
      (exists (
          SELECT 1 FROM sales WHERE id = new.credit_sale_id AND credits_sale_id = new.original_sale_id)
        AND exists (
          SELECT 1 FROM sales WHERE id = new.original_sale_id AND corrects_sale_id IS NULL
            AND counterparty_tax_id IS NULL AND credits_sale_id IS NULL))
      OR exists (
        SELECT 1 FROM sales c JOIN sales named ON named.id = c.corrects_sale_id
        JOIN sales o ON o.id = iif(named.replaces_original = 1, named.corrects_sale_id, named.id)
        JOIN sales latest ON latest.id = (
          SELECT version.id FROM sales version
          WHERE version.id = named.id
            OR (version.corrects_sale_id = named.id AND version.restates_sale_id IS NOT NULL)
          ORDER BY (version.counterparty_tax_id, version.counterparty_identifier_type,
              version.counterparty_identifier_country_code) IS (c.counterparty_tax_id,
              c.counterparty_identifier_type, c.counterparty_identifier_country_code)
            AND EXISTS (SELECT 1 FROM handover_activations a WHERE a.source_node_id = c.node_id
              AND NOT EXISTS (SELECT 1 FROM handover_activations b
                              WHERE b.destination_node_id = c.node_id AND b.rowid > a.rowid)) DESC,
            version.node_id <> c.node_id,
            (SELECT max(taken.rowid) FROM handover_activations taken
              WHERE taken.source_node_id = version.node_id) DESC NULLS FIRST,
            version.rowid DESC LIMIT 1)
        WHERE c.id = new.credit_sale_id AND o.corrects_sale_id IS NULL
          AND o.credits_sale_id IS NULL AND o.counterparty_tax_id IS NOT NULL
          AND coalesce((SELECT original_sale_id FROM sale_reissues WHERE invoice_sale_id = o.id), o.id)
            = new.original_sale_id
          AND c.correction_reason = 'other' AND c.replaces_original = 0
          AND c.restates_sale_id IS NULL AND c.total < 0
          AND (SELECT total FROM sales WHERE id = new.invoice_sale_id) = -c.total
          AND c.counterparty_tax_id = latest.counterparty_tax_id
          AND c.counterparty_identifier_type IS latest.counterparty_identifier_type
          AND c.counterparty_identifier_country_code IS latest.counterparty_identifier_country_code));
  SELECT raise(abort, 'only a taken-over box can return another reissue')
  WHERE EXISTS (
    SELECT 1 FROM sales c JOIN sales i ON i.id = new.invoice_sale_id
    LEFT JOIN sales cr ON cr.id = c.corrects_sale_id AND cr.replaces_original = 1
    JOIN sale_reissues link ON link.original_sale_id = new.original_sale_id
      AND link.credit_sale_id <> c.id
    JOIN sales prior ON prior.id = link.credit_sale_id
    LEFT JOIN sales pr ON pr.id = prior.corrects_sale_id AND pr.replaces_original = 1
    WHERE c.id = new.credit_sale_id
      AND coalesce(prior.credits_sale_id, pr.corrects_sale_id, prior.corrects_sale_id)
        = coalesce(c.credits_sale_id, cr.corrects_sale_id, c.corrects_sale_id)
      AND (prior.node_id = c.node_id OR i.node_id <> c.node_id OR NOT EXISTS (
        SELECT 1 FROM handover_activations a WHERE a.source_node_id = c.node_id
          AND NOT EXISTS (SELECT 1 FROM handover_activations b
                          WHERE b.destination_node_id = c.node_id AND b.rowid > a.rowid))));
END;
--> statement-breakpoint
CREATE TRIGGER working_order_lines_require_open_parent_delete
BEFORE DELETE ON working_order_lines
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'lines may only be written while the order is open')
  WHERE NOT exists (
    SELECT 1 FROM working_orders WHERE id = old.working_order_id AND status = 'open'
  );
END;
--> statement-breakpoint
CREATE TRIGGER working_order_lines_require_open_parent_insert
BEFORE INSERT ON working_order_lines
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'lines may only be written while the order is open')
  WHERE NOT exists (
    SELECT 1 FROM working_orders WHERE id = new.working_order_id AND status = 'open'
  );
END;
--> statement-breakpoint
CREATE TRIGGER working_orders_invoice_type_insert
BEFORE INSERT ON working_orders
FOR EACH ROW
WHEN new.invoice_type NOT IN ('F1', 'F2')
BEGIN
  SELECT raise(abort, 'invoice type must be F1 or F2');
END;
--> statement-breakpoint
CREATE TRIGGER working_orders_invoice_type_update
BEFORE UPDATE OF invoice_type ON working_orders
FOR EACH ROW
WHEN old.status = 'open' AND new.invoice_type NOT IN ('F1', 'F2')
BEGIN
  SELECT raise(abort, 'invoice type must be F1 or F2');
END;
--> statement-breakpoint
CREATE TRIGGER working_order_lines_check_locales_insert
BEFORE INSERT ON working_order_lines
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'descriptions must carry exactly the venue locales')
  WHERE NOT exists (
      SELECT 1 FROM settings WHERE module = 'venue'
    )
    OR exists (
      SELECT 1 FROM json_each(new.descriptions) supplied
       WHERE supplied."key" NOT IN (
         SELECT configured.value FROM json_each((SELECT doc FROM settings WHERE module = 'venue'), '$.invoiceLocales') configured
       )
    )
    OR exists (
      SELECT 1 FROM json_each((SELECT doc FROM settings WHERE module = 'venue'), '$.invoiceLocales') configured WHERE configured.value NOT IN (SELECT supplied."key" FROM json_each(new.descriptions) supplied)
    );
END;
--> statement-breakpoint
CREATE TRIGGER working_order_lines_check_locales_update
BEFORE UPDATE OF descriptions, working_order_id ON working_order_lines
FOR EACH ROW
WHEN new.descriptions IS NOT old.descriptions OR new.working_order_id IS NOT old.working_order_id
BEGIN
  SELECT raise(abort, 'descriptions must carry exactly the venue locales')
  WHERE NOT exists (
      SELECT 1 FROM settings WHERE module = 'venue'
    )
    OR exists (
      SELECT 1 FROM json_each(new.descriptions) supplied
       WHERE supplied."key" NOT IN (
         SELECT configured.value FROM json_each((SELECT doc FROM settings WHERE module = 'venue'), '$.invoiceLocales') configured
       )
    )
    OR exists (
      SELECT 1 FROM json_each((SELECT doc FROM settings WHERE module = 'venue'), '$.invoiceLocales') configured WHERE configured.value NOT IN (SELECT supplied."key" FROM json_each(new.descriptions) supplied)
    );
END;
--> statement-breakpoint
CREATE TRIGGER working_order_lines_check_variant_locales_insert
BEFORE INSERT ON working_order_lines
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'variant_descriptions must carry exactly the venue locales')
  WHERE new.variant_descriptions IS NOT NULL
    AND (
      NOT exists (
        SELECT 1 FROM settings WHERE module = 'venue'
      )
      OR exists (
        SELECT 1 FROM json_each(new.variant_descriptions) supplied
         WHERE supplied."key" NOT IN (
           SELECT configured.value FROM json_each((SELECT doc FROM settings WHERE module = 'venue'), '$.invoiceLocales') configured
         )
      )
      OR exists (
        SELECT 1 FROM json_each((SELECT doc FROM settings WHERE module = 'venue'), '$.invoiceLocales') configured WHERE configured.value NOT IN (
             SELECT supplied."key" FROM json_each(new.variant_descriptions) supplied
           )
      )
    );
END;
--> statement-breakpoint
CREATE TRIGGER working_order_lines_check_variant_locales_update
BEFORE UPDATE OF variant_descriptions, working_order_id ON working_order_lines
FOR EACH ROW
WHEN new.variant_descriptions IS NOT old.variant_descriptions OR new.working_order_id IS NOT old.working_order_id
BEGIN
  SELECT raise(abort, 'variant_descriptions must carry exactly the venue locales')
  WHERE new.variant_descriptions IS NOT NULL
    AND (
      NOT exists (
        SELECT 1 FROM settings WHERE module = 'venue'
      )
      OR exists (
        SELECT 1 FROM json_each(new.variant_descriptions) supplied
         WHERE supplied."key" NOT IN (
           SELECT configured.value FROM json_each((SELECT doc FROM settings WHERE module = 'venue'), '$.invoiceLocales') configured
         )
      )
      OR exists (
        SELECT 1 FROM json_each((SELECT doc FROM settings WHERE module = 'venue'), '$.invoiceLocales') configured WHERE configured.value NOT IN (
             SELECT supplied."key" FROM json_each(new.variant_descriptions) supplied
           )
      )
    );
END;
--> statement-breakpoint
CREATE TRIGGER device_profile_form_factor_locked
BEFORE UPDATE ON device_profiles
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'cannot change form factor of a profile in use by an active device')
  WHERE new.form_factor <> old.form_factor
    AND exists (
      SELECT 1 FROM devices d WHERE d.device_profile_id = new.id AND d.active <> 0
    );
END;
--> statement-breakpoint
CREATE TRIGGER devices_receipt_printer_kind_insert
BEFORE INSERT ON devices
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'a receipt, slip or drawer printer must be a receipt printer')
  WHERE EXISTS (
    SELECT 1 FROM printers
    WHERE id IN (new.receipt_printer_id, new.payment_slip_printer_id, new.cash_drawer_printer_id)
      AND kind <> 'receipt'
  );
END;
--> statement-breakpoint
CREATE TRIGGER devices_receipt_printer_kind_update
BEFORE UPDATE OF receipt_printer_id, payment_slip_printer_id, cash_drawer_printer_id ON devices
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'a receipt, slip or drawer printer must be a receipt printer')
  WHERE EXISTS (
    SELECT 1 FROM printers
    WHERE id IN (new.receipt_printer_id, new.payment_slip_printer_id, new.cash_drawer_printer_id)
      AND kind <> 'receipt'
  );
END;
--> statement-breakpoint
CREATE TRIGGER refunds_review_insert BEFORE INSERT ON refunds
WHEN new.reviewed_by IS NOT NULL
BEGIN
  SELECT raise(abort, 'only a counted refund can be reviewed');
END;
--> statement-breakpoint
CREATE TRIGGER refunds_guard_update
BEFORE UPDATE ON refunds
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'refund cannot make that change')
  WHERE NOT (
    new.id IS old.id
    AND new.bill_payment_id IS old.bill_payment_id
    AND new.sale_id IS old.sale_id
    AND new.tender_id IS old.tender_id
    AND new.submission_id IS old.submission_id
    AND new.fingerprint IS old.fingerprint
    AND new.late_refund_of IS old.late_refund_of
    AND ((new.applied_amount IS old.applied_amount AND new.tip_amount IS old.tip_amount
          AND new.kept_tip_amount IS old.kept_tip_amount)
      OR (old.state <> 'completed' AND new.state = 'completed'
          AND new.applied_amount + new.tip_amount = old.applied_amount + old.tip_amount
          AND new.tip_amount < old.tip_amount
          AND new.kept_tip_amount <= old.kept_tip_amount
          AND new.tip_amount - new.kept_tip_amount <= old.tip_amount - old.kept_tip_amount))
    AND new.receipt_by IS old.receipt_by
    AND new.receipt_to IS old.receipt_to
    AND new.reason IS old.reason
    AND new.note IS old.note
    AND new.authorized_by IS old.authorized_by
    AND new.requested_by IS old.requested_by
    AND new.source IS old.source
    AND new.device_id IS old.device_id
    AND new.node_id IS old.node_id
    AND new.method IS old.method
    AND new.manual IS old.manual
    AND new.provider IS old.provider
    AND new.provider_payment_ref IS old.provider_payment_ref
    AND new.created_at IS old.created_at
    AND ((new.reviewed_by IS old.reviewed_by AND new.reviewed_at IS old.reviewed_at
          AND new.review_note IS old.review_note)
      OR (old.reviewed_by IS NULL AND new.reviewed_by IS NOT NULL AND old.counted = 1
          AND old.state = 'failed' AND coalesce(old.provider_status,'pending') = 'pending'
          AND new.provider_status IS old.provider_status AND new.provider_refund_ref IS old.provider_refund_ref
          AND new.last_lookup_at IS old.last_lookup_at AND new.last_lookup_answer IS old.last_lookup_answer
          AND (new.state = 'failed' OR new.completed_at IS new.reviewed_at)))
    AND (new.drawer_opened_at IS old.drawer_opened_at
      OR (old.drawer_opened_at IS NULL AND new.drawer_opened_at IS NOT NULL
        AND old.state = 'completed' AND old.method = 'cash'))
    AND (
      (new.state IS old.state
        AND new.sent_at IS old.sent_at
        AND new.send_count IS old.send_count
        AND new.refs_before_send IS old.refs_before_send
        AND ((new.provider_refund_ref IS old.provider_refund_ref AND new.provider_status IS old.provider_status)
          OR (old.reviewed_by IS NOT NULL AND old.state = 'completed'
            AND coalesce(old.provider_status,'pending') = 'pending' AND new.provider_status IS 'completed'
            AND (old.provider_refund_ref IS NULL OR new.provider_refund_ref IS old.provider_refund_ref)
            AND coalesce(length(trim(new.provider_refund_ref)),0) > 0))
        AND new.counted IS old.counted
        AND new.last_lookup_answer IS old.last_lookup_answer
        AND new.last_lookup_at IS old.last_lookup_at
        AND (new.next_retry_at IS old.next_retry_at OR (old.reviewed_by IS NOT NULL
          AND old.state = 'completed' AND coalesce(old.provider_status,'pending') = 'pending'))
        AND new.attested_by IS old.attested_by
        AND new.attestation_note IS old.attestation_note
        AND new.completed_at IS old.completed_at
        AND new.failed_at IS old.failed_at)
      OR (old.state = 'failed' AND old.attested_by IS NOT NULL AND old.sent_at IS NOT NULL
        AND old.method = 'card' AND old.manual = 0
        AND (old.provider_status IS NULL OR old.provider_status = 'pending')
        AND new.attested_by IS old.attested_by AND new.attestation_note IS old.attestation_note
        AND new.counted IS old.counted AND new.failed_at IS old.failed_at
        AND new.sent_at IS old.sent_at AND new.send_count IS old.send_count
        AND new.refs_before_send IS old.refs_before_send
        AND (old.provider_refund_ref IS NULL OR new.provider_refund_ref IS old.provider_refund_ref)
        AND ((old.reviewed_by IS NULL AND new.reviewed_by IS NOT NULL AND new.state = 'completed')
          OR (new.state = 'failed' AND new.provider_status IS old.provider_status
             AND new.provider_refund_ref IS old.provider_refund_ref)
          OR (((new.provider_status IS new.state AND new.state IN ('failed', 'completed'))
               OR (new.state = 'failed' AND new.provider_status IS 'pending'))
             AND coalesce(length(trim(new.provider_refund_ref)), 0) > 0)))
      OR (old.state = 'pending'
        AND (old.sent_at IS NULL OR new.sent_at IS old.sent_at)
        AND (old.sent_at IS NULL OR new.refs_before_send IS old.refs_before_send)
        AND new.send_count IN (old.send_count, old.send_count + 1)
        AND (old.provider_refund_ref IS NULL OR new.provider_refund_ref IS old.provider_refund_ref))
    )
  );
END;
--> statement-breakpoint
CREATE TRIGGER refunds_no_delete
BEFORE DELETE ON refunds
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'a refund is never deleted');
END;
--> statement-breakpoint
-- A box that handed over returns invoices without their correction requests.
CREATE TRIGGER sales_customer_correction_insert
BEFORE INSERT ON sales
WHEN new.source = 'customer' AND new.corrects_sale_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM handover_activations a WHERE a.source_node_id = new.node_id
      AND NOT EXISTS (SELECT 1 FROM handover_activations b
                      WHERE b.destination_node_id = new.node_id AND b.rowid > a.rowid))
BEGIN
  SELECT raise(abort, 'customer correction requires a matching cancelled collection and refund')
  WHERE NOT EXISTS (
    SELECT 1 FROM sales s
    JOIN collection_schedule c ON c.order_id = s.working_order_id
    JOIN invoice_corrections i ON i.original_sale_id = s.id
    JOIN invoice_correction_refunds l ON l.invoice_correction_id = i.id
    JOIN refunds r ON r.id = l.tender_refund_id
    JOIN tenders t ON t.id = r.tender_id AND t.sale_id = s.id
    JOIN bill_payments b ON b.id = t.bill_payment_id AND b.working_order_id = c.order_id
    WHERE new.authorized_by IS NULL AND s.id = new.corrects_sale_id AND s.source = 'customer'
      AND s.corrects_sale_id IS NULL AND s.counterparty_tax_id IS NULL
      AND new.correction_reason = 'article_80'
      AND new.fiscal_state = 'recorded'
      AND EXISTS (SELECT 1 FROM invoice_series WHERE id = new.series_id AND node_id = new.node_id AND purpose = 'corrective')
      AND NOT EXISTS (SELECT 1 FROM sale_voids WHERE sale_id = s.id)
      -- With every earlier correction, the receipt ends at zero in total and at each rate.
      AND new.total + (SELECT sum(total) FROM sales WHERE id = s.id OR corrects_sale_id = s.id) = 0
      AND NOT EXISTS (
        SELECT 1 FROM (
          SELECT vat_breakdown AS vat FROM sales WHERE id = s.id OR corrects_sale_id = s.id
          UNION ALL SELECT new.vat_breakdown) v, json_each(v.vat) x
        GROUP BY x.value ->> 'rate'
        HAVING sum(round((x.value ->> 'base') * 100)) <> 0 OR sum(round((x.value ->> 'tax') * 100)) <> 0)
      AND (SELECT count(*) = count(DISTINCT x.value ->> 'rate')
             AND count(*) = count(x.value ->> 'base') AND count(*) = count(x.value ->> 'tax')
           FROM json_each(new.vat_breakdown) x)
      AND c.cancelled_at IS NOT NULL AND c.released_at IS NULL
      AND i.source = 'customer' AND i.state = 'open' AND i.gross = -new.total
      AND r.sale_id = s.id AND r.source = 'customer' AND r.state = 'completed'
      AND r.created_at = c.cancelled_at AND r.applied_amount = -new.total
      AND t.method = 'card' AND t.amount = s.total AND t.tip_amount = 0
      AND b.source = 'customer' AND b.method = 'card' AND b.state = 'received'
      AND NOT EXISTS (SELECT 1 FROM invoice_correction_refunds
                      WHERE invoice_correction_id = i.id AND tender_refund_id <> r.id)
      AND NOT EXISTS (SELECT 1 FROM tenders WHERE sale_id = s.id AND id <> t.id)
      AND NOT EXISTS (SELECT 1 FROM refunds WHERE sale_id = s.id AND state = 'pending')
      AND (SELECT sum(applied_amount) FROM refunds WHERE sale_id = s.id AND state = 'completed') = s.total
      AND NOT EXISTS (SELECT 1 FROM sales WHERE credits_sale_id = s.id
                      OR (corrects_sale_id = s.id AND replaces_original = 1))
  );
END;
--> statement-breakpoint
CREATE TRIGGER invoice_correction_refunds_require_sale_refund
BEFORE INSERT ON invoice_correction_refunds
FOR EACH ROW
WHEN EXISTS (SELECT 1 FROM refunds WHERE id = NEW.tender_refund_id AND bill_payment_id IS NOT NULL)
BEGIN
  SELECT raise(abort, 'an invoice correction refund must name a sale refund')
  WHERE NOT EXISTS (
    SELECT 1 FROM refunds r
    JOIN bill_payments p ON p.id = r.bill_payment_id
    JOIN invoice_corrections c ON c.id = NEW.invoice_correction_id
    JOIN sales s ON s.id = c.original_sale_id AND s.working_order_id = p.working_order_id
    JOIN working_orders w ON w.id = p.working_order_id AND w.status = 'settled'
    WHERE r.id = NEW.tender_refund_id AND r.state = 'pending' AND r.tip_amount = 0 AND r.source = 'device'
      AND c.state = 'open' AND c.source = 'device'
      AND p.state = 'received' AND p.held = 0 AND p.method IN ('cash', 'card')
      AND NOT EXISTS (SELECT 1 FROM bill_reopenings b WHERE b.working_order_id = w.id AND b.closed_at IS NULL)
      AND NOT EXISTS (SELECT 1 FROM tenders t WHERE t.bill_payment_id = p.id)
      AND NOT EXISTS (SELECT 1 FROM bill_advances a WHERE a.bill_payment_id = p.id));
END;
--> statement-breakpoint
CREATE TRIGGER invoice_corrections_guard_update
BEFORE UPDATE ON invoice_corrections
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'invoice correction cannot make that change')
  WHERE NOT (
    new.id IS old.id
    AND new.original_sale_id IS old.original_sale_id
    AND new.submission_id IS old.submission_id
    AND new.fingerprint IS old.fingerprint
    AND new.gross IS old.gross
    AND new.line_ids IS old.line_ids
    AND new.allocation IS old.allocation
    AND new.reason IS old.reason
    AND new.requested_by IS old.requested_by
    AND new.authorized_by IS old.authorized_by
    AND new.via_override IS old.via_override
    AND new.source IS old.source
    AND new.device_id IS old.device_id
    AND new.node_id IS old.node_id
    AND new.created_at IS old.created_at
    AND new.delivery IS old.delivery
    AND new.customer IS old.customer
    AND old.state = 'open'
    AND new.state IN ('filed', 'discarded', 'closed')
  );
END;
--> statement-breakpoint
CREATE TRIGGER invoice_corrections_no_delete
BEFORE DELETE ON invoice_corrections
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'an invoice correction is never deleted');
END;
--> statement-breakpoint
CREATE TRIGGER working_order_lines_require_open_parent_update
BEFORE UPDATE ON working_order_lines
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'lines may only be written while the order is open')
  WHERE NOT (
    (
      exists (SELECT 1 FROM working_orders WHERE id = new.working_order_id AND status = 'open')
      AND exists (SELECT 1 FROM working_orders WHERE id = old.working_order_id AND status = 'open')
    )
    OR (
      exists (SELECT 1 FROM working_orders WHERE id = old.working_order_id)
      AND NOT (new.served_quantity IS old.served_quantity AND new.served_at IS old.served_at)
      AND new.id IS old.id
      AND new.working_order_id IS old.working_order_id
      AND new.line_no IS old.line_no
      AND new.name IS old.name
      AND new.product_id IS old.product_id
      AND new.set_menu_role IS old.set_menu_role
      AND new.set_menu_id IS old.set_menu_id
      AND new.set_menu_version_id IS old.set_menu_version_id
      AND new.set_menu_line_id IS old.set_menu_line_id
      AND new.set_menu_place IS old.set_menu_place
      AND new.variant_name IS old.variant_name
      AND new.variant_descriptions IS old.variant_descriptions
      AND new.variant_kitchen_name IS old.variant_kitchen_name
      AND new.kitchen_name IS old.kitchen_name
      AND new.descriptions IS old.descriptions
      AND new.option_snapshots IS old.option_snapshots
      AND new.unit_name IS old.unit_name
      AND new.unit_precision IS old.unit_precision
      AND new.count_as_portions IS old.count_as_portions
      AND new.quantity IS old.quantity
      AND new.price_quantity IS old.price_quantity
      AND new.unit_price_gross IS old.unit_price_gross
      AND new.line_total IS old.line_total
      AND new.category IS old.category
      AND new.course_id IS old.course_id
      AND new.make_at_station_id IS old.make_at_station_id
      AND new.parent_line_id IS old.parent_line_id
      AND new.split_from IS old.split_from
      AND new.note IS old.note
      AND new.sent_at IS old.sent_at
      AND new.extra_list_id IS old.extra_list_id
      AND new.classification IS old.classification
      AND new.group_id IS old.group_id
      AND new.credited_to IS old.credited_to
      AND new.phone_id IS old.phone_id
      AND new.cohort_id IS old.cohort_id
      AND new.cohort_ordinal IS old.cohort_ordinal
      AND new.whole_portion IS old.whole_portion
      AND new.list_unit_price_gross IS old.list_unit_price_gross
      AND new.a_la_carte_unit_price IS old.a_la_carte_unit_price
      AND new.counts_as_course_id IS old.counts_as_course_id
      AND new.menu_item_id IS old.menu_item_id
      AND new.menu_id IS old.menu_id
      AND new.menu_name IS old.menu_name
      AND new.menu_version_id IS old.menu_version_id
      AND new.offer_department_id IS old.offer_department_id
      AND new.department_name IS old.department_name
      AND new.unit_id IS old.unit_id
      AND new.sold_in_each IS old.sold_in_each
      AND new.hardware_unit IS old.hardware_unit
      AND new.late_period_name IS old.late_period_name
      AND new.late_period_id IS old.late_period_id
      AND new.late_station_id IS old.late_station_id
      AND new.late_confirmed_by IS old.late_confirmed_by
      AND new.sent_nutrition IS old.sent_nutrition
      AND new.offer_unit_name IS old.offer_unit_name
      AND new.offer_unit_precision IS old.offer_unit_precision
      AND new.offer_category_name IS old.offer_category_name
    )
    OR (
      exists (
        SELECT 1 FROM working_orders
        WHERE id = old.working_order_id
          AND (
            status = 'placed'
            OR (status = 'settled' AND (
              new.group_id IS NOT old.group_id
              OR new.sent_nutrition IS NOT old.sent_nutrition
              OR new.late_period_name IS NOT old.late_period_name
            ))
          )
      )
      AND new.id IS old.id
      AND new.working_order_id IS old.working_order_id
      AND new.line_no IS old.line_no
      AND new.name IS old.name
      AND new.product_id IS old.product_id
      AND new.set_menu_role IS old.set_menu_role
      AND new.set_menu_id IS old.set_menu_id
      AND new.set_menu_version_id IS old.set_menu_version_id
      AND new.set_menu_line_id IS old.set_menu_line_id
      AND new.set_menu_place IS old.set_menu_place
      AND new.variant_name IS old.variant_name
      AND new.variant_descriptions IS old.variant_descriptions
      AND new.variant_kitchen_name IS old.variant_kitchen_name
      AND new.kitchen_name IS old.kitchen_name
      AND new.descriptions IS old.descriptions
      AND new.option_snapshots IS old.option_snapshots
      AND new.unit_name IS old.unit_name
      AND new.unit_precision IS old.unit_precision
      AND new.count_as_portions IS old.count_as_portions
      AND new.quantity IS old.quantity
      AND new.price_quantity IS old.price_quantity
      AND new.unit_price_gross IS old.unit_price_gross
      AND new.line_total IS old.line_total
      AND new.category IS old.category
      AND new.served_at IS old.served_at
      AND new.last_served_at IS old.last_served_at
      AND new.course_id IS old.course_id
      AND new.make_at_station_id IS old.make_at_station_id
      AND new.parent_line_id IS old.parent_line_id
      AND new.split_from IS old.split_from
      AND new.note IS old.note
      AND new.sent_at IS old.sent_at
      AND new.extra_list_id IS old.extra_list_id
      AND new.classification IS old.classification
      AND new.credited_to IS old.credited_to
      AND new.phone_id IS old.phone_id
      AND new.cohort_id IS old.cohort_id
      AND new.cohort_ordinal IS old.cohort_ordinal
      AND new.whole_portion IS old.whole_portion
      AND new.served_quantity IS old.served_quantity
      AND new.list_unit_price_gross IS old.list_unit_price_gross
      AND new.a_la_carte_unit_price IS old.a_la_carte_unit_price
      AND new.counts_as_course_id IS old.counts_as_course_id
      AND new.menu_item_id IS old.menu_item_id
      AND new.menu_id IS old.menu_id
      AND new.menu_name IS old.menu_name
      AND new.menu_version_id IS old.menu_version_id
      AND new.offer_department_id IS old.offer_department_id
      AND new.department_name IS old.department_name
      AND new.unit_id IS old.unit_id
      AND new.sold_in_each IS old.sold_in_each
      AND new.hardware_unit IS old.hardware_unit
      -- A late release records its decision before taking the sent stamp.
      AND (
        (
          new.late_period_name IS old.late_period_name
          AND new.late_period_id IS old.late_period_id
          AND new.late_station_id IS old.late_station_id
          AND new.late_confirmed_by IS old.late_confirmed_by
        )
        OR (
          new.group_id IS old.group_id
          AND old.menu_item_id IS NOT NULL
          AND old.sent_at IS NULL
          AND old.late_period_name IS NULL
          AND old.late_period_id IS NULL
          AND old.late_station_id IS NULL
          AND old.late_confirmed_by IS NULL
          AND new.late_period_name IS NOT NULL
        )
      )
      -- A stamped line can acquire one declaration, which the send records after the stamp.
      AND (
        new.sent_nutrition IS old.sent_nutrition
        OR (
          new.group_id IS old.group_id
          AND old.menu_item_id IS NOT NULL
          AND old.sent_at IS NOT NULL
          AND old.sent_nutrition IS NULL
          AND new.sent_nutrition IS NOT NULL
        )
      )
      AND new.offer_unit_name IS old.offer_unit_name
      AND new.offer_unit_precision IS old.offer_unit_precision
      AND new.offer_category_name IS old.offer_category_name
    )
    OR (
      exists (
        SELECT 1 FROM working_orders
        WHERE id = old.working_order_id AND status IN ('placed', 'settled')
      )
      AND old.sent_at IS NULL
      AND new.sent_at IS NOT NULL
      AND new.id IS old.id
      AND new.working_order_id IS old.working_order_id
      AND new.line_no IS old.line_no
      AND new.name IS old.name
      AND new.product_id IS old.product_id
      AND new.set_menu_role IS old.set_menu_role
      AND new.set_menu_id IS old.set_menu_id
      AND new.set_menu_version_id IS old.set_menu_version_id
      AND new.set_menu_line_id IS old.set_menu_line_id
      AND new.set_menu_place IS old.set_menu_place
      AND new.variant_name IS old.variant_name
      AND new.variant_descriptions IS old.variant_descriptions
      AND new.variant_kitchen_name IS old.variant_kitchen_name
      AND new.kitchen_name IS old.kitchen_name
      AND new.descriptions IS old.descriptions
      AND new.option_snapshots IS old.option_snapshots
      AND new.unit_name IS old.unit_name
      AND new.unit_precision IS old.unit_precision
      AND new.count_as_portions IS old.count_as_portions
      AND new.quantity IS old.quantity
      AND new.price_quantity IS old.price_quantity
      AND new.unit_price_gross IS old.unit_price_gross
      AND new.line_total IS old.line_total
      AND new.category IS old.category
      AND new.served_at IS old.served_at
      AND new.last_served_at IS old.last_served_at
      AND new.served_quantity IS old.served_quantity
      AND new.course_id IS old.course_id
      AND new.make_at_station_id IS old.make_at_station_id
      AND new.parent_line_id IS old.parent_line_id
      AND new.split_from IS old.split_from
      AND new.note IS old.note
      AND new.extra_list_id IS old.extra_list_id
      AND new.classification IS old.classification
      AND new.group_id IS old.group_id
      AND new.credited_to IS old.credited_to
      AND new.phone_id IS old.phone_id
      AND new.cohort_id IS old.cohort_id
      AND new.cohort_ordinal IS old.cohort_ordinal
      AND new.whole_portion IS old.whole_portion
      AND new.list_unit_price_gross IS old.list_unit_price_gross
      AND new.a_la_carte_unit_price IS old.a_la_carte_unit_price
      AND new.counts_as_course_id IS old.counts_as_course_id
      AND new.menu_item_id IS old.menu_item_id
      AND new.menu_id IS old.menu_id
      AND new.menu_name IS old.menu_name
      AND new.menu_version_id IS old.menu_version_id
      AND new.offer_department_id IS old.offer_department_id
      AND new.department_name IS old.department_name
      AND new.unit_id IS old.unit_id
      AND new.sold_in_each IS old.sold_in_each
      AND new.hardware_unit IS old.hardware_unit
      AND new.late_period_name IS old.late_period_name
      AND new.late_period_id IS old.late_period_id
      AND new.late_station_id IS old.late_station_id
      AND new.late_confirmed_by IS old.late_confirmed_by
      AND new.sent_nutrition IS old.sent_nutrition
      AND new.offer_unit_name IS old.offer_unit_name
      AND new.offer_unit_precision IS old.offer_unit_precision
      AND new.offer_category_name IS old.offer_category_name
    )
  );
END;
--> statement-breakpoint
CREATE TRIGGER working_order_lines_cohort_fixed
BEFORE UPDATE OF cohort_id, cohort_ordinal, whole_portion ON working_order_lines
FOR EACH ROW
WHEN old.cohort_id IS NOT NULL AND (
  new.cohort_id IS NOT old.cohort_id
  OR new.cohort_ordinal IS NOT old.cohort_ordinal
  OR new.whole_portion IS NOT old.whole_portion
)
BEGIN
  SELECT raise(ABORT, 'a dish''s cohort is fixed once set');
END;
--> statement-breakpoint
CREATE TRIGGER working_orders_recipient_identity_insert
BEFORE INSERT ON working_orders
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'recipient identity is incomplete')
  WHERE NOT (
    (new.recipient_identifier_type IS NULL AND new.recipient_identifier_country_code IS NULL)
    OR (new.recipient_identifier_type IS NOT NULL AND new.recipient_identifier_country_code IS NOT NULL
      AND new.recipient_identifier_type IN ('vat-number', 'passport', 'residence-country-id', 'residence-certificate', 'other-document')
      AND new.recipient_identifier_country_code GLOB '[A-Z][A-Z]'
      AND new.recipient_tax_id IS NOT NULL
      AND length(trim(new.recipient_tax_id, char(9, 10, 11, 12, 13, 32))) > 0
      AND new.invoice_type = 'F1')
  );
END;
--> statement-breakpoint
CREATE TRIGGER working_orders_recipient_identity_update
BEFORE UPDATE ON working_orders
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'recipient identity is incomplete')
  WHERE NOT (
    (new.recipient_identifier_type IS NULL AND new.recipient_identifier_country_code IS NULL)
    OR (new.recipient_identifier_type IS NOT NULL AND new.recipient_identifier_country_code IS NOT NULL
      AND new.recipient_identifier_type IN ('vat-number', 'passport', 'residence-country-id', 'residence-certificate', 'other-document')
      AND new.recipient_identifier_country_code GLOB '[A-Z][A-Z]'
      AND new.recipient_tax_id IS NOT NULL
      AND length(trim(new.recipient_tax_id, char(9, 10, 11, 12, 13, 32))) > 0
      AND new.invoice_type = 'F1')
  );
END;
--> statement-breakpoint
CREATE TRIGGER sales_recipient_identity_insert
BEFORE INSERT ON sales
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'recipient identity is incomplete')
  WHERE NOT (
    (new.counterparty_identifier_type IS NULL AND new.counterparty_identifier_country_code IS NULL)
    OR (new.counterparty_identifier_type IS NOT NULL AND new.counterparty_identifier_country_code IS NOT NULL
      AND new.counterparty_identifier_type IN ('vat-number', 'passport', 'residence-country-id', 'residence-certificate', 'other-document')
      AND new.counterparty_identifier_country_code GLOB '[A-Z][A-Z]'
      AND new.counterparty_tax_id IS NOT NULL
      AND length(trim(new.counterparty_tax_id, char(9, 10, 11, 12, 13, 32))) > 0)
  );
END;
--> statement-breakpoint
-- The restated sale must already be stored: foreign keys are checked only at the end of the
-- statement, so a row later in the same INSERT would escape the checks here and in
-- sales_corrects_an_invoice. The corrected sale is then stored too: it is the restated sale itself,
-- or the invoice that restatement corrects. A restatement correcting no sale is left to sales_restatement_ck, and one
-- naming itself to sales_restates_other_ck. A box another box took over from may have corrected the
-- same invoice after its last copy; both corrections are filed, so its own is stored as it filed it.
CREATE TRIGGER sales_restatement_names_latest
BEFORE INSERT ON sales
FOR EACH ROW
WHEN new.restates_sale_id IS NOT NULL AND new.corrects_sale_id IS NOT NULL
  AND new.restates_sale_id <> new.id
BEGIN
  SELECT raise(abort, 'a restatement names its invoice or a restatement of it')
  WHERE NOT exists (
    SELECT 1 FROM sales
    WHERE id = new.restates_sale_id
      AND (id = new.corrects_sale_id
        OR (corrects_sale_id = new.corrects_sale_id AND restates_sale_id IS NOT NULL))
  );
  SELECT raise(abort, 'an invoice corrected by differences is not restated')
  WHERE exists (
    SELECT 1 FROM sales
    WHERE corrects_sale_id = new.corrects_sale_id
      AND replaces_original = 0
      AND restates_sale_id IS NULL
      AND (node_id = new.node_id
        OR NOT exists (SELECT 1 FROM handover_activations WHERE source_node_id = new.node_id))
  );
  SELECT raise(abort, 'a version of an invoice is restated once')
  WHERE exists (
    SELECT 1 FROM sales WHERE restates_sale_id = new.restates_sale_id AND node_id <> new.node_id
  )
  AND NOT exists (SELECT 1 FROM handover_activations WHERE source_node_id = new.node_id);
END;
--> statement-breakpoint
CREATE TRIGGER sales_repeats_a_correction
BEFORE INSERT ON sales
FOR EACH ROW
WHEN new.repeats_sale_id IS NOT NULL
BEGIN
  SELECT raise(abort, 'only a correction is issued again')
  WHERE NOT exists (SELECT 1 FROM sales
    WHERE id = new.repeats_sale_id AND corrects_sale_id IS NOT NULL AND replaces_original = 0);
END;
--> statement-breakpoint
-- A corrective's missing corrected sale is left to sales_corrects_fk, a restatement's to
-- sales_restatement_names_latest. The foreign key, checked at the end of the statement, accepts a
-- corrected sale stored later in the same INSERT without looking at its kind, and a BEFORE trigger
-- cannot see that later row, so each refusal also refuses a new row that an earlier row already corrects.
-- A corrective naming itself is left to sales_corrects_other_ck.
CREATE TRIGGER sales_corrects_an_invoice
BEFORE INSERT ON sales
FOR EACH ROW
WHEN new.corrects_sale_id IS NOT NULL
BEGIN
  SELECT raise(abort, 'a corrective corrects an invoice, not a restatement')
  WHERE exists (
    SELECT 1 FROM sales
    WHERE id = new.corrects_sale_id
      AND restates_sale_id IS NOT NULL
  )
  OR (new.restates_sale_id IS NOT NULL
    AND exists (SELECT 1 FROM sales WHERE corrects_sale_id = new.id));
  SELECT raise(abort, 'a corrective corrects an invoice or its replacement, not a correction')
  WHERE exists (
    SELECT 1 FROM sales
    WHERE id = new.corrects_sale_id
      AND corrects_sale_id IS NOT NULL
      AND replaces_original = 0
  )
  OR (new.replaces_original = 0
    AND exists (SELECT 1 FROM sales WHERE corrects_sale_id = new.id));
END;
--> statement-breakpoint
-- Created before working_orders_enforce_transition, so that trigger (SQLite fires the newest-created
-- first) answers for an order that is not open. Pinned by the per-column cases in
-- scripts/behavioural-triggers.test.ts.
CREATE TRIGGER working_orders_dining_fixed
BEFORE UPDATE OF dining ON working_orders
FOR EACH ROW
WHEN new.dining IS NOT old.dining
BEGIN
  SELECT raise(abort, 'an order''s way of selling is fixed once the kitchen has it or money is taken')
  WHERE old.status <> 'open'
    OR exists (SELECT 1 FROM working_order_lines WHERE working_order_id = old.id AND sent_at IS NOT NULL)
    OR exists (
      SELECT 1 FROM ticket_items
      INNER JOIN working_order_lines ON working_order_lines.id = ticket_items.working_order_line_id
      WHERE working_order_lines.working_order_id = old.id
    )
    OR exists (
      SELECT 1 FROM bill_payments WHERE working_order_id = old.id AND state IN ('pending', 'received')
    )
    OR exists (SELECT 1 FROM sales WHERE working_order_id = old.id);
END;
--> statement-breakpoint
CREATE TRIGGER working_orders_reopened_from_insert
BEFORE INSERT ON working_orders
FOR EACH ROW
WHEN new.reopened_from IS NOT NULL
BEGIN
  SELECT raise(abort, 'a bill is linked once, while open, to the placed bill it reopens');
END;
--> statement-breakpoint
-- Created before working_orders_enforce_transition, so that trigger answers for a bill that is not
-- open. It lets an open bill change any column, so this one holds the link: set once, from none, on
-- a bill open before and after, to a bill placed at that moment.
CREATE TRIGGER working_orders_reopened_from_update
BEFORE UPDATE OF reopened_from ON working_orders
FOR EACH ROW
WHEN new.reopened_from IS NOT old.reopened_from
BEGIN
  SELECT raise(abort, 'a bill is linked once, while open, to the placed bill it reopens')
  WHERE old.reopened_from IS NOT NULL
    OR old.status <> 'open'
    OR new.status <> 'open'
    OR NOT exists (SELECT 1 FROM working_orders WHERE id = new.reopened_from AND status = 'placed');
END;
--> statement-breakpoint
-- Its first case of going back to open names the modes `paysAfterSending`
-- (apps/server/src/working-order-context.ts) lists; the two lists change together, and nothing guards that. A bill's copied fingerprint, in
-- every status, is set only from none and then never changed or cleared.
CREATE TRIGGER working_orders_enforce_transition
BEFORE UPDATE ON working_orders
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'working order cannot make that transition')
  WHERE (old.copied_fingerprint IS NOT NULL
         AND new.copied_fingerprint IS NOT old.copied_fingerprint)
    OR (old.status <> 'open'
        AND (new.unplaced IS NOT old.unplaced
          OR new.parked_at IS NOT old.parked_at
          OR new.parked_by IS NOT old.parked_by))
    OR (old.status <> 'open'
        AND NOT (old.status = 'placed' AND new.status = 'placed'
          AND old.party_id IS NULL AND new.party_id IS NULL
          AND new.collected_at IS old.collected_at
          AND new.trusted_opened_at IS old.trusted_opened_at
          AND new.before_restore IS old.before_restore
          AND new.kitchen_ticketed IS old.kitchen_ticketed
          AND new.delivery_table_label IS old.delivery_table_label)
        AND NOT (old.status = 'settled' AND new.status = 'settled' AND new.party_id IS NOT old.party_id)
        AND (new.allergy_answer IS NOT old.allergy_answer
          OR new.allergy_answered_at IS NOT old.allergy_answered_at
          OR new.allergy_answered_by_customer IS NOT old.allergy_answered_by_customer
          OR new.allergy_answered_by IS NOT old.allergy_answered_by))
    OR NOT (
    (old.status = 'open' AND new.kitchen_ticketed IS old.kitchen_ticketed)
    OR (old.status = 'placed' AND new.status IN ('settled', 'abandoned')
        AND new.kitchen_ticketed IS old.kitchen_ticketed
        AND new.trusted_opened_at IS old.trusted_opened_at
        AND new.before_restore IS old.before_restore
        AND new.copied_fingerprint IS old.copied_fingerprint
        AND new.invoice_type IS old.invoice_type
        AND new.recipient_tax_id IS old.recipient_tax_id
        AND new.recipient_legal_name IS old.recipient_legal_name
        AND new.recipient_address IS old.recipient_address
        AND new.recipient_country_code IS old.recipient_country_code
        AND new.recipient_identifier_type IS old.recipient_identifier_type
        AND new.recipient_identifier_country_code IS old.recipient_identifier_country_code
        AND new.invoice_delivery IS old.invoice_delivery
        AND new.receipt_locale IS old.receipt_locale
        AND new.merged_into_bill_id IS old.merged_into_bill_id
        AND new.items_paid_from IS old.items_paid_from
        AND new.set_menus_exact IS old.set_menus_exact
        AND new.reopened_from IS old.reopened_from
        AND new.dining IS old.dining)
    OR (old.status = 'placed' AND new.status = 'placed'
        AND new.kitchen_ticketed IS old.kitchen_ticketed
        AND new.id IS old.id
        AND new.source IS old.source
        AND new.device_id IS old.device_id
        AND new.node_id IS old.node_id
        AND new.order_number IS old.order_number
        AND new.label IS old.label
        AND new.opened_at IS old.opened_at
        AND new.trusted_opened_at IS old.trusted_opened_at
        AND new.before_restore IS old.before_restore
        AND new.copied_fingerprint IS old.copied_fingerprint
        AND new.settled_at IS old.settled_at
        AND new.collected_at IS old.collected_at
        AND new.dining IS old.dining
        AND new.merged_into_bill_id IS old.merged_into_bill_id
        AND new.items_paid_from IS old.items_paid_from
        AND new.set_menus_exact IS old.set_menus_exact
        AND new.reopened_from IS old.reopened_from
        AND ((new.invoice_type IS old.invoice_type
          AND new.recipient_tax_id IS old.recipient_tax_id
          AND new.recipient_legal_name IS old.recipient_legal_name
          AND new.recipient_address IS old.recipient_address
          AND new.recipient_country_code IS old.recipient_country_code
          AND new.recipient_identifier_type IS old.recipient_identifier_type
          AND new.recipient_identifier_country_code IS old.recipient_identifier_country_code
          AND new.invoice_delivery IS old.invoice_delivery
          AND new.receipt_locale IS old.receipt_locale)
          OR (new.revision = old.revision + 1
               AND new.invoice_type IN ('F1', 'F2')
               AND NOT EXISTS (SELECT 1 FROM sales WHERE working_order_id = old.id)))
        AND new.delivery_table_label IS old.delivery_table_label)
    OR (new.status = 'open' AND new.settled_at IS NULL
        AND ((old.status = 'placed' AND old.party_id IS NULL
              AND old.service_mode IS 'ticket_then_pay'
              AND NOT EXISTS (SELECT 1 FROM sales WHERE working_order_id = old.id))
          OR (old.status = 'placed'
              AND NOT EXISTS (SELECT 1 FROM sales WHERE working_order_id = old.id)
              AND (EXISTS (SELECT 1 FROM bill_discounts WHERE working_order_id = old.id)
                OR EXISTS (SELECT 1 FROM bill_discounts
                           JOIN working_order_lines ON working_order_lines.id = bill_discounts.line_id
                           WHERE working_order_lines.working_order_id = old.id)))
          OR (old.status IN ('placed', 'settled')
              AND EXISTS (SELECT 1 FROM bill_reopenings
                          WHERE working_order_id = old.id AND closed_at IS NULL
                            AND status_before = old.status)))
        AND new.kitchen_ticketed IS old.kitchen_ticketed
        AND new.id IS old.id
        AND new.source IS old.source
        AND new.device_id IS old.device_id
        AND new.node_id IS old.node_id
        AND new.order_number IS old.order_number
        AND new.label IS old.label
        AND new.opened_at IS old.opened_at
        AND new.trusted_opened_at IS old.trusted_opened_at
        AND new.before_restore IS old.before_restore
        AND new.copied_fingerprint IS old.copied_fingerprint
        AND new.delivery_table_id IS old.delivery_table_id
        AND new.delivery_table_label IS old.delivery_table_label
        AND new.collected_at IS old.collected_at
        AND new.revision IS old.revision
        AND new.invoice_type IS old.invoice_type
        AND new.recipient_tax_id IS old.recipient_tax_id
        AND new.recipient_legal_name IS old.recipient_legal_name
        AND new.recipient_address IS old.recipient_address
        AND new.recipient_country_code IS old.recipient_country_code
        AND new.recipient_identifier_type IS old.recipient_identifier_type
        AND new.recipient_identifier_country_code IS old.recipient_identifier_country_code
        AND new.invoice_delivery IS old.invoice_delivery
        AND new.receipt_locale IS old.receipt_locale
        AND new.party_id IS old.party_id
        AND new.bill_number IS old.bill_number
        AND new.bill_name IS old.bill_name
        AND new.editor_id IS old.editor_id
        AND new.editor_version IS old.editor_version
        AND new.dining IS old.dining
        AND new.zone_id IS old.zone_id
        AND new.department_id IS old.department_id
        AND new.service_mode IS old.service_mode
        AND new.merged_into_bill_id IS old.merged_into_bill_id
        AND new.items_paid_from IS old.items_paid_from
        AND new.set_menus_exact IS old.set_menus_exact
        AND new.reopened_from IS old.reopened_from)
    OR (new.status IS old.status
        AND ((old.status IN ('placed', 'settled')
             AND old.collected_at IS NULL AND new.collected_at IS NOT NULL
             AND NOT EXISTS (SELECT 1 FROM collection_schedule
                             WHERE order_id = old.id AND cancelled_at IS NOT NULL)
             AND new.kitchen_ticketed IS old.kitchen_ticketed)
          OR (new.collected_at IS old.collected_at
             AND new.kitchen_ticketed IS NOT old.kitchen_ticketed
             AND new.kitchen_ticketed = EXISTS (
               SELECT 1 FROM working_order_lines AS line
               JOIN ticket_items AS ticket ON ticket.working_order_line_id = line.id
               WHERE line.working_order_id = old.id
             )))
        AND new.id IS old.id
        AND new.source IS old.source
        AND new.device_id IS old.device_id
        AND new.node_id IS old.node_id
        AND new.order_number IS old.order_number
        AND new.label IS old.label
        AND new.opened_at IS old.opened_at
        AND new.trusted_opened_at IS old.trusted_opened_at
        AND new.before_restore IS old.before_restore
        AND new.copied_fingerprint IS old.copied_fingerprint
        AND new.settled_at IS old.settled_at
        AND new.delivery_table_id IS old.delivery_table_id
        AND new.revision IS old.revision
        AND new.invoice_type IS old.invoice_type
        AND new.recipient_tax_id IS old.recipient_tax_id
        AND new.recipient_legal_name IS old.recipient_legal_name
        AND new.recipient_address IS old.recipient_address
        AND new.recipient_country_code IS old.recipient_country_code
        AND new.recipient_identifier_type IS old.recipient_identifier_type
        AND new.recipient_identifier_country_code IS old.recipient_identifier_country_code
        AND new.invoice_delivery IS old.invoice_delivery
        AND new.receipt_locale IS old.receipt_locale
        AND new.merged_into_bill_id IS old.merged_into_bill_id
        AND new.items_paid_from IS old.items_paid_from
        AND new.set_menus_exact IS old.set_menus_exact
        AND new.reopened_from IS old.reopened_from
        AND new.dining IS old.dining
        AND new.zone_id IS old.zone_id
        AND new.department_id IS old.department_id
        AND new.service_mode IS old.service_mode
        AND new."party_id" IS old."party_id"
        AND new.bill_number IS old.bill_number
        AND new.bill_name IS old.bill_name
        AND new.editor_id IS old.editor_id
        AND new.editor_version IS old.editor_version
        AND new.delivery_table_label IS old.delivery_table_label)
    -- settled: party, bill number, bill name and editor may change (owner, 2026-11-04)
    -- A settled delivery without a party may change its destination alone until collected.
    OR (old.status = 'settled' AND new.status = 'settled'
        AND new.kitchen_ticketed IS old.kitchen_ticketed
        AND new.unplaced IS old.unplaced
        AND new.parked_at IS old.parked_at
        AND new.parked_by IS old.parked_by
        AND (new.party_id IS NOT old.party_id
          OR new.bill_number IS NOT old.bill_number
          OR new.bill_name IS NOT old.bill_name
          OR new.editor_id IS NOT old.editor_id
          OR new.editor_version IS NOT old.editor_version
          OR new.delivery_table_id IS NOT old.delivery_table_id)
        AND new.id IS old.id
        AND new.source IS old.source
        AND new.device_id IS old.device_id
        AND new.node_id IS old.node_id
        AND new.order_number IS old.order_number
        AND new.label IS old.label
        AND new.zone_id IS old.zone_id
        AND new.department_id IS old.department_id
        AND new.service_mode IS old.service_mode
        AND new.status IS old.status
        AND new.opened_at IS old.opened_at
        AND new.trusted_opened_at IS old.trusted_opened_at
        AND new.before_restore IS old.before_restore
        AND new.copied_fingerprint IS old.copied_fingerprint
        AND new.settled_at IS old.settled_at
        AND new.collected_at IS old.collected_at
        AND (new.delivery_table_id IS old.delivery_table_id
          OR (old.delivery_table_id IS NOT NULL AND new.delivery_table_id IS NOT NULL
            AND old.collected_at IS NULL
            AND old.party_id IS NULL AND new.party_id IS NULL
            AND new.bill_number IS old.bill_number
            AND new.bill_name IS old.bill_name
            AND new.editor_id IS old.editor_id
            AND new.editor_version IS old.editor_version))
        AND new.delivery_table_label IS old.delivery_table_label
        AND new.revision IS old.revision
        AND new.invoice_type IS old.invoice_type
        AND new.recipient_tax_id IS old.recipient_tax_id
        AND new.recipient_legal_name IS old.recipient_legal_name
        AND new.recipient_address IS old.recipient_address
        AND new.recipient_country_code IS old.recipient_country_code
        AND new.recipient_identifier_type IS old.recipient_identifier_type
        AND new.recipient_identifier_country_code IS old.recipient_identifier_country_code
        AND new.invoice_delivery IS old.invoice_delivery
        AND new.receipt_locale IS old.receipt_locale
        AND new.merged_into_bill_id IS old.merged_into_bill_id
        AND new.items_paid_from IS old.items_paid_from
        AND new.set_menus_exact IS old.set_menus_exact
        AND new.reopened_from IS old.reopened_from
        AND new.dining IS old.dining)
    OR (old.delivery_table_id IS NOT NULL AND new.delivery_table_id IS NULL
        AND new.kitchen_ticketed IS old.kitchen_ticketed
        AND old.delivery_table_label IS NULL AND new.delivery_table_label IS NOT NULL
        AND new.id IS old.id
        AND new.source IS old.source
        AND new.device_id IS old.device_id
        AND new.node_id IS old.node_id
        AND new.order_number IS old.order_number
        AND new.label IS old.label
        AND new.status IS old.status
        AND new.opened_at IS old.opened_at
        AND new.trusted_opened_at IS old.trusted_opened_at
        AND new.before_restore IS old.before_restore
        AND new.copied_fingerprint IS old.copied_fingerprint
        AND new.settled_at IS old.settled_at
        AND new.collected_at IS old.collected_at
        AND new.revision IS old.revision
        AND new.invoice_type IS old.invoice_type
        AND new.recipient_tax_id IS old.recipient_tax_id
        AND new.recipient_legal_name IS old.recipient_legal_name
        AND new.recipient_address IS old.recipient_address
        AND new.recipient_country_code IS old.recipient_country_code
        AND new.recipient_identifier_type IS old.recipient_identifier_type
        AND new.recipient_identifier_country_code IS old.recipient_identifier_country_code
        AND new.invoice_delivery IS old.invoice_delivery
        AND new.receipt_locale IS old.receipt_locale
        AND new.merged_into_bill_id IS old.merged_into_bill_id
        AND new.items_paid_from IS old.items_paid_from
        AND new.set_menus_exact IS old.set_menus_exact
        AND new.reopened_from IS old.reopened_from
        AND new.dining IS old.dining
        AND new.zone_id IS old.zone_id
        AND new.department_id IS old.department_id
        AND new.service_mode IS old.service_mode
        AND new.party_id IS old.party_id
        AND new.bill_number IS old.bill_number
        AND new.bill_name IS old.bill_name
        AND new.editor_id IS old.editor_id
        AND new.editor_version IS old.editor_version)
    OR (old.status = 'placed' AND new.status = 'placed'
        AND new.kitchen_ticketed IS old.kitchen_ticketed
        AND old.trusted_opened_at IS NULL AND new.trusted_opened_at IS NOT NULL
        AND new.before_restore IS old.before_restore
        AND new.copied_fingerprint IS old.copied_fingerprint
        AND new.id IS old.id
        AND new.source IS old.source
        AND new.device_id IS old.device_id
        AND new.node_id IS old.node_id
        AND new.order_number IS old.order_number
        AND new.label IS old.label
        AND new.opened_at IS old.opened_at
        AND new.settled_at IS old.settled_at
        AND new.delivery_table_id IS old.delivery_table_id
        AND new.delivery_table_label IS old.delivery_table_label
        AND new.collected_at IS old.collected_at
        AND new.revision IS old.revision
        AND new.invoice_type IS old.invoice_type
        AND new.recipient_tax_id IS old.recipient_tax_id
        AND new.recipient_legal_name IS old.recipient_legal_name
        AND new.recipient_address IS old.recipient_address
        AND new.recipient_country_code IS old.recipient_country_code
        AND new.recipient_identifier_type IS old.recipient_identifier_type
        AND new.recipient_identifier_country_code IS old.recipient_identifier_country_code
        AND new.invoice_delivery IS old.invoice_delivery
        AND new.receipt_locale IS old.receipt_locale
        AND new.merged_into_bill_id IS old.merged_into_bill_id
        AND new.items_paid_from IS old.items_paid_from
        AND new.set_menus_exact IS old.set_menus_exact
        AND new.reopened_from IS old.reopened_from
        AND new.party_id IS old.party_id
        AND new.bill_number IS old.bill_number
        AND new.bill_name IS old.bill_name
        AND new.editor_id IS old.editor_id
        AND new.editor_version IS old.editor_version
        AND new.dining IS old.dining
        AND new.zone_id IS old.zone_id
        AND new.department_id IS old.department_id
        AND new.service_mode IS old.service_mode)
    OR (old.status = 'placed' AND new.status = 'placed'
        AND new.kitchen_ticketed IS old.kitchen_ticketed
        AND old.before_restore = 0 AND new.before_restore = 1
        AND new.trusted_opened_at IS old.trusted_opened_at
        AND new.id IS old.id
        AND new.source IS old.source
        AND new.device_id IS old.device_id
        AND new.node_id IS old.node_id
        AND new.order_number IS old.order_number
        AND new.label IS old.label
        AND new.opened_at IS old.opened_at
        AND new.settled_at IS old.settled_at
        AND new.delivery_table_id IS old.delivery_table_id
        AND new.delivery_table_label IS old.delivery_table_label
        AND new.collected_at IS old.collected_at
        AND new.revision IS old.revision
        AND new.invoice_type IS old.invoice_type
        AND new.recipient_tax_id IS old.recipient_tax_id
        AND new.recipient_legal_name IS old.recipient_legal_name
        AND new.recipient_address IS old.recipient_address
        AND new.recipient_country_code IS old.recipient_country_code
        AND new.recipient_identifier_type IS old.recipient_identifier_type
        AND new.recipient_identifier_country_code IS old.recipient_identifier_country_code
        AND new.invoice_delivery IS old.invoice_delivery
        AND new.receipt_locale IS old.receipt_locale
        AND new.merged_into_bill_id IS old.merged_into_bill_id
        AND new.items_paid_from IS old.items_paid_from
        AND new.set_menus_exact IS old.set_menus_exact
        AND new.reopened_from IS old.reopened_from
        AND new.party_id IS old.party_id
        AND new.bill_number IS old.bill_number
        AND new.bill_name IS old.bill_name
        AND new.editor_id IS old.editor_id
        AND new.editor_version IS old.editor_version
        AND new.dining IS old.dining
        AND new.zone_id IS old.zone_id
        AND new.department_id IS old.department_id
        AND new.service_mode IS old.service_mode)
    OR (old.status = 'placed' AND new.status = 'placed'
        AND new.kitchen_ticketed IS old.kitchen_ticketed
        AND old.before_restore = 1 AND new.before_restore = 0
        AND new.copied_fingerprint IS old.copied_fingerprint
        AND EXISTS (SELECT 1 FROM copied_bill_answers
                    WHERE working_order_id = old.id AND bill_revision = old.revision
                      AND answer = 'normal')
        AND new.trusted_opened_at IS old.trusted_opened_at
        AND new.id IS old.id
        AND new.source IS old.source
        AND new.device_id IS old.device_id
        AND new.node_id IS old.node_id
        AND new.order_number IS old.order_number
        AND new.label IS old.label
        AND new.opened_at IS old.opened_at
        AND new.settled_at IS old.settled_at
        AND new.delivery_table_id IS old.delivery_table_id
        AND new.delivery_table_label IS old.delivery_table_label
        AND new.collected_at IS old.collected_at
        AND new.revision IS old.revision
        AND new.invoice_type IS old.invoice_type
        AND new.recipient_tax_id IS old.recipient_tax_id
        AND new.recipient_legal_name IS old.recipient_legal_name
        AND new.recipient_address IS old.recipient_address
        AND new.recipient_country_code IS old.recipient_country_code
        AND new.recipient_identifier_type IS old.recipient_identifier_type
        AND new.recipient_identifier_country_code IS old.recipient_identifier_country_code
        AND new.invoice_delivery IS old.invoice_delivery
        AND new.receipt_locale IS old.receipt_locale
        AND new.merged_into_bill_id IS old.merged_into_bill_id
        AND new.items_paid_from IS old.items_paid_from
        AND new.set_menus_exact IS old.set_menus_exact
        AND new.reopened_from IS old.reopened_from
        AND new.party_id IS old.party_id
        AND new.bill_number IS old.bill_number
        AND new.bill_name IS old.bill_name
        AND new.editor_id IS old.editor_id
        AND new.editor_version IS old.editor_version
        AND new.dining IS old.dining
        AND new.zone_id IS old.zone_id
        AND new.department_id IS old.department_id
        AND new.service_mode IS old.service_mode)
  );
END;
--> statement-breakpoint
CREATE TRIGGER ticket_items_index_bill_insert
AFTER INSERT ON ticket_items
FOR EACH ROW
BEGIN
  UPDATE working_orders SET kitchen_ticketed = 1
  WHERE kitchen_ticketed = 0
    AND id = (SELECT working_order_id FROM working_order_lines WHERE id = new.working_order_line_id);
END;
--> statement-breakpoint
CREATE TRIGGER ticket_items_index_bill_delete
AFTER DELETE ON ticket_items
FOR EACH ROW
BEGIN
  UPDATE working_orders SET kitchen_ticketed = 0
  WHERE kitchen_ticketed = 1
    AND id = (SELECT working_order_id FROM working_order_lines WHERE id = old.working_order_line_id)
    AND NOT EXISTS (
      SELECT 1 FROM working_order_lines AS line
      JOIN ticket_items AS ticket ON ticket.working_order_line_id = line.id
      WHERE line.working_order_id = working_orders.id
    );
END;
--> statement-breakpoint
-- A cascading ticket delete cannot find the line's bill after the line is gone.
CREATE TRIGGER working_order_lines_index_bill_delete
AFTER DELETE ON working_order_lines
FOR EACH ROW
BEGIN
  UPDATE working_orders SET kitchen_ticketed = 0
  WHERE kitchen_ticketed = 1 AND id = old.working_order_id
    AND NOT EXISTS (
      SELECT 1 FROM working_order_lines AS line
      JOIN ticket_items AS ticket ON ticket.working_order_line_id = line.id
      WHERE line.working_order_id = old.working_order_id
    );
END;
--> statement-breakpoint
CREATE TRIGGER working_order_lines_index_bill_move
AFTER UPDATE OF working_order_id ON working_order_lines
FOR EACH ROW
WHEN new.working_order_id IS NOT old.working_order_id
  AND EXISTS (SELECT 1 FROM ticket_items WHERE working_order_line_id = new.id)
BEGIN
  UPDATE working_orders SET kitchen_ticketed = 1
  WHERE kitchen_ticketed = 0 AND id = new.working_order_id;
  UPDATE working_orders SET kitchen_ticketed = 0
  WHERE kitchen_ticketed = 1 AND id = old.working_order_id
    AND NOT EXISTS (
      SELECT 1 FROM working_order_lines AS line
      JOIN ticket_items AS ticket ON ticket.working_order_line_id = line.id
      WHERE line.working_order_id = old.working_order_id
    );
END;
--> statement-breakpoint
CREATE TRIGGER sections_media_image_fk_insert
BEFORE INSERT ON sections
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'sections_media_image_fk')
  WHERE new.image IS NOT NULL
    AND NOT exists (SELECT 1 FROM media_images WHERE filename = new.image);
END;
--> statement-breakpoint
CREATE TRIGGER sections_media_image_fk_update
BEFORE UPDATE OF image ON sections
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'sections_media_image_fk')
  WHERE new.image IS NOT NULL
    AND NOT exists (SELECT 1 FROM media_images WHERE filename = new.image);
END;
--> statement-breakpoint
CREATE TRIGGER sections_media_image_fk_parent_delete
BEFORE DELETE ON media_images
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'sections_media_image_fk')
  WHERE exists (SELECT 1 FROM sections WHERE image = old.filename);
END;
--> statement-breakpoint
CREATE TRIGGER sections_media_image_fk_parent_rename
BEFORE UPDATE OF filename ON media_images
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'sections_media_image_fk')
  WHERE new.filename IS NOT old.filename
    AND exists (SELECT 1 FROM sections WHERE image = old.filename);
END;
--> statement-breakpoint
CREATE TRIGGER menu_version_images_media_image_fk_insert
BEFORE INSERT ON menu_version_images
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'menu_version_images_media_image_fk')
  WHERE NOT exists (SELECT 1 FROM media_images WHERE filename = new.filename);
END;
--> statement-breakpoint
CREATE TRIGGER products_media_image_fk_insert
BEFORE INSERT ON products
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'products_media_image_fk')
  WHERE new.image IS NOT NULL
    AND NOT exists (SELECT 1 FROM media_images WHERE filename = new.image);
END;
--> statement-breakpoint
CREATE TRIGGER products_media_image_fk_update
BEFORE UPDATE OF image ON products
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'products_media_image_fk')
  WHERE new.image IS NOT NULL
    AND NOT exists (SELECT 1 FROM media_images WHERE filename = new.image);
END;
--> statement-breakpoint
CREATE TRIGGER products_media_image_fk_parent_delete
BEFORE DELETE ON media_images
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'products_media_image_fk')
  WHERE exists (SELECT 1 FROM products WHERE image = old.filename);
END;
--> statement-breakpoint
CREATE TRIGGER products_media_image_fk_parent_rename
BEFORE UPDATE OF filename ON media_images
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'products_media_image_fk')
  WHERE new.filename IS NOT old.filename
    AND exists (SELECT 1 FROM products WHERE image = old.filename);
END;
--> statement-breakpoint
CREATE TRIGGER menu_version_images_media_image_fk_parent_delete
BEFORE DELETE ON media_images
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'menu_version_images_media_image_fk')
  WHERE exists (
    SELECT 1 FROM menu_version_images
    JOIN menu_releases ON menu_releases.version_id = menu_version_images.version_id
    WHERE menu_version_images.filename = old.filename AND menu_releases.state in ('live', 'queued')
  );
END;
--> statement-breakpoint
CREATE TRIGGER menu_version_images_media_image_fk_parent_rename
BEFORE UPDATE OF filename ON media_images
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'menu_version_images_media_image_fk')
  WHERE new.filename IS NOT old.filename AND exists (
    SELECT 1 FROM menu_version_images
    JOIN menu_releases ON menu_releases.version_id = menu_version_images.version_id
    WHERE menu_version_images.filename = old.filename AND menu_releases.state in ('live', 'queued')
  );
END;
--> statement-breakpoint
CREATE TRIGGER section_members_media_image_fk_insert
BEFORE INSERT ON section_members
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'section_members_media_image_fk')
  WHERE new.folder_image IS NOT NULL
    AND NOT exists (
      SELECT 1 FROM media_images WHERE filename = new.folder_image
    );
END;
--> statement-breakpoint
CREATE TRIGGER section_members_media_image_fk_update
BEFORE UPDATE OF folder_image ON section_members
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'section_members_media_image_fk')
  WHERE new.folder_image IS NOT NULL
    AND NOT exists (
      SELECT 1 FROM media_images WHERE filename = new.folder_image
    );
END;
--> statement-breakpoint
CREATE TRIGGER section_members_media_image_fk_parent_delete
BEFORE DELETE ON media_images
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'section_members_media_image_fk')
  WHERE exists (
    SELECT 1 FROM section_members WHERE folder_image = old.filename
  );
END;
--> statement-breakpoint
CREATE TRIGGER section_members_media_image_fk_parent_rename
BEFORE UPDATE OF filename ON media_images
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'section_members_media_image_fk')
  WHERE new.filename IS NOT old.filename
    AND exists (
      SELECT 1 FROM section_members WHERE folder_image = old.filename
    );
END;

--> statement-breakpoint
CREATE TRIGGER settings_venue_invoice_locales_insert
BEFORE INSERT ON settings
FOR EACH ROW
WHEN new.module = 'venue'
  AND (json_type(new.doc, '$.invoiceLocales') IS NOT 'array'
       OR json_array_length(new.doc, '$.invoiceLocales') NOT BETWEEN 1 AND 2)
BEGIN
  SELECT raise(abort, 'settings.invalid');
END;
--> statement-breakpoint
CREATE TRIGGER settings_venue_invoice_locales_update
BEFORE UPDATE OF doc ON settings
FOR EACH ROW
WHEN new.module = 'venue'
  AND (json_type(new.doc, '$.invoiceLocales') IS NOT 'array'
       OR json_array_length(new.doc, '$.invoiceLocales') NOT BETWEEN 1 AND 2)
BEGIN
  SELECT raise(abort, 'settings.invalid');
END;

--> statement-breakpoint
CREATE TRIGGER day_cutover_changes_no_update
BEFORE UPDATE ON day_cutover_changes
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'day start history cannot change');
END;

--> statement-breakpoint
CREATE TRIGGER party_allergy_guests_need_answer_insert
BEFORE INSERT ON party_allergy_guests
WHEN (NEW.party_id IS NOT NULL AND (SELECT allergy_answer FROM parties WHERE id = NEW.party_id) IS NULL)
  OR (NEW.working_order_id IS NOT NULL AND (SELECT allergy_answer FROM working_orders WHERE id = NEW.working_order_id) IS NULL)
BEGIN SELECT RAISE(ABORT, 'an allergic guest needs the party''s answer first'); END;
--> statement-breakpoint
CREATE TRIGGER party_allergy_guests_need_answer_update
BEFORE UPDATE OF party_id, working_order_id ON party_allergy_guests
WHEN (NEW.party_id IS NOT NULL AND (SELECT allergy_answer FROM parties WHERE id = NEW.party_id) IS NULL)
  OR (NEW.working_order_id IS NOT NULL AND (SELECT allergy_answer FROM working_orders WHERE id = NEW.working_order_id) IS NULL)
BEGIN SELECT RAISE(ABORT, 'an allergic guest needs the party''s answer first'); END;

--> statement-breakpoint
CREATE TRIGGER media_blobs_no_update BEFORE UPDATE ON media_blobs
BEGIN
  SELECT RAISE(ABORT, 'media_blobs rows are never changed');
END;

--> statement-breakpoint
CREATE TRIGGER parties_last_bill_number_no_decrease
BEFORE UPDATE OF last_bill_number ON parties
FOR EACH ROW WHEN new.last_bill_number < old.last_bill_number
BEGIN
  SELECT raise(abort, 'a party''s last bill number never goes down');
END;

--> statement-breakpoint
CREATE TRIGGER invoice_series_guard_update BEFORE UPDATE ON invoice_series
WHEN new.id IS NOT old.id OR new.node_id IS NOT old.node_id OR new.code IS NOT old.code
  OR new.purpose IS NOT old.purpose
  OR (old.retired_at IS NOT NULL AND new.retired_at IS NOT old.retired_at)
BEGIN SELECT RAISE(ABORT, 'invoice_series: only retired_at may be set, once'); END;
--> statement-breakpoint
CREATE TRIGGER working_orders_abandoned_clears_bill_discounts
AFTER UPDATE OF status ON working_orders
FOR EACH ROW
WHEN new.status = 'abandoned' AND old.status IS NOT 'abandoned'
BEGIN
  DELETE FROM bill_discounts
  WHERE working_order_id = new.id
     OR line_id IN (SELECT id FROM working_order_lines WHERE working_order_id = new.id);
END;
--> statement-breakpoint
-- Closing a reopening writes its row first, then the bill's status. The latest reopening is the last
-- one written, not the latest dated: the box's clock can step back between two.
CREATE TRIGGER working_orders_reopened_bill_held
BEFORE UPDATE ON working_orders
FOR EACH ROW
WHEN old.status = 'open'
  AND exists (SELECT 1 FROM bill_reopenings WHERE working_order_id = old.id)
BEGIN
  SELECT raise(abort, 'a reopened bill closes only once its reopening is closed')
  WHERE new.status IS NOT old.status
    AND exists (SELECT 1 FROM bill_reopenings WHERE working_order_id = old.id AND closed_at IS NULL);
  SELECT raise(abort, 'a reopened bill goes back to the status and settled time it had')
  WHERE new.status IS NOT old.status
    AND NOT exists (
      SELECT 1 FROM (
        SELECT status_before, settled_at_before FROM bill_reopenings
        WHERE working_order_id = old.id ORDER BY rowid DESC LIMIT 1
      )
      WHERE status_before = new.status AND settled_at_before IS new.settled_at
    );
  SELECT raise(abort, 'a reopened bill keeps its invoice type, customer, party and bill number')
  WHERE new.invoice_type IS NOT old.invoice_type
    OR new.recipient_tax_id IS NOT old.recipient_tax_id
    OR new.recipient_legal_name IS NOT old.recipient_legal_name
    OR new.recipient_address IS NOT old.recipient_address
    OR new.recipient_country_code IS NOT old.recipient_country_code
    OR new.recipient_identifier_type IS NOT old.recipient_identifier_type
    OR new.recipient_identifier_country_code IS NOT old.recipient_identifier_country_code
    -- A bill reopened from a table that has finished may go to another table.
    OR ((new.party_id IS NOT old.party_id OR new.bill_number IS NOT old.bill_number)
      AND NOT (exists (
          SELECT 1 FROM bill_reopenings WHERE working_order_id = old.id
            AND closed_at IS NULL AND party_at_reopening IS NOT NULL)
        AND (old.party_id IS NULL
          OR exists (SELECT 1 FROM parties WHERE id = old.party_id AND state = 'closed'))));
END;
--> statement-breakpoint
CREATE TRIGGER tenders_reject_reopened_bill
BEFORE INSERT ON tenders
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'a reopened bill''s sale takes no tender or settlement')
  WHERE exists (
    SELECT 1 FROM sales
    JOIN bill_reopenings ON bill_reopenings.working_order_id = sales.working_order_id
    WHERE sales.id = new.sale_id AND bill_reopenings.closed_at IS NULL
  );
END;
--> statement-breakpoint
CREATE TRIGGER sale_settlements_reject_reopened_bill
BEFORE INSERT ON sale_settlements
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'a reopened bill''s sale takes no tender or settlement')
  WHERE exists (
    SELECT 1 FROM sales
    JOIN bill_reopenings ON bill_reopenings.working_order_id = sales.working_order_id
    WHERE sales.id = new.sale_id AND bill_reopenings.closed_at IS NULL
  );
END;
--> statement-breakpoint
-- A reopening row is never corrected, so it is checked when written, before the bill goes to open,
-- and is never written already closed. It names a version, restated by nothing, of the invoice a
-- correction of the bill's receipt is filed against
-- (`correctionTargetFor`, in packages/core/src/correction-target.ts).
CREATE TRIGGER bill_reopenings_check_insert
BEFORE INSERT ON bill_reopenings
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'a bill reopening records the closed bill and the invoice that stands for it')
  WHERE new.closed_at IS NOT NULL OR NOT exists (
    SELECT 1 FROM working_orders
    JOIN sales AS receipt ON receipt.working_order_id = working_orders.id
    -- Match standingDocumentId for both choices, including an old box that returned last.
    LEFT JOIN sale_reissues AS link ON link.invoice_sale_id = (
      SELECT v.id FROM sale_reissues l JOIN sales v ON v.id = l.invoice_sale_id
      WHERE l.original_sale_id = receipt.id
      ORDER BY (SELECT max(h.rowid) FROM handover_activations h WHERE h.source_node_id = v.node_id)
        DESC NULLS FIRST, v.rowid DESC LIMIT 1)
    LEFT JOIN sales AS replacement ON replacement.id = (
      SELECT v.id FROM sales v
      WHERE v.corrects_sale_id = coalesce(link.invoice_sale_id, receipt.id) AND v.replaces_original = 1
      ORDER BY (SELECT max(h.rowid) FROM handover_activations h WHERE h.source_node_id = v.node_id)
        DESC NULLS FIRST, v.rowid DESC LIMIT 1)
    JOIN sales AS version ON version.id = new.reopened_version_id
      AND coalesce(replacement.id, link.invoice_sale_id, receipt.id)
        = CASE WHEN version.restates_sale_id IS NULL THEN version.id ELSE version.corrects_sale_id END
    WHERE working_orders.id = new.working_order_id
      AND working_orders.status = new.status_before
      AND working_orders.settled_at IS new.settled_at_before
      AND NOT exists (SELECT 1 FROM sales WHERE restates_sale_id = version.id)
  );
END;
--> statement-breakpoint
-- A close names no sale but a correction of the reopened version's invoice, by differences or
-- restating that version.
CREATE TRIGGER bill_reopenings_guard_update
BEFORE UPDATE ON bill_reopenings
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'a bill reopening cannot make that change')
  WHERE old.closed_at IS NOT NULL
    OR new.id IS NOT old.id
    OR new.working_order_id IS NOT old.working_order_id
    OR new.reopened_at IS NOT old.reopened_at
    OR new.reopened_by IS NOT old.reopened_by
    OR new.reopened_by_close IS NOT old.reopened_by_close
    OR new.authorized_by IS NOT old.authorized_by
    OR new.approved_on_device_id IS NOT old.approved_on_device_id
    OR new.approved_in_session_id IS NOT old.approved_in_session_id
    OR new.party_at_reopening IS NOT old.party_at_reopening
    OR new.status_before IS NOT old.status_before
    OR new.settled_at_before IS NOT old.settled_at_before
    OR new.reopened_version_id IS NOT old.reopened_version_id
    OR (new.corrective_sale_id IS NOT NULL AND NOT exists (
      SELECT 1 FROM sales AS corrective
      JOIN sales AS version ON version.id = old.reopened_version_id
      WHERE corrective.id = new.corrective_sale_id
        AND corrective.corrects_sale_id
          = CASE WHEN version.restates_sale_id IS NULL THEN version.id ELSE version.corrects_sale_id END
        AND corrective.replaces_original = 0
        AND (corrective.restates_sale_id IS NULL OR corrective.restates_sale_id = version.id)
    ));
END;
--> statement-breakpoint
CREATE TRIGGER bill_reopenings_no_delete
BEFORE DELETE ON bill_reopenings
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'a bill reopening is never deleted');
END;
--> statement-breakpoint
CREATE TRIGGER reopening_take_offs_guard_update
BEFORE UPDATE ON reopening_take_offs
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'a take-off is only marked put back, once')
  WHERE old.put_back_at IS NOT NULL
    OR new.put_back_at IS NULL
    OR new.record_id IS NOT old.record_id
    OR new.reopening_id IS NOT old.reopening_id
    OR new."before" IS NOT old."before"
    OR new.can_put_back IS NOT old.can_put_back;
END;
--> statement-breakpoint
CREATE TRIGGER reopening_take_offs_no_delete
BEFORE DELETE ON reopening_take_offs
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'a take-off is never deleted');
END;
--> statement-breakpoint
-- A translation whose own text stays while another language's text changes keeps the old names it was
-- last right beside. A row that is there already keeps its older names and only gains the languages it
-- lacks. A map that is not valid JSON is skipped, so no name's save is refused here.
CREATE TRIGGER products_translation_sources_update
AFTER UPDATE OF customer_name ON products
FOR EACH ROW
WHEN new.customer_name IS NOT old.customer_name
  AND json_valid(coalesce(old.customer_name, '{}')) AND json_valid(coalesce(new.customer_name, '{}'))
BEGIN
  DELETE FROM translation_sources
  WHERE kind = 'product' AND item_id = new.id AND field = 'name'
    AND CASE WHEN json_valid(made_from) THEN NOT EXISTS (
      SELECT 1 FROM json_each(new.customer_name) AS now
      JOIN json_each(old.customer_name) AS was ON was.key = now.key AND was.value = now.value
      JOIN json_each(made_from) AS made ON made.key = now.key AND made.value = now.value
      WHERE now.key = language
    ) ELSE 1 END;
  INSERT INTO translation_sources (kind, item_id, field, language, made_from)
  SELECT 'product', new.id, 'name', kept.key, before.names
  FROM (
    SELECT json_group_object(key, value) AS names FROM json_each(old.customer_name)
    WHERE typeof(key) = 'text' AND type = 'text' AND trim(value) <> ''
  ) AS before
  JOIN json_each(before.names) AS kept
  JOIN json_each(new.customer_name) AS now ON now.key = kept.key AND now.value = kept.value
  WHERE EXISTS (
    SELECT key, value FROM json_each(before.names)
    EXCEPT SELECT key, value FROM json_each(new.customer_name)
  )
  ON CONFLICT (kind, item_id, field, language) DO UPDATE
    SET made_from = json_patch(excluded.made_from, translation_sources.made_from)
    WHERE EXISTS (
      SELECT key FROM json_each(excluded.made_from)
      EXCEPT SELECT key FROM json_each(translation_sources.made_from)
    );
END;
--> statement-breakpoint
CREATE TRIGGER option_lists_translation_sources_update
AFTER UPDATE OF customer_name ON option_lists
FOR EACH ROW
WHEN new.customer_name IS NOT old.customer_name
  AND json_valid(coalesce(old.customer_name, '{}')) AND json_valid(coalesce(new.customer_name, '{}'))
BEGIN
  DELETE FROM translation_sources
  WHERE kind = 'option_list' AND item_id = new.id AND field = 'name'
    AND CASE WHEN json_valid(made_from) THEN NOT EXISTS (
      SELECT 1 FROM json_each(new.customer_name) AS now
      JOIN json_each(old.customer_name) AS was ON was.key = now.key AND was.value = now.value
      JOIN json_each(made_from) AS made ON made.key = now.key AND made.value = now.value
      WHERE now.key = language
    ) ELSE 1 END;
  INSERT INTO translation_sources (kind, item_id, field, language, made_from)
  SELECT 'option_list', new.id, 'name', kept.key, before.names
  FROM (
    SELECT json_group_object(key, value) AS names FROM json_each(old.customer_name)
    WHERE typeof(key) = 'text' AND type = 'text' AND trim(value) <> ''
  ) AS before
  JOIN json_each(before.names) AS kept
  JOIN json_each(new.customer_name) AS now ON now.key = kept.key AND now.value = kept.value
  WHERE EXISTS (
    SELECT key, value FROM json_each(before.names)
    EXCEPT SELECT key, value FROM json_each(new.customer_name)
  )
  ON CONFLICT (kind, item_id, field, language) DO UPDATE
    SET made_from = json_patch(excluded.made_from, translation_sources.made_from)
    WHERE EXISTS (
      SELECT key FROM json_each(excluded.made_from)
      EXCEPT SELECT key FROM json_each(translation_sources.made_from)
    );
END;
--> statement-breakpoint
CREATE TRIGGER option_lists_translation_sources_delete
AFTER DELETE ON option_lists
FOR EACH ROW
BEGIN
  DELETE FROM translation_sources WHERE kind = 'option_list' AND item_id = old.id;
END;
--> statement-breakpoint
CREATE TRIGGER option_labels_translation_sources_update
AFTER UPDATE OF customer_name ON option_labels
FOR EACH ROW
WHEN new.customer_name IS NOT old.customer_name
  AND json_valid(coalesce(old.customer_name, '{}')) AND json_valid(coalesce(new.customer_name, '{}'))
BEGIN
  DELETE FROM translation_sources
  WHERE kind = 'option_label' AND item_id = new.id AND field = 'name'
    AND CASE WHEN json_valid(made_from) THEN NOT EXISTS (
      SELECT 1 FROM json_each(new.customer_name) AS now
      JOIN json_each(old.customer_name) AS was ON was.key = now.key AND was.value = now.value
      JOIN json_each(made_from) AS made ON made.key = now.key AND made.value = now.value
      WHERE now.key = language
    ) ELSE 1 END;
  INSERT INTO translation_sources (kind, item_id, field, language, made_from)
  SELECT 'option_label', new.id, 'name', kept.key, before.names
  FROM (
    SELECT json_group_object(key, value) AS names FROM json_each(old.customer_name)
    WHERE typeof(key) = 'text' AND type = 'text' AND trim(value) <> ''
  ) AS before
  JOIN json_each(before.names) AS kept
  JOIN json_each(new.customer_name) AS now ON now.key = kept.key AND now.value = kept.value
  WHERE EXISTS (
    SELECT key, value FROM json_each(before.names)
    EXCEPT SELECT key, value FROM json_each(new.customer_name)
  )
  ON CONFLICT (kind, item_id, field, language) DO UPDATE
    SET made_from = json_patch(excluded.made_from, translation_sources.made_from)
    WHERE EXISTS (
      SELECT key FROM json_each(excluded.made_from)
      EXCEPT SELECT key FROM json_each(translation_sources.made_from)
    );
END;
--> statement-breakpoint
CREATE TRIGGER option_labels_translation_sources_delete
AFTER DELETE ON option_labels
FOR EACH ROW
BEGIN
  DELETE FROM translation_sources WHERE kind = 'option_label' AND item_id = old.id;
END;
--> statement-breakpoint
CREATE TRIGGER extra_lists_translation_sources_update
AFTER UPDATE OF customer_name ON extra_lists
FOR EACH ROW
WHEN new.customer_name IS NOT old.customer_name
  AND json_valid(coalesce(old.customer_name, '{}')) AND json_valid(coalesce(new.customer_name, '{}'))
BEGIN
  DELETE FROM translation_sources
  WHERE kind = 'extra_list' AND item_id = new.id AND field = 'name'
    AND CASE WHEN json_valid(made_from) THEN NOT EXISTS (
      SELECT 1 FROM json_each(new.customer_name) AS now
      JOIN json_each(old.customer_name) AS was ON was.key = now.key AND was.value = now.value
      JOIN json_each(made_from) AS made ON made.key = now.key AND made.value = now.value
      WHERE now.key = language
    ) ELSE 1 END;
  INSERT INTO translation_sources (kind, item_id, field, language, made_from)
  SELECT 'extra_list', new.id, 'name', kept.key, before.names
  FROM (
    SELECT json_group_object(key, value) AS names FROM json_each(old.customer_name)
    WHERE typeof(key) = 'text' AND type = 'text' AND trim(value) <> ''
  ) AS before
  JOIN json_each(before.names) AS kept
  JOIN json_each(new.customer_name) AS now ON now.key = kept.key AND now.value = kept.value
  WHERE EXISTS (
    SELECT key, value FROM json_each(before.names)
    EXCEPT SELECT key, value FROM json_each(new.customer_name)
  )
  ON CONFLICT (kind, item_id, field, language) DO UPDATE
    SET made_from = json_patch(excluded.made_from, translation_sources.made_from)
    WHERE EXISTS (
      SELECT key FROM json_each(excluded.made_from)
      EXCEPT SELECT key FROM json_each(translation_sources.made_from)
    );
END;
--> statement-breakpoint
CREATE TRIGGER extra_lists_translation_sources_delete
AFTER DELETE ON extra_lists
FOR EACH ROW
BEGIN
  DELETE FROM translation_sources WHERE kind = 'extra_list' AND item_id = old.id;
END;
--> statement-breakpoint
CREATE TRIGGER sections_translation_sources_update
AFTER UPDATE OF names ON sections
FOR EACH ROW
WHEN new.names IS NOT old.names
  AND json_valid(coalesce(old.names, '{}')) AND json_valid(coalesce(new.names, '{}'))
BEGIN
  DELETE FROM translation_sources
  WHERE kind = 'section' AND item_id = new.id AND field = 'name'
    AND CASE WHEN json_valid(made_from) THEN NOT EXISTS (
      SELECT 1 FROM json_each(new.names) AS now
      JOIN json_each(old.names) AS was ON was.key = now.key AND was.value = now.value
      JOIN json_each(made_from) AS made ON made.key = now.key AND made.value = now.value
      WHERE now.key = language
    ) ELSE 1 END;
  INSERT INTO translation_sources (kind, item_id, field, language, made_from)
  SELECT 'section', new.id, 'name', kept.key, before.names
  FROM (
    SELECT json_group_object(key, value) AS names FROM json_each(old.names)
    WHERE typeof(key) = 'text' AND type = 'text' AND trim(value) <> ''
  ) AS before
  JOIN json_each(before.names) AS kept
  JOIN json_each(new.names) AS now ON now.key = kept.key AND now.value = kept.value
  WHERE EXISTS (
    SELECT key, value FROM json_each(before.names)
    EXCEPT SELECT key, value FROM json_each(new.names)
  )
  ON CONFLICT (kind, item_id, field, language) DO UPDATE
    SET made_from = json_patch(excluded.made_from, translation_sources.made_from)
    WHERE EXISTS (
      SELECT key FROM json_each(excluded.made_from)
      EXCEPT SELECT key FROM json_each(translation_sources.made_from)
    );
END;
--> statement-breakpoint
CREATE TRIGGER sections_translation_sources_delete
AFTER DELETE ON sections
FOR EACH ROW
BEGIN
  DELETE FROM translation_sources WHERE kind = 'section' AND item_id = old.id;
END;
--> statement-breakpoint
CREATE TRIGGER section_members_translation_sources_update
AFTER UPDATE OF folder_names ON section_members
FOR EACH ROW
WHEN new.folder_names IS NOT old.folder_names
  AND json_valid(coalesce(old.folder_names, '{}')) AND json_valid(coalesce(new.folder_names, '{}'))
BEGIN
  DELETE FROM translation_sources
  WHERE kind = 'included_menu' AND item_id = new.id AND field = 'name'
    AND CASE WHEN json_valid(made_from) THEN NOT EXISTS (
      SELECT 1 FROM json_each(new.folder_names) AS now
      JOIN json_each(old.folder_names) AS was ON was.key = now.key AND was.value = now.value
      JOIN json_each(made_from) AS made ON made.key = now.key AND made.value = now.value
      WHERE now.key = language
    ) ELSE 1 END;
  INSERT INTO translation_sources (kind, item_id, field, language, made_from)
  SELECT 'included_menu', new.id, 'name', kept.key, before.names
  FROM (
    SELECT json_group_object(key, value) AS names FROM json_each(old.folder_names)
    WHERE typeof(key) = 'text' AND type = 'text' AND trim(value) <> ''
  ) AS before
  JOIN json_each(before.names) AS kept
  JOIN json_each(new.folder_names) AS now ON now.key = kept.key AND now.value = kept.value
  WHERE EXISTS (
    SELECT key, value FROM json_each(before.names)
    EXCEPT SELECT key, value FROM json_each(new.folder_names)
  )
  ON CONFLICT (kind, item_id, field, language) DO UPDATE
    SET made_from = json_patch(excluded.made_from, translation_sources.made_from)
    WHERE EXISTS (
      SELECT key FROM json_each(excluded.made_from)
      EXCEPT SELECT key FROM json_each(translation_sources.made_from)
    );
END;
--> statement-breakpoint
-- Saving a menu deletes its members and adds them again under the same ids, so the delete keeps the
-- old names for the languages the add may leave as they were.
CREATE TRIGGER section_members_translation_sources_delete
AFTER DELETE ON section_members
FOR EACH ROW
WHEN old.folder_names IS NOT NULL AND json_valid(old.folder_names)
BEGIN
  DELETE FROM translation_sources
  WHERE kind = 'included_menu' AND item_id = old.id AND field = 'name'
    AND CASE WHEN json_valid(made_from) THEN NOT EXISTS (
      SELECT 1 FROM json_each(old.folder_names) AS was
      JOIN json_each(made_from) AS made ON made.key = was.key AND made.value = was.value
      WHERE was.key = language
    ) ELSE 1 END;
  INSERT INTO translation_sources (kind, item_id, field, language, made_from)
  SELECT 'included_menu', old.id, 'name', kept.key, before.names
  FROM (
    SELECT json_group_object(key, value) AS names FROM json_each(old.folder_names)
    WHERE typeof(key) = 'text' AND type = 'text' AND trim(value) <> ''
  ) AS before
  JOIN json_each(before.names) AS kept
  WHERE true
  ON CONFLICT (kind, item_id, field, language) DO UPDATE
    SET made_from = json_patch(excluded.made_from, translation_sources.made_from)
    WHERE EXISTS (
      SELECT key FROM json_each(excluded.made_from)
      EXCEPT SELECT key FROM json_each(translation_sources.made_from)
    );
END;
--> statement-breakpoint
CREATE TRIGGER units_translation_sources_update
AFTER UPDATE OF name ON units
FOR EACH ROW
WHEN new.name IS NOT old.name
  AND json_valid(coalesce(old.name, '{}')) AND json_valid(coalesce(new.name, '{}'))
BEGIN
  DELETE FROM translation_sources
  WHERE kind = 'unit' AND item_id = new.id AND field = 'name'
    AND CASE WHEN json_valid(made_from) THEN NOT EXISTS (
      SELECT 1 FROM json_each(new.name) AS now
      JOIN json_each(old.name) AS was ON was.key = now.key AND was.value = now.value
      JOIN json_each(made_from) AS made ON made.key = now.key AND made.value = now.value
      WHERE now.key = language
    ) ELSE 1 END;
  INSERT INTO translation_sources (kind, item_id, field, language, made_from)
  SELECT 'unit', new.id, 'name', kept.key, before.names
  FROM (
    SELECT json_group_object(key, value) AS names FROM json_each(old.name)
    WHERE typeof(key) = 'text' AND type = 'text' AND trim(value) <> ''
  ) AS before
  JOIN json_each(before.names) AS kept
  JOIN json_each(new.name) AS now ON now.key = kept.key AND now.value = kept.value
  WHERE EXISTS (
    SELECT key, value FROM json_each(before.names)
    EXCEPT SELECT key, value FROM json_each(new.name)
  )
  ON CONFLICT (kind, item_id, field, language) DO UPDATE
    SET made_from = json_patch(excluded.made_from, translation_sources.made_from)
    WHERE EXISTS (
      SELECT key FROM json_each(excluded.made_from)
      EXCEPT SELECT key FROM json_each(translation_sources.made_from)
    );
END;
--> statement-breakpoint
CREATE TRIGGER units_abbreviation_translation_sources_update
AFTER UPDATE OF abbreviation ON units
FOR EACH ROW
WHEN new.abbreviation IS NOT old.abbreviation
  AND json_valid(coalesce(old.abbreviation, '{}')) AND json_valid(coalesce(new.abbreviation, '{}'))
BEGIN
  DELETE FROM translation_sources
  WHERE kind = 'unit' AND item_id = new.id AND field = 'abbreviation'
    AND CASE WHEN json_valid(made_from) THEN NOT EXISTS (
      SELECT 1 FROM json_each(new.abbreviation) AS now
      JOIN json_each(old.abbreviation) AS was ON was.key = now.key AND was.value = now.value
      JOIN json_each(made_from) AS made ON made.key = now.key AND made.value = now.value
      WHERE now.key = language
    ) ELSE 1 END;
  INSERT INTO translation_sources (kind, item_id, field, language, made_from)
  SELECT 'unit', new.id, 'abbreviation', kept.key, before.names
  FROM (
    SELECT json_group_object(key, value) AS names FROM json_each(old.abbreviation)
    WHERE typeof(key) = 'text' AND type = 'text' AND trim(value) <> ''
  ) AS before
  JOIN json_each(before.names) AS kept
  JOIN json_each(new.abbreviation) AS now ON now.key = kept.key AND now.value = kept.value
  WHERE EXISTS (
    SELECT key, value FROM json_each(before.names)
    EXCEPT SELECT key, value FROM json_each(new.abbreviation)
  )
  ON CONFLICT (kind, item_id, field, language) DO UPDATE
    SET made_from = json_patch(excluded.made_from, translation_sources.made_from)
    WHERE EXISTS (
      SELECT key FROM json_each(excluded.made_from)
      EXCEPT SELECT key FROM json_each(translation_sources.made_from)
    );
END;
--> statement-breakpoint
CREATE TRIGGER units_translation_sources_delete
AFTER DELETE ON units
FOR EACH ROW
BEGIN
  DELETE FROM translation_sources WHERE kind = 'unit' AND item_id = old.id;
END;
--> statement-breakpoint
CREATE TRIGGER kitchen_courses_translation_sources_update
AFTER UPDATE OF customer_names ON kitchen_courses
FOR EACH ROW
WHEN new.customer_names IS NOT old.customer_names
  AND json_valid(coalesce(old.customer_names, '{}')) AND json_valid(coalesce(new.customer_names, '{}'))
BEGIN
  DELETE FROM translation_sources
  WHERE kind = 'course' AND item_id = new.id AND field = 'name'
    AND CASE WHEN json_valid(made_from) THEN NOT EXISTS (
      SELECT 1 FROM json_each(new.customer_names) AS now
      JOIN json_each(old.customer_names) AS was ON was.key = now.key AND was.value = now.value
      JOIN json_each(made_from) AS made ON made.key = now.key AND made.value = now.value
      WHERE now.key = language
    ) ELSE 1 END;
  INSERT INTO translation_sources (kind, item_id, field, language, made_from)
  SELECT 'course', new.id, 'name', kept.key, before.names
  FROM (
    SELECT json_group_object(key, value) AS names FROM json_each(old.customer_names)
    WHERE typeof(key) = 'text' AND type = 'text' AND trim(value) <> ''
  ) AS before
  JOIN json_each(before.names) AS kept
  JOIN json_each(new.customer_names) AS now ON now.key = kept.key AND now.value = kept.value
  WHERE EXISTS (
    SELECT key, value FROM json_each(before.names)
    EXCEPT SELECT key, value FROM json_each(new.customer_names)
  )
  ON CONFLICT (kind, item_id, field, language) DO UPDATE
    SET made_from = json_patch(excluded.made_from, translation_sources.made_from)
    WHERE EXISTS (
      SELECT key FROM json_each(excluded.made_from)
      EXCEPT SELECT key FROM json_each(translation_sources.made_from)
    );
END;
--> statement-breakpoint
CREATE TRIGGER kitchen_courses_translation_sources_delete
AFTER DELETE ON kitchen_courses
FOR EACH ROW
BEGIN
  DELETE FROM translation_sources WHERE kind = 'course' AND item_id = old.id;
END;
--> statement-breakpoint
CREATE TRIGGER media_images_translation_sources_update
AFTER UPDATE OF names ON media_images
FOR EACH ROW
WHEN new.names IS NOT old.names
  AND json_valid(coalesce(old.names, '{}')) AND json_valid(coalesce(new.names, '{}'))
BEGIN
  DELETE FROM translation_sources
  WHERE kind = 'image' AND item_id = new.id AND field = 'name'
    AND CASE WHEN json_valid(made_from) THEN NOT EXISTS (
      SELECT 1 FROM json_each(new.names) AS now
      JOIN json_each(old.names) AS was ON was.key = now.key AND was.value = now.value
      JOIN json_each(made_from) AS made ON made.key = now.key AND made.value = now.value
      WHERE now.key = language
    ) ELSE 1 END;
  INSERT INTO translation_sources (kind, item_id, field, language, made_from)
  SELECT 'image', new.id, 'name', kept.key, before.names
  FROM (
    SELECT json_group_object(key, value) AS names FROM json_each(old.names)
    WHERE typeof(key) = 'text' AND type = 'text' AND trim(value) <> ''
  ) AS before
  JOIN json_each(before.names) AS kept
  JOIN json_each(new.names) AS now ON now.key = kept.key AND now.value = kept.value
  WHERE EXISTS (
    SELECT key, value FROM json_each(before.names)
    EXCEPT SELECT key, value FROM json_each(new.names)
  )
  ON CONFLICT (kind, item_id, field, language) DO UPDATE
    SET made_from = json_patch(excluded.made_from, translation_sources.made_from)
    WHERE EXISTS (
      SELECT key FROM json_each(excluded.made_from)
      EXCEPT SELECT key FROM json_each(translation_sources.made_from)
    );
END;
--> statement-breakpoint
CREATE TRIGGER media_images_translation_sources_delete
AFTER DELETE ON media_images
FOR EACH ROW
BEGIN
  DELETE FROM translation_sources WHERE kind = 'image' AND item_id = old.id;
END;
--> statement-breakpoint
CREATE TRIGGER adjustment_reasons_translation_sources_update
AFTER UPDATE OF names ON adjustment_reasons
FOR EACH ROW
WHEN new.names IS NOT old.names
  AND json_valid(coalesce(old.names, '{}')) AND json_valid(coalesce(new.names, '{}'))
BEGIN
  DELETE FROM translation_sources
  WHERE kind = 'adjustment_reason' AND item_id = new.id AND field = 'name'
    AND CASE WHEN json_valid(made_from) THEN NOT EXISTS (
      SELECT 1 FROM json_each(new.names) AS now
      JOIN json_each(old.names) AS was ON was.key = now.key AND was.value = now.value
      JOIN json_each(made_from) AS made ON made.key = now.key AND made.value = now.value
      WHERE now.key = language
    ) ELSE 1 END;
  INSERT INTO translation_sources (kind, item_id, field, language, made_from)
  SELECT 'adjustment_reason', new.id, 'name', kept.key, before.names
  FROM (
    SELECT json_group_object(key, value) AS names FROM json_each(old.names)
    WHERE typeof(key) = 'text' AND type = 'text' AND trim(value) <> ''
  ) AS before
  JOIN json_each(before.names) AS kept
  JOIN json_each(new.names) AS now ON now.key = kept.key AND now.value = kept.value
  WHERE EXISTS (
    SELECT key, value FROM json_each(before.names)
    EXCEPT SELECT key, value FROM json_each(new.names)
  )
  ON CONFLICT (kind, item_id, field, language) DO UPDATE
    SET made_from = json_patch(excluded.made_from, translation_sources.made_from)
    WHERE EXISTS (
      SELECT key FROM json_each(excluded.made_from)
      EXCEPT SELECT key FROM json_each(translation_sources.made_from)
    );
END;
--> statement-breakpoint
CREATE TRIGGER adjustment_reasons_translation_sources_delete
AFTER DELETE ON adjustment_reasons
FOR EACH ROW
BEGIN
  DELETE FROM translation_sources WHERE kind = 'adjustment_reason' AND item_id = old.id;
END;
