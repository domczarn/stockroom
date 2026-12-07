import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {GUIDE, GUIDE_RULES, takeShow} from '../worker/guide.js';
import {parseAnswer} from '../worker/pipai.js';

test('every guide entry has a unique id, a name and real how-to text', () => {
  const ids = GUIDE.map(g => g.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const g of GUIDE) { assert.ok(g.name && g.how.length > 40, g.id); assert.ok(!/—/.test(g.how + g.name), 'no em dashes: ' + g.id); }
  assert.ok(GUIDE_RULES.includes('[screenshots]') && GUIDE_RULES.includes('[extension]'));
});

test('every Show me target opens something that exists in the app', () => {
  const web = ['app.js', 'nav.js', 'settings.js', 'autopilot.js', 'sellers.js', 'help.js', 'experience.js', 'growth.js'].map(f => readFileSync('web/' + f, 'utf8')).join('\n');
  const actions = ['add', 'haul', 'scan', 'shots', 'costs', 'practice'];
  const topics = [...readFileSync('web/help.js', 'utf8').matchAll(/\{id: '([a-z]+)'/g)].map(m => m[1]);
  for (const {id, go} of GUIDE) {
    const [kind, arg] = go.includes(':') ? go.split(':') : ['tab', go];
    if (kind === 'do') assert.ok(actions.includes(arg), id);
    else if (kind === 'help') assert.ok(topics.includes(arg), id + ' help topic ' + arg);
    else if (kind === 'settings') assert.ok(web.includes("'" + arg + "'"), id + ' settings ' + arg);
    else assert.ok(web.includes("'" + arg + "'") || web.includes('"' + arg + '"'), id + ' tab ' + arg);
  }
});

test('SHOW lines become buttons and never leak into the answer', () => {
  const raw = 'Tap **+** then **From screenshots**.\n- Pick your screenshots\nSHOW: screenshots, [haul], nonsense\nFOLLOW-UPS:\n- How do labels work?\n- Can I use eBay?';
  const {text, show} = takeShow(raw);
  assert.deepEqual(show.map(s => s.id), ['screenshots', 'haul']);
  assert.equal(show[0].go, 'do:shots');
  const out = parseAnswer(text);
  assert.ok(!/SHOW/i.test(out.answer));
  assert.equal(out.suggestions.length, 2);
  assert.deepEqual(takeShow('No buttons here.').show, []);
});
