import type { Pool } from 'pg';
import { createHash } from 'node:crypto';
const fallbackBuckets = new Map<string, { bucket: number; attempts: number }>();

function allowInMemoryAttempt(kind: 'login' | 'accept', key: string, bucket: number): boolean {
 const limit = kind === 'login' ? 20 : 10;
 const prev = fallbackBuckets.get(key);
 const attempts = prev && prev.bucket === bucket ? prev.attempts + 1 : 1;
 fallbackBuckets.set(key, { bucket, attempts });
 return attempts <= limit;
}

export async function allowAccountAttempt(pool:Pick<Pool,'query'>,kind:'login'|'accept',identity:string,now=Date.now()){
 const key=createHash('sha256').update(`${kind}:${identity}`).digest('hex');
 const bucket=Math.floor(now/900000);
 const sql=`INSERT INTO lb_accounts.rate_limits(key,bucket,attempts) VALUES($1,$2,1)
 ON CONFLICT(key) DO UPDATE SET bucket=EXCLUDED.bucket,
 attempts=CASE WHEN lb_accounts.rate_limits.bucket=EXCLUDED.bucket THEN lb_accounts.rate_limits.attempts+1 ELSE 1 END
 RETURNING attempts`;
 try{
  const result=await pool.query(sql,[key,bucket]);
  return result.rows[0].attempts <= (kind==='login'?20:10);
 }catch(err:any){
  if(err?.code==='42P01'){
   try{
    await pool.query('CREATE TABLE IF NOT EXISTS lb_accounts.rate_limits(key text PRIMARY KEY,bucket bigint NOT NULL,attempts integer NOT NULL CHECK(attempts>0))');
    const retry=await pool.query(sql,[key,bucket]);
    return retry.rows[0].attempts <= (kind==='login'?20:10);
   }catch(createErr:any){
    if(createErr?.code==='42501'||createErr?.code==='42P01'||createErr?.code==='3F000'){
     return allowInMemoryAttempt(kind,key,bucket);
    }
    throw createErr;
   }
  }
  throw err;
 }
}
