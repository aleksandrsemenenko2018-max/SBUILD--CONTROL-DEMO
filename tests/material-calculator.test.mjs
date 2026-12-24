import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateMaterial, materialRequestOptions } from '../modules/material-calculator.js';
import { materialReference } from '../modules/material-reference.js';
import { estimateMaterialDraft } from '../modules/material-request-draft.js';

test('calculates plaster and putty from the manufacturer rate, reserve and bag size', () => {
  const inputs = { area: '20', thickness: '2', rate: '1.25', packageSize: '10', reserve: '10' };
  for (const kind of ['plaster', 'putty']) {
    const result = calculateMaterial(kind, inputs);
    assert.ok(Math.abs(result.quantity - 55) < 1e-10);
    assert.equal(result.unit, 'кг');
    assert.equal(result.packageCount, 6);
    assert.equal(result.coveragePerBag, 4);
    assert.equal(calculateMaterial(kind, { ...inputs, area: 5, reserve: 0 }).coveragePerBag, 4);
    assert.equal(calculateMaterial(kind, { ...inputs, thickness: 4 }).coveragePerBag, 2);
  }
});

test('keeps starter and finishing putty rates, packages and procurement names separate', () => {
  // Synthetic documented inputs, with no implicit manufacturer default.
  const starterInput = { area: 20, thickness: 3, rate: 1.25, packageSize: 20, reserve: 10 };
  const finishInput = { area: 20, thickness: 0.5, rate: 0.8, packageSize: 8, reserve: 5 };
  const starter = calculateMaterial('starterPutty', starterInput);
  const finish = calculateMaterial('finishingPutty', finishInput);
  assert.equal(starter.packageCount, 5);
  assert.equal(finish.packageCount, 2);
  assert.deepEqual(materialRequestOptions('starterPutty', starter),
    [{ id: 'measured', material: 'Стартова шпаклівка', unit: 'кг', quantity: 82.5 },
      { id: 'packaged', material: 'Стартова шпаклівка', unit: 'міш.', quantity: 5 }]);
  assert.deepEqual(materialRequestOptions('finishingPutty', finish),
    [{ id: 'measured', material: 'Фінішна шпаклівка', unit: 'кг', quantity: 8.4 },
      { id: 'packaged', material: 'Фінішна шпаклівка', unit: 'міш.', quantity: 2 }]);
  assert.throws(() => calculateMaterial('starterPutty', { ...starterInput, rate: '' }), /Витрата/);
  assert.throws(() => calculateMaterial('finishingPutty', { ...finishInput, thickness: 0 }), /Товщина/);
});

test('rounds profiles up to whole pieces', () => {
  const result = calculateMaterial('profiles', { area: 6, rate: 2.1, packageSize: 3 });
  assert.ok(Math.abs(result.quantity - 12.6) < 1e-10);
  assert.equal(result.packageCount, 5);
});

test('derives stud profile metres from wall height, wall length and project spacing', () => {
  const wall = { wallLength: 3600, studLength: 2600, spacing: 600 };
  const result = calculateMaterial('wallStudProfiles', wall);
  assert.deepEqual(result, { quantity: 18.2, unit: 'м', packageCount: null, packageUnit: null });
  assert.deepEqual(materialRequestOptions('wallStudProfiles', result), [
    { id: 'measured', material: 'Стійковий профіль прямої стіни', unit: 'м', quantity: 18.2 },
  ]);
  assert.equal(calculateMaterial('wallStudProfiles', { ...wall, wallLength: 3601 }).quantity, 20.8);
  assert.equal(calculateMaterial('wallStudProfiles', { ...wall, wallLength: 250 }).quantity, 5.2);
  assert.equal(calculateMaterial('wallStudProfiles', { ...wall, reserve: 10 }).quantity, 20.8);
  assert.throws(() => calculateMaterial('wallStudProfiles', { ...wall, spacing: 0 }), /крок/);
});

