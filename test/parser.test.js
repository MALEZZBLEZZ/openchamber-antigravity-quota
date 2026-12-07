import assert from 'node:assert/strict';
import test from 'node:test';
import { parseAgyUsagePayload, parseResetTimeMs } from '../service/parser.js';

const SAMPLE_AGY_PAYLOAD = {
  conversation_id: '',
  status: 'SUCCESS',
  response: '',
  duration_seconds: 0,
  num_turns: 0,
  command: {
    name: 'usage',
    data: {
      groups: [
        {
          name: 'Gemini Models',
          buckets: [
            {
              id: 'gemini-weekly',
              name: 'Weekly Limit Remaining',
              window: 'weekly',
              remaining_fraction: 0.9418700933456421,
              reset_time: '2026-12-13T11:48:21Z',
            },
            {
              id: 'gemini-5h',
              name: 'Five Hour Limit Remaining',
              window: '5h',
              remaining_fraction: 0.9905784130096436,
              reset_time: '2026-12-07T13:30:35Z',
            },
          ],
        },
        {
          name: 'Claude and GPT models',
          buckets: [
            {
              id: '3p-weekly',
              name: 'Weekly Limit Remaining',
              window: 'weekly',
              remaining_fraction: 1,
              reset_time: '1970-01-01T00:00:00Z',
            },
            {
              id: '3p-5h',
              name: 'Five Hour Limit Remaining',
              window: '5h',
              remaining_fraction: 1,
              reset_time: '1970-01-01T00:00:00Z',
            },
          ],
        },
      ],
    },
  },
};

test('parseResetTimeMs ignores epoch and parses valid ISO timestamps', () => {
  assert.equal(parseResetTimeMs('1970-01-01T00:00:00Z'), null);
  assert.equal(parseResetTimeMs(''), null);
  assert.equal(parseResetTimeMs(null), null);
  assert.equal(parseResetTimeMs('2026-12-13T11:48:21Z'), Date.parse('2026-12-13T11:48:21Z'));
});

test('parseAgyUsagePayload converts groups into summary windows and per-group models', () => {
  const result = parseAgyUsagePayload(SAMPLE_AGY_PAYLOAD);
  assert.equal(result.ok, true);
  assert.equal(result.configured, true);
  assert.equal(result.planLabel, 'Antigravity');

  assert.deepEqual(result.usage.windows['5h'], {
    usedPercent: 0.9,
    windowSeconds: 18000,
    resetAt: Date.parse('2026-12-07T13:30:35Z'),
  });
  assert.deepEqual(result.usage.windows['7d'], {
    usedPercent: 5.8,
    windowSeconds: 604800,
    resetAt: Date.parse('2026-12-13T11:48:21Z'),
  });

  assert.deepEqual(result.usage.models['Gemini Models'].windows['7d'], {
    usedPercent: 5.8,
    windowSeconds: 604800,
    resetAt: Date.parse('2026-12-13T11:48:21Z'),
  });
  assert.deepEqual(result.usage.models['Claude and GPT models'].windows['5h'], {
    usedPercent: 0,
    windowSeconds: 18000,
    resetAt: null,
  });
});

test('parseAgyUsagePayload handles non-SUCCESS status gracefully', () => {
  const result = parseAgyUsagePayload({ status: 'ERROR', error: 'Not authenticated' });
  assert.equal(result.ok, false);
  assert.equal(result.configured, true);
  assert.equal(result.error, 'Not authenticated');
  assert.equal(result.usage, null);
});
