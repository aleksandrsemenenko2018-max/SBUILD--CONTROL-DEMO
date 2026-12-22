import { topcemPipeMeshCheck } from '../modules/material-reference.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getScreedWorkflow, getDryliningWorkflow, evaluateCl51Sequence, checkPrimerSubstrate, checkMaterialPair, findMaterialByBarcode, materialReference, readMaterialPhoto, searchMaterialDocumentation } from '../modules/material-reference.js';

test('accepts only a documented manufacturer system and keeps unknown pairs unresolved', () => {
  for (const pair of [['ct17', 'cl51'], ['cl51', 'ct17']]) {
    const known = checkMaterialPair(...pair);
    assert.equal(known.state, 'documented');
    assert.equal(known.source, materialReference.find(product => product.id === 'cl51').source);
  }
  assert.match(checkMaterialPair('cl51', 'cl152').source, /ceresit-cl-152/);
  assert.equal(checkMaterialPair('ct17', 'cl152').state, 'unknown');
  assert.deepEqual(checkMaterialPair('rotband', 'cl51').state, 'unknown');
  assert.deepEqual(checkMaterialPair('', 'cl51').state, 'incomplete');
  assert.deepEqual(checkMaterialPair('ct17', 'ct17').state, 'incomplete');
});

test('catalog cites only official sites and leaves unverifiable rates blank', () => {
  const hosts = new Set(['knauf.com', 'www.ceresit.ua', 'datasheets.tdx.henkel.com', 'baumit.ua', 'www.sniezka.ua', 'farbex.ua', 'my.farbex.ua', 'www.caparol.ua', 'eshop.juta.cz', 'pim.knaufinsulation.com', 'cdnmedia.mapei.com', 'ukr.sika.com']);
  for (const product of materialReference) {
    for (const url of [product.source, product.technicalSheet].filter(Boolean)) {
      const source = new URL(url);
      assert.equal(source.protocol, 'https:');
      assert.ok(hosts.has(source.hostname));
    }
  }
  assert.deepEqual(materialReference.find(product => product.id === 'rotband').consumption, {
    quantity: 8.5, unit: 'кг/м²', thicknessMm: 10
  });
  assert.equal(materialReference.find(product => product.id === 'rotband-finish').consumption, undefined);
});

test('detects a catalog package without uploading the photo and rejects unclear results', async () => {
  const pixels = { close() { closed++; } };
  const file = { type: 'image/png', size: 100 };
  let closed = 0;
  class Detector {
    static async getSupportedFormats() { return ['ean_13']; }
    async detect() { return [{ rawValue: '4820113531378' }]; }
  }
  const found = await readMaterialPhoto(file, Detector, async () => pixels);
  assert.equal(found.product.id, 'rotband');
  assert.equal(found.packageSize, '30 кг');
  assert.equal(closed, 1);
  assert.equal(findMaterialByBarcode('1234567890123'), null);
  await assert.rejects(readMaterialPhoto(file, null), /вручну/);
  class MoreThanOne extends Detector {
    async detect() { return [{ rawValue: '4820113531378' }, { rawValue: '5901793357355' }]; }
  }
  await assert.rejects(readMaterialPhoto(file, MoreThanOne, async () => pixels), /кілька/);
  assert.equal(closed, 2);
});

test('preserves application conditions, rate ranges, and verified packaging identifiers', () => {
  const products = new Map(materialReference.map(product => [product.id, product]));
  assert.deepEqual(products.get('ct190').consumptionExamples, [
    { condition: 'Приклеювання мінераловатних плит', quantity: 6, unit: 'кг/м²' },
    { condition: 'Армований захисний шар', quantity: 4, maximum: 6, unit: 'кг/м²' }
  ]);
  assert.equal(products.get('cn69').consumptionExamples[0].quantity, 1.8);
  assert.match(products.get('cn69').consumptionExamples[0].condition, /кожен 1 мм/);
  assert.match(products.get('cn69').note, /Шар 2 мм допускається лише/);
  assert.deepEqual(products.get('ce40').consumptionExamples[1],
    { condition: 'Мозаїка 5 × 5 см, шов 3 мм', quantity: 0.7, unit: 'кг/м²' });
  assert.match(products.get('uniflott').note, /HRAK 12,5 мм/);
  assert.deepEqual(products.get('uniflott').consumptionExamples.map(item => item.quantity), [0.3, 0.5, 0.25]);
  assert.equal(findMaterialByBarcode('4003982245687').packageSize, '25 кг');
  assert.equal(findMaterialByBarcode('4003982200846').packageSize, '75 м');
  assert.equal(findMaterialByBarcode('4003982245681'), null);
});

