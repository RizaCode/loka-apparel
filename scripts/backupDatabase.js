require('dotenv').config();
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { encryptBackupStream, parseBackupKey } = require('../src/utils/backupEncryption');

async function runBackup() {
    const database = process.env.DB_NAME || 'loka_apparel';
    const port = Number(process.env.DB_PORT || 3306);
    if (!/^[A-Za-z0-9_]+$/.test(database)) {
        throw new Error('DB_NAME berisi karakter yang tidak didukung.');
    }
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error('DB_PORT must be an integer between 1 and 65535.');
    }
    if (process.env.NODE_ENV === 'production') {
        const missing = ['DB_HOST', 'DB_USER', 'DB_PASSWORD', 'DB_NAME', 'DB_SSL_CA']
            .filter(name => !process.env[name]?.trim());
        if (missing.length) {
            throw new Error(`Missing required production database settings: ${missing.join(', ')}.`);
        }
        if (process.env.DB_USER.trim().toLowerCase() === 'root') {
            throw new Error('Production backups must use a dedicated, non-root MySQL account.');
        }
    }

    const encryptionKey = parseBackupKey(process.env.BACKUP_ENCRYPTION_KEY);
    const backupDirectory = path.resolve(
        process.env.BACKUP_DIR || path.join(__dirname, '..', 'backups')
    );
    fs.mkdirSync(backupDirectory, { recursive: true, mode: 0o700 });

    const args = [
        '--host', process.env.DB_HOST || 'localhost',
        '--port', String(port),
        '--user', process.env.DB_USER || 'root',
        '--single-transaction',
        '--routines',
        '--triggers',
        database
    ];

    if (process.env.DB_SSL_CA) {
        const sslMode = process.env.DB_SSL_MODE || 'VERIFY_IDENTITY';
        if (!['VERIFY_CA', 'VERIFY_IDENTITY'].includes(sslMode)) {
            throw new Error('DB_SSL_MODE must be VERIFY_CA or VERIFY_IDENTITY.');
        }
        args.push('--ssl-mode=' + sslMode, '--ssl-ca', path.resolve(process.env.DB_SSL_CA));
    } else if (process.env.DB_SERVER_PUBLIC_KEY) {
        args.push('--server-public-key-path', path.resolve(process.env.DB_SERVER_PUBLIC_KEY));
    }

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupPath = path.join(backupDirectory, `${database}-${timestamp}.sql.enc`);
    const childEnvironment = { ...process.env, MYSQL_PWD: process.env.DB_PASSWORD || '' };
    delete childEnvironment.BACKUP_ENCRYPTION_KEY;
    const dump = spawn(process.env.MYSQLDUMP_PATH || 'mysqldump', args, {
        env: childEnvironment,
        stdio: ['ignore', 'pipe', 'inherit']
    });
    const output = fs.createWriteStream(backupPath, { flags: 'wx', mode: 0o600 });

    const dumpExit = new Promise(resolve => {
        dump.once('error', error => resolve({ error }));
        dump.once('close', (code, signal) => resolve({ code, signal }));
    });
    const encryption = encryptBackupStream(dump.stdout, output, encryptionKey);
    encryption.catch(() => {
        if (dump.exitCode === null && dump.signalCode === null) dump.kill();
    });

    const [encryptionResult, dumpResult] = await Promise.allSettled([encryption, dumpExit]);
    const dumpStatus = dumpResult.status === 'fulfilled' ? dumpResult.value : null;
    if (encryptionResult.status === 'rejected' ||
        dumpResult.status === 'rejected' ||
        !dumpStatus ||
        dumpStatus.error ||
        dumpStatus.code !== 0) {
        try {
            fs.rmSync(backupPath, { force: true });
        } catch (error) {
            console.error(`Gagal menghapus backup parsial: ${error.message}`);
        }
        if (dumpStatus?.error) throw new Error(`Backup gagal dijalankan: ${dumpStatus.error.message}`);
        if (encryptionResult.status === 'rejected') throw encryptionResult.reason;
        throw new Error(`Backup gagal (mysqldump exit code ${dumpStatus?.code ?? 'unknown'}).`);
    }

    console.log(`Backup terenkripsi tersimpan: ${backupPath}`);
}

runBackup().catch(error => {
    console.error(`Backup gagal: ${error.message}`);
    process.exitCode = 1;
});
