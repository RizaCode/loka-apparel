const pool = require('../config/database');
const { randomBytes } = require('crypto');

function toCents(amount) {
    if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) return null;
    const cents = Math.round(amount * 100);
    if (!Number.isSafeInteger(cents) || Math.abs(amount * 100 - cents) > 1e-6) return null;
    return cents;
}

async function findOrderByIdempotencyKey(executor, key) {
    const [orders] = await executor.execute(
        `SELECT id, customer_id, order_code, total_amount, status,
                payment_method, payment_status
         FROM orders
         WHERE idempotency_key = ?
         LIMIT 1`,
        [key]
    );
    if (!orders.length) return null;

    const order = orders[0];
    const [items] = await executor.execute(
        `SELECT product_id, product_name, quantity, unit_price, line_total
         FROM order_items
         WHERE order_id = ?
         ORDER BY id ASC`,
        [order.id]
    );

    return {
        order_id: Number(order.id),
        order_code: order.order_code,
        customer_id: Number(order.customer_id),
        total_amount: String(order.total_amount),
        status: order.status,
        payment_method: order.payment_method,
        payment_status: order.payment_status,
        items: items.map(item => ({
            id: Number(item.product_id),
            name: item.product_name,
            quantity: Number(item.quantity),
            unitPrice: String(item.unit_price),
            lineTotal: String(item.line_total)
        }))
    };
}

function sendExistingOrder(res, data) {
    return res.status(200).json({
        success: true,
        message: 'Pesanan sebelumnya berhasil ditemukan.',
        data
    });
}