test('returns specific documented compatibility for both selection orders only', () => {
  for (const [first, second, condition, source] of [
    ['uniflott', 'kurt', /AK, SFK/, /c58091b3/],
    ['ct17', 'cn69', /підготовки тріщин.*CC 83/, /CN-69-uk_UA/],
  ]) {
    const result = checkMaterialPair(first, second);
    assert.equal(result.state, 'documented');
    assert.match(result.text, condition);
    assert.match(result.source, source);
    assert.deepEqual(checkMaterialPair(second, first), result);
  }
  assert.equal(checkMaterialPair('ct190-pro', 'ct325').state, 'unknown');
  assert.equal(checkMaterialPair('cl51', 'ce40').state, 'unknown');
});

test('finds indexed manufacturer documentation by brand, model and material type', () => {
  const [primer] = searchMaterialDocumentation('CERESIT CT-17');
  assert.match(primer.technicalSheet, /CERESIT-CT-17-uk_UA\.pdf$/);
  assert.deepEqual(searchMaterialDocumentation('ct17').map(product => product.id), ['ct17']);
  assert.deepEqual(searchMaterialDocumentation('армувальна стрічка').map(product => product.id), ['kurt']);
  assert.deepEqual(searchMaterialDocumentation('Ceresit CT-170'), []);
  assert.equal(searchMaterialDocumentation('  ').length, materialReference.length);
});

test('finds distinct finish, plaster, paint and primer cards without assuming rate or cross-system compatibility', () => {
 const examples = [["baumit-mpi25","Baumit MPI 25"],["acryl-putz-st10","Śnieżka ACRYL-PUTZ ST10 Start"],["knauf-polymer-finish","Knauf Polymer Finish"],["farbex-acrylic-filler","Farbex фінішна акрилова шпаклівка"],["caparol-latex-satin-20","Caparol Latex Satin 20"],["ct48","Ceresit CT 48 Silicone Self Clean"],["ct54","Ceresit CT 54 Silicate Aero"],["ct19","Ceresit CT 19 Бетонконтакт"],["ct16","Ceresit CT 16 Quartzcontact"]];
 for (const [id, name] of examples) {
   const card = searchMaterialDocumentation(name).find(item => item.id === id);
   assert.ok(card?.note);
   assert.equal(card.consumption, undefined);
 }
 assert.match(materialReference.find(x=>x.id==='acryl-putz-st10').type, /Гіпсова/u);
 assert.equal(checkMaterialPair('ct19','ct54').state,'unknown');
 assert.equal(checkMaterialPair('ct16','ct48').state,'unknown');
});

test('only compares verified combinations of primer, substrate and intended finish', () => {
 const base = { condition:'prepared', absorption:'dense', substrate:'concrete', finish:'plaster' };
 assert.equal(checkPrimerSubstrate({ ...base, product:'ct19' }).state,'documented');
 assert.equal(checkPrimerSubstrate({ ...base, product:'ct19', condition:'unchecked' }).state,'unknown');
 assert.equal(checkPrimerSubstrate({ ...base, product:'ct19', absorption:'unknown' }).state,'unknown');
 assert.equal(checkPrimerSubstrate({ ...base, product:'ct16', finish:'decorative', substrate:'mineral' }).state,'documented');
 assert.equal(checkPrimerSubstrate({ ...base, product:'ct16', substrate:'mineral' }).state,'unknown');
 assert.equal(checkPrimerSubstrate({ ...base, product:'unverified' }).state,'unknown');
});

