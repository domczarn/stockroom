// Pip's brain: Claude (Anthropic API) when a key is set, Cloudflare Workers AI otherwise.
import {HttpError} from './security.js';

const WORKERS_MODEL = '@cf/meta/llama-3.2-11b-vision-instruct';
const DAILY_AI_LIMIT = 300; // per person per day, stops runaway cost

const mediaType = bytes => bytes[0] === 0x89 ? 'image/png' : bytes[0] === 0x52 ? 'image/webp' : 'image/jpeg';
function toBase64(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.slice(i, i + 0x8000));
  return btoa(out);
}
export function imageFromDataUrl(value, maxChars = 2_800_000) {
  const match = typeof value === 'string' && value.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!match || match[2].length > maxChars) return null;
  return Uint8Array.from(atob(match[2]), c => c.charCodeAt(0));
}

export async function aiAllowance(env, user) {
  if (!user || user.admin || !env.DB) return;
  const day = Math.floor(Date.now() / 86400000);
  const row = await env.DB.prepare('INSERT INTO rate_limits (key,window,count) VALUES (?,?,1) ON CONFLICT(key) DO UPDATE SET count = CASE WHEN window = excluded.window THEN count + 1 ELSE 1 END, window = excluded.window RETURNING count')
    .bind('ai:' + user.id, day).first();
  if (row.count > DAILY_AI_LIMIT) throw new HttpError(429, 'Pip has done a lot today. Try again tomorrow.');
}

// Every Anthropic call adds its tokens to ai_usage (day × feature × model), and the person's call count, so
// Admin → Pip & costs shows real spend. Best-effort: a failed write never stops Pip answering.
async function recordAiUse(env, body, model) {
  try {
    if (!env.DB) return;
    const day = new Date().toISOString().slice(0, 10), feature = String(env.AI_FEATURE || 'other').slice(0, 40);
    const tin = Number(body?.usage?.input_tokens) || 0, tout = Number(body?.usage?.output_tokens) || 0;
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS ai_usage (day TEXT NOT NULL, feature TEXT NOT NULL, model TEXT NOT NULL, calls INTEGER NOT NULL DEFAULT 0, tokens_in INTEGER NOT NULL DEFAULT 0, tokens_out INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, feature, model))').run();
    await env.DB.prepare('INSERT INTO ai_usage (day, feature, model, calls, tokens_in, tokens_out) VALUES (?, ?, ?, 1, ?, ?) ON CONFLICT(day, feature, model) DO UPDATE SET calls = calls + 1, tokens_in = tokens_in + excluded.tokens_in, tokens_out = tokens_out + excluded.tokens_out')
      .bind(day, feature, String(model).slice(0, 60), tin, tout).run();
    if (env.AI_USER) {
      await env.DB.prepare('CREATE TABLE IF NOT EXISTS ai_usage_people (day TEXT NOT NULL, account_id TEXT NOT NULL, calls INTEGER NOT NULL DEFAULT 0, tokens INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, account_id))').run();
      await env.DB.prepare('INSERT INTO ai_usage_people (day, account_id, calls, tokens) VALUES (?, ?, 1, ?) ON CONFLICT(day, account_id) DO UPDATE SET calls = calls + 1, tokens = tokens + excluded.tokens').bind(day, env.AI_USER, tin + tout).run();
    }
  } catch {}
}
// ask(env, {system, prompt, image (Uint8Array), maxTokens, temperature}) → plain text reply.
// vision: true uses ANTHROPIC_VISION_MODEL when it's set (a sharper model just for reading photos and screenshots).
export async function ask(env, {system = '', prompt, image = null, maxTokens = 600, temperature = 0.3, history = [], vision = false}) {
  if (env.ANTHROPIC_API_KEY) {
    const call = async withImage => {
      const content = [];
      if (withImage) for (const img of Array.isArray(image) ? image : [image]) content.push({type: 'image', source: {type: 'base64', media_type: mediaType(img), data: toBase64(img)}});
      content.push({type: 'text', text: prompt});
      return (env.ANTHROPIC_FETCH || fetch)('https://api.anthropic.com/v1/messages', {
        method: 'POST', signal: AbortSignal.timeout(40000),
        headers: {'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json'},
        body: JSON.stringify({model: (vision && env.ANTHROPIC_VISION_MODEL) || env.ANTHROPIC_MODEL || 'claude-haiku-5-5', max_tokens: Math.max(1024, maxTokens * 2), ...(system ? {system} : {}),
          messages: [...history, {role: 'user', content}]}),
      }).then(async r => ({ok: r.ok, status: r.status, body: r.ok ? await r.json() : (await r.text().catch(() => '')).slice(0, 400)}),
        e => ({ok: false, status: 0, body: String(e?.name === 'TimeoutError' ? 'timeout' : e?.message || e).slice(0, 200)}));
    };
    let r = await call(Array.isArray(image) ? image.length > 0 : !!image);
    if (!r.ok && [0, 429, 500, 502, 503, 529].includes(r.status)) { await new Promise(x => setTimeout(x, 1200)); r = await call(Array.isArray(image) ? image.length > 0 : !!image); }
    if (!r.ok && (Array.isArray(image) ? image.length : image) && r.status === 400) r = await call(false); // photo rejected: write from the details alone
    if (r.ok) {
      await recordAiUse(env, r.body, (vision && env.ANTHROPIC_VISION_MODEL) || env.ANTHROPIC_MODEL || 'claude-haiku-5-5');
      const text = (r.body.content || []).filter(b => b.type === 'text').map(b => b.text).join('').trim();
      if (!text || r.body.stop_reason === 'max_tokens') await env.DB?.prepare('INSERT INTO error_events (id, at, path, status, message) VALUES (?, ?, ?, ?, ?)')
        .bind(crypto.randomUUID(), new Date().toISOString(), '/ai/anthropic-reply', 200, ('stop=' + r.body.stop_reason + ' blocks=' + (r.body.content || []).map(b => b.type).join(',') + ' text=' + text.slice(0, 200))).run().catch(() => {});
      return text;
    }
    console.log(JSON.stringify({ai: 'anthropic_error', status: r.status, body: r.body}));
    await env.DB?.prepare('INSERT INTO error_events (id, at, path, status, message) VALUES (?, ?, ?, ?, ?)')
      .bind(crypto.randomUUID(), new Date().toISOString(), '/ai/anthropic', r.status, String(r.body).slice(0, 300)).run().catch(() => {});
    if (!env.AI) throw new HttpError(502, r.status === 401 || r.status === 403 ? 'Pip’s AI key isn’t working. The owner has been told.' : r.status === 400 && /credit|billing|balance/i.test(r.body) ? 'Pip is out of AI credit. The owner has been told.' : 'Pip is busy. Try again in a moment.');
  }
  if (!env.AI) throw new HttpError(503, 'Pip’s AI isn’t set up yet.');
  const text = (system ? system + '\n\n' : '') + history.map(m => (m.role === 'user' ? 'User: ' : 'Pip: ') + (typeof m.content === 'string' ? m.content : '')).join('\n') + (history.length ? '\nUser: ' : '') + prompt;
  const first = Array.isArray(image) ? image[0] : image;
  const input = {messages: [{role: 'user', content: text}], ...(first ? {image: [...first]} : {}), max_tokens: maxTokens, temperature};
  let result;
  try { result = await env.AI.run(WORKERS_MODEL, input); }
  catch (error) {
    if (!/agree|licen[cs]e/i.test(String(error?.message || error))) throw new HttpError(502, 'Pip is busy. Try again in a moment.');
    await env.AI.run(WORKERS_MODEL, {prompt: 'agree'});
    result = await env.AI.run(WORKERS_MODEL, input);
  }
  return String(result?.response ?? result ?? '').trim();
}

