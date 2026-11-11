# Disaster recovery

How Talk2Doc's data is backed up and how to get it back.

## What is backed up

| | |
|---|---|
| **What** | The whole app database (every table in Supabase's `public` schema) and every uploaded file in the Supabase Storage `media` bucket: IDs, licences, prescriptions, chat attachments, scribe audio, profile pictures. |
| **When** | Daily at 03:00 Philippine time ([.github/workflows/backup.yml](.github/workflows/backup.yml)), plus any time from the Actions tab → *Daily backup* → *Run workflow*. |
| **Where** | Backblaze B2 bucket `talk2doc-backups` (private, Object Lock on), as `talk2doc/talk2doc-<UTC time>.tar.gz.enc`. |
| **How long** | 30 days. Object Lock stops anyone, including someone holding the keys, from deleting a backup for its first 30 days. |
| **Protection** | Each backup is encrypted (AES-256-GCM, key from `BACKUP_ENCRYPTION_PASSPHRASE`) before it leaves GitHub, so Backblaze only holds unreadable files. The upload key can write but not read or delete. |
| **Not included** | Supabase's own schemas (`auth`, `storage`, …; the app doesn't use them), Render settings and environment variables (keep those in the password manager), the code (that's in git). |

Code: [backend/core/backups.py](backend/core/backups.py), [backup_database](backend/core/management/commands/backup_database.py), [restore_database](backend/core/management/commands/restore_database.py).

## Keep these safe, outside this project

- **`BACKUP_ENCRYPTION_PASSPHRASE`**: without it no backup can be opened. Keep it in the password manager, and give a second trusted person access.
- **The Backblaze read-only key** (for restores) and the Backblaze account login.
- **Render and Supabase** environment values (`DATABASE_URL`, `ENCRYPTION_KEY`, …). `ENCRYPTION_KEY` matters: the EMR notes and payout account numbers inside a backup are encrypted with it, so a restored database is only readable with the same key.

## One-time setup

1. **Backblaze → bucket `talk2doc-backups`**
   - *Lifecycle Settings* → *Use custom lifecycle rules*: prefix `talk2doc/`, *days till hide* **30**, *days till delete* **1**.
   - *Object Lock* → default retention **30 days**, mode **Governance**.
2. **Backblaze → Application Keys → Add a New Application Key** twice:
   - `talk2doc-github-backup`: bucket `talk2doc-backups` only, **Write Only**. Goes into GitHub.
   - `talk2doc-restore`: bucket `talk2doc-backups` only, **Read Only**. Goes into the password manager, for restores.
3. **GitHub → repository Settings → Secrets and variables → Actions → New repository secret**, one for each:

   | Secret | Value |
   |---|---|
   | `DATABASE_URL` | Supabase *Session pooler* connection string (same as Render's) |
   | `SUPABASE_S3_ENDPOINT`, `SUPABASE_S3_REGION`, `SUPABASE_S3_ACCESS_KEY_ID`, `SUPABASE_S3_SECRET_ACCESS_KEY` | Same as on Render |
   | `BACKUP_ENCRYPTION_PASSPHRASE` | A new long random passphrase (20+ characters), saved in the password manager first |
   | `BACKUP_S3_ENDPOINT` | `https://s3.us-east-005.backblazeb2.com` |
   | `BACKUP_S3_REGION` | `us-east-005` |
   | `BACKUP_S3_ACCESS_KEY_ID` | keyID of `talk2doc-github-backup` |
   | `BACKUP_S3_SECRET_ACCESS_KEY` | applicationKey of `talk2doc-github-backup` |
   | `BACKUP_S3_BUCKET` | `talk2doc-backups` |

4. **Actions → Daily backup → Run workflow**, then check that a file appears in the bucket.

GitHub emails whoever last changed the workflow when a scheduled run fails. On a public repository GitHub pauses scheduled workflows after 60 days without commits; re-enable them on the Actions tab if that happens.

## Restoring

You need: the PostgreSQL 17 command line tools, the backend's Python environment (`pipenv install`), the passphrase, and the read-only Backblaze key. Put them in `backend/.env` for the duration of the restore (`BACKUP_*`, `PG_BIN`), then remove them again.

`restore_database` always restores into the database in `DATABASE_URL`, and asks you to type `RESTORE` first.

### A. The database is lost or broken: restore into a new database

1. Create a new Supabase project (region Singapore). Copy its *Session pooler* connection string, create a **private** Storage bucket `media`, and create S3 access keys (*Project Settings → Storage*).
2. In `backend/.env`, set `DATABASE_URL` and the `SUPABASE_S3_*` values to the **new** project, then:
   ```
   cd backend
   pipenv run python manage.py restore_database --latest --media
   ```
   Use `--key talk2doc/talk2doc-<time>.tar.gz.enc` for an older backup, or `--file <path>` for a downloaded one. Leave out `--media` if the uploaded files are still fine where they are.
3. Check it: `pipenv run python manage.py showmigrations` shows everything applied, and log in to the app pointed at it.
4. Put the new `DATABASE_URL` and `SUPABASE_S3_*` values on Render and redeploy.

### B. Bad data in the live database (e.g. mass deletion): overwrite it

Stop the app first (Render → *Suspend*), take a fresh backup of the current state (`backup_database --output C:\Backups`) in case you need something from it, then:
```
pipenv run python manage.py restore_database --latest --clean
```
`--clean` drops every table before restoring. The restore runs in one transaction: if anything fails, the database stays exactly as it was. Resume the service afterwards.

### C. Just look inside a backup

```
pipenv run python manage.py restore_database --file C:\Backups\talk2doc-....tar.gz.enc --extract-to C:\Restore
```
gives `database.dump`, `media/` and `manifest.json` without touching any database. That is patient data: delete the folder when you are done.

### Manual backup to this computer

```
pipenv run python manage.py backup_database --output C:\Backups
```
(with `DATABASE_URL`, `BACKUP_ENCRYPTION_PASSPHRASE` and `PG_BIN` set).

## Test the restore

Every 3 months, and after any change to the backup code: restore the latest backup into a throwaway database (plan A, steps 1–3, then delete the project) and note the date below.

| Date | Backup restored | By | Result |
|---|---|---|---|
| 2026-11-11 | Manual dump of production (app tables), restored into a local test PostgreSQL 17 | Setup | OK: 54 tables, 95 users, 31 EMRs, all 115 migrations |