test('plans separate profile quantities for a partition with a single internal doorway', () => {
  const partition = { wallLength: 3600, studLength: 2600, spacing: 600, leftSpan: 1200, doorSpan: 900,
    shortStudLength: 500, floorGap: 900, headerLength: 1100 };
  const studs = calculateMaterial('partitionStudProfiles', partition);
  const track = calculateMaterial('partitionTrackProfiles', partition);
  // Seven full studs and one short stud, then top, interrupted bottom and lintel blank.
  assert.equal(studs.quantity, 18.7);
  assert.equal(track.quantity, 7.4);
  assert.deepEqual(materialRequestOptions('partitionStudProfiles', studs),
    [{ id: 'measured', material: 'Перегородка з дверима · стійкові профілі', unit: 'м', quantity: 18.7 }]);
  assert.deepEqual(materialRequestOptions('partitionTrackProfiles', track),
    [{ id: 'measured', material: 'Перегородка з дверима · напрямні профілі', unit: 'м', quantity: 7.4 }]);
  assert.equal(calculateMaterial('partitionStudProfiles', { ...partition, doorSpan: 600 }).quantity, 18.2);
  assert.equal(calculateMaterial('partitionStudProfiles', { ...partition, reserve: 10 }).quantity, 21.8);
  assert.equal(calculateMaterial('partitionTrackProfiles', { ...partition, headerLength: '0' }).quantity, 6.3);
  assert.throws(() => calculateMaterial('partitionStudProfiles', { ...partition, leftSpan: 2700 }), /крайніми стійками/);
  assert.throws(() => calculateMaterial('partitionStudProfiles', { ...partition, shortStudLength: 2600 }), /коротшою/);
  assert.throws(() => calculateMaterial('partitionTrackProfiles', { ...partition, floorGap: 3600 }), /коротшим/);
  assert.throws(() => calculateMaterial('partitionTrackProfiles', { ...partition, headerLength: 800 }), /перекривати/);
});

test('calculates a two-opening partition with grouped reinforcement from project dimensions', () => {
  const input = { wallLength: 6000, studLength: 2600, spacing: 600,
    openings: '3600; 1200; 450; 1150; 0\n1200; 900; 500; 850; 1100',
    reinforcement: 'UA 75; 2600; 2\nUA 75; 2600; 1\nUA 75; 900; 1\nUA 100; 2200; 2' };
  const result = calculateMaterial('multiOpeningPartition', input);
  assert.deepEqual(result.items.map(item => [item.material, item.quantity]), [
    ['Перегородка · стійковий профіль', 26.95],
    ['Перегородка · напрямний профіль', 11.1],
    ['Підсилення · UA 75', 8.7],
    ['Підсилення · UA 100', 4.4],
  ]);
  const reserved = calculateMaterial('multiOpeningPartition', { ...input, reserve: 10 });
  assert.deepEqual(materialRequestOptions('multiOpeningPartition', reserved).map(row => [row.id, row.quantity, row.unit]), [
    ['profile-0', 30.5, 'м'], ['profile-1', 12.21, 'м'], ['profile-2', 12.2, 'м'], ['profile-3', 6.6, 'м'],
  ]);
  for (const openings of [
    '1200; 900; 500; 850; 1100\n2000; 1200; 450; 1150; 0',
    '1200; 900; 500; 850; 1100\n2100; 1200; 450; 1150; 0',
  ]) {
    assert.throws(() => calculateMaterial('multiOpeningPartition', { ...input, openings }), /перетинаються або торкаються/);
  }
  assert.throws(() => calculateMaterial('multiOpeningPartition', { ...input,
    openings: '4900; 1200; 450; 1150; 0' }), /положення/);
  assert.throws(() => calculateMaterial('multiOpeningPartition', { ...input,
    openings: '1200; 900; 0; 850; 1100' }), /короткі стійки/);
  assert.throws(() => calculateMaterial('multiOpeningPartition', { ...input, reinforcement: 'UA 75; 2600; 1,5' }), /ціла кількість/);
});

test('measures window junction profiles for three- and four-sided openings', () => {
  const opening = { width: 1.2, height: 1.5, horizontalSides: 1, windows: 2 };
  const measured = calculateMaterial('windowProfiles', opening);
  assert.deepEqual(measured, { quantity: 8.4, unit: 'м', packageCount: null, packageUnit: null });
  assert.deepEqual(materialRequestOptions('windowProfiles', measured),
    [{ id: 'measured', material: 'Профіль віконного примикання', quantity: 8.4, unit: 'м' }]);
  assert.equal(calculateMaterial('windowProfiles', { ...opening, horizontalSides: 2 }).quantity, 10.8);
  assert.equal(calculateMaterial('windowProfiles', { ...opening, reserve: 25 }).quantity, 10.5);
  assert.throws(() => calculateMaterial('windowProfiles', { ...opening, horizontalSides: 0 }), /горизонтальних боків/);
  assert.throws(() => calculateMaterial('windowProfiles', { ...opening, horizontalSides: 3 }), /один або два/);
  assert.throws(() => calculateMaterial('windowProfiles', { ...opening, windows: 2.5 }), /прорізів/);
});

