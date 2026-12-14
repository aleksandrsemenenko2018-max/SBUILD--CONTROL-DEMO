import test from 'node:test';
import assert from 'node:assert/strict';
import { buildProcurementPlan, groupSupplierDeliveries } from '../modules/procurement-plan.js';

test('procurement plan separates pending shipments from unscheduled approved requests without repeating quantities', () => {
  const assignments = [
    { request_id: 'paint', request: { material_name: 'Фарба', quantity: 2, status: 'approved' } },
    { request_id: 'cement', request: { material_name: 'Цемент', quantity: 5, status: 'ordered' } },
    { request_id: 'film', request: { material_name: 'Плівка', status: 'approved' } },
    { request_id: 'mesh', request: { material_name: 'Сітка', status: 'rejected' } },
  ];
  const shipment = { request_id: 'paint', delivery_on: '2026-12-15', status: 'planned' };
  const plan = buildProcurementPlan(assignments, [
    { ...shipment, id: 'a', priority: 'standard' },
    { ...shipment, id: 'b', priority: 'urgent' },
    { ...shipment, id: 'c', request_id: 'film', status: 'delivered' },
    { ...shipment, id: 'd', request_id: 'another-project', priority: 'urgent' },
  ]);
  assert.deepEqual(plan.upcoming.map(row => [row.id, row.material]), [['b', 'Фарба'], ['a', 'Фарба']]);
  assert.deepEqual(plan.unscheduled.map(row => row.material_name), ['Цемент']);
  assert.ok(plan.upcoming.every(row => !Object.hasOwn(row, 'quantity')));
});

test('groups scoped supplier deliveries while keeping repeated requests and actual shipment states distinct', () => {
  const request = { request_id: 'paint', request: { material_name: 'Фарба', status: 'approved' } };
  const delivered = { id: '1', request_id: 'paint', delivery_on: '2026-12-14', supplier_name: ' Тестовий   склад ', status: 'delivered' };
  const planned = { ...delivered, id: '2', supplier_name: 'тестовий склад', delivery_on: '2026-12-15', status: 'planned' };
  assert.deepEqual(groupSupplierDeliveries([request], [
    delivered, delivered, planned, { ...delivered, id: '3', request_id: 'foreign' }
  ]), [{ supplier: 'Тестовий склад', deliveries: [
    { id: '2', day: '2026-12-15', material: 'Фарба', status: 'planned' },
    { id: '1', day: '2026-12-14', material: 'Фарба', status: 'delivered' },
  ] }]);
});
