// Forward only the caller's verified session. The database repeats authorization.
export function endpoint(kind, env, send = fetch) {
 const actions = kind === 'invitations' ? ['create','redeem'] : ['list','approve','reject','history','cancel'];
 return async req => {
  const origin = req.headers.get('origin');
  const headers = {'Cache-Control':'no-store','Access-Control-Allow-Origin':env.origin,
   'Access-Control-Allow-Headers':'authorization, apikey, x-client-info, content-type',
   'Access-Control-Allow-Methods':'POST, OPTIONS','Vary':'Origin'};
  const deny = () => Response.json({error:'Access denied'},{headers,status:403});
  try {
   if (!env.origin || env.origin==='*' || (origin && origin!==env.origin)) return deny();
   if (req.method==='OPTIONS') return new Response(null,{headers,status:204});
   const authorization=req.headers.get('authorization');
   if (req.method!=='POST' || !/^Bearer [^\s]+$/i.test(authorization||'') ||
       !env.key || !env.url || new URL(env.url).protocol!=='https:') return deny();
   const text=await req.text();
   if(text.length>4096) return deny();
   const body=JSON.parse(text);
   if(!actions.includes(body?.action)) return deny();
   const api={authorization,apikey:env.key,'Content-Type':'application/json'};
   const session=await send(env.url+'/auth/v1/user',{headers:api,redirect:'error'});
   if(!session.ok || !(await session.json()).id) return deny();
   const response=await send(env.url+'/rest/v1/rpc/sbuild_access_request',{
    method:'POST',headers:api,body:JSON.stringify({body}),redirect:'error'});
   if(!response.ok) return deny();
   const data=await response.json();
   if(body.action==='create') return Response.json({code:data.code,token:data.token},{headers});
   if(['list','history'].includes(body.action)){
    const requests=data.requests.map(({request_id,user_id,requested_name,requested_role,project_id,ends_at,valid_until,status,decided_at,revoked_at})=>
     ({request_id,user_id,requested_name,requested_role,project_id,ends_at,valid_until,status,decided_at,revoked_at}));
    return Response.json({requests},{headers});
   }
   return Response.json({status:data.status},{headers});
  } catch {return deny();}
 };
}