// POST: Membuat pesanan baru
exports.createOrder = async (req, res) => {
    const { customer, items, payment_method = 'bank_transfer' } = req.body || {};
    const idempotencyKey = req.get('Idempotency-Key');
    const paymentMethods = ['bank_transfer', 'e_wallet', 'cash_on_delivery', 'other'];

    if (typeof idempotencyKey !== 'string' ||
        !/^[A-Za-z0-9._:-]{16,64}$/.test(idempotencyKey)) {
        return res.status(400).json({
            success: false,
            message: 'Kunci idempotensi checkout tidak valid.'
        });
    }

    if (!paymentMethods.includes(payment_method)) {
        return res.status(400).json({
            success: false,
            message: 'Metode pembayaran tidak valid'
        });
    }

    // 1. Validasi data customer
    if (!customer || typeof customer !== 'object' || Array.isArray(customer)) {
        return res.status(400).json({
            success: false,
            message: 'Data pelanggan wajib diisi'
        });
    }

    const name = typeof customer.name === 'string' ? customer.name.trim() : '';
    const email = typeof customer.email === 'string' ? customer.email.trim().toLowerCase() : '';
    const phone = typeof customer.phone === 'string' ? customer.phone.trim() : '';
    const phoneDigits = phone.replace(/\D/g, '');
    const address = typeof customer.address === 'string' ? customer.address.trim() : '';

    if (!name || name.length > 150 || !email || email.length > 254 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        !/^[+0-9()\-\s]{6,30}$/.test(phone) ||
        phoneDigits.length < 6 || phoneDigits.length > 15 ||
        !address || address.length > 5000) {
        return res.status(400).json({
            success: false,
            message: 'Data pelanggan tidak valid'
        });
    }

    // 2. Validasi item pesanan
    if (!Array.isArray(items) || items.length === 0 || items.length > 20) {
        return res.status(400).json({
            success: false,
            message: 'Item pesanan tidak valid'
        });
    }

    // Gabungkan produk yang memiliki ID sama
    const itemMap = new Map();
    
    for (const item of items) {
        if (!item || typeof item !== 'object' || Array.isArray(item) ||
            !Number.isSafeInteger(item.product_id) ||
            item.product_id <= 0 ||
            !Number.isSafeInteger(item.quantity) ||
            item.quantity <= 0) {
            return res.status(400).json({
                success: false,
                message: 'ID produk atau kuantitas tidak valid'
            });
        }

        const quantity = (itemMap.get(item.product_id) || 0) + item.quantity;

        if (quantity > 99) {
            return res.status(400).json({
                success: false,
                message: 'Jumlah produk maksimal 99 unit'
            });
        }

        itemMap.set(item.product_id, quantity);
    }


    // Urutkan ID agar penguncian stok lebih konsisten
    const requestedItems = [...itemMap.entries()]
        .sort((a, b) => a[0] - b[0]);

    let connection;

    try {
        // 3. Mulai database transaction
        connection = await pool.getConnection();
        await connection.beginTransaction();

        const existingOrder = await findOrderByIdempotencyKey(connection, idempotencyKey);
        if (existingOrder) {
            await connection.rollback();
            return sendExistingOrder(res, existingOrder);
        }

        // 4. Buat customer atau perbarui data berdasarkan email
        const [customerResult] = await connection.execute(
            `INSERT INTO customers (name, email, phone, address)
             VALUES (?, ?, ?, ?) AS new
             ON DUPLICATE KEY UPDATE
                 id = LAST_INSERT_ID(id),
                 name = new.name,
                 phone = new.phone,
                 address = new.address`,
            [name, email, phone, address]
        );

        const customerId = customerResult.insertId;
        const selectedProducts = [];
        let totalCents = 0;

        // 5. Periksa produk, harga, dan stok
        for (const [productId, quantity] of requestedItems) {
            const [rows] = await connection.execute(
                `SELECT id, name, price, stock
                 FROM products
                 WHERE id = ? AND is_active = TRUE
                 FOR UPDATE`,
                [productId]
            );

            if (rows.length === 0) {
                const error = new Error(`Produk ID ${productId} tidak ditemukan`);
                error.statusCode = 404;
                throw error;
            }

            const product = rows[0];

            if (product.stock < quantity) {
                const error = new Error(
                    `Stok ${product.name} tidak mencukupi`
                );
                error.statusCode = 409;
                throw error;
            }

            const unitPriceCents = Math.round(Number(product.price) * 100);
            const lineTotalCents = unitPriceCents * quantity;

            if (!Number.isSafeInteger(lineTotalCents) || lineTotalCents < 0) {
                throw new Error('Perhitungan harga produk tidak valid');
            }

            totalCents += lineTotalCents;

            selectedProducts.push({
                id: product.id,
                name: product.name,
                quantity,
                unitPrice: (unitPriceCents / 100).toFixed(2),
                lineTotal: (lineTotalCents / 100).toFixed(2)
            });
        }

        if (!Number.isSafeInteger(totalCents)) {
            throw new Error('Total pesanan terlalu besar');
        }

        const totalAmount = (totalCents / 100).toFixed(2);
        const orderCode = `LOKA-${Date.now()}-${randomBytes(4).toString('hex').toUpperCase()}`;

        // 6. Simpan data order
        const [orderResult] = await connection.execute(
            `INSERT INTO orders
             (customer_id, customer_name, customer_email, customer_phone, shipping_address,
              order_code, idempotency_key, total_amount, status, payment_method, payment_status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, 'unpaid')`,
            [
                customerId,
                name,
                email,
                phone,
                address,
                orderCode,
                idempotencyKey,
                totalAmount,
                payment_method
            ]
        );

        const orderId = orderResult.insertId;

        // 7. Simpan detail order dan kurangi stok
        for (const item of selectedProducts) {
            await connection.execute(
                `INSERT INTO order_items
                 (order_id, product_id, product_name, quantity, unit_price, line_total)
                 VALUES (?, ?, ?, ?, ?, ?)`,
                [
                    orderId,
                    item.id,
                    item.name,
                    item.quantity,
                    item.unitPrice,
                    item.lineTotal
                ]
            );

            const [stockResult] = await connection.execute(
                `UPDATE products
                 SET stock = stock - ?
                 WHERE id = ? AND is_active = TRUE AND stock >= ?`,
                [item.quantity, item.id, item.quantity]
            );

            if (stockResult.affectedRows !== 1) {
                const error = new Error(`Gagal memperbarui stok ${item.name}`);
                error.statusCode = 409;
                throw error;
            }
        }

        // 8. Simpan seluruh perubahan
        await connection.commit();

        res.status(201).json({
            success: true,
            message: 'Pesanan berhasil dibuat',
            data: {
                order_id: orderId,
                order_code: orderCode,
                customer_id: customerId,
                total_amount: totalAmount,
                status: 'pending',
                payment_method,
                payment_status: 'unpaid',
                items: selectedProducts
            }
        });

    } catch (error) {
        if (connection) {
            try {
                await connection.rollback();
            } catch (rollbackError) {
                console.error('Rollback error:', rollbackError.message);
            }
        }

        if (connection && (error.code === 'ER_DUP_ENTRY' || error.statusCode === 409)) {
            try {
                const existingOrder = await findOrderByIdempotencyKey(connection, idempotencyKey);
                if (existingOrder) return sendExistingOrder(res, existingOrder);
            } catch (lookupError) {
                console.error('Idempotency lookup failed:', lookupError.message);
            }
        }

        console.error('Create order error:', error.message);

        res.status(error.statusCode || 500).json({
            success: false,
            message: error.statusCode ? error.message : 'Gagal membuat pesanan'
        });

    } finally {
        if (connection) connection.release();
    }
};