test('calculates aluminum, perforated and facade corner stock from discrete unjoined edges', () => {
  const stock = { stockLength: 3000, packageSize: 2, sawKerf: 2, edges: '1900; 2\n1000; 2' };
  for (const [kind, material] of [
    ['aluminumCorners', 'Алюмінієвий кутик'],
    ['perforatedCorners', 'Перфорований кутик'],
    ['facadeCorners', 'Фасадний кутик'],
  ]) {
    const separate = calculateMaterial(kind, { ...stock, reuseOffcuts: 0 });
    assert.deepEqual(separate, { quantity: 4, unit: 'шт.', packageCount: 2, packageUnit: 'пак.' });
    const reuse = calculateMaterial(kind, { ...stock, reuseOffcuts: 1, reserve: 50 });
    assert.deepEqual(reuse, { quantity: 3, unit: 'шт.', packageCount: 2, packageUnit: 'пак.' });
    assert.deepEqual(materialRequestOptions(kind, reuse), [
      { id: 'measured', material, quantity: 3, unit: 'шт.' },
      { id: 'packaged', material, quantity: 2, unit: 'пак.' },
    ]);
    assert.throws(() => calculateMaterial(kind, { ...stock, edges: '3001; 1', reuseOffcuts: 1 }), /Стики/);
  }
});

test('applies kerf at an actual cut and validates corner edge entries', () => {
  const stock = { stockLength: 3000, packageSize: 3, sawKerf: 2, reuseOffcuts: 1 };
  assert.equal(calculateMaterial('facadeCorners', { ...stock, edges: '1499; 2' }).quantity, 1);
  assert.equal(calculateMaterial('facadeCorners', { ...stock, edges: '1500; 2' }).quantity, 2);
  assert.equal(calculateMaterial('facadeCorners', { ...stock, edges: '3000; 1' }).quantity, 1);
  assert.throws(() => calculateMaterial('facadeCorners', { ...stock, edges: '2999; 1' }), /пропил/);
  assert.throws(() => calculateMaterial('facadeCorners', { ...stock, edges: '1500; 1.5' }), /цілу кількість/);
  assert.throws(() => calculateMaterial('facadeCorners', { ...stock, edges: '1500; 1', reuseOffcuts: 2 }), /режим/);
});

test('rounds fastener quantities and packages to whole units', () => {
  assert.deepEqual(calculateMaterial('fasteners', { area: 10.1, rate: 3, packageSize: 20 }), {
    quantity: 31, unit: 'шт.', packageCount: 2, packageUnit: 'пак.'
  });
});

test('calculates cable length over multiple runs with reserve', () => {
  const result = calculateMaterial('cable', { length: 12.5, runs: 4, reserve: 20 });
  assert.deepEqual(result, { quantity: 60, unit: 'м', packageCount: null, packageUnit: null });
});

test('avoids counting an extra package when a product differs by floating-point noise', () => {
  const result = calculateMaterial('plaster', { area: 10, thickness: 1, rate: 0.1, packageSize: 0.1, reserve: 10 });
  assert.equal(result.packageCount, 11);
});

test('rejects invalid rates, ranges, package sizes, and non-integer cable runs', () => {
  assert.throws(() => calculateMaterial('toString', {}), /Виберіть матеріал/);
  assert.throws(() => calculateMaterial('cable', { length: ' ', runs: 4 }), /Довжина траси/);
  assert.throws(() => calculateMaterial('cable', { length: 10, runs: 0.5 }), /Кількість кабелів/);
  assert.throws(() => calculateMaterial('cable', { length: 10, runs: 1, reserve: -1 }), /відсоток запасу/);
  assert.throws(() => calculateMaterial('cable', { length: Number.MAX_VALUE, runs: 2 }), /діапазон/);
  assert.throws(() => calculateMaterial('plaster', { area: 1, thickness: 1, rate: 0, packageSize: 1 }), /Витрата/);
  assert.throws(() => calculateMaterial('putty', { area: 1, thickness: 1, rate: 1, packageSize: 0 }), /Маса мішка/);
  assert.throws(() => calculateMaterial('fasteners', { area: 1, rate: 1, packageSize: 0 }), /Кількість у пакованні/);
});

test('offers measured quantity and whole packages without rounding demand downward', () => {
  const calculation = calculateMaterial('plaster', { area: 1, thickness: 1, rate: 12.3451, packageSize: 10 });
  assert.deepEqual(materialRequestOptions('plaster', calculation), [
    { id: 'measured', material: 'Штукатурка', unit: 'кг', quantity: 12.346 },
    { id: 'packaged', material: 'Штукатурка', unit: 'міш.', quantity: 2 }
  ]);
  assert.equal(materialRequestOptions('cable', { unit: 'м', quantity: 0.1 + 0.2 })[0].quantity, 0.3);
  assert.throws(() => materialRequestOptions('cable', { unit: 'кг', quantity: 12 }), /розрахунок/);
  assert.throws(() => materialRequestOptions('cable', { unit: 'м', quantity: 1e20 }), /діапазоном/);
});

