# Deployment and database operations

## Database setup

Create the `loka_apparel` database, then apply `database/schema.sql` for a new installation. For an existing database, take a backup and run `npm run migrate`. The migration runner adds missing payment and checkout idempotency fields, backfills immutable customer snapshots on existing orders from the currently stored customer record, aligns admin and order-history columns with the installation schema, validates legacy history values before tightening their types, and creates persistent sessions; it can be run again safely. Historical addresses cannot be reconstructed if they had already changed before snapshots were added.

Set the connection values in `.env`. Production startup requires explicit `DB_HOST`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, and `DB_SSL_CA` values. It rejects the MySQL `root` account and will not fall back to local development credentials. Use a dedicated runtime database account with only the permissions the app needs; run schema migrations separately with temporary DDL-capable credentials, then restore the runtime account credentials.

In production, also set:

- `NODE_ENV=production`
- `SESSION_SECRET` to a randomly generated secret with at least 32 characters
- `PORT` to the port supplied by the hosting platform

For MySQL accounts using `caching_sha2_password`, configure `DB_SSL_CA` with the path to the database server's trusted CA certificate so the entire connection uses verified TLS. For a local development server without TLS, `DB_SERVER_PUBLIC_KEY` may point to a trusted copy of its RSA public key; obtain that key from the server administrator or through a trusted local channel. This pins the password-encryption key but does not encrypt the rest of the database connection, so do not use it as a substitute for TLS over a network. Do not enable `allowPublicKeyRetrieval`.

For the MySQL Installer 8.4 service, check `C:\ProgramData\MySQL\MySQL Server 8.4\Data\ca.pem` (the configured data directory is in `my.ini`). If the service account ACL blocks the app from reading it, copy the public CA certificate into the project `certs` directory from an elevated PowerShell, then set `DB_SSL_CA=certs\mysql-ca.pem` in `.env`. The `certs` directory is git-ignored; never copy the private server key there.

Keep `.env` private. Put the app behind HTTPS; production cookies are marked `Secure`. Run `node scripts/createAdmin.js` once with `ADMIN_NAME`, `ADMIN_EMAIL`, and a strong `ADMIN_PASSWORD` set, then remove those bootstrap values.

Install dependencies with `npm ci` and start the service with `npm start`. The process uses MySQL for both application data and sessions; apply the schema/migration before starting it. In production the app trusts one proxy hop, so only deploy behind a trusted reverse proxy that strips client-supplied forwarding headers.

## Backups

Install the MySQL `mysqldump` client and configure `BACKUP_ENCRYPTION_KEY` with a random 32-byte key encoded as base64 or 64-character hex. Generate one with `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` and keep it in a secret manager or another protected location separate from the backups. `node scripts/backupDatabase.js` writes timestamped AES-256-GCM encrypted backups (`.sql.enc`) to `backups/` by default; `BACKUP_DIR` and `MYSQLDUMP_PATH` can override those locations.

To convert an existing plaintext backup, run `node scripts/encryptBackupFile.js backups\\old.sql backups\\old.sql.enc`; verify the encrypted copy before removing the plaintext file. To restore, decrypt to a protected temporary SQL file with `node scripts/decryptBackup.js backups\\backup.sql.enc backups\\restore.sql`, import it into a separate database, then remove the plaintext file. The decrypt script verifies the authentication tag before publishing the SQL output and refuses to overwrite an existing destination. Restrict access to both encrypted backups and temporary plaintext restores, keep backups off-host, and periodically test restoration. A backup on the same host is not disaster recovery.

## Operational notes

Login and checkout throttles are process-local, so use a shared rate-limit store before running multiple app instances. Checkout requests require an `Idempotency-Key`; retries with the same key return the existing order. Terminate TLS at the trusted proxy and restrict inbound database access. Monitor `/api/health` and `/api/health/db`; do not expose database credentials or backup files through the web server.

Checkout records the selected payment method and lets an admin track unpaid, paid, partially refunded, and fully refunded states with a cumulative refund amount and reference. Refunds are accounting records only; the app does not issue payouts or integrate a payment gateway.
