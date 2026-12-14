USE loka_apparel;

ALTER TABLE orders
    ADD COLUMN payment_method ENUM('bank_transfer','e_wallet','cash_on_delivery','other')
        NOT NULL DEFAULT 'bank_transfer',
    ADD COLUMN payment_status ENUM('unpaid','paid','partially_refunded','refunded') NOT NULL DEFAULT 'unpaid',
    ADD COLUMN payment_reference VARCHAR(100) NULL,
    ADD COLUMN refunded_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00;

UPDATE orders SET refunded_amount = total_amount WHERE payment_status = 'refunded';

ALTER TABLE orders
    ADD CONSTRAINT chk_order_refund CHECK (
        (payment_status IN ('unpaid','paid') AND refunded_amount = 0) OR
        (payment_status = 'partially_refunded' AND refunded_amount > 0 AND refunded_amount < total_amount) OR
        (payment_status = 'refunded' AND refunded_amount = total_amount)
    );

CREATE TABLE IF NOT EXISTS order_status_history (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    order_id INT UNSIGNED NOT NULL,
    previous_status ENUM('pending','processing','shipped','completed','cancelled') NOT NULL,
    new_status ENUM('pending','processing','shipped','completed','cancelled') NOT NULL,
    changed_by INT,
    changed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_history_order FOREIGN KEY (order_id) REFERENCES orders(id),
    CONSTRAINT fk_history_admin FOREIGN KEY (changed_by) REFERENCES admins(id) ON DELETE SET NULL,
    INDEX idx_history_order_changed (order_id, changed_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS app_sessions (
    session_id VARCHAR(128) PRIMARY KEY,
    expires_at BIGINT UNSIGNED NOT NULL,
    data MEDIUMTEXT NOT NULL,
    INDEX idx_session_expiry (expires_at)
) ENGINE=InnoDB;
