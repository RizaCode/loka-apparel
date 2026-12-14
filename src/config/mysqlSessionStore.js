const session = require('express-session');

class MySQLSessionStore extends session.Store {
    constructor(pool) {
        super();
        this.pool = pool;
        this.cleanupTimer = setInterval(() => {
            this.pool.execute(
                'DELETE FROM app_sessions WHERE expires_at <= ?',
                [Date.now()]
            ).catch(error => console.error('Session cleanup failed:', error.message));
        }, 15 * 60 * 1000);
        this.cleanupTimer.unref();
    }

    get(sessionId, callback) {
        this.pool.execute(
            'SELECT data, expires_at FROM app_sessions WHERE session_id = ?',
            [sessionId]
        ).then(([rows]) => {
            if (!rows.length) return callback(null, null);
            if (Number(rows[0].expires_at) <= Date.now()) {
                return this.destroy(sessionId, error => callback(error, null));
            }
            callback(null, JSON.parse(rows[0].data));
        }).catch(callback);
    }

    set(sessionId, sessionData, callback) {
        const expiresAt = sessionData.cookie && sessionData.cookie.expires
            ? new Date(sessionData.cookie.expires).getTime()
            : Date.now() + 24 * 60 * 60 * 1000;

        this.pool.execute(
            `INSERT INTO app_sessions (session_id, expires_at, data)
             VALUES (?, ?, ?)
             ON DUPLICATE KEY UPDATE expires_at = VALUES(expires_at), data = VALUES(data)`,
            [sessionId, expiresAt, JSON.stringify(sessionData)]
        ).then(() => callback && callback(null)).catch(error => callback && callback(error));
    }

    touch(sessionId, sessionData, callback) {
        const expiresAt = sessionData.cookie && sessionData.cookie.expires
            ? new Date(sessionData.cookie.expires).getTime()
            : Date.now() + 24 * 60 * 60 * 1000;

        this.pool.execute(
            'UPDATE app_sessions SET expires_at = ? WHERE session_id = ?',
            [expiresAt, sessionId]
        ).then(() => callback && callback(null)).catch(error => callback && callback(error));
    }

    destroy(sessionId, callback) {
        this.pool.execute(
            'DELETE FROM app_sessions WHERE session_id = ?',
            [sessionId]
        ).then(() => callback && callback(null)).catch(error => callback && callback(error));
    }

    close() {
        clearInterval(this.cleanupTimer);
    }
}

module.exports = MySQLSessionStore;
