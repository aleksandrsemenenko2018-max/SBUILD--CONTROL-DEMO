// Client-side preflight only; server must independently enforce evidence and permissions.
const rules = {
 electrical:['concealed-wiring','junctions','protective-connections'],
 water:['pipe-routing','concealed-joints','pressure-test'],
 sewerage:['pipe-routing','slopes','concealed-joints'],
 heating:['circuit-routing','concealed-joints','pressure-test'],
 waterproofing:['corners','penetrations','joints'],
 drywall:['frame','concealed-services'],
 roofing:['underlay','ventilation','flashings'],
 ventilation:['duct-routing','concealed-joints'],
 airConditioning:['refrigerant-routing','condensate-routing'],
 septic:['connections','before-backfill'],
 tile:['substrate','waterproofing'],
 plaster:['substrate'],
 panels:['concealed-fixings'],
 paving:['base','drainage'],
 landscaping:['concealed-irrigation'],
 painting:[]
};
export function photoRequirements(trade) {
 if(!Object.hasOwn(rules,trade)) throw new RangeError('Unknown trade');
 return ['before',...rules[trade],'after'].map(kind=>({kind,repeatBeforeClosing:rules[trade].includes(kind)}));
}
export function missingEvidence({trade,taskId,workerId,photos,closingTaskId,closingWorkerId}) {
 if(!taskId||!workerId||!Array.isArray(photos)) throw new TypeError('Invalid task');
 if(Boolean(closingTaskId)!==Boolean(closingWorkerId)||closingTaskId===taskId) throw new TypeError('Invalid closing task');
 const valid=(p,kind,id,author)=>p.kind===kind&&p.taskId===id&&p.workerId===author&&p.reviewStatus==='approved'&&typeof p.id==='string'&&p.id.length>0;
 const missing=[];
 for(const rule of photoRequirements(trade)){
 const original=photos.filter(p=>valid(p,rule.kind,taskId,workerId));
 if(!original.length) missing.push({taskId,kind:rule.kind});
 if(closingTaskId&&rule.repeatBeforeClosing&&!photos.some(p=>valid(p,rule.kind,closingTaskId,closingWorkerId)&&p.sourceTaskId===taskId&&original.some(o=>o.id===p.sourcePhotoId&&o.id!==p.id))) missing.push({taskId:closingTaskId,kind:rule.kind});
 }
 return missing;
}
