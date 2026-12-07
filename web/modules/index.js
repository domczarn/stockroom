// Entry point for the app's ES modules. esbuild bundles this file (and everything it imports) into modules.js,
// which loads before the older page scripts.
//
// The bridge: until every older script has moved into a module, the functions they still call by name are put on
// window here. Each move into modules/ deletes the old copy, so there is only ever one definition.
// To move an area: create modules/<area>.js with exports, import it below, delete the old global code,
// add its names to types/bridge.d.ts, run `npm test`. See docs/ARCHITECTURE.md.
import * as core from './core.js';
import * as ledger from './ledger.js';
import * as taxrates from './taxrates.js';

Object.assign(globalThis, core, ledger, taxrates);
