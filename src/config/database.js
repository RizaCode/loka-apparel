const mysql = require('mysql2/promise');
const fs = require('fs');
const path = require('path');

const sslCaPath = process.env.DB_SSL_CA;
const publicKeyPath = process.env.DB_SERVER_PUBLIC_KEY;
const isProduction = process.env.NODE_ENV === 'production';
const requiredProductionSettings = {
    DB_HOST: process.env.DB_HOST,
    DB_USER: process.env.DB_USER,
    DB_PASSWORD: process.env.DB_PASSWORD,
    DB_NAME: process.env.DB_NAME,
    DB_SSL_CA: sslCaPath
};
const missingProductionSettings = Object.entries(requiredProductionSettings)
    .filter(([, value]) => typeof value !== 'string' || !value.trim())
    .map(([name]) => name);

if (isProduction && missingProductionSettings.length) {
    throw new Error(
        `Missing required production database settings: ${missingProductionSettings.join(', ')}.`
    );
}
if (isProduction && process.env.DB_USER.trim().toLowerCase() === 'root') {
    throw new Error('Production must use a dedicated, non-root MySQL account.');
}

const port = Number(process.env.DB_PORT || 3306);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('DB_PORT must be an integer between 1 and 65535.');
}

const databaseOptions = {
    host: process.env.DB_HOST || 'localhost',
    port,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'loka_apparel',
    waitForConnections: true,
    connectionLimit: 5,
    queueLimit: 0
};

if (sslCaPath) {
    databaseOptions.ssl = {
        ca: fs.readFileSync(path.resolve(sslCaPath)),
        rejectUnauthorized: true
    };
} else if (publicKeyPath) {
    databaseOptions.serverPublicKey = fs.readFileSync(path.resolve(publicKeyPath));
}

const pool = mysql.createPool(databaseOptions);

module.exports = pool;
