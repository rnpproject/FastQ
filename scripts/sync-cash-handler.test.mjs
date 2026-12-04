import test from 'node:test';
import assert from 'node:assert/strict';
import { applyCashEvent } from '../server/sync-cash-handler.mjs';

const isUuid = (value) =>
  typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

test('cash handlers reject malformed movement and approval payloads before database access', async () => {
  for (const event of [
    { type: 'cash.upsert', payload: { id: 'bad' } },
    { type: 'cash.approval', payload: { id: 'bad', approvalStatus: 'approved' } },
  ]) {
    let queries = 0;
    await assert.rejects(
      applyCashEvent({
        client: {
          query: async () => {
            queries++;
            return { rows: [], rowCount: 0 };
          },
        },
        event,
        scope: '00000000-0000-4000-8000-000000000001',
        actor: { id: '00000000-0000-4000-8000-000000000002', role: 'Admin', name: 'Audit' },
        deviceId: '00000000-0000-4000-8000-000000000003',
        isUuid,
      }),
      (error) => error.status === 400,
    );
    assert.equal(queries, 0);
  }
});

test('valid cash movement is inserted into cash_movements', async () => {
  const movementId = '00000000-0000-4000-8000-000000000010';
  const shiftId = '00000000-0000-4000-8000-000000000011';
  const outletId = '00000000-0000-4000-8000-000000000012';
  const actorId = '00000000-0000-4000-8000-000000000013';
  const deviceId = '00000000-0000-4000-8000-000000000014';
  const eventId = '00000000-0000-4000-8000-000000000015';
  const at = new Date().toISOString();
  let inserted;
  const client = {
    async query(sql, params) {
      if (sql.includes('FROM cash_movements m JOIN shifts s')) return { rows: [], rowCount: 0 };
      if (sql.includes('SELECT closed_at FROM shifts'))
        return { rows: [{ closed_at: null }], rowCount: 1 };
      if (sql.includes('INSERT INTO cash_movements')) {
        inserted = { sql, params };
        return {
          rows: [
            {
              id: movementId,
              shift_id: shiftId,
              direction: 'out',
              amount_rupiah: '25000',
              reason: 'Belanja operasional',
              category: 'Operasional',
              occurred_at: at,
              approval_status: 'approved',
              requested_by: actorId,
              approved_by: 'Admin Uji',
              approved_at: at,
            },
          ],
          rowCount: 1,
        };
      }
      return { rows: [{ metadata: {} }], rowCount: 1 };
    },
  };

  await applyCashEvent({
    client,
    event: {
      id: eventId,
      type: 'cash.upsert',
      at,
      payload: {
        id: movementId,
        shiftId,
        type: 'out',
        amount: 25000,
        reason: 'Belanja operasional',
        category: 'Operasional',
        at,
      },
    },
    scope: outletId,
    actor: { id: actorId, role: 'Admin', name: 'Admin Uji' },
    deviceId,
    isUuid,
  });

  assert.ok(inserted.sql.includes('INSERT INTO cash_movements'));
  assert.deepEqual(inserted.params, [
    movementId,
    shiftId,
    'out',
    25000,
    'Belanja operasional',
    'Operasional',
    at,
    'approved',
    actorId,
    'Admin Uji',
    at,
  ]);
});
