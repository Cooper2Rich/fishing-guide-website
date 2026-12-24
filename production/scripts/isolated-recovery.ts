// Infra-only local recovery. It cannot write an existing file or activate a site.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync,mkdirSync,openSync,closeSync,chmodSync } from 'node:fs';
import { fileURLToPath,URL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { restoreSnapshot,reconcileRestore } from '../src/recovery.ts';
import type { SchemaEntry } from '../src/recovery.ts';
import { applySqliteMigrations, sqliteDatabase } from './sqlite.ts';
const [snapshotFile,checksum,journalFile,signature]=process.argv.slice(2);
if(process.argv.length!==6||!/^[a-f0-9]{64}$/.test(checksum??'')||!/^[a-f0-9]{64}$/.test(signature??'')||!process.env.OWNER_RECOVERY_KEY){console.error('Usage: OWNER_RECOVERY_KEY=<independent owner key> node production/scripts/isolated-recovery.ts SNAPSHOT CHECKSUM TRUSTED-JOURNAL SIGNATURE');process.exit(1);}
const root=new URL('../../.codex/ralph/logs/us024/',import.meta.url);mkdirSync(root,{recursive:true,mode:0o700});
const destination=new URL('isolated-'+randomUUID()+'.sqlite',root);const descriptor=openSync(destination,'wx',0o600);closeSync(descriptor);
const db=new DatabaseSync(fileURLToPath(destination));db.exec('PRAGMA foreign_keys=ON');
const port = sqliteDatabase(db);
const canonical=new DatabaseSync(':memory:');
try{
 applySqliteMigrations(canonical);
 const schema=canonical.prepare("SELECT name,type,sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY type,name").all() as SchemaEntry[];
 await restoreSnapshot(port,readFileSync(snapshotFile,'utf8'),checksum,schema,Date.now());
 const journal=JSON.parse(readFileSync(journalFile,'utf8'));const result=await reconcileRestore(port,journal,signature,process.env.OWNER_RECOVERY_KEY,checksum,Date.now());
 console.log(JSON.stringify({database:fileURLToPath(destination),...result,activation:'PAUSED: owner must verify later provider authority, deletions, photo checksums, outstanding operations and fresh budgets; no automatic activation'}));
}catch{console.error('Isolated recovery failed. The new database remains private and must never be activated.');process.exitCode=1;}
finally{db.close();canonical.close();chmodSync(destination,0o600);}
