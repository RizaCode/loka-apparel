USE loka_apparel;

ALTER TABLE orders
    ADD COLUMN customer_name VARCHAR(150) NULL,
    ADD COLUMN customer_email VARCHAR(254) NULL,
    ADD COLUMN customer_phone VARCHAR(30) NULL,
    ADD COLUMN shipping_address TEXT NULL;

UPDATE orders o
JOIN customers c ON c.id = o.customer_id
SET o.customer_name = c.name,
    o.customer_email = c.email,
    o.customer_phone = c.phone,
    o.shipping_address = c.address;

ALTER TABLE orders
    MODIFY COLUMN customer_name VARCHAR(150) NOT NULL,
    MODIFY COLUMN customer_email VARCHAR(254) NOT NULL,
    MODIFY COLUMN customer_phone VARCHAR(30) NOT NULL,
    MODIFY COLUMN shipping_address TEXT NOT NULL;
