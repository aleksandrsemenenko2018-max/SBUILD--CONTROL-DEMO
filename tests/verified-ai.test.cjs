const test = require('node:test');
const assert = require('node:assert/strict');

test('owner-only estimate review sends names only and binds manual confirmation to exact evidence', async () => {
  const {createPlanAnalysisHandler}=await import('../supabase/functions/sbuild-plan-analysis/handler.mjs');
  const {requestEstimate,applyConfirmed}=await import('../modules/estimate-generator.js');
  const projectId='00000000-0000-4000-8000-000000000010';
  const pdfHash='a'.repeat(64);
  const rows=[{page:2,label:'Primer',source:'Primer | 8 l | private 2200',quantity:8,unit:'л',kind:'work',
    basis:{label:'Primer',quantity:8,unit:'л',description:'8 l'}}];
  const context={projectId,ownerConsent:true,pdfHash,rows,
    lines:[{page:2,text:rows[0].source},{page:4,text:'Unknown width'}],
    references:[{page:4,source:'Unknown width',dimensionIssue:{issue:'missing'}}]};
  const config={enabled:true,estimateEnabled:true,apiKey:'stub',model:'stub',publishableKey:'stub',
    supabaseUrl:'https://mock.invalid'};
  let owner=false;
  const sent=[],claims=[];
  const handler=createPlanAnalysisHandler(config,async(url,opts)=>{
    if(url===config.supabaseUrl+'/auth/v1/user') return Response.json({id:'00000000-0000-4000-8000-000000000001'});
    if(url===config.supabaseUrl+'/rest/v1/rpc/sbuild_claim_estimate_review'){
      claims.push(JSON.parse(opts.body));
      return owner?Response.json(true):Response.json(false,{status:403});
    }
    assert.equal(url,'https://api.openai.com/v1/responses');
    sent.push(JSON.parse(opts.body));
    return Response.json({status:'completed',output:[{content:[{type:'output_text',
      text:JSON.stringify({items:[{line:0,decision:'material'}]})}]}]});
  });
  const submit=body=>handler(new Request('https://mock.invalid/plan',{
    method:'POST',headers:{authorization:'Bearer stub'},body:JSON.stringify(body)}));
  const invoke=async body=>{
    const res=await submit(body);
    return {data:await res.json(),error:!res.ok};
  };
  const raw={mode:'estimate-v1',projectId,pdfSha256:pdfHash,lines:[{page:2,text:'Primer'}]};
  assert.equal((await submit(raw)).status,403);
  assert.equal((await submit({...raw,ownerConsent:true,lines:[{page:2,text:rows[0].source}]})).status,400);
  assert.equal(claims.length,0);
  await assert.rejects(requestEstimate(context,invoke));
  assert.equal(sent.length,0);
  owner=true;
  const {proposals}=await requestEstimate(context,invoke);
  assert.equal(sent.length,1);
  assert.deepEqual(JSON.parse(sent[0].input),[{line:0,text:'Primer'}]);
  assert.equal(sent[0].store,false);
  assert.deepEqual(claims.at(-1),{p_owner_consent:true,p_project_id:projectId,p_pdf_sha256:pdfHash});
  assert.equal(proposals[1].reason,'missing');
  assert.equal(proposals[1].draft,undefined);
  assert.equal(applyConfirmed(rows,[{...proposals[0],check:{checked:false}}]),0);
  assert.equal(rows[0].kind,'work');
  assert.equal(applyConfirmed(rows,[{...proposals[0],check:{checked:true}}]),1);
  assert.equal(rows[0].kind,'material');
  assert.equal(rows[0].approved,false);
  assert.ok(rows[0].basis.description.includes(pdfHash+' · с. 2'));
  assert.equal(rows[0].workerRate,'');
  assert.equal(rows[0].customerRate,'');
  await requestEstimate(context,invoke);
  assert.equal(sent.length,1);
});
