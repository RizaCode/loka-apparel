const { randomBytes, timingSafeEqual } = require('crypto');

const loginAttempts = new Map();
const orderAttempts = new Map();
const loginWindowMs = 15 * 60 * 1000;
const orderWindowMs = 15 * 60 * 1000;
const orderAttemptLimit = 5;
const maxTrackedAddresses = 10000;
const configuredLimit = process.env.LOGIN_ATTEMPT_LIMIT;
const loginAttemptLimit = configuredLimit === undefined ? 10 : Number(configuredLimit);

if (!Number.isInteger(loginAttemptLimit) || loginAttemptLimit < 1 || loginAttemptLimit > 100) {
    throw new Error('LOGIN_ATTEMPT_LIMIT must be an integer between 1 and 100.');
}
const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const attempts of [loginAttempts, orderAttempts]) {
        for (const [key, attempt] of attempts) {
            if (attempt.resetAt <= now) attempts.delete(key);
        }
    }
}, Math.max(loginWindowMs, orderWindowMs));
cleanupTimer.unref();

function limitByAddress(req, res, next, attempts, limit, windowMs, message) {
    const now = Date.now();
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    let attempt = attempts.get(key);

    if (!attempt || attempt.resetAt <= now) {
        attempts.delete(key);
        if (attempts.size >= maxTrackedAddresses) {
            let earliestReset = Infinity;
            for (const item of attempts.values()) {
                if (item.resetAt <= now) attempts.delete(item.key);
                else earliestReset = Math.min(earliestReset, item.resetAt);
            }
            if (attempts.size < maxTrackedAddresses) {
                attempt = { count: 0, resetAt: now + windowMs };
                attempts.set(key, attempt);
            } else {
                res.set('Retry-After', String(Math.max(1, Math.ceil((earliestReset - now) / 1000))));
                return res.status(429).json({
                    success: false,
                    message: 'Terlalu banyak alamat yang mengirim permintaan. Silakan coba lagi nanti.'
                });
            }
        } else {
            attempt = { count: 0, resetAt: now + windowMs };
            attempts.set(key, attempt);
        }
    }

    if (attempt.count >= limit) {
        res.set('Retry-After', String(Math.ceil((attempt.resetAt - now) / 1000)));
        return res.status(429).json({
            success: false,
            message
        });
    }

    attempt.count += 1;
    next();
}

function loginRateLimit(req, res, next) {
    return limitByAddress(
        req, res, next, loginAttempts, loginAttemptLimit, loginWindowMs,
        'Terlalu banyak percobaan login. Silakan coba lagi nanti.'
    );
}

function orderRateLimit(req, res, next) {
    return limitByAddress(
        req, res, next, orderAttempts, orderAttemptLimit, orderWindowMs,
        'Terlalu banyak percobaan checkout. Silakan coba lagi nanti.'
    );
}

function ensureCsrfToken(req) {
    if (!req.session.csrfToken) {
        req.session.csrfToken = randomBytes(32).toString('hex');
    }
    return req.session.csrfToken;
}

function csrfProtection(req, res, next) {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();

    const expected = req.session && req.session.csrfToken;
    const supplied = req.get('X-CSRF-Token');
    if (typeof expected !== 'string' || typeof supplied !== 'string') {
        return res.status(403).json({
            success: false,
            message: 'Token keamanan tidak tersedia. Muat ulang halaman.'
        });
    }

    const expectedBuffer = Buffer.from(expected);
    const suppliedBuffer = Buffer.from(supplied);
    if (expectedBuffer.length !== suppliedBuffer.length ||
        !timingSafeEqual(expectedBuffer, suppliedBuffer)) {
        return res.status(403).json({
            success: false,
            message: 'Token keamanan tidak valid. Muat ulang halaman.'
        });
    }

    next();
}

module.exports = {
    csrfProtection,
    ensureCsrfToken,
    loginRateLimit,
    orderRateLimit
};
