const pool = require('../config/database');

exports.getDashboardAnalytics = async (req, res) => {
    try {
        const [summaryResult, monthlyResult, productsResult, statusesResult] = await Promise.all([
            pool.query(`
                SELECT
                    COUNT(*) AS total_orders,
                    SUM(CASE WHEN payment_status IN ('paid','partially_refunded')
                              AND status <> 'cancelled'
                        THEN GREATEST(total_amount - refunded_amount, 0) ELSE 0 END) AS paid_revenue,
                    SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending_orders,
                    SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed_orders,
                    SUM(CASE WHEN created_at >= DATE_FORMAT(CURRENT_DATE, '%Y-%m-01')
                        THEN 1 ELSE 0 END) AS monthly_orders,
                    SUM(CASE WHEN created_at >= DATE_FORMAT(CURRENT_DATE, '%Y-%m-01')
                        AND payment_status IN ('paid','partially_refunded')
                        AND status <> 'cancelled'
                        THEN GREATEST(total_amount - refunded_amount, 0) ELSE 0 END) AS monthly_paid_revenue,
                    (SELECT COUNT(*) FROM products WHERE is_active = TRUE) AS active_products
                FROM orders
            `),
            pool.query(`
                SELECT YEAR(created_at) AS year, MONTH(created_at) AS month,
                       COUNT(*) AS order_count,
                       SUM(CASE WHEN payment_status IN ('paid','partially_refunded')
                                  AND status <> 'cancelled'
                           THEN GREATEST(total_amount - refunded_amount, 0) ELSE 0 END) AS paid_revenue
                FROM orders
                WHERE created_at >= DATE_FORMAT(DATE_SUB(CURRENT_DATE, INTERVAL 11 MONTH), '%Y-%m-01')
                GROUP BY YEAR(created_at), MONTH(created_at)
                ORDER BY year ASC, month ASC
            `),
            pool.query(`
                /* Allocate order-level refunds proportionally across line items. */
                SELECT oi.product_id,
                       SUM(oi.quantity) AS units_sold,
                       SUM(
                           oi.line_total *
                           CASE WHEN o.total_amount > 0
                               THEN GREATEST(o.total_amount - o.refunded_amount, 0) / o.total_amount
                               ELSE 0
                           END
                       ) AS sales_amount,
                       MAX(oi.product_name) AS product_name
                FROM order_items oi
                JOIN orders o ON o.id = oi.order_id
                WHERE o.status = 'completed'
                  AND o.payment_status IN ('paid','partially_refunded')
                GROUP BY oi.product_id
                ORDER BY units_sold DESC, sales_amount DESC
                LIMIT 5
            `),
            pool.query(`
                SELECT status, COUNT(*) AS order_count
                FROM orders
                GROUP BY status
            `)
        ]);

        res.json({
            success: true,
            data: {
                summary: summaryResult[0][0],
                monthlySales: monthlyResult[0],
                topProducts: productsResult[0],
                statusCounts: statusesResult[0]
            }
        });
    } catch (error) {
        console.error('Get dashboard analytics error:', error.message);
        res.status(500).json({
            success: false,
            message: 'Gagal mengambil statistik dashboard'
        });
    }
};