test('calculates tile pieces using actual dimensions and rounds both pieces and cartons up', () => {
  const result = calculateMaterial('tile', {
    area: 18.1, tileLength: 600, tileWidth: 300, packageSize: 6, reserve: 8
  });
  assert.deepEqual(result, { quantity: 109, unit: 'шт.', packageCount: 19, packageUnit: 'кор.' });
  assert.deepEqual(materialRequestOptions('tile', result), [
    { id: 'measured', material: 'Облицювальна плитка', unit: 'шт.', quantity: 109 },
    { id: 'packaged', material: 'Облицювальна плитка', unit: 'кор.', quantity: 19 }
  ]);
  assert.equal(calculateMaterial('tile', {
    area: 0.18, tileLength: 600, tileWidth: 300, packageSize: 1
  }).quantity, 1);
  assert.throws(() => calculateMaterial('tile', {
    area: 18.1, tileLength: 600, tileWidth: 300, packageSize: 1.5
  }), /коробці/);
});

test('calculates grout by the stated dry consumption and packs', () => {
  const values = { area: 18.1, rate: 0.4, packageSize: 2, reserve: 8 };
  const result = calculateMaterial('grout', values);
  assert.ok(Math.abs(result.quantity - 7.8192) < 1e-10);
  assert.equal(result.packageCount, 4);
  assert.deepEqual(materialRequestOptions('grout', result).map(option => [option.quantity, option.unit]),
    [[7.82, 'кг'], [4, 'пак.']]);
  assert.throws(() => calculateMaterial('grout', { ...values, rate: '' }), /технічним листом/);
});

test('converts uniform concrete thickness in mm to wet-mix cubic metres', () => {
  const result = calculateMaterial('concrete', { area: 20.24, thickness: 80, reserve: 6 });
  assert.ok(Math.abs(result.quantity - 1.716352) < 1e-10);
  assert.equal(result.packageCount, null);
  assert.deepEqual(materialRequestOptions('concrete', result), [
    { id: 'measured', material: 'Бетонна суміш', unit: 'м³', quantity: 1.717 }
  ]);
  assert.throws(() => calculateMaterial('concrete', { area: 20.24, thickness: 0 }), /товщина/i);
});


test('stages only an approved material line with a valid unit and rounds without copying prices', () => {
  const row = { kind: 'material', approved: true, label: ' Фарба ', unit: ' л ', quantity: '2.3764',
    source: 'Vendor note', workerRate: 120, customerRate: 180 };
  assert.deepEqual(estimateMaterialDraft(row), { material: 'Фарба', unit: 'л', quantity: 2.377 });
  for (const change of [{ kind: 'work' }, { approved: false }, { unit: ' ' }, { label: 1 },
    { quantity: true }, { quantity: 0 }, { quantity: Infinity }, { quantity: Number.MAX_VALUE }]) {
    assert.equal(estimateMaterialDraft({ ...row, ...change }), null);
  }
});

test('calculates liquid paint from millilitres per square metre for each specified layer', () => {
  const input = { area: 50, coats: 2, rate: 140, packageSize: 5, reserve: 10 };
  const result = calculateMaterial('paintVolume', input);
  assert.ok(Math.abs(result.quantity - 15.4) < 1e-10);
  assert.deepEqual(materialRequestOptions('paintVolume', result), [
    { id: 'measured', material: 'Фарба', unit: 'л', quantity: 15.4 },
    { id: 'packaged', material: 'Фарба', unit: 'пак.', quantity: 4 }
  ]);
  assert.throws(() => calculateMaterial('paintVolume', { ...input, coats: 1.5 }), /шарів/);
});

test('keeps kilograms and coverage per kilogram separate from litres', () => {
  const input = { area: 50, coats: 2, rate: 8, packageSize: 7, reserve: 4 };
  const result = calculateMaterial('paintMass', input);
  assert.equal(result.quantity, 13);
  assert.equal(result.unit, 'кг');
  assert.equal(result.packageCount, 2);
  assert.throws(() => calculateMaterial('paintMass', { ...input, rate: '' }), /кіло/);
});

