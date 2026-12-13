function operationLookup(operations, dimensions) {
  const lookup = new Map();
  for (const row of dimensions) {
    if (!row?.operation_id || lookup.has(row.operation_id)) throw new Error('Некоректна деталізація місця виконання.');
    lookup.set(row.operation_id, row);
  }
  if (lookup.size !== operations.length || operations.some(row => !lookup.has(row.operation_id))) {
    throw new Error('Деталізація місця виконання неповна.');
  }
  return lookup;
}

export function clientLocationTotals(operations, dimensions) {
  const lookup = operationLookup(operations, dimensions);
  const floors = new Map();
  const rooms = new Map();
  let missingFloors = 0;
  let missingRooms = 0;
  const has = (id, name) => typeof id === 'string' && id.length > 0 && typeof name === 'string' && name.trim().length > 0;
  function add(map, key, label, cents) {
    const id = JSON.stringify(key);
    const sum = (map.get(id)?.cents ?? 0) + cents;
    if (!Number.isSafeInteger(sum)) throw new Error('Підсумок місця виконання перевищує допустимий діапазон.');
    map.set(id, { label, cents: sum });
  }
  for (const { operation_id, subtotal } of operations) {
    const { floor_id, floor_label, room_id, room_label } = lookup.get(operation_id);
    if (!Number.isSafeInteger(subtotal) || subtotal < 0) throw new Error('Некоректна опублікована сума.');
    const floor = has(floor_id, floor_label);
    if (floor) add(floors, [floor_id, floor_label], floor_label, subtotal);
    else missingFloors++;
    if (has(room_id, room_label) && floor) {
      add(rooms, [floor_id, floor_label, room_id, room_label], floor_label + ' / ' + room_label, subtotal);
    } else missingRooms++;
  }
  return { floors: [...floors.values()], rooms: [...rooms.values()], missingFloors, missingRooms };
}

export function clientWorkTypeTotals(operations, types) {
  const lookup = operationLookup(operations, types);
  const totals = new Map();
  let unclassified = 0;
  for (const { operation_id, subtotal } of operations) {
    const label = lookup.get(operation_id).work_type;
    if (typeof label !== 'string' || !label.trim()) { unclassified++; continue; }
    const cents = (totals.get(label) ?? 0) + subtotal;
    if (!Number.isSafeInteger(subtotal) || subtotal < 0 || !Number.isSafeInteger(cents)) {
      throw new Error('Некоректний підсумок виду робіт.');
    }
    totals.set(label, cents);
  }
  return { entries: [...totals].map(([label, cents]) => ({ label, cents })), unclassified };
}
