import test from 'node:test';
import assert from 'node:assert/strict';
import {environment} from './support.mjs';
import app from '../dist/server/app.js';

const ID = 'abbcahogppeaacnehmahamboeingceke';
test('side panel: signed out gets a sign-in page the extension may frame; the landing page stays unframeable', async () => {
  const env = environment();
  const panel = await app.fetch(new Request('https://test.local/?panel=1'), env);
  assert.equal(panel.status, 200);
  const csp = panel.headers.get('content-security-policy');
  assert.match(csp, new RegExp("frame-ancestors 'self' chrome-extension://" + ID));
  assert.match(csp, /chrome-extension:\/\/dlplpifenmeceeojofehfmalkgikeapp/, 'the Chrome Web Store build can frame it too');
  assert.match(await panel.text(), /Open Stockroom to sign in/);
  const landing = await app.fetch(new Request('https://test.local/'), env);
  assert.match(landing.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  // A Web Store ID can be added; junk is ignored.
  env.EXTENSION_IDS = 'ppppppppppppppppppppppppppppppppp,not-an-id,aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  const csp2 = (await app.fetch(new Request('https://test.local/?panel=1'), env)).headers.get('content-security-policy');
  assert.match(csp2, /chrome-extension:\/\/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/);
  assert.doesNotMatch(csp2, /not-an-id|ppppppppppppppppppppppppppppppppp/);
});