test('uses total ready-to-use primer consumption without inferring extra layers', () => {
  const result = calculateMaterial('primer', { area: 38, rate: 0.15, packageSize: 5, reserve: 10 });
  assert.ok(Math.abs(result.quantity - 6.27) < 1e-10);
  assert.deepEqual(materialRequestOptions('primer', result), [
    { id: 'measured', material: 'Ґрунтівка', unit: 'л', quantity: 6.27 },
    { id: 'packaged', material: 'Ґрунтівка', unit: 'пак.', quantity: 2 }
  ]);
});

test('calculates waterproofing from total coating consumption, reserve and package mass', () => {
  const values = { area: 24, rate: 1.5, reserve: 12.5, packageSize: 5 };
  const result = calculateMaterial('waterproofing', values);
  assert.deepEqual(result, { quantity: 40.5, unit: 'кг', packageCount: 9, packageUnit: 'пак.' });
  assert.deepEqual(materialRequestOptions('waterproofing', result).map(option => [option.quantity, option.unit]),
    [[40.5, 'кг'], [9, 'пак.']]);

  assert.equal(calculateMaterial('waterproofing', { ...values, area: 10, rate: 2, reserve: 0 }).packageCount, 4);
  assert.throws(() => calculateMaterial('waterproofing', { ...values, rate: '' }), /Сумарна витрата/);
  assert.throws(() => calculateMaterial('waterproofing', { ...values, rate: -1 }), /Сумарна витрата/);
});

test('uses the sourced CL 51 two-coat consumption without multiplying it by the number of coats', () => {
  const product = materialReference.find(({ id }) => id === 'cl51');
  assert.equal(product.technicalSheet, 'https://datasheets.tdx.henkel.com/CERESIT-CL-51-uk_UA.pdf');
  assert.match(product.note, /0,4–2,1 кг\/м² на два шари/u);
  const areaAndPackage = { area: 10, packageSize: 5 };
  assert.deepEqual(calculateMaterial('waterproofing', { ...areaAndPackage, rate: 0.4 }),
    { quantity: 4, unit: 'кг', packageCount: 1, packageUnit: 'пак.' });
  assert.deepEqual(calculateMaterial('waterproofing', { ...areaAndPackage, rate: 2.1 }),
    { quantity: 21, unit: 'кг', packageCount: 5, packageUnit: 'пак.' });
});

test('counts continuous roof membrane strips and does not combine roll offcuts', () => {
  const input = { spanWidth: 3800, stripLength: 6000, rollWidth: 1500, rollLength: 10000, sideOverlap: 150 };
  const result = calculateMaterial('roofMembrane', input);
  assert.deepEqual(result, {
    quantity: 3, unit: 'рул.', packageCount: null, packageUnit: null,
    cutPlan: { strips: 3, stripsWithReserve: 3, cutsPerRoll: 1, rolls: 3 }
  });
  assert.equal(materialRequestOptions('roofMembrane', result)[0].quantity, 3);
  assert.throws(() => calculateMaterial('roofMembrane', { ...input, stripLength: 10001 }), /довший рулон/);
  assert.throws(() => calculateMaterial('roofMembrane', { ...input, sideOverlap: 1500 }), /ширину рулону/);
});

test('respects exact overlap boundaries and counts reserve capacity in whole cuts', () => {
  const input = { spanWidth: 2850, stripLength: 6000, rollWidth: 1500, rollLength: 18000, sideOverlap: 150 };
  assert.deepEqual(calculateMaterial('roofMembrane', { ...input, reserve: 10 }).cutPlan,
    { strips: 2, stripsWithReserve: 3, cutsPerRoll: 3, rolls: 1 });
  assert.equal(calculateMaterial('roofMembrane', { ...input, spanWidth: 2851, reserve: 10 }).quantity, 2);
  assert.equal(calculateMaterial('roofMembrane', { ...input, spanWidth: 100, stripLength: 18000 }).quantity, 1);
});

test('calculates dry CN 69 mass and manufacturer bag count and checks the application thickness', () => {
  const result = calculateMaterial('cn69Screed', { area: 12, thickness: 5, reserve: 10 });
  assert.ok(Math.abs(result.quantity - 118.8) < 1e-10);
  assert.deepEqual(materialRequestOptions('cn69Screed', result), [
    { id: 'measured', material: 'Ceresit CN 69 Nivel Super', unit: 'кг', quantity: 118.8 },
    { id: 'packaged', material: 'Ceresit CN 69 Nivel Super', unit: 'міш.', quantity: 5 }
  ]);
  assert.equal(calculateMaterial('cn69Screed', { area: 1, thickness: 40 }).quantity, 72);
  for (const thickness of [1.9, 2, 40.001]) {
    assert.throws(() => calculateMaterial('cn69Screed', { area: 1, thickness }), /понад 2 мм і до 40 мм/);
  }
});
