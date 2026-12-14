const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const projectRoot = path.join(__dirname, '..');
const emptyProductionDatabaseConfig = {
    ...process.env,
    NODE_ENV: 'production',
    DB_HOST: '',
    DB_USER: '',
    DB_PASSWORD: '',
    DB_NAME: '',
    DB_SSL_CA: '',
    DB_SERVER_PUBLIC_KEY: ''
};

function loadDatabaseConfig(env) {
    return spawnSync(
        process.execPath,
        ['-e', "require('./src/config/database')"],
        { cwd: projectRoot, env, encoding: 'utf8' }
    );
}

test('production requires explicit database credentials and a trusted TLS CA', () => {
    const result = loadDatabaseConfig(emptyProductionDatabaseConfig);

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /DB_HOST, DB_USER, DB_PASSWORD, DB_NAME, DB_SSL_CA/);
});

test('production refuses to use the MySQL root account', () => {
    const result = loadDatabaseConfig({
        ...emptyProductionDatabaseConfig,
        DB_HOST: 'db.example.com',
        DB_USER: 'root',
        DB_PASSWORD: 'configured-password',
        DB_NAME: 'loka_apparel',
        DB_SSL_CA: 'configured-ca.pem'
    });

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /dedicated, non-root MySQL account/);
});
