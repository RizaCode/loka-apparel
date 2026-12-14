const pool = require('../config/database');
const { validateProductInput } = require('../utils/productValidation');

// GET: Mengambil seluruh produk aktif
exports.getProducts = async (req, res) => {
    try {
        const [products] = await pool.execute(
            `SELECT id, name, category, description, price, stock, image_url AS img
             FROM products
             WHERE is_active = TRUE
             ORDER BY id ASC`
        );

        res.json({
            success: true,
            count: products.length,
            data: products
        });
    } catch (error) {
        console.error('Get products error:', error.message);
        res.status(500).json({
            success: false,
            message: 'Gagal mengambil data produk'
        });
    }
};

// GET: Mengambil produk berdasarkan ID
exports.getProductById = async (req, res) => {
    try {
        const id = Number(req.params.id);

        if (!Number.isSafeInteger(id) || id <= 0) {
            return res.status(400).json({
                success: false,
                message: 'ID produk tidak valid'
            });
        }

        const [products] = await pool.execute(
            `SELECT id, name, category, description, price, stock, image_url AS img
             FROM products
             WHERE id = ? AND is_active = TRUE`,
            [id]
        );

        if (products.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Produk tidak ditemukan'
            });
        }

        res.json({
            success: true,
            data: products[0]
        });
    } catch (error) {
        console.error('Get product error:', error.message);
        res.status(500).json({
            success: false,
            message: 'Gagal mengambil detail produk'
        });
    }
};

// POST: Membuat produk baru
exports.createProduct = async (req, res) => {
    try {
        const validation = validateProductInput(req.body);
        if (validation.error) {
            return res.status(400).json({ success: false, message: validation.error });
        }
        const { name, category, description, price, stock, image_url } = validation.value;

        // Simpan produk ke database
        const [result] = await pool.execute(
            `INSERT INTO products
            (name, category, description, price, stock, image_url)
            VALUES (?, ?, ?, ?, ?, ?)`,
            [
                name,
                category,
                description,
                price,
                stock,
                image_url
            ]
        );

        // Ambil kembali produk yang baru dibuat
        const [products] = await pool.execute(
            `SELECT id, name, category, description, price, stock,
                    image_url AS img
             FROM products
             WHERE id = ?`,
            [result.insertId]
        );

        res.status(201).json({
            success: true,
            message: 'Produk berhasil ditambahkan',
            data: products[0]
        });

    } catch (error) {
        console.error('Create product error:', error.message);

        res.status(500).json({
            success: false,
            message: 'Gagal menambahkan produk'
        });
    }
};


// PUT: Memperbarui produk
exports.updateProduct = async (req, res) => {
    try {
        const id = Number(req.params.id);

        // Validasi ID
        if (!Number.isSafeInteger(id) || id <= 0) {
            return res.status(400).json({
                success: false,
                message: 'ID produk tidak valid'
            });
        }

        const validation = validateProductInput(req.body);
        if (validation.error) {
            return res.status(400).json({ success: false, message: validation.error });
        }
        const { name, category, description, price, stock, image_url } = validation.value;

        // Periksa keberadaan produk
        const [existing] = await pool.execute(
            'SELECT id FROM products WHERE id = ? AND is_active = TRUE',
            [id]
        );

        if (existing.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Produk tidak ditemukan'
            });
        }

        // Update database
        await pool.execute(
            `UPDATE products
             SET name = ?, category = ?, description = ?,
                 price = ?, stock = ?, image_url = ?
             WHERE id = ?`,
            [name, category, description, price, stock, image_url, id]
        );

        // Ambil data terbaru
        const [updated] = await pool.execute(
            `SELECT id, name, category, description, price, stock,
                    image_url AS img
             FROM products WHERE id = ?`,
            [id]
        );

        res.json({
            success: true,
            message: 'Produk berhasil diperbarui',
            data: updated[0]
        });

    } catch (error) {
        console.error('Update product error:', error.message);
        res.status(500).json({
            success: false,
            message: 'Gagal memperbarui produk'
        });
    }
};


// DELETE: Menonaktifkan produk (Soft Delete)
exports.deleteProduct = async (req, res) => {
    try {
        const id = Number(req.params.id);

        // Validasi ID
        if (!Number.isSafeInteger(id) || id <= 0) {
            return res.status(400).json({
                success: false,
                message: 'ID produk tidak valid'
            });
        }

        // Nonaktifkan produk
        const [result] = await pool.execute(
            'UPDATE products SET is_active = FALSE WHERE id = ? AND is_active = TRUE',
            [id]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({
                success: false,
                message: 'Produk tidak ditemukan atau sudah dinonaktifkan'
            });
        }

        res.json({
            success: true,
            message: 'Produk berhasil dinonaktifkan',
            data: { id, is_active: false }
        });

    } catch (error) {
        console.error('Delete product error:', error.message);

        res.status(500).json({
            success: false,
            message: 'Gagal menonaktifkan produk'
        });
    }
};
