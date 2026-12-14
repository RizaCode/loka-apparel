require('dotenv').config();
const bcrypt = require('bcrypt');
const pool = require('../src/config/database');

async function createAdmin() {
    try {
        const name = process.env.ADMIN_NAME;
        const email = process.env.ADMIN_EMAIL;
        const password = process.env.ADMIN_PASSWORD;

        if (!name || !email || !password || password.length < 12) {
            throw new Error('Isi ADMIN_NAME, ADMIN_EMAIL, dan ADMIN_PASSWORD (minimal 12 karakter) di .env');
        }

        const [existing] = await pool.execute(
            'SELECT id FROM admins WHERE email = ?',
            [email]
        );

        if (existing.length) {
            throw new Error('Email admin sudah terdaftar.');
        }

        const passwordHash = await bcrypt.hash(password, 12);

        await pool.execute(
            'INSERT INTO admins (name, email, password_hash) VALUES (?, ?, ?)',
            [name, email, passwordHash]
        );

        console.log('Admin berhasil dibuat.');
        console.log(`Email: ${email}`);
    } catch (error) {
        console.error('Create admin failed:', error.message);
        process.exitCode = 1;
    } finally {
        await pool.end();
    }
}

createAdmin();
