// Infra-only local recovery. It cannot write an existing file or activate a site.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync,readdirSync,mkdirSync,openSync,closeSync,chmodSync } from 'node:fs';
import { fileURLToPath,URL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { restoreSnapshot,reconcileRestore } from '../src/recovery.ts';
const [snapshotFile,checksum,journalFile,signature]=process.argv.slice(2);
if(process.argv.length!==6||!/^[a-f0-9]{64}$/.test(checksum??'')||!/^[a-f0-9]{64}$/.test(signature??'')||!process.env.OWNER_RECOVERY_KEY){console.error('Usage: OWNER_RECOVERY_KEY=<independent owner key> node production/scripts/isolated-recovery.mjs SNAPSHOT CHECKSUM TRUSTED-JOURNAL SIGNATURE');process.exit(1);}
const root=new URL('../../.codex/ralph/logs/us024/',import.meta.url);mkdirSync(root,{recursive:true,mode:0o700});
const destination=new URL('isolated-'+randomUUID()+'.sqlite',root);const descriptor=openSync(destination,'wx',0o600);closeSync(descriptor);
const db=new DatabaseSync(fileURLToPath(destination));db.exec('PRAGMA foreign_keys=ON');
class Query {
 constructor(sql,values=[]){this.sql=sql;this.values=values;}
 bind(...values){return new Query(this.sql,values);}
 async first(){return db.prepare(this.sql).get(...this.values)??null;}
 async all(){return {results:db.prepare(this.sql).all(...this.values)};}
 async run(){return {meta:{changes:Number(db.prepare(this.sql).run(...this.values).changes)}};}
 execute(){const q=db.prepare(this.sql);return q.columns().length?{results:q.all(...this.values)}:q.run(...this.values);}
}
const port={prepare:sql=>new Query(sql),async batch(queries){db.exec('BEGIN IMMEDIATE');try{const result=queries.map(q=>q.execute());db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}};
const canonical=new DatabaseSync(':memory:');
try{
 const directory=new URL('../migrations/',import.meta.url);for(const name of readdirSync(directory).filter(n=>n.endsWith('.sql')).sort())canonical.exec(readFileSync(new URL(name,directory),'utf8'));
 const schema=canonical.prepare("SELECT name,type,sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY type,name").all();
 await restoreSnapshot(port,readFileSync(snapshotFile,'utf8'),checksum,schema,Date.now());
 const journal=JSON.parse(readFileSync(journalFile,'utf8'));const result=await reconcileRestore(port,journal,signature,process.env.OWNER_RECOVERY_KEY,checksum,Date.now());
 console.log(JSON.stringify({database:fileURLToPath(destination),...result,activation:'PAUSED: owner must verify later provider authority, deletions, photo checksums, outstanding operations and fresh budgets; no automatic activation'}));
}catch{console.error('Isolated recovery failed. The new database remains private and must never be activated.');process.exitCode=1;}
finally{db.close();canonical.close();chmodSync(destination,0o600);}
