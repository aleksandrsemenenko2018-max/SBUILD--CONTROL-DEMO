import assert from 'node:assert/strict';
import { test } from 'node:test';
import { materialReference } from '../modules/material-reference.js';
test('Polymer Finish temperature warning stays with its exact Ukrainian sheet', () => {
  const warning = 'Для Knauf Polymer Finish температура поверхні й повітря має бути не нижче +10 °C під час нанесення і до повного висихання.';
  const matches = materialReference.filter(product => product.note?.includes(warning));
  assert.deepEqual(matches.map(product => product.id), ['knauf-polymer-finish']);
  assert.equal(matches[0].technicalSheet, 'https://knauf.com/api/download-center/v1/assets/c33ccbf3-c6e3-4ac0-ae50-cb19caddda4c?country=ua&download=true');
});