test('CL 51 sequence rejects an unchecked substrate and a premature second coat', () => {
 const base = { scope:'interior-tiled-wet-room', substrate:'prepared-mineral',
   primed:true, junctions:'taped', firstCured:true, secondStarted:false };
 assert.match(evaluateCl51Sequence({ ...base, scope:'pool' }).text,/занурення/);
 assert.equal(evaluateCl51Sequence({ ...base, substrate:'unknown' }).state,'hold');
 assert.match(evaluateCl51Sequence({ ...base, primed:false, firstCured:false }).text,/CT 17/);
 assert.equal(evaluateCl51Sequence({ ...base, primed:false, secondStarted:true }).state,'hold');
 assert.equal(evaluateCl51Sequence({ ...base, junctions:'required-pending', firstCured:false }).source,
   materialReference.find(x=>x.id==='cl152').source);
 assert.equal(evaluateCl51Sequence({ ...base, firstCured:false, secondStarted:true }).state,'hold');
 assert.equal(evaluateCl51Sequence({ ...base, junctions:'required-pending', secondStarted:true }).state,'hold');
 assert.match(evaluateCl51Sequence(base).text,/перехресними/);
 assert.equal(evaluateCl51Sequence({ ...base, secondStarted:true }).state,'review');
});

test('separates cited board assemblies and roof-layer roles without implying generic approval', () => {
 const expected=[["knauf-w111","Knauf W111.ua"],["knauf-w112","Knauf W112.ua"],["knauf-d112","Knauf D112.ua"],["jutadach-135","JUTA JUTADACH 135"],["jutafol-d140","JUTA JUTAFOL D 140 SPECIÁL"],["homeseal-lds-100","Knauf Insulation HOMESEAL LDS 100"],["unifit-035","Knauf Insulation UNIFIT 035"]];
 for(const [id,name] of expected) assert.ok(searchMaterialDocumentation(name).find(x=>x.id===id)?.note);
 assert.equal(checkMaterialPair('jutadach-135','homeseal-lds-100').state,'unknown');
 assert.equal(checkMaterialPair('knauf-w111','knauf-w112').state,'unknown');
});

test('compacted screed and shrinkage fibre are separate technical guidance, not blanket structural substitution', () => {
 const screed=searchMaterialDocumentation('Mapei Topcem Pronto')[0];
 const fibre=searchMaterialDocumentation('SikaFiber PPM-12')[0];
 assert.equal(screed.id,'mapei-topcem-pronto');
 assert.match(fibre.note,/Не вважайте/u);
 assert.equal(checkMaterialPair(screed.id,fibre.id).state,'unknown');
});

test('drylining checklists are system-specific and do not substitute fixed dimensions or transfer another system', () => {
  const one=getDryliningWorkflow('knauf-w111'),two=getDryliningWorkflow('knauf-w112'),ceiling=getDryliningWorkflow('knauf-d112');
  assert.equal(one.steps.length,3);
  assert.match(one.steps[1],/напрямні UW і стійки CW/u);
  assert.match(two.steps[2],/кожного шару/u);
  assert.match(ceiling.steps[0],/навантаження/u);
  assert.notEqual(ceiling.source,one.source);
  assert.equal(new URL(ceiling.source).hostname,'knauf.com');
  assert.equal(getDryliningWorkflow('інша стеля'),null);
  assert.equal(getDryliningWorkflow('__proto__'),null);
  one.steps.pop();
  assert.equal(getDryliningWorkflow('knauf-w111').steps.length,3);
});

test('compacted screed workflows distinguish construction variants and do not trade mesh for shrinkage fibres',()=>{
  const screed=getScreedWorkflow('mapei-topcem-pronto');
  assert.notEqual(screed.bonded,screed.separated);
  assert.match(screed.floating,/проєктну товщину/u);
  assert.match(screed.finish,/залишкову вологість/u);
  assert.match(getScreedWorkflow('sikafiber-ppm12').reinforcement,/не замінюйте/u);
  assert.equal(getScreedWorkflow('arbitrary-fibre'),null);
});

