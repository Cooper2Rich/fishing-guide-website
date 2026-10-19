import type { RuntimeEnv } from './env.ts';
import type { AuthDependencies } from './staff-auth.ts';
import { requireAdmin,readStaffCookie,CSRF_COOKIE,staffSetup,StaffAuthError } from './staff-auth.ts';
import { boundedFields } from './intake-http.ts';
import { atomicDatabaseForD1 } from './storage/repositories.ts';
import { features,feature,merchId,saveFeature,refreshFeature } from './merchandise.ts';
import { squarePolicy,squareReader } from './square.ts';
import type { SquarePolicy,SquareReader } from './square.ts';
import { merchPage,merchEditor } from './merchandise-view.ts';
import { workspacePage } from './workspace-view.ts';

export async function merchandiseRoute(request:Request,env:RuntimeEnv,deps:AuthDependencies={},ports?:{policy:SquarePolicy;reader:SquareReader}):Promise<Response|null> {
  const url=new URL(request.url);const path=url.pathname;if(path!=='/merch'&&path!=='/guide/featured'&&!path.startsWith('/guide/featured/'))return null;
  const policy=ports?.policy??squarePolicy(env);const now=deps.now??Date.now();
  if(path==='/merch'){
    if(!['GET','HEAD'].includes(request.method))return new Response('Use GET or HEAD.',{status:405});
    let rows:Awaited<ReturnType<typeof features>>=[];try{const db=deps.db??(env.DB?atomicDatabaseForD1(env.DB):null);if(db)rows=await features(db);}catch{ /* Intentional safe empty state. */ }
    return new Response(merchPage(rows,policy,now),{headers:{'Content-Type':'text/html; charset=utf-8'}});
  }
  try {
    // Authenticate the origin/cookie before reading the bounded form. Then check
    // the independent CSRF field again before every mutation.
    let actor=await requireAdmin(request,env,readStaffCookie(request,CSRF_COOKIE),deps);
    const {db}=await staffSetup(env,deps);
    const page=async(fields:Record<string,string>={},message='',status=200)=>{
      const selected=/^\/guide\/featured\/([^/]+)$/.exec(path);const before=url.searchParams.get('before');const cursor=url.searchParams.get('id');if(before&&!/^\d{1,16}$/.test(before))throw new RangeError('Invalid history page.');if(cursor)merchId(cursor);
      const removed=url.searchParams.get('removed')==='1';const one=selected?await feature(db,selected[1]!):null;
      const rows=selected?(one?[one]:[]):await features(db,removed,before?Number(before):undefined,cursor??undefined);
      const active=(await db.prepare('SELECT count(*) n FROM merch_features WHERE featured=1').first<{n:number}>())!.n;
      return workspacePage('Featured merchandise',merchEditor(rows,actor.csrf,policy,fields,message,active,removed,now,selected?.[1]??''),actor,env,path,status);
    };
    if(['GET','HEAD'].includes(request.method))return page();
    if(request.method!=='POST')return new Response('Use the reference forms.',{status:405});
    let fields:Record<string,string>={};
    try {
      fields=await boundedFields(request);actor=await requireAdmin(request,env,fields.csrf,deps);
      const match=/^\/guide\/featured\/([^/]+)$/.exec(path);if(!match)throw new RangeError('Use an individual reference form.');const id=merchId(match[1]!);
      if(fields.ready==='1'&&actor.role!=='tyson')throw new StaffAuthError(403);
      let result:string;
      if(fields.action==='refresh'){
        if(Object.keys(fields).some(k=>!['csrf','operation','version','action'].includes(k))||!/^\d{1,9}$/.test(fields.version??''))throw new RangeError('Use the refresh form.');
        result=await refreshFeature(db,actor.id,id,Number(fields.version),fields.operation??'',policy,ports?.reader??squareReader(env),now);
      }else result=await saveFeature(db,actor.id,id,fields,policy,now);
      return page({},`Reference operation: ${result}. Review current references and refresh status.`,['saved','refreshed'].includes(result)?200:409);
    }catch(error){if(error instanceof StaffAuthError)throw error;return page(fields,error instanceof RangeError?error.message:'Operation could not be verified. Review current versions, provider configuration and fresh capacity before a new operation; no success is claimed.',error instanceof RangeError?400:503);}
  }catch(error){return new Response('<h1>Featured merchandise unavailable</h1><p><a href="/guide/login">Sign in</a> · <a href="/merch">Public merchandise</a></p>',{status:error instanceof StaffAuthError?error.status:503,headers:{'Content-Type':'text/html; charset=utf-8'}});}
}
