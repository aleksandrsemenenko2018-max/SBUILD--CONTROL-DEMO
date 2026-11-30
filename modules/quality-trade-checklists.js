// Draft inspection templates; project specifications and manufacturer instructions prevail.
export const tradeChecklists = Object.freeze({
  plaster: ['Verify substrate stability and preparation','Check compatible primer and plaster system','Check plane, corners and thickness against project','Record curing conditions and defects'],
  tile: ['Verify substrate flatness and waterproofing acceptance','Check layout and movement joints','Check adhesive coverage by lifting a sample tile','Check grout, slopes and finish'],
  drywall: ['Verify frame spacing and fixings against system specification','Photograph concealed services before closing','Check board joints and fastener placement','Check surface finish and fire/acoustic details'],
  painting: ['Verify substrate moisture and preparation','Check primer and coating compatibility','Check coverage and appearance under agreed lighting'],
  panels: ['Verify substrate and fixing layout','Check expansion allowances and joints','Check mechanical fixings and finish'],
  paving: ['Verify base compaction and drainage','Check levels and edge restraints','Check joints and surface stability'],
  landscaping: ['Verify grading and drainage','Check soil preparation and planting specification','Check irrigation and establishment requirements'],
  sewerage: ['Verify pipe slopes and supports','Check joints and access for cleaning','Record leak test before concealment'],
  water: ['Verify pipe material and supports','Record pressure test per project','Photograph concealed connections'],
  heating: ['Verify circuit layout and insulation','Record pressure test and flushing','Record commissioning and balancing'],
  septic: ['Verify approved location and installation specification','Check watertightness and connections','Record commissioning before backfill'],
  ventilation: ['Verify duct routing and supports','Check sealing and insulation','Record measured airflow at commissioning'],
  airConditioning: ['Verify equipment placement and condensate drainage','Record qualified installer leak and evacuation checks','Record commissioning'],
  electrical: ['Verify circuit identification and protective measures','Photograph concealed wiring','Record qualified electrician test results'],
  waterproofing: ['Verify substrate and compatible system','Photograph corners, penetrations and joints','Record specified integrity test before covering'],
  roofing: ['Verify underlay and ventilation paths','Check flashing and penetrations','Photograph concealed layers before covering']
});
export function checklistForTrade(trade) {
  if (!Object.hasOwn(tradeChecklists, trade)) throw new RangeError('Unknown trade');
  return tradeChecklists[trade].map((label,index)=>({id:trade+'-'+(index+1),label,required:true}));
}
