
const express = require('express');
const router = express.Router();
const orderController = require('../controllers/orderController');
const { requireAdmin } = require('../middleware/authMiddleware');
const { orderRateLimit } = require('../middleware/securityMiddleware');

// PUBLIC: Membuat pesanan
router.post('/', orderRateLimit, orderController.createOrder);

// ADMIN ONLY: Mengelola pesanan
router.get('/', requireAdmin, orderController.getOrders);
router.get('/:id/history', requireAdmin, orderController.getOrderHistory);
router.patch('/:id/payment', requireAdmin, orderController.updatePayment);
router.get('/:id', requireAdmin, orderController.getOrderById);
router.patch('/:id/status', requireAdmin, orderController.updateOrderStatus);

module.exports = router;
