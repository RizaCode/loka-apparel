require('dotenv').config();
const pool = require('../src/config/database');

async function columnExists(table, column) {
    const [rows] = await pool.execute(
        `SELECT 1
         FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?
         LIMIT 1`,
        [table, column]
    );
    return rows.length > 0;
}

async function ensureColumn(table, column, statement) {
    if (!(await columnExists(table, column))) {
        await pool.execute(statement);
        console.log(`Added ${table}.${column}`);
    }
}

async function ensureOrderIdempotencyIndex() {
    const [rows] = await pool.execute(
        `SELECT non_unique AS nonUnique
         FROM information_schema.statistics
         WHERE table_schema = DATABASE()
           AND table_name = 'orders'
           AND index_name = 'uq_orders_idempotency_key'
         LIMIT 1`
    );
    if (rows.length && Number(rows[0].nonUnique) !== 0) {
        throw new Error('uq_orders_idempotency_key exists but is not unique.');
    }
    if (!rows.length) {
        await pool.execute(
            'ALTER TABLE orders ADD UNIQUE INDEX uq_orders_idempotency_key (idempotency_key)'
        );
        console.log('Added unique order idempotency index');
    }
}

async function ensureOrderCustomerSnapshots() {
    const snapshotColumns = [
        ['customer_name', 'VARCHAR(150)'],
        ['customer_email', 'VARCHAR(254)'],
        ['customer_phone', 'VARCHAR(30)'],
        ['shipping_address', 'TEXT']
    ];
    for (const [column, type] of snapshotColumns) {
        await ensureColumn(
            'orders',
            column,
            `ALTER TABLE orders ADD COLUMN ${column} ${type} NULL`
        );
    }

    await pool.execute(`
        UPDATE orders o
        JOIN customers c ON c.id = o.customer_id
        SET o.customer_name = COALESCE(o.customer_name, c.name),
            o.customer_email = COALESCE(o.customer_email, c.email),
            o.customer_phone = COALESCE(o.customer_phone, c.phone),
            o.shipping_address = COALESCE(o.shipping_address, c.address)
        WHERE o.customer_name IS NULL
           OR o.customer_email IS NULL
           OR o.customer_phone IS NULL
           OR o.shipping_address IS NULL
    `);

    const [missingSnapshots] = await pool.execute(
        `SELECT COUNT(*) AS missing_count
         FROM orders
         WHERE customer_name IS NULL
            OR customer_email IS NULL
            OR customer_phone IS NULL
            OR shipping_address IS NULL`
    );
    if (Number(missingSnapshots[0].missing_count) > 0) {
        throw new Error('Some orders cannot be backfilled with customer snapshots.');
    }

    const [columns] = await pool.execute(
        `SELECT column_name AS columnName, column_type AS columnType,
                is_nullable AS isNullable
         FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = 'orders'
           AND column_name IN ('customer_name','customer_email','customer_phone','shipping_address')`
    );
    const byName = new Map(columns.map(column => [column.columnName, column]));
    const expected = {
        customer_name: 'varchar(150)',
        customer_email: 'varchar(254)',
        customer_phone: 'varchar(30)',
        shipping_address: 'text'
    };
    const needsAlter = Object.entries(expected).some(([name, type]) => {
        const current = byName.get(name);
        if (!current) throw new Error(`orders.${name} is missing.`);
        return current.columnType.toLowerCase() !== type || current.isNullable !== 'NO';
    });

    if (needsAlter) {
        await pool.execute(`
            ALTER TABLE orders
            MODIFY COLUMN customer_name VARCHAR(150) NOT NULL,
            MODIFY COLUMN customer_email VARCHAR(254) NOT NULL,
            MODIFY COLUMN customer_phone VARCHAR(30) NOT NULL,
            MODIFY COLUMN shipping_address TEXT NOT NULL
        `);
        console.log('Aligned order customer snapshots');
    }
}

async function ensurePaymentStatusEnum() {
    const [rows] = await pool.execute(
        `SELECT column_type AS columnType
         FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = 'orders'
           AND column_name = 'payment_status'
         LIMIT 1`
    );
    if (!rows.length) throw new Error('orders.payment_status is missing.');
    if (!rows[0].columnType.includes('partially_refunded')) {
        await pool.execute(
            `ALTER TABLE orders
             MODIFY COLUMN payment_status
             ENUM('unpaid','paid','partially_refunded','refunded')
             NOT NULL DEFAULT 'unpaid'`
        );
        console.log('Added partially_refunded payment status');
    }
}

async function ensureRefundConstraint() {
    const [rows] = await pool.execute(
        `SELECT 1
         FROM information_schema.table_constraints
         WHERE table_schema = DATABASE() AND table_name = 'orders'
           AND constraint_name = 'chk_order_refund'
         LIMIT 1`
    );
    if (!rows.length) {
        await pool.execute(`
            ALTER TABLE orders
            ADD CONSTRAINT chk_order_refund CHECK (
                (payment_status IN ('unpaid','paid') AND refunded_amount = 0) OR
                (payment_status = 'partially_refunded' AND refunded_amount > 0 AND refunded_amount < total_amount) OR
                (payment_status = 'refunded' AND refunded_amount = total_amount)
            )
        `);
        console.log('Added order refund consistency constraint');
    }
}

