const test = require('node:test');
const assert = require('node:assert/strict');
const pool = require('../src/config/database');
const orderController = require('../src/controllers/orderController');

function responseRecorder() {
    return {
        statusCode: 200,
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(body) {
            this.body = body;
            return this;
        }
    };
}

test('cancelling an order restores its reserved stock and records the change', async () => {
    const originalGetConnection = pool.getConnection;
    const statements = [];
    pool.getConnection = async () => ({
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => {},
        release: () => {},
        execute: async (sql, params) => {
            if (sql.includes('SELECT id, status FROM orders')) {
                return [[{ id: 8, status: 'pending' }], []];
            }
            if (sql.includes('SELECT product_id, quantity') && sql.includes('FROM order_items')) {
                return [[{ product_id: 3, quantity: 2 }], []];
            }
            statements.push({ sql, params });
            return [{ affectedRows: 1 }, []];
        }
    });

    try {
        const response = responseRecorder();
        await orderController.updateOrderStatus({
            params: { id: '8' },
            body: { status: 'cancelled' },
            session: { admin: { id: 4 } }
        }, response);

        assert.equal(response.statusCode, 200);
        assert.ok(statements.some(statement =>
            statement.sql.includes('UPDATE products SET stock = stock + ?') &&
            statement.params[0] === 2 &&
            statement.params[1] === 3
        ));
        assert.ok(statements.some(statement =>
            statement.sql.includes('INSERT INTO order_status_history') &&
            statement.params[3] === 4
        ));
    } finally {
        pool.getConnection = originalGetConnection;
    }
});

test('checkout rejects a phone number without enough digits', async () => {
    const response = responseRecorder();
    await orderController.createOrder({
        get: () => 'checkout-key-test-1234',
        body: {
            customer: {
                name: 'Customer',
                email: 'customer@example.com',
                phone: '      ',
                address: 'Street'
            },
            items: [{ product_id: 1, quantity: 1 }]
        }
    }, response);

    assert.equal(response.statusCode, 400);
});

test('checkout requires a valid idempotency key', async () => {
    const response = responseRecorder();
    await orderController.createOrder({
        get: () => undefined,
        body: {}
    }, response);

    assert.equal(response.statusCode, 400);
    assert.match(response.body.message, /idempotensi/);
});

test('checkout retry returns the existing order without touching stock', async () => {
    const originalGetConnection = pool.getConnection;
    let rolledBack = false;
    let writesAttempted = false;
    pool.getConnection = async () => ({
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => { rolledBack = true; },
        release: () => {},
        execute: async sql => {
            if (sql.includes('WHERE idempotency_key = ?')) {
                return [[{
                    id: 21,
                    customer_id: 7,
                    order_code: 'LOKA-ORDER-21',
                    total_amount: '2500.00',
                    status: 'pending',
                    payment_method: 'bank_transfer',
                    payment_status: 'unpaid'
                }], []];
            }
            if (sql.includes('FROM order_items')) {
                return [[{
                    product_id: 4,
                    product_name: 'T-Shirt',
                    quantity: 1,
                    unit_price: '2500.00',
                    line_total: '2500.00'
                }], []];
            }
            writesAttempted = true;
            return [{ affectedRows: 1 }, []];
        }
    });

    try {
        const response = responseRecorder();
        await orderController.createOrder({
            get: () => 'checkout-key-retry-123456',
            body: {
                customer: {
                    name: 'Customer',
                    email: 'customer@example.com',
                    phone: '12345678',
                    address: 'Street'
                },
                items: [{ product_id: 4, quantity: 1 }]
            }
        }, response);

        assert.equal(response.statusCode, 200);
        assert.equal(response.body.data.order_code, 'LOKA-ORDER-21');
        assert.equal(rolledBack, true);
        assert.equal(writesAttempted, false);
    } finally {
        pool.getConnection = originalGetConnection;
    }
});

test('new orders persist customer details as immutable order snapshots', async () => {
    const originalGetConnection = pool.getConnection;
    let orderInsert;
    pool.getConnection = async () => ({
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => {},
        release: () => {},
        execute: async (sql, params) => {
            if (sql.includes('WHERE idempotency_key = ?')) return [[], []];
            if (sql.includes('INSERT INTO customers')) return [{ insertId: 5 }, []];
            if (sql.includes('FROM products') && sql.includes('FOR UPDATE')) {
                return [[{ id: 2, name: 'T-Shirt', price: '100.00', stock: 3 }], []];
            }
            if (sql.includes('INSERT INTO orders')) {
                orderInsert = { sql, params };
                return [{ insertId: 15 }, []];
            }
            return [{ affectedRows: 1 }, []];
        }
    });

    try {
        const response = responseRecorder();
        await orderController.createOrder({
            get: () => 'snapshot-order-key-123456',
            body: {
                customer: {
                    name: ' Ada ',
                    email: 'ADA@example.com',
                    phone: '12345678',
                    address: 'Old address'
                },
                items: [{ product_id: 2, quantity: 1 }]
            }
        }, response);

        assert.equal(response.statusCode, 201);
        assert.match(orderInsert.sql, /customer_name, customer_email, customer_phone, shipping_address/);
        assert.deepEqual(orderInsert.params.slice(0, 5), [
            5,
            'Ada',
            'ada@example.com',
            '12345678',
            'Old address'
        ]);
    } finally {
        pool.getConnection = originalGetConnection;
    }
});

