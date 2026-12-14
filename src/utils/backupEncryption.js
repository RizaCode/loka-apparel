const { createCipheriv, createDecipheriv, randomBytes } = require('crypto');
const { Transform } = require('stream');
const { pipeline } = require('stream/promises');

const MAGIC = Buffer.from('LOKABK01');
const IV_LENGTH = 12;
const TAG_LENGTH = 16;
const HEADER_LENGTH = MAGIC.length + IV_LENGTH;

function parseBackupKey(value) {
    if (typeof value !== 'string' || !value) {
        throw new Error('BACKUP_ENCRYPTION_KEY is required.');
    }

    let key;
    if (/^[A-Fa-f0-9]{64}$/.test(value)) {
        key = Buffer.from(value, 'hex');
    } else {
        key = Buffer.from(value, 'base64');
        if (key.toString('base64') !== value) {
            throw new Error('BACKUP_ENCRYPTION_KEY must be 32-byte base64 or 64-character hex.');
        }
    }

    if (key.length !== 32) {
        throw new Error('BACKUP_ENCRYPTION_KEY must encode exactly 32 bytes.');
    }
    return key;
}

function createEncryptTransform(key) {
    const iv = randomBytes(IV_LENGTH);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(MAGIC);

    return new Transform({
        construct(callback) {
            this.push(Buffer.concat([MAGIC, iv]));
            callback();
        },
        transform(chunk, encoding, callback) {
            try {
                this.push(cipher.update(chunk));
                callback();
            } catch (error) {
                callback(error);
            }
        },
        flush(callback) {
            try {
                this.push(cipher.final());
                this.push(cipher.getAuthTag());
                callback();
            } catch (error) {
                callback(error);
            }
        }
    });
}

function createDecryptTransform(key) {
    let pending = Buffer.alloc(0);
    let decipher = null;

    return new Transform({
        transform(chunk, encoding, callback) {
            try {
                pending = Buffer.concat([pending, chunk]);

                if (!decipher && pending.length >= HEADER_LENGTH) {
                    if (!pending.subarray(0, MAGIC.length).equals(MAGIC)) {
                        throw new Error('Backup format tidak dikenali.');
                    }
                    const iv = pending.subarray(MAGIC.length, HEADER_LENGTH);
                    decipher = createDecipheriv('aes-256-gcm', key, iv);
                    decipher.setAAD(MAGIC);
                    pending = pending.subarray(HEADER_LENGTH);
                }

                if (decipher && pending.length > TAG_LENGTH) {
                    const ciphertextLength = pending.length - TAG_LENGTH;
                    this.push(decipher.update(pending.subarray(0, ciphertextLength)));
                    pending = pending.subarray(ciphertextLength);
                }
                callback();
            } catch (error) {
                callback(error);
            }
        },
        flush(callback) {
            if (!decipher || pending.length !== TAG_LENGTH) {
                return callback(new Error('File backup terenkripsi tidak lengkap.'));
            }
            try {
                decipher.setAuthTag(pending);
                this.push(decipher.final());
                callback();
            } catch (error) {
                callback(new Error('Autentikasi backup gagal; kunci salah atau file berubah.'));
            }
        }
    });
}

function encryptBackupStream(input, output, key) {
    return pipeline(input, createEncryptTransform(key), output);
}

function decryptBackupStream(input, output, key) {
    return pipeline(input, createDecryptTransform(key), output);
}

module.exports = {
    decryptBackupStream,
    encryptBackupStream,
    parseBackupKey
};