async function getIntegerColumnType(table, column) {
    const [rows] = await pool.execute(
        `SELECT column_type AS columnType
         FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?
         LIMIT 1`,
        [table, column]
    );
    if (!rows.length || !/^(tinyint|smallint|mediumint|int|bigint)(\(\d+\))?( unsigned)?$/i.test(rows[0].columnType)) {
        throw new Error(`Expected an integer column at ${table}.${column}.`);
    }
    return rows[0].columnType;
}

async function ensureHistoryAdminReference() {
    const [rows] = await pool.execute(
        `SELECT 1
         FROM information_schema.key_column_usage
         WHERE table_schema = DATABASE()
           AND table_name = 'order_status_history'
           AND column_name = 'changed_by'
           AND referenced_table_name = 'admins'
         LIMIT 1`
    );
    if (!rows.length) {
        await pool.execute(
            `ALTER TABLE order_status_history
             ADD CONSTRAINT fk_history_admin
             FOREIGN KEY (changed_by) REFERENCES admins(id) ON DELETE SET NULL`
        );
        console.log('Added order history admin reference');
    }
}

async function ensureAdminSchema() {
    if (!(await columnExists('admins', 'updated_at'))) {
        await pool.execute(
            `ALTER TABLE admins
             ADD COLUMN updated_at TIMESTAMP NOT NULL
             DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP`
        );
        console.log('Added admins.updated_at');
    }

    await pool.execute(
        'UPDATE admins SET is_active = FALSE WHERE is_active IS NULL'
    );
    await pool.execute(
        'UPDATE admins SET created_at = CURRENT_TIMESTAMP WHERE created_at IS NULL'
    );

    const [columns] = await pool.execute(
        `SELECT column_name AS columnName, column_type AS columnType,
                is_nullable AS isNullable, column_default AS columnDefault
         FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = 'admins'
           AND column_name IN ('name','email','is_active','created_at')`
    );
    const byName = new Map(columns.map(column => [column.columnName, column]));
    const expected = {
        name: { columnType: 'varchar(150)', isNullable: 'NO' },
        email: { columnType: 'varchar(254)', isNullable: 'NO' },
        is_active: { columnType: 'tinyint(1)', isNullable: 'NO', columnDefault: '1' },
        created_at: { columnType: 'timestamp', isNullable: 'NO', columnDefault: 'CURRENT_TIMESTAMP' }
    };
    const needsAlter = Object.entries(expected).some(([name, definition]) => {
        const current = byName.get(name);
        if (!current) throw new Error(`admins.${name} is missing.`);
        return current.columnType.toLowerCase() !== definition.columnType ||
            current.isNullable !== definition.isNullable ||
            (definition.columnDefault !== undefined &&
                String(current.columnDefault).toUpperCase() !== definition.columnDefault);
    });

    if (needsAlter) {
        await pool.execute(`
            ALTER TABLE admins
            MODIFY COLUMN name VARCHAR(150) NOT NULL,
            MODIFY COLUMN email VARCHAR(254) NOT NULL,
            MODIFY COLUMN is_active BOOLEAN NOT NULL DEFAULT TRUE,
            MODIFY COLUMN created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        `);
        console.log('Aligned admins columns with the installation schema');
    }
}

async function ensureHistoryStatusColumn(column) {
    const allowedStatuses = ['pending', 'processing', 'shipped', 'completed', 'cancelled'];
    const [invalidRows] = await pool.execute(
        `SELECT COUNT(*) AS invalid_count
         FROM order_status_history
         WHERE \`${column}\` IS NULL OR \`${column}\` NOT IN (?, ?, ?, ?, ?)`,
        allowedStatuses
    );
    if (Number(invalidRows[0].invalid_count) > 0) {
        throw new Error(
            `order_status_history.${column} contains null or unsupported values; correct them before migrating.`
        );
    }

    const [columns] = await pool.execute(
        `SELECT column_type AS columnType
         FROM information_schema.columns
         WHERE table_schema = DATABASE()
           AND table_name = 'order_status_history'
           AND column_name = ?
         LIMIT 1`,
        [column]
    );
    if (!columns.length) {
        throw new Error(`order_status_history.${column} is missing.`);
    }

    const expectedType = "enum('pending','processing','shipped','completed','cancelled')";
    if (columns[0].columnType.toLowerCase() !== expectedType) {
        await pool.execute(
            `ALTER TABLE order_status_history
             MODIFY COLUMN \`${column}\`
             ENUM('pending','processing','shipped','completed','cancelled') NOT NULL`
        );
        console.log(`Normalized order_status_history.${column}`);
    }
}