test('explicit manufacturer and copied mixed-alphabet code lead to the verified product, never a nearby code', () => {
  assert.deepEqual(searchMaterialDocumentation('Церезіт СТ-17').map(item=>item.id),['ct17']);
  assert.deepEqual(searchMaterialDocumentation('Церезит СR66').map(item=>item.id),['cr66']);
  assert.deepEqual(searchMaterialDocumentation('Церезіт СR61'),[]);
  assert.deepEqual(searchMaterialDocumentation('Мапе́й Topcem Pronto').map(item=>item.id),['mapei-topcem-pronto']);
});

test('Topcem Pronto above pipes never transfers the mesh rule to an unverified project or fibre', () => {
  const verified={sheetConfirmed:true,layout:'unbonded-over-pipes',meshConfirmed:true};
  assert.equal(topcemPipeMeshCheck({...verified,coverMm:19.9}).state,'hold');
  assert.equal(topcemPipeMeshCheck({...verified,coverMm:20}).state,'review');
  assert.match(topcemPipeMeshCheck({...verified,coverMm:20}).source,/^https:\/\/cdnmedia\.mapei\.com\//);
  assert.equal(topcemPipeMeshCheck({...verified,layout:'bonded',coverMm:40}).state,'hold');
  assert.equal(topcemPipeMeshCheck({...verified,meshConfirmed:false,coverMm:40}).state,'hold');
});

test('CL 51 does not suggest applying primer or embedding missing tape over a hardened first coat', () => {
  const cured = {scope:'interior-tiled-wet-room', substrate:'prepared-mineral', primed:true,
    junctions:'required-pending', firstCured:true, secondStarted:false};
  const tape = evaluateCl51Sequence(cured);
  assert.equal(tape.state, 'hold');
  assert.match(tape.text, /шар уже затвердів.*огляд/);
  const preparation = evaluateCl51Sequence({...cured, primed:false, junctions:'not-required'});
  assert.equal(preparation.state, 'hold');
  assert.match(preparation.text, /підготовки.*огляд/);
  assert.match(tape.source, /datasheets\.tdx\.henkel\.com\/CERESIT-CL-51/);
});

test('manufacturer codes copied with typographic hyphens match only the exact documented model',()=>{
  for(const separator of ['‐','‑']){
    const cards=searchMaterialDocumentation('Церезіт СТ'+separator+'17');
    assert.deepEqual(cards.map(({id})=>id),['ct17']);
    assert.match(cards[0].technicalSheet,/CERESIT-CT-17-uk_UA\.pdf$/);
    assert.deepEqual(searchMaterialDocumentation('Церезіт СТ'+separator+'170'),[]);
  }
});

test('the official drywall system sheet is found when a drawing separates its exact code', () => {
  for (const [query,id] of [
    ['Кнауф W 111.ua','knauf-w111'],
    ['Кнауф W 112.ua','knauf-w112'],
    ['Knauf D‑112.ua','knauf-d112'],
  ]) {
    const matches = searchMaterialDocumentation(query);
    assert.deepEqual(matches.map(item=>item.id),[id],query);
    assert.equal(matches[0].technicalSheet,materialReference.find(item=>item.id===id).technicalSheet);
    assert.equal(new URL(matches[0].technicalSheet).hostname,'knauf.com');
  }
  assert.deepEqual(searchMaterialDocumentation('Knauf W 113.ua'),[]);
  assert.deepEqual(searchMaterialDocumentation('Knauf D 111.ua'),[]);
  assert.deepEqual(searchMaterialDocumentation('Knauf W 1120.ua'),[]);
  assert.deepEqual(searchMaterialDocumentation('Knauf W 112 або D 112'),[]);
});

test('unbonded Topcem reinforcement points to the product sheet without authorizing generic fibre substitution', () => {
  const guidance = getScreedWorkflow('mapei-topcem-pronto');
  assert.match(guidance.separatedReinforcement, /незчепленої Topcem Pronto.*зварну.*Mapefibre ST30/u);
  assert.match(guidance.separatedReinforcement, /не дозвіл.*проєктного.*над трубами.*окремо/u);
  assert.equal(guidance.source, 'https://cdnmedia.mapei.com/docs/librariesprovider57/products-documents/1_00209_topcem-pronto_en_5c131bd0c38e4a01bab21ddf791e0175.pdf?sfvrsn=e2828a21_0');
  assert.equal(getScreedWorkflow('sikafiber-ppm12').separatedReinforcement, undefined);
});

test('CE 40 instructions distinguish regular tile joints from movement joints and plumbing abutments', () => {
  const [ce40] = searchMaterialDocumentation('Ceresit CE 40 Aquastatic');
  assert.equal(ce40.id,'ce40');
  assert.match(ce40.note,/міжплиткові шви.*після затвердіння клею/u);
  assert.match(ce40.note,/деформаційних швів і примикань сантехніки.*CS 25 MicroProtect, а не CE 40/u);
  assert.equal(ce40.technicalSheet,'https://datasheets.tdx.henkel.com/CERESIT-CE-40-uk_UA.pdf');
});

test('Rotband Finish exact search exposes its Ukrainian technical passport, not the Rotband plaster sheet', () => {
  const [finish] = searchMaterialDocumentation('Knauf Rotband Finish');
  assert.equal(finish.id, 'rotband-finish');
  assert.equal(finish.technicalSheet, 'https://knauf.com/api/download-center/v1/assets/ef516514-9266-48cb-8cb3-79eee4291a50?country=ua&download=true&locale=uk-UA');
  assert.notEqual(materialReference.find(product=>product.id==='rotband').technicalSheet,finish.technicalSheet);
});

test('CL 51 waits for the first coat to harden when tape was already installed in it', () => {
  const staged = {scope:'interior-tiled-wet-room',substrate:'prepared-mineral',primed:true,
    junctions:'taped',firstCured:false,secondStarted:false};
  const waiting = evaluateCl51Sequence(staged);
  assert.equal(waiting.state,'hold');
  assert.match(waiting.text,/Дочекайтеся твердіння першого шару/u);
  assert.doesNotMatch(waiting.text,/Нанесіть перший шар/u);
  assert.match(waiting.source,/CERESIT-CL-51-uk_UA[.]pdf$/);
  assert.match(evaluateCl51Sequence({...staged,firstCured:true}).text,/Нанесіть другий шар/u);
});

test('Knauf Polymer Finish exact lookup links its P514-2.ua technical passport', () => {
  const [polymer] = searchMaterialDocumentation('Knauf Polymer Finish');
  const [rotband] = searchMaterialDocumentation('Knauf Rotband Finish');
  assert.equal(polymer.id, 'knauf-polymer-finish');
  assert.equal(polymer.technicalSheet, 'https://knauf.com/api/download-center/v1/assets/c33ccbf3-c6e3-4ac0-ae50-cb19caddda4c?country=ua&download=true');
  assert.equal(rotband.id, 'rotband-finish');
  assert.notEqual(rotband.technicalSheet, polymer.technicalSheet);
});

test('manufacturer evidence is specific to Caparol Satin 20 and Rotband Finish', () => {
  const cap = materialReference.find(p => p.id === 'caparol-latex-satin-20');
  const finish = materialReference.find(p => p.id === 'rotband-finish');
  assert.equal(cap.sourceLabel, "Технічна інформація виробника №324");
  assert.match(cap.source, /^https:\/\/www\.caparol\.ua\/.*\/TI_LatexSatin_20_UA\.pdf$/);
  assert.equal(finish.note, "Перед розрахунком звірте тип суміші та фасування з технічною документацією. Наступний шар наносіть лише після висихання попереднього. Час висихання залежить від температури й відносної вологості.");
  assert.equal(finish.technicalSheet, 'https://knauf.com/api/download-center/v1/assets/ef516514-9266-48cb-8cb3-79eee4291a50?country=ua&download=true&locale=uk-UA');
  assert.deepEqual(materialReference.filter(p => p.sourceLabel === cap.sourceLabel), [cap]);
  assert.deepEqual(materialReference.filter(p => p.note === finish.note), [finish]);
});
