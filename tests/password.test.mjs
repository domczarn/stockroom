import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../dist/server/app.js';
import {environment} from './support.mjs';
import {hashPassword, checkPassword, passwordProblem} from '../worker/auth.js';
import {sendMarketing} from '../worker/mail.js';

const origin = 'https://stockroom.bookednpaid.com';
const post = (env, path, body, cookie) => app.fetch(new Request(origin + path, {method: 'POST', headers: {'content-type': 'application/json', ...(cookie ? {cookie} : {})}, body: JSON.stringify(body)}), env);
async function codeSignIn(env, email) {
  const {devCode} = await (await post(env, '/auth/code', {email})).json();
  const res = await post(env, '/auth/verify', {email, code: devCode});
  return {cookie: res.headers.get('set-cookie').split(';')[0], data: await res.json()};
}

test('password hashes are salted, peppered and checked exactly', async () => {
  const env = {STOCKROOM_SERVICE_KEY: 'pepper-a'};
  const a = await hashPassword(env, 'blue fox jumps'), b = await hashPassword(env, 'blue fox jumps');
  assert.match(a, /^pbkdf2-sha256\$20000\$[\w-]{22}\$[\w-]{43}$/);
  assert.notEqual(a, b, 'random salt');
  assert.ok(await checkPassword(env, 'blue fox jumps', a));
  assert.ok(!await checkPassword(env, 'blue fox jump', a));
  assert.ok(!await checkPassword({STOCKROOM_SERVICE_KEY: 'pepper-b'}, 'blue fox jumps', a), 'pepper matters');
  assert.ok(!await checkPassword(env, 'x', 'garbage'));
  assert.ok(passwordProblem('short')); assert.ok(passwordProblem('password123')); assert.ok(passwordProblem('aaaaaaaaaa'));
  assert.ok(passwordProblem('me@example.test', 'me@example.test'));
  assert.equal(passwordProblem('blue fox jumps'), '');
});

test('set a password after a code sign-in, then sign in with it; wrong ones get the same answer as no password', async () => {
  const env = environment(); env.AUTH_DEV_CODES = 'show';
  const {cookie, data} = await codeSignIn(env, 'pw@example.test');
  assert.equal(data.hasPassword, false);
  assert.equal((await post(env, '/auth/password/set', {password: 'short'}, cookie)).status, 400);
  assert.equal((await post(env, '/auth/password/set', {password: 'tidy rails 42'})).status, 401, 'needs a session');
  const set = await post(env, '/auth/password/set', {password: 'tidy rails 42'}, cookie);
  assert.equal(set.status, 200); assert.equal((await set.json()).hasPassword, true);
  const keys = await (await post(env, '/auth/passkeys', {}, cookie)).json();
  assert.equal(keys.hasPassword, true);

  const ok = await post(env, '/auth/password', {email: ' PW@example.test ', password: 'tidy rails 42'});
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get('set-cookie'), /^sr_session=[\w-]{40,}; Path=\/; HttpOnly; Secure; SameSite=Lax/);
  const wrong = await post(env, '/auth/password', {email: 'pw@example.test', password: 'tidy rails 43'});
  const nobody = await post(env, '/auth/password', {email: 'nobody@example.test', password: 'tidy rails 42'});
  assert.equal(wrong.status, 400); assert.equal(nobody.status, 400);
  assert.equal((await wrong.json()).error, (await nobody.json()).error);
  // Brute force: 8 tries per email per 10 minutes.
  for (let i = 0; i < 6; i++) await post(env, '/auth/password', {email: 'pw@example.test', password: 'guess ' + i + ' xx'});
  assert.equal((await post(env, '/auth/password', {email: 'pw@example.test', password: 'tidy rails 42'})).status, 429);
});

test('changing a password needs the current one unless you signed in just now, and signs out other devices', async () => {
  const env = environment(); env.AUTH_DEV_CODES = 'show';
  const first = await codeSignIn(env, 'change@example.test');
  await post(env, '/auth/password/set', {password: 'first good one'}, first.cookie);
  const other = (await post(env, '/auth/password', {email: 'change@example.test', password: 'first good one'})).headers.get('set-cookie').split(';')[0];
  // Age the first session past 15 minutes.
  await env.DB.prepare('UPDATE sessions SET created_at = ?').bind(Date.now() - 20 * 60000).run();
  assert.equal((await post(env, '/auth/password/set', {password: 'second good one'}, first.cookie)).status, 400, 'old session, no current password');
  assert.equal((await post(env, '/auth/password/set', {password: 'second good one', current: 'nope nope'}, first.cookie)).status, 400);
  assert.equal((await post(env, '/auth/password/set', {password: 'second good one', current: 'first good one'}, first.cookie)).status, 200);
  assert.equal((await post(env, '/auth/passkeys', {}, other)).status, 401, 'other device signed out');
  assert.equal((await post(env, '/auth/password', {email: 'change@example.test', password: 'second good one'})).status, 200);
  // Forgot it: a fresh code sign-in can set a new one without the old password, or remove it.
  const fresh = await codeSignIn(env, 'change@example.test');
  assert.equal(fresh.data.hasPassword, true);
  const removed = await post(env, '/auth/password/remove', {}, fresh.cookie);
  assert.equal((await removed.json()).hasPassword, false);
  assert.equal((await post(env, '/auth/password', {email: 'change@example.test', password: 'second good one'})).status, 400);
});

test('marketing emails go from the Stockroom domain, and fall back to the sign-in address until it is verified', async () => {
  const froms = [];
  const reply = status => async (url, init) => { froms.push(JSON.parse(init.body).from); return new Response('{}', {status: froms.length === 1 ? status : 200}); };
  let env = {RESEND_API_KEY: 'k', RESEND_FETCH: reply(200)};
  assert.equal((await sendMarketing(env, {to: 'a@example.test', subject: 's', text: 't', html: 'h'})).status, 200);
  assert.deepEqual(froms, ['Pip at Stockroom <pip@stockroom.bookednpaid.com>']);
  froms.length = 0; env = {RESEND_API_KEY: 'k', RESEND_FETCH: reply(403)};
  assert.equal((await sendMarketing(env, {to: 'a@example.test', subject: 's', text: 't', html: 'h'})).status, 200);
  assert.deepEqual(froms, ['Pip at Stockroom <pip@stockroom.bookednpaid.com>', 'Pip at Stockroom <login@bookednpaid.com>']);
});