async function ensureHistorySchema() {
    await ensureHistoryStatusColumn('previous_status');
    await ensureHistoryStatusColumn('new_status');
    await pool.execute(
        `UPDATE order_status_history
         SET changed_at = CURRENT_TIMESTAMP
         WHERE changed_at IS NULL`
    );
    const [changedAtColumns] = await pool.execute(
        `SELECT column_type AS columnType, is_nullable AS isNullable,
                column_default AS columnDefault
         FROM information_schema.columns
         WHERE table_schema = DATABASE()
           AND table_name = 'order_status_history'
           AND column_name = 'changed_at'
         LIMIT 1`
    );
    if (!changedAtColumns.length) {
        throw new Error('order_status_history.changed_at is missing.');
    }
    const changedAt = changedAtColumns[0];
    if (changedAt.columnType.toLowerCase() !== 'timestamp' ||
        changedAt.isNullable !== 'NO' ||
        String(changedAt.columnDefault).toUpperCase() !== 'CURRENT_TIMESTAMP') {
        await pool.execute(
            `ALTER TABLE order_status_history
             MODIFY COLUMN changed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP`
        );
        console.log('Normalized order_status_history.changed_at');
    }

    const [indexColumns] = await pool.execute(
        `SELECT column_name AS columnName, seq_in_index AS sequence
         FROM information_schema.statistics
         WHERE table_schema = DATABASE()
           AND table_name = 'order_status_history'
           AND index_name = 'idx_history_order_changed'
         ORDER BY seq_in_index`
    );
    const expectedColumns = ['order_id', 'changed_at'];
    if (indexColumns.length &&
        (indexColumns.length !== expectedColumns.length ||
            indexColumns.some((item, index) => item.columnName !== expectedColumns[index]))) {
        throw new Error('idx_history_order_changed exists with unexpected columns.');
    }
    if (!indexColumns.length) {
        await pool.execute(
            'ALTER TABLE order_status_history ADD INDEX idx_history_order_changed (order_id, changed_at)'
        );
        console.log('Added order history lookup index');
    }
}

async function migrate() {
    await ensureColumn(
        'orders',
        'idempotency_key',
        'ALTER TABLE orders ADD COLUMN idempotency_key VARCHAR(64) NULL'
    );
    await ensureOrderIdempotencyIndex();
    await ensureOrderCustomerSnapshots();

    await ensureColumn(
        'orders',
        'payment_method',
        `ALTER TABLE orders
         ADD COLUMN payment_method ENUM('bank_transfer','e_wallet','cash_on_delivery','other')
         NOT NULL DEFAULT 'bank_transfer'`
    );
    await ensureColumn(
        'orders',
        'payment_status',
        `ALTER TABLE orders
         ADD COLUMN payment_status ENUM('unpaid','paid','partially_refunded','refunded')
         NOT NULL DEFAULT 'unpaid'`
    );
    await ensurePaymentStatusEnum();
    await ensureColumn(
        'orders',
        'payment_reference',
        'ALTER TABLE orders ADD COLUMN payment_reference VARCHAR(100) NULL'
    );
    await ensureColumn(
        'orders',
        'refunded_amount',
        'ALTER TABLE orders ADD COLUMN refunded_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00'
    );
    await pool.execute(
        `UPDATE orders
         SET refunded_amount = total_amount
         WHERE payment_status = 'refunded'
           AND refunded_amount <> total_amount`
    );
    await ensureRefundConstraint();

    await ensureAdminSchema();
    await pool.execute(`
        CREATE TABLE IF NOT EXISTS order_status_history (
            id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            order_id INT UNSIGNED NOT NULL,
            previous_status ENUM('pending','processing','shipped','completed','cancelled') NOT NULL,
            new_status ENUM('pending','processing','shipped','completed','cancelled') NOT NULL,
            changed_by INT UNSIGNED,
            changed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            CONSTRAINT fk_history_order FOREIGN KEY (order_id) REFERENCES orders(id),
            INDEX idx_history_order_changed (order_id, changed_at)
        ) ENGINE=InnoDB
    `);
    await ensureHistorySchema();

    const adminIdType = await getIntegerColumnType('admins', 'id');
    if (!(await columnExists('order_status_history', 'changed_by'))) {
        await pool.execute(
            `ALTER TABLE order_status_history ADD COLUMN changed_by ${adminIdType} NULL`
        );
        console.log('Added order_status_history.changed_by');
    } else {
        const historyAdminType = await getIntegerColumnType('order_status_history', 'changed_by');
        if (historyAdminType.toLowerCase() !== adminIdType.toLowerCase()) {
            await pool.execute(
                `ALTER TABLE order_status_history
                 MODIFY COLUMN changed_by ${adminIdType} NULL`
            );
            console.log('Aligned order_status_history.changed_by with admins.id');
        }
    }
    await ensureHistoryAdminReference();

    await pool.execute(`
        CREATE TABLE IF NOT EXISTS app_sessions (
            session_id VARCHAR(128) PRIMARY KEY,
            expires_at BIGINT UNSIGNED NOT NULL,
            data MEDIUMTEXT NOT NULL,
            INDEX idx_session_expiry (expires_at)
        ) ENGINE=InnoDB
    `);

    console.log('Database schema is ready.');
}

migrate()
    .catch(error => {
        console.error('Database migration failed:', error.message);
        process.exitCode = 1;
    })
    .finally(() => pool.end());
