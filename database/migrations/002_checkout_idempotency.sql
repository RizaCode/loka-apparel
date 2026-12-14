USE loka_apparel;

ALTER TABLE orders
    ADD COLUMN idempotency_key VARCHAR(64) NULL,
    ADD UNIQUE INDEX uq_orders_idempotency_key (idempotency_key);
