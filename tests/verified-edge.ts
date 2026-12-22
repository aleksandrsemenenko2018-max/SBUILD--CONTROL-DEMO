// No network, no listening socket. Exercise the production entry point with synthetic HTTP.
import {strict as assert} from 'node:assert';
const bytes=await Deno.readFile('tests/fixtures/graphic-plan.pdf');
const id='00000000-0000-4000-8000-000000000010';
const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
const mark={schema:1,id:'M1.1',document:{pdfId:id,projectId:id,roomId:null},binding:{projectId:id},
 page:1,pdfSha256:sha,points:[[20,20],[120,20]],unit:'м.п.',depthMetres:null,verified:true,
 scale:{points:[[10,10],[110,10]],metres:5},review:{quantity:5,label:'Line',kind:'work',unit:'м.п.'}};
let handle:(r:Request)=>Promise<Response>;
const env={SBUILD_PDF_ORIGIN:'https://local.invalid',SUPABASE_URL:'https://api.invalid',SUPABASE_ANON_KEY:'public-test',SUPABASE_SERVICE_ROLE_KEY:'private-test'};
Object.assign(Deno,{serve:(fn:typeof handle)=>handle=fn});
Object.assign(Deno.env,{get:(k:keyof typeof env)=>env[k]});
let owner=false,downloads=0,proofs=0;
globalThis.fetch=async (u,opts)=>{
  const url=new URL(String(u));
  assert.equal(url.origin,env.SUPABASE_URL);
  const path=url.pathname;
  const rpc=path==='/rest/v1/rpc/sbuild_record_pdf_checks';
  assert.equal(new Headers(opts?.headers).get('Authorization'),rpc?'Bearer private-test':'Bearer user-test');
  if(path==='/auth/v1/user')return Response.json({id});
  if(path==='/rest/v1/sbuild_profiles')return Response.json(owner?[{user_id:id}]:[]);
  if(path==='/rest/v1/sbuild_project_pdfs')return Response.json([{id,project_id:id,room_id:null,file_size:bytes.length,storage_path:'plan.pdf'}]);
  if(path==='/storage/v1/object/authenticated/sbuild-project-pdfs/plan.pdf'){downloads++;return new Response(bytes);}
  if(rpc){proofs++;assert.deepEqual(JSON.parse(String(opts?.body)),{p_user:id,p_marks:[mark],p_operation:id});return new Response(null);}
  throw Error('Unexpected path');
};
await import('../supabase/functions/verify-estimate-pdf/index.ts');
const run=()=>handle(new Request('https://api.invalid/',{method:'POST',headers:{origin:env.SBUILD_PDF_ORIGIN,authorization:'Bearer user-test'},body:JSON.stringify({marks:[mark],operation:id})}));
assert.equal((await run()).status,403);
assert.equal(downloads,0);
owner=true;
assert.equal((await run()).status,200);
assert.equal(downloads,1);
assert.equal(proofs,1);
console.log('PASS Deno Edge entry, owner gate, scoped Storage download and private receipt');
