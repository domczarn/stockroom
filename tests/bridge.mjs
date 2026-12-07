// What web/modules/index.js puts on window in the browser, for tests that run the older page scripts in a vm.
import * as core from '../web/modules/core.js';
import * as ledger from '../web/modules/ledger.js';
import * as taxrates from '../web/modules/taxrates.js';
export const bridge = {...core, ...ledger, ...taxrates};