test('order detail reads the saved customer snapshot, not mutable customer data', async () => {
    const originalQuery = pool.query;
    pool.query = async (sql, params) => {
        if (sql.includes('FROM orders o')) {
            assert.equal(params[0], '34');
            assert.doesNotMatch(sql, /JOIN customers/);
            return [[{
                id: 34,
                customer_name: 'Old Name',
                customer_email: 'old@example.com',
                customer_phone: '12345678',
                customer_address: 'Old address'
            }], []];
        }
        return [[], []];
    };

    try {
        const response = responseRecorder();
        await orderController.getOrderById({ params: { id: '34' } }, response);
        assert.equal(response.statusCode, 200);
        assert.equal(response.body.data.customer_name, 'Old Name');
        assert.equal(response.body.data.customer_address, 'Old address');
    } finally {
        pool.query = originalQuery;
    }
});

test('partial payment refund stores the cumulative refunded amount', async () => {
    const originalGetConnection = pool.getConnection;
    let updateParameters;
    pool.getConnection = async () => ({
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => {},
        release: () => {},
        execute: async (sql, params) => {
            if (sql.includes('SELECT payment_status, refunded_amount, total_amount')) {
                return [[{
                    payment_status: 'paid',
                    refunded_amount: '0.00',
                    total_amount: '100.00'
                }], []];
            }
            updateParameters = params;
            return [{ affectedRows: 1 }, []];
        }
    });

    try {
        const response = responseRecorder();
        await orderController.updatePayment({
            params: { id: '12' },
            body: {
                payment_status: 'partially_refunded',
                payment_method: 'bank_transfer',
                payment_reference: 'refund-1',
                refunded_amount: 25.5
            }
        }, response);

        assert.equal(response.statusCode, 200);
        assert.equal(response.body.data.refunded_amount, '25.50');
        assert.deepEqual(updateParameters, [
            'partially_refunded',
            'bank_transfer',
            'refund-1',
            '25.50',
            '12'
        ]);
    } finally {
        pool.getConnection = originalGetConnection;
    }
});

test('partial refund cannot equal or exceed the order total', async () => {
    const originalGetConnection = pool.getConnection;
    let updateAttempted = false;
    pool.getConnection = async () => ({
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => {},
        release: () => {},
        execute: async sql => {
            if (sql.includes('SELECT payment_status, refunded_amount, total_amount')) {
                return [[{
                    payment_status: 'paid',
                    refunded_amount: '0.00',
                    total_amount: '100.00'
                }], []];
            }
            updateAttempted = true;
            return [{ affectedRows: 1 }, []];
        }
    });

    try {
        const response = responseRecorder();
        await orderController.updatePayment({
            params: { id: '12' },
            body: {
                payment_status: 'partially_refunded',
                payment_method: 'bank_transfer',
                refunded_amount: 100
            }
        }, response);

        assert.equal(response.statusCode, 400);
        assert.equal(updateAttempted, false);
    } finally {
        pool.getConnection = originalGetConnection;
    }
});

test('full refund requires and stores the complete order total', async () => {
    const originalGetConnection = pool.getConnection;
    let updateParameters;
    pool.getConnection = async () => ({
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => {},
        release: () => {},
        execute: async (sql, params) => {
            if (sql.includes('SELECT payment_status, refunded_amount, total_amount')) {
                return [[{
                    payment_status: 'partially_refunded',
                    refunded_amount: '25.00',
                    total_amount: '100.00'
                }], []];
            }
            updateParameters = params;
            return [{ affectedRows: 1 }, []];
        }
    });

    try {
        const response = responseRecorder();
        await orderController.updatePayment({
            params: { id: '12' },
            body: {
                payment_status: 'refunded',
                payment_method: 'bank_transfer',
                refunded_amount: 100
            }
        }, response);

        assert.equal(response.statusCode, 200);
        assert.equal(updateParameters[0], 'refunded');
        assert.equal(updateParameters[3], '100.00');
    } finally {
        pool.getConnection = originalGetConnection;
    }
});
