import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canSetStage, nextStagesFor, partCount, staffNextAction, STAGES, STAGE_TRANSITIONS, UPLOAD_PART_BYTES } from './fulfilment';
import { documentReviewSchema, operatorDecisionSchema, uploadRequestSchema } from './schemas/fulfilment';

test('agents set stages up to SENT_TO_OPERATOR, operators from VISA_PROCESSING, nobody sets SUBMITTED', () => {
  for (const s of STAGES) assert.equal(canSetStage('ADMIN', s), s !== 'SUBMITTED');
  assert.deepEqual(STAGES.filter((s) => canSetStage('AGENT', s)), ['UNDER_REVIEW', 'SENT_TO_OPERATOR']);
  assert.deepEqual(STAGES.filter((s) => canSetStage('OPERATOR', s)), ['VISA_PROCESSING', 'VISA_APPROVED', 'READY_TO_TRAVEL', 'VISA_REFUSED']);
  assert.equal(STAGES.some((s) => canSetStage('TRAVELLER', s)), false);
});

test('next stages follow the transition table and the role', () => {
  assert.deepEqual(nextStagesFor('AGENT', 'SENT_TO_OPERATOR'), ['UNDER_REVIEW']);
  assert.deepEqual(nextStagesFor('OPERATOR', 'SENT_TO_OPERATOR'), ['VISA_PROCESSING']);
  assert.deepEqual(nextStagesFor('OPERATOR', 'UNDER_REVIEW'), []);
  assert.deepEqual(nextStagesFor('AGENT', null), []);
  assert.deepEqual(STAGE_TRANSITIONS.READY_TO_TRAVEL, []);
  assert.deepEqual(STAGE_TRANSITIONS.VISA_REFUSED, ['UNDER_REVIEW']); // the traveller tries again
  for (const r of ['AGENT', 'OPERATOR', 'ADMIN'] as const) assert.deepEqual(nextStagesFor(r, 'VISA_REFUSED'), []);
});

test('files above 5 MB are split into 5 MB parts', () => {
  assert.equal(partCount(UPLOAD_PART_BYTES), 1);
  assert.equal(partCount(UPLOAD_PART_BYTES + 1), 2);
  assert.equal(partCount(10 * 1024 * 1024), 2);
});

test('upload requests are limited to 10 MB of JPEG, PNG or PDF', () => {
  const ok = { type: 'PASSPORT', fileName: 'p.jpg', mimeType: 'image/jpeg', sizeBytes: 1000, sha256: 'a'.repeat(64) };
  assert.equal(uploadRequestSchema.safeParse(ok).success, true);
  assert.equal(uploadRequestSchema.safeParse({ ...ok, mimeType: 'image/gif' }).success, false);
  assert.equal(uploadRequestSchema.safeParse({ ...ok, sizeBytes: 10 * 1024 * 1024 + 1 }).success, false);
});

test('needs fixing and rejection need a reason', () => {
  assert.equal(documentReviewSchema.safeParse({ decision: 'APPROVE' }).success, true);
  assert.equal(documentReviewSchema.safeParse({ decision: 'NEEDS_FIXING' }).success, false);
  assert.equal(documentReviewSchema.safeParse({ decision: 'NEEDS_FIXING', reason: 'Photo is blurred' }).success, true);
  assert.equal(operatorDecisionSchema.safeParse({ decision: 'REJECT', reason: 'short' }).success, false);
});

test('staff next action points at whoever must act', () => {
  const base = { stage: null, missing: 0, needsFixing: 0, awaitingReview: 0, operatorDecision: null };
  assert.equal(staffNextAction({ ...base, missing: 2 }), 'Traveller to upload 2 items');
  assert.equal(staffNextAction({ ...base, awaitingReview: 1, needsFixing: 1 }), 'Review 1 document');
  assert.equal(staffNextAction({ ...base, stage: 'UNDER_REVIEW' }), 'Send to operator');
  assert.equal(staffNextAction({ ...base, stage: 'SENT_TO_OPERATOR' }), 'Operator to start visa');
  assert.equal(staffNextAction({ ...base, operatorDecision: 'REJECTED' }), 'Operator rejected: review refund');
});
