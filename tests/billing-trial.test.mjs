import test from 'node:test';
import assert from 'node:assert/strict';
import {environment} from './support.mjs';
import app from '../dist/server/app.js';

const users = {admin: ['owner-test', 'dom.czr11@gmail.com'], a: ['member-a', 'a@example.com']};
async function call(env, path, who, method = 'GET', body) {
  const h = {'oai-authenticated-user-id': users[who][0], 'oai-authenticated-user-email': users[who][1]};
  if (body !== undefined) h['content-type'] = 'application/json';
  const r = await app.fetch(new Request('https://test.local' + path, {method, headers: h, body: body === undefined ? undefined : JSON.stringify(body)}), env);
  let data; try { data = await r.json(); } catch { data = null; }
  return {status: r.status, data};
}
const setTrial = (env, days) => env.sql.prepare("INSERT OR REPLACE INTO app_settings (key,value,updated_at) VALUES ('trial_days',?, '2026-01-01')").run(String(days));
const joined = (env, daysAgo) => env.sql.prepare("INSERT OR REPLACE INTO accounts (id,email,created_at) VALUES (?,?,?)").run('member-a', 'a@example.com', new Date(Date.now() - daysAgo * 864e5).toISOString());

test('new accounts get Pro free for the trial, then drop to Free', async () => {
  const env = environment();
  setTrial(env, 21); joined(env, 2);
  const b = await call(env, '/api/billing', 'a');
  assert.equal(b.data.plan, 'pro'); assert.equal(b.data.trial, true);
  const left = (Date.parse(b.data.until) - Date.now()) / 864e5;
  assert.ok(left > 18.9 && left < 19.1, 'about 19 days left, got ' + left);
  const me = await call(env, '/api/me', 'a');
  assert.equal(me.data.plan, 'pro'); assert.equal(me.data.trialUntil, b.data.until);
  // A trial account can still subscribe: checkout isn't refused as "already Pro".
  assert.notEqual((await call(env, '/api/billing/checkout', 'a', 'POST', {interval: 'year'})).status, 409);
  // Pro features work during the trial.
  assert.notEqual((await call(env, '/api/pip/crosslist', 'a', 'POST', {item: {name: 'Tee'}})).status, 402);

  joined(env, 22);
  const after = await call(env, '/api/billing', 'a');
  assert.equal(after.data.plan, 'free'); assert.ok(after.data.trialEnded);
  assert.equal((await call(env, '/api/pip/crosslist', 'a', 'POST', {item: {name: 'Tee'}})).status, 402);

  setTrial(env, 0); joined(env, 1);
  assert.equal((await call(env, '/api/billing', 'a')).data.plan, 'free');
});

test('admin sets the trial length within limits', async () => {
  const env = environment();
  assert.equal((await call(env, '/api/admin/settings', 'admin', 'PUT', {trial_days: 14})).status, 200);
  assert.equal((await call(env, '/api/admin/settings', 'admin')).data.settings.trial_days, '14');
  assert.equal((await call(env, '/api/admin/settings', 'admin', 'PUT', {trial_days: 120})).status, 400);
  assert.equal((await call(env, '/api/admin/settings', 'admin', 'PUT', {trial_days: 2.5})).status, 400);
});
