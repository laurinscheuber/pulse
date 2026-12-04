# Invoicy PostgreSQL Encrypted S3 Backup (`invoicy-db-backup`)

`Supabase Invoicy` (`d6dacf76c2uct121p8r93oyj` on Cloud VPS Coolify) runs a lightweight `postgres:15-alpine` sidecar (`invoicy-db-backup`, `mem_limit: 256m`) that backs up the entire Invoicy PostgreSQL database every **6 hours** with **14-day retention** to Infomaniak Swiss Backup S3 (`invoicy-db/` prefix).

## Encryption & Integrity
- Logical dump via `pg_dump --no-owner --no-privileges | gzip -9` (verified with `gzip -t`).
- Bundled with `SHA256SUMS.txt` and encrypted using **AES-256-CBC** (`-salt -pbkdf2 -iter 200000`) with `BACKUP_ENCRYPTION_KEY`.
- Uses isolated env vars (`BACKUP_S3_ACCESS_KEY_ID`, `BACKUP_S3_SECRET_ACCESS_KEY`) so Supabase's internal MinIO credentials (`AWS_*`) are untouched.

## Restore Procedure
1. Download the desired archive from Swiss Backup S3 (`s3://<BACKUP_S3_BUCKET>/invoicy-db/invoicy-db-YYYYMMDD-HHMMSSZ.tar.enc`).
2. Decrypt and extract:
   ```sh
   openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 \
     -in invoicy-db-YYYYMMDD-HHMMSSZ.tar.enc \
     -pass env:BACKUP_ENCRYPTION_KEY | tar -xvf -
   sha256sum -c SHA256SUMS.txt
   ```
3. Restore into PostgreSQL:
   ```sh
   gunzip -c invoicy-postgres-YYYYMMDD-HHMMSSZ.sql.gz | psql "$DATABASE_URL"
   ```
