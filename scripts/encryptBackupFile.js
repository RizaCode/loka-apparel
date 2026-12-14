require('dotenv').config();
const { randomBytes } = require('crypto');
const fs = require('fs');
const path = require('path');
const { encryptBackupStream, parseBackupKey } = require('../src/utils/backupEncryption');

async function encryptFile() {
    const [sourceArgument, destinationArgument] = process.argv.slice(2);
    if (!sourceArgument || !destinationArgument) {
        throw new Error('Usage: node scripts/encryptBackupFile.js <plain.sql> <encrypted.sql.enc>');
    }

    const sourcePath = path.resolve(sourceArgument);
    const destinationPath = path.resolve(destinationArgument);
    if (sourcePath === destinationPath) {
        throw new Error('File sumber dan tujuan harus berbeda.');
    }
    if (fs.existsSync(destinationPath)) {
        throw new Error('File tujuan sudah ada; tidak akan ditimpa.');
    }

    const key = parseBackupKey(process.env.BACKUP_ENCRYPTION_KEY);
    const temporaryPath = `${destinationPath}.${randomBytes(8).toString('hex')}.tmp`;
    try {
        const source = fs.createReadStream(sourcePath);
        const destination = fs.createWriteStream(temporaryPath, { flags: 'wx', mode: 0o600 });
        await encryptBackupStream(source, destination, key);
        fs.renameSync(temporaryPath, destinationPath);
        console.log(`Backup terenkripsi tersimpan: ${destinationPath}`);
    } catch (error) {
        fs.rmSync(temporaryPath, { force: true });
        throw error;
    }
}

encryptFile().catch(error => {
    console.error(`Enkripsi backup gagal: ${error.message}`);
    process.exitCode = 1;
});
