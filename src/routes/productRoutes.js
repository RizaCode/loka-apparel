const express = require('express');
const router = express.Router();
const productController = require('../controllers/productController');
const { requireAdmin } = require('../middleware/authMiddleware');

// PUBLIC: Melihat produk
router.get('/', productController.getProducts);
router.get('/:id', productController.getProductById);

// ADMIN ONLY: Mengelola produk
router.post('/', requireAdmin, productController.createProduct);
router.put('/:id', requireAdmin, productController.updateProduct);
router.delete('/:id', requireAdmin, productController.deleteProduct);

module.exports = router;
