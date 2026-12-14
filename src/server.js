require('dotenv').config();
const express = require('express');
const session = require('express-session');
const path = require('path');
const { randomBytes } = require('crypto');
const pool = require('./config/database');
const productRoutes = require('./routes/productRoutes');
const orderRoutes = require('./routes/orderRoutes');
const authRoutes = require('./routes/authRoutes');
const analyticsRoutes = require('./routes/analyticsRoutes');
const { requireAdmin } = require('./middleware/authMiddleware');
const { csrfProtection } = require('./middleware/securityMiddleware');
const MySQLSessionStore = require('./config/mysqlSessionStore');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const sessionSecret = process.env.SESSION_SECRET ||
    (process.env.NODE_ENV === 'production' ? '' : randomBytes(32).toString('hex'));

if (sessionSecret.length < 32) {
    throw new Error('SESSION_SECRET must be set to at least 32 characters.');
}
if (!process.env.SESSION_SECRET) {
    console.warn('SESSION_SECRET is unset; development sessions will expire when the process restarts.');
}

// 1. MIDDLEWARE
app.disable('x-powered-by');
const sessionStore = new MySQLSessionStore(pool);
app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: true, limit: '100kb' }));
app.use((req, res, next) => {
    res.set({
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'same-origin',
        'X-Frame-Options': 'DENY'
    });
    next();
});

// 2. SESSION CONFIGURATION
if (process.env.NODE_ENV === 'production') {
    app.set('trust proxy', 1);
}

app.use(session({
    name: 'loka.sid',
    secret: sessionSecret,
    store: sessionStore,
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: 8 * 60 * 60 * 1000
    }
}));

// 3. AUTHENTICATION ROUTES
app.use('/api/auth', authRoutes);

// 4. PRODUCT AND ORDER API ROUTES
app.use('/api/products', csrfProtection, productRoutes);
app.use('/api/orders', csrfProtection, orderRoutes);
app.use('/api/analytics', requireAdmin, analyticsRoutes);

// 5. PAGE ROUTES
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, '../public/index.html'));
});

app.get('/login', (req, res) => {
    if (req.session.admin) return res.redirect('/admin');
    res.sendFile(path.join(__dirname, '../public/login.html'));
});

app.get('/admin', requireAdmin, (req, res) => {
    res.set({
        'Cache-Control': 'no-store, no-cache, must-revalidate, private',
        'Pragma': 'no-cache',
        'Expires': '0'
    });

    res.sendFile(path.join(__dirname, '../public/admin.html'));
});

app.get('/admin.html', (req, res) => {
    res.redirect('/admin');
});

// 6. STATIC FRONTEND FILES
app.use(express.static(path.join(__dirname, '../public'), {
    dotfiles: 'ignore',
    index: false,
    setHeaders: (res, filePath) => {
        if (path.basename(filePath) === 'admin.html') {
            res.status(404);
        }
    }
}));

// 7. SERVER HEALTH CHECK
app.get('/api/health', (req, res) => {
    res.json({
        success: true,
        message: 'Loka Apparel API is running'
    });
});

// 8. DATABASE HEALTH CHECK
app.get('/api/health/db', async (req, res) => {
    try {
        const [rows] = await pool.query('SELECT 1 AS connected');
        res.json({
            success: true,
            database: process.env.DB_NAME,
            connected: rows[0].connected === 1
        });
    } catch (error) {
        console.error('Database connection failed:', error.message);
        res.status(500).json({
            success: false,
            message: 'Database connection failed'
        });
    }
});

app.use((error, req, res, next) => {
    if (error.type === 'entity.too.large') {
        return res.status(413).json({
            success: false,
            message: 'Ukuran permintaan terlalu besar.'
        });
    }
    if (error instanceof SyntaxError && error.status === 400 && 'body' in error) {
        return res.status(400).json({
            success: false,
            message: 'Format JSON tidak valid.'
        });
    }
    next(error);
});

// 9. 404 HANDLER
app.use((req, res) => {
    res.status(404).json({
        success: false,
        message: 'Route not found'
    });
});

// 10. START SERVER
const server = app.listen(PORT, () => {
    console.log(`Loka Apparel running at http://localhost:${PORT}`);
});

function shutdown() {
    server.close(async () => {
        sessionStore.close();
        await pool.end();
        process.exit(0);
    });
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