// GET ALL ORDERS
exports.getOrders = async (req, res) => {
    try {
        const [orders] = await pool.query(`
            SELECT
                o.id,
                o.order_code,
                o.total_amount,
                o.status,
                o.payment_method,
                o.payment_status,
                o.refunded_amount,
                o.created_at,
                o.customer_name,
                o.customer_email,
                o.customer_phone
            FROM orders o
            ORDER BY o.created_at DESC
        `);
        res.json({ success: true, count: orders.length, data: orders });
    } catch (error) {
        console.error('Get orders error:', error.message);
        res.status(500).json({ success: false, message: 'Gagal mengambil data pesanan' });
    }
};

// GET ORDER DETAIL
exports.getOrderById = async (req, res) => {
    try {
        const { id } = req.params;
        if (!/^\d+$/.test(id) || Number(id) <= 0) {
            return res.status(400).json({ success: false, message: 'ID pesanan tidak valid' });
        }

        const [orders] = await pool.query(`
            SELECT
                o.id,
                o.order_code,
                o.total_amount,
                o.status,
                o.payment_method,
                o.payment_status,
                o.payment_reference,
                o.refunded_amount,
                o.created_at,
                o.customer_name,
                o.customer_email,
                o.customer_phone,
                o.shipping_address AS customer_address
            FROM orders o
            WHERE o.id = ?
        `, [id]);

        if (orders.length === 0) {
            return res.status(404).json({ success: false, message: 'Pesanan tidak ditemukan' });
        }

        const [items] = await pool.query(`
            SELECT
                oi.product_id,
                oi.product_name,
                oi.quantity,
                oi.unit_price,
                oi.line_total
            FROM order_items oi
            WHERE oi.order_id = ?
            ORDER BY oi.id ASC
        `, [id]);

        res.json({
            success: true,
            data: {
                ...orders[0],
                items
            }
        });
    } catch (error) {
        console.error('Get order detail error:', error.message);
        res.status(500).json({ success: false, message: 'Gagal mengambil detail pesanan' });
    }
};



// UPDATE ORDER STATUS

exports.updateOrderStatus = async (req, res) => {
    const { id } = req.params;
    const { status } = req.body || {};

    const allowedTransitions = {
        pending: ['processing', 'cancelled'],
        processing: ['shipped', 'cancelled'],
        shipped: ['completed'],
        completed: [],
        cancelled: []
    };

    if (!/^\d+$/.test(id) || Number(id) <= 0) {
        return res.status(400).json({
            success: false,
            message: 'ID pesanan tidak valid'
        });
    }

    if (!Object.hasOwn(allowedTransitions, status)) {
        return res.status(400).json({
            success: false,
            message: 'Status tidak valid'
        });
    }

    let connection;

    try {
        connection = await pool.getConnection();
        await connection.beginTransaction();

        const [orders] = await connection.execute(
            'SELECT id, status FROM orders WHERE id = ? FOR UPDATE',
            [id]
        );

        if (orders.length === 0) {
            await connection.rollback();
            return res.status(404).json({
                success: false,
                message: 'Pesanan tidak ditemukan'
            });
        }

        const currentStatus = orders[0].status;

        if (!allowedTransitions[currentStatus]?.includes(status)) {
            await connection.rollback();
            return res.status(409).json({
                success: false,
                message: `Tidak dapat mengubah status ${currentStatus} menjadi ${status}`
            });
        }

        await connection.execute(
            'UPDATE orders SET status = ? WHERE id = ?',
            [status, id]
        );

        if (status === 'cancelled') {
            const [items] = await connection.execute(
                `SELECT product_id, quantity
                 FROM order_items
                 WHERE order_id = ?
                 ORDER BY product_id ASC`,
                [id]
            );
            for (const item of items) {
                await connection.execute(
                    'UPDATE products SET stock = stock + ? WHERE id = ?',
                    [item.quantity, item.product_id]
                );
            }
        }

        await connection.execute(
            `INSERT INTO order_status_history
            (order_id, previous_status, new_status, changed_by)
            VALUES (?, ?, ?, ?)`,
            [id, currentStatus, status, req.session.admin.id]
        );

        await connection.commit();

        return res.json({
            success: true,
            message: 'Status pesanan berhasil diperbarui',
            data: {
                id: Number(id),
                previous_status: currentStatus,
                status
            }
        });

    } catch (error) {
        if (connection) {
            try {
                await connection.rollback();
            } catch (rollbackError) {
                console.error('Rollback error:', rollbackError.message);
            }
        }

        console.error('Update order status error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Gagal memperbarui status pesanan'
        });

    } finally {
        if (connection) connection.release();
    }
};

