import {verifyBatch} from './check.mjs';

Deno.serve(async request=>{
  const origin=Deno.env.get('SBUILD_PDF_ORIGIN');
  if(!origin || origin!==request.headers.get('origin'))return new Response(null,{status:403});
  const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization,apikey,x-client-info,content-type','Access-Control-Allow-Methods':'POST,OPTIONS','Cache-Control':'no-store'};
  if(request.method==='OPTIONS')return new Response(null,{headers});
  try {
    const url=Deno.env.get('SUPABASE_URL')!;
    const auth={apikey:Deno.env.get('SUPABASE_ANON_KEY')!,Authorization:request.headers.get('authorization')!};
    const get=async(path:string)=>{
      const r=await fetch(url+path,{headers:auth,redirect:'error'});
      if(!r.ok)throw Error();
      return r;
    };
    if(request.method!=='POST'|| !auth.Authorization)throw Error();
    const user=await (await get('/auth/v1/user')).json();
    if(!user.id)throw Error();
    const [owner]=await (await get('/rest/v1/sbuild_profiles?select=user_id&role=eq.owner&active=is.true&user_id=eq.'+encodeURIComponent(user.id))).json();
    if(owner?.user_id!==user.id)throw Error();
    const text=await request.text();
    if(text.length>2000000)throw Error();
    await verifyBatch(JSON.parse(text),{
      catalog:async(id:string)=>(await (await get('/rest/v1/sbuild_project_pdfs?select=id,storage_path,file_size,project_id,room_id&id=eq.'+id)).json())[0],
      download:async(path:string)=>new Uint8Array(await (await get('/storage/v1/object/authenticated/sbuild-project-pdfs/'+path.split('/').map(encodeURIComponent).join('/'))).arrayBuffer()),
      record:async(operation:string,marks:unknown[])=>{
        const key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
        const r=await fetch(url+'/rest/v1/rpc/sbuild_record_pdf_checks',{method:'POST',redirect:'error',
          headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},
          body:JSON.stringify({p_user:user.id,p_operation:operation,p_marks:marks})});
        if(!r.ok)throw Error();
      }
    });
    return Response.json({verified:true},{headers});
  } catch {return Response.json({verified:false},{headers,status:403});}
});