// Models sometimes put raw line breaks or tabs inside JSON strings, or wrap JSON in ```fences```. Repair before parsing.
export function repairJson(raw) {
  let out = '', inString = false, escaped = false;
  for (const ch of raw) {
    if (inString) {
      if (escaped) { out += ch; escaped = false; continue; }
      if (ch === '\\') { out += ch; escaped = true; continue; }
      if (ch === '"') { inString = false; out += ch; continue; }
      if (ch === '\n') { out += '\\n'; continue; }
      if (ch === '\r') continue;
      if (ch === '\t') { out += '\\t'; continue; }
      out += ch;
    } else { if (ch === '"') inString = true; out += ch; }
  }
  return out.replace(/,\s*([}\]])/g, '$1');
}
export function jsonFrom(text, message = 'Pip wrote something unusable. Try again.') {
  const match = String(text || '').replace(/```(?:json)?/gi, '').match(/\{[\s\S]*\}/);
  if (!match) throw new HttpError(502, message);
  try { return JSON.parse(match[0]); } catch {}
  try { return JSON.parse(repairJson(match[0])); } catch { throw new HttpError(502, message); }
}

// Admin check: is Pip really talking to Claude? Makes a tiny request and reports the exact reason if not.
export async function aiStatus(env) {
  const model = env.ANTHROPIC_MODEL || 'claude-haiku-5-5';
  if (!env.ANTHROPIC_API_KEY) return {provider: env.AI ? 'cloudflare' : 'none', model: null, ok: false, reason: 'No ANTHROPIC_API_KEY secret is set on the stockroom Worker, so Pip uses the free Cloudflare model.'};
  const response = await (env.ANTHROPIC_FETCH || fetch)('https://api.anthropic.com/v1/messages', {
    method: 'POST', signal: AbortSignal.timeout(20000),
    headers: {'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json'},
    body: JSON.stringify({model, max_tokens: 5, messages: [{role: 'user', content: 'Say OK'}]}),
  }).catch(error => ({ok: false, status: 0, text: async () => String(error?.message || error)}));
  if (response.ok) return {provider: 'claude', model, ok: true, reason: 'Claude is connected and answering.'};
  let detail = '';
  try { const body = JSON.parse(await response.text()); detail = body?.error?.message || ''; } catch {}
  const reason = response.status === 401 ? 'Anthropic rejected the key. Re-copy it into the ANTHROPIC_API_KEY secret.'
    : response.status === 400 && /credit/i.test(detail) ? 'Your Anthropic account has no credit. Add credit under Billing.'
    : response.status === 404 ? 'The model "' + model + '" wasn’t found on your account.'
    : response.status === 429 ? 'Anthropic is rate limiting this key right now.'
    : 'Anthropic returned an error' + (response.status ? ' (' + response.status + ')' : '') + '.';
  return {provider: env.AI ? 'cloudflare' : 'none', model, ok: false, reason: reason + (detail ? ' Details: ' + detail.slice(0, 200) : '') + ' Pip is using the free Cloudflare model until this is fixed.'};
}
