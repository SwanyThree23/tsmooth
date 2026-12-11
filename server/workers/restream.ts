// Run on VPS: npx ts-node server/workers/restream.ts
import { spawn, ChildProcess } from 'child_process';
import { Pool } from 'pg';
import crypto from 'crypto';
import dotenv from 'dotenv';
dotenv.config();

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const ALG = 'aes-256-gcm';

function getKey(): Buffer {
  const hex = process.env.DEST_ENCRYPT_KEY || '';
  if (hex.length !== 64) throw new Error('DEST_ENCRYPT_KEY must be 32-byte hex (64 chars)');
  return Buffer.from(hex, 'hex');
}

function decrypt(encoded: string): string {
  const key = getKey();
  const [ivHex, tagHex, ctHex] = encoded.split(':');
  const decipher = crypto.createDecipheriv(ALG, key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  return decipher.update(Buffer.from(ctHex, 'hex')).toString('utf8') + decipher.final('utf8');
}

interface DestRow {
  id: string;
  stream_key: string;
  rtmp_url_enc: string;
  key_enc: string;
  enabled: boolean;
}

const running = new Map<string, ChildProcess>();

async function reconcile() {
  let rows: DestRow[] = [];
  try {
    const result = await pool.query<DestRow>('SELECT id, stream_key, rtmp_url_enc, key_enc, enabled FROM destinations');
    rows = result.rows;
  } catch (err) {
    console.error('[restream] DB query failed:', err);
    return;
  }

  const enabledIds = new Set(rows.filter(r => r.enabled).map(r => r.id));

  // Kill processes no longer enabled
  for (const [id, proc] of running.entries()) {
    if (!enabledIds.has(id)) {
      console.log(`[restream] stopping ${id}`);
      proc.kill('SIGTERM');
      running.delete(id);
    }
  }

  // Start new enabled destinations
  for (const row of rows) {
    if (!row.enabled || running.has(row.id)) continue;
    let rtmpUrl: string, rtmpKey: string;
    try {
      rtmpUrl = decrypt(row.rtmp_url_enc);
      rtmpKey = decrypt(row.key_enc);
    } catch (err) {
      console.error(`[restream] decrypt failed for ${row.id}:`, err);
      continue;
    }

    const src = `rtmp://localhost:1935/live/${row.stream_key}`;
    const dst = `${rtmpUrl}/${rtmpKey}`;
    console.log(`[restream] starting ffmpeg for ${row.id} → ${rtmpUrl}/****`);

    const proc = spawn('ffmpeg', [
      '-re', '-i', src,
      '-c:v', 'copy',
      '-c:a', 'aac', '-b:a', '128k',
      '-f', 'flv', dst,
    ], { stdio: 'pipe' });

    proc.stderr?.on('data', (d: Buffer) => {
      const line = d.toString().trim();
      if (line.includes('Error') || line.includes('error')) console.error(`[restream:${row.id}]`, line);
    });

    proc.on('exit', (code) => {
      console.log(`[restream] ${row.id} exited with code ${code}`);
      running.delete(row.id);
    });

    running.set(row.id, proc);
  }
}

console.log('[restream] worker started, polling every 10s');
reconcile();
setInterval(reconcile, 10_000);

// Graceful shutdown
process.on('SIGTERM', () => {
  for (const proc of running.values()) proc.kill('SIGTERM');
  process.exit(0);
});
