import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CHANNELS, placeholders, renderTemplate, TEMPLATES, templateDefinition, unknownVariables } from './notifications';

test('every default template only uses its declared variables', () => {
  for (const t of TEMPLATES) {
    for (const [channel, d] of Object.entries(t.channels)) {
      assert.ok((CHANNELS as readonly string[]).includes(channel), `${t.key}: unknown channel ${channel}`);
      assert.deepEqual(unknownVariables(t, `${d.subject ?? ''} ${d.body}`), [], `${t.key}/${channel}`);
    }
  }
  assert.equal(new Set(TEMPLATES.map((t) => t.key)).size, TEMPLATES.length);
});

test('PRD 9 essential notices: payment, seat release and cohort cancellation', () => {
  for (const k of ['PAYMENT_DUE_SOON', 'PAYMENT_RECEIVED', 'SEAT_RELEASED', 'COHORT_CANCELLED']) assert.equal(templateDefinition(k)?.essential, true, k);
  assert.equal(templateDefinition('DOCUMENT_APPROVED')?.essential, false);
});

test('rendering fills variables and nothing else', () => {
  assert.equal(renderTemplate('Hi {{ firstName }}, {{missing}}!', { firstName: 'Aisha' }), 'Hi Aisha, !');
  assert.equal(renderTemplate('[{{constructor}}][{{toString}}]{{__proto__}}', {}), '[][]{{__proto__}}'); // no prototype access
  assert.deepEqual(placeholders('{{a}} {{ b1 }} {{#if x}}'), ['a', 'b1']);
  assert.deepEqual(unknownVariables(templateDefinition('SEAT_HELD')!, '{{firstName}} {{password}}'), ['password']);
});
