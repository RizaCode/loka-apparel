const test = require('node:test');
const assert = require('node:assert/strict');
const { Readable, Writable } = require('node:stream');
const {
    decryptBackupStream,
    encryptBackupStream,
    parseBackupKey
} = require('../src/utils/backupEncryption');

const key = Buffer.alloc(32, 7);

function writableBuffer() {
    const chunks = [];
    const stream = new Writable({
        write(chunk, encoding, callback) {
            chunks.push(Buffer.from(chunk));
            callback();
        }
    });
    return { stream, chunks };
}

test('backup encryption round-trips and validates encoded keys', async () => {
    const plain = Buffer.from('orders and customer data');
    const encryptedOutput = writableBuffer();
    await encryptBackupStream(Readable.from([plain]), encryptedOutput.stream, key);

    const encrypted = Buffer.concat(encryptedOutput.chunks);
    assert.notDeepEqual(encrypted, plain);
    assert.equal(parseBackupKey(key.toString('hex')).length, 32);
    assert.equal(parseBackupKey(key.toString('base64')).length, 32);

    const decryptedOutput = writableBuffer();
    await decryptBackupStream(Readable.from([encrypted]), decryptedOutput.stream, key);
    assert.deepEqual(Buffer.concat(decryptedOutput.chunks), plain);
});

test('backup decryption rejects a tampered authentication tag', async () => {
    const encryptedOutput = writableBuffer();
    await encryptBackupStream(
        Readable.from([Buffer.from('protected backup')]),
        encryptedOutput.stream,
        key
    );
    const encrypted = Buffer.concat(encryptedOutput.chunks);
    encrypted[encrypted.length - 1] ^= 0xff;

    const decryptedOutput = writableBuffer();
    await assert.rejects(
        decryptBackupStream(Readable.from([encrypted]), decryptedOutput.stream, key),
        /Autentikasi backup gagal/
    );
});

test('backup key parsing rejects keys with an invalid size', () => {
    assert.throws(() => parseBackupKey('short-key'), /32-byte|64-character/);
});