exports.updatePayment = async (req, res) => {
    const { id } = req.params;
    const {
        payment_status,
        payment_method,
        payment_reference = null,
        refunded_amount = 0
    } = req.body || {};
    const paymentMethods = ['bank_transfer', 'e_wallet', 'cash_on_delivery', 'other'];
    const allowedTransitions = {
        unpaid: ['paid'],
        paid: ['partially_refunded', 'refunded'],
        partially_refunded: ['partially_refunded', 'refunded'],
        refunded: []
    };
    const refundCents = toCents(refunded_amount);

    if (!/^\d+$/.test(id) || Number(id) <= 0) {
        return res.status(400).json({ success: false, message: 'ID pesanan tidak valid' });
    }
    if (!paymentMethods.includes(payment_method) ||
        !Object.hasOwn(allowedTransitions, payment_status) ||
        refundCents === null ||
        (payment_reference !== null &&
            (typeof payment_reference !== 'string' || payment_reference.length > 100))) {
        return res.status(400).json({ success: false, message: 'Informasi pembayaran tidak valid' });
    }

    let connection;
    try {
        connection = await pool.getConnection();
        await connection.beginTransaction();
        const [orders] = await connection.execute(
            `SELECT payment_status, refunded_amount, total_amount
             FROM orders WHERE id = ? FOR UPDATE`,
            [id]
        );
        if (!orders.length) {
            await connection.rollback();
            return res.status(404).json({ success: false, message: 'Pesanan tidak ditemukan' });
        }

        const currentStatus = orders[0].payment_status;
        const totalCents = toCents(Number(orders[0].total_amount));
        const currentRefundCents = toCents(Number(orders[0].refunded_amount));
        if (payment_status !== currentStatus &&
            !allowedTransitions[currentStatus]?.includes(payment_status)) {
            await connection.rollback();
            return res.status(409).json({
                success: false,
                message: `Tidak dapat mengubah pembayaran ${currentStatus} menjadi ${payment_status}`
            });
        }

        if (totalCents === null || currentRefundCents === null ||
            refundCents < currentRefundCents) {
            await connection.rollback();
            return res.status(409).json({
                success: false,
                message: 'Nominal refund tidak valid atau tidak boleh dikurangi'
            });
        }

        const refundMatchesStatus =
            (['unpaid', 'paid'].includes(payment_status) && refundCents === 0) ||
            (payment_status === 'partially_refunded' &&
                refundCents > 0 && refundCents < totalCents) ||
            (payment_status === 'refunded' && refundCents === totalCents);
        if (!refundMatchesStatus) {
            await connection.rollback();
            return res.status(400).json({
                success: false,
                message: 'Nominal refund harus sesuai dengan status pembayaran'
            });
        }

        const refundAmount = (refundCents / 100).toFixed(2);
        await connection.execute(
            `UPDATE orders
             SET payment_status = ?, payment_method = ?, payment_reference = ?,
                 refunded_amount = ?
             WHERE id = ?`,
            [payment_status, payment_method, payment_reference?.trim() || null, refundAmount, id]
        );
        await connection.commit();
        return res.json({
            success: true,
            message: 'Informasi pembayaran berhasil diperbarui',
            data: {
                id: Number(id),
                payment_status,
                payment_method,
                payment_reference,
                refunded_amount: refundAmount
            }
        });
    } catch (error) {
        if (connection) {
            try {
                await connection.rollback();
            } catch (rollbackError) {
                console.error('Payment rollback error:', rollbackError.message);
            }
        }
        console.error('Update payment error:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Gagal memperbarui informasi pembayaran'
        });
    } finally {
        if (connection) connection.release();
    }
};


exports.getOrderHistory = async (req, res) => {
    try {
        const { id } = req.params;

        if (!/^\d+$/.test(id) || Number(id) <= 0) {
            return res.status(400).json({
                success: false,
                message: 'ID pesanan tidak valid'
            });
        }

        const [history] = await pool.execute(
            `SELECT h.id, h.order_id, h.previous_status, h.new_status, h.changed_at,
                    a.name AS changed_by_name
             FROM order_status_history h
             LEFT JOIN admins a ON a.id = h.changed_by
             WHERE h.order_id = ?
             ORDER BY h.changed_at DESC, h.id DESC`,
            [id]
        );

        return res.json({
            success: true,
            count: history.length,
            data: history
        });
    } catch (error) {
        console.error('Get order history error:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Gagal mengambil riwayat pesanan'
        });
    }
};
