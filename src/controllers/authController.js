const pool = require('../config/database');
const bcrypt = require('bcrypt');
const { ensureCsrfToken } = require('../middleware/securityMiddleware');

// ADMIN LOGIN
exports.login = async (req, res) => {
    try {
        const { email, password } = req.body || {};

        if (typeof email !== 'string' || typeof password !== 'string' ||
            !email.trim() || !password || email.length > 254 || password.length > 200) {
            return res.status(400).json({
                success: false,
                message: 'Email dan password wajib diisi.'
            });
        }

        const [admins] = await pool.execute(
            'SELECT id, name, email, password_hash, is_active FROM admins WHERE email = ? LIMIT 1',
            [email.trim()]
        );

        if (!admins.length) {
            return res.status(401).json({
                success: false,
                message: 'Email atau password salah.'
            });
        }

        const admin = admins[0];

        if (!admin.is_active) {
            return res.status(403).json({
                success: false,
                message: 'Akun admin dinonaktifkan.'
            });
        }

        const validPassword = await bcrypt.compare(
            password,
            admin.password_hash
        );

        if (!validPassword) {
            return res.status(401).json({
                success: false,
                message: 'Email atau password salah.'
            });
        }

        req.session.regenerate((error) => {
            if (error) {
                console.error('Session regeneration failed:', error);
                return res.status(500).json({
                    success: false,
                    message: 'Gagal membuat session.'
                });
            }

            req.session.admin = {
                id: admin.id,
                name: admin.name,
                email: admin.email
            };
            const csrfToken = ensureCsrfToken(req);

            req.session.save((saveError) => {
                if (saveError) {
                    console.error('Session save failed:', saveError);
                    return res.status(500).json({
                        success: false,
                        message: 'Gagal menyimpan session.'
                    });
                }

                res.json({
                    success: true,
                    message: 'Login berhasil.',
                    admin: req.session.admin,
                    csrfToken
                });
            });
        });
    } catch (error) {
        console.error('Login error:', error);
        res.status(500).json({
            success: false,
            message: 'Terjadi kesalahan server.'
        });
    }
};

// CHECK LOGIN STATUS
exports.me = (req, res) => {
    if (!req.session.admin) {
        return res.status(401).json({
            success: false,
            message: 'Belum login.'
        });
    }

    res.json({
        success: true,
        admin: req.session.admin,
        csrfToken: ensureCsrfToken(req)
    });
};

// ADMIN LOGOUT
exports.logout = (req, res) => {
    req.session.destroy((error) => {
        if (error) {
            console.error('Logout error:', error);
            return res.status(500).json({
                success: false,
                message: 'Gagal logout.'
            });
        }

        res.clearCookie('loka.sid');

        res.json({
            success: true,
            message: 'Logout berhasil.'
        });
    });
};
