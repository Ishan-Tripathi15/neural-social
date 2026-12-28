// Restore drill (v20261228m): proves an encrypted backup can be decrypted
// and validated WITHOUT touching production or uploading plaintext.
// Usage: BACKUP_PASSPHRASE=... node scripts/restore-drill.mjs <file.tar.gz.enc>
// Decrypts into a temp scratch dir, validates manifest.json row counts +
// SHA-256 per table file, prints counts only (never row contents), then
// deletes the scratch plaintext. Exit 1 on any mismatch.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os'; import path from 'node:path'; import crypto from 'node:crypto';
const file = process.argv[2];
if (!file || !process.env.BACKUP_PASSPHRASE) { console.error('usage: BACKUP_PASSPHRASE=... node scripts/restore-drill.mjs <backup.tar.gz.enc>'); process.exit(2); }
const scratch = mkdtempSync(path.join(tmpdir(), 'neural-restore-drill-'));
const t0 = Date.now();
try {
  execFileSync('openssl', ['enc','-d','-aes-256-cbc','-pbkdf2','-iter','200000','-in',file,
    '-out',path.join(scratch,'b.tar.gz'),'-pass','env:BACKUP_PASSPHRASE'], { stdio:'pipe' });
  execFileSync('tar', ['-xzf',path.join(scratch,'b.tar.gz'),'-C',scratch]);
  const root = existsSync(path.join(scratch,'backup-output')) ? path.join(scratch,'backup-output') : scratch;
  const manifest = JSON.parse(readFileSync(path.join(root,'manifest.json'),'utf8'));
  const tables = manifest.tables || manifest;
  let total = 0, checked = 0;
  for (const [name, meta] of Object.entries(tables)) {
    const f = path.join(root, `${name}.json`);
    if (!existsSync(f)) throw new Error(`missing ${name}.json`);
    const raw = readFileSync(f);
    if (meta.sha256) {
      const sha = crypto.createHash('sha256').update(raw).digest('hex');
      if (sha !== meta.sha256) throw new Error(`sha256 mismatch: ${name}`);
    }
    const rows = JSON.parse(raw);
    const count = Array.isArray(rows) ? rows.length : (rows.rows?.length ?? 0);
    if (typeof meta.rows === 'number' && count !== meta.rows) throw new Error(`row count mismatch: ${name}`);
    total += count; checked++;
    console.log(`drill: ${name} rows=${count} ok`);
  }
  console.log(`drill: PASS tables=${checked} totalRows=${total} elapsed=${((Date.now()-t0)/1000).toFixed(1)}s (decrypt+validate only; prod untouched)`);
} finally { rmSync(scratch, { recursive:true, force:true }); }
