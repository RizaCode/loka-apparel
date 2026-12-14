require('dotenv').config();
const { randomBytes } = require('crypto');
const fs = require('fs');
const path = require('path');
const { decryptBackupStream, parseBackupKey } = require('../src/utils/backupEncryption');

async function decryptFile() {
    const [sourceArgument, destinationArgument] = process.argv.slice(2);
    if (!sourceArgument || !destinationArgument) {
        throw new Error('Usage: node scripts/decryptBackup.js <encrypted.sql.enc> <restored.sql>');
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
        await decryptBackupStream(source, destination, key);
        fs.renameSync(temporaryPath, destinationPath);
        console.log(`Backup terverifikasi dan didekripsi: ${destinationPath}`);
    } catch (error) {
        fs.rmSync(temporaryPath, { force: true });
        throw error;
    }
}

decryptFile().catch(error => {
    console.error(`Dekripsi backup gagal: ${error.message}`);
    process.exitCode = 1;
});
