import { DatabaseSync } from 'node:sqlite';
import type { AtomicDatabase, PreparedQuery, SqlValue } from '../src/storage/repositories.ts';
import type { SchemaEntry } from '../src/recovery.ts';
export function schemaOf(db:DatabaseSync) {return db.prepare("SELECT name,type,sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' AND name<>'fixture_migrations' ORDER BY type,name").all() as SchemaEntry[];}
export function emptyDatabase(path=':memory:') {
 const db=new DatabaseSync(path);db.exec('PRAGMA foreign_keys=ON');
 class Query implements PreparedQuery {
  readonly sql:string;readonly values:SqlValue[];
  constructor(sql:string,values:SqlValue[]=[]){this.sql=sql;this.values=values;}
  bind(...values:SqlValue[]){return new Query(this.sql,values);}
  async first<T>(){return db.prepare(this.sql).get(...this.values) as T??null;}
  async all<T>(){return {results:db.prepare(this.sql).all(...this.values) as T[]};}
  async run(){return {meta:{changes:Number(db.prepare(this.sql).run(...this.values).changes)}};}
  execute(){const statement=db.prepare(this.sql);return statement.columns().length?{results:statement.all(...this.values)}:statement.run(...this.values);}
 }
 const port:AtomicDatabase={prepare:sql=>new Query(sql),async batch(queries){db.exec('BEGIN IMMEDIATE');try{const results=queries.map(q=>{if(!(q instanceof Query))throw new Error('Wrong query');return q.execute();});db.exec('COMMIT');return results;}catch(e){db.exec('ROLLBACK');throw e;}}};
 return {db,port,close:()=>db.close()};
}
export function backupBucket() {
 const objects=new Map<string,string>();let puts=0;let deletes=0;let unknown=false;
 const bucket={async put(key:string,text:string){puts++;objects.set(key,text);if(unknown)throw new Error('Synthetic unknown after write');return {key};},async delete(key:string){deletes++;objects.delete(key);}} as unknown as Pick<R2Bucket,'put'|'delete'>;
 return {bucket,objects,puts:()=>puts,deletes:()=>deletes,unknown:()=>{unknown=true;}};
}
