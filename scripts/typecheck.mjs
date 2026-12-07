// Type-checks the whole codebase without changing how it runs.
// - worker/: ES modules, checked with tsconfig.worker.json.
// - web/: the app's page scripts share one global scope (the order is index.html's), so they are checked together
//   as scripts: a typo, a missing function or a wrong call anywhere shows up here.
import ts from 'typescript';
import {readFileSync} from 'node:fs';

// Enforced everywhere: the mistakes that break a page-wide script app at run time.
// 2304/2552 unknown name, 2551 typo of a property ("did you mean"), 2554/2555 wrong number of arguments,
// 2451/2300/2393 the same name declared twice in the shared scope, 2367 a comparison that can never be true,
// 1xxx syntax. In the worker (real modules) every error is enforced. `--all` shows everything for the web too.
const ENFORCED = new Set([2304, 2552, 2551, 2554, 2555, 2451, 2300, 2393, 2367, 2448, 2454, 2588, 2349]);
const all = process.argv.includes('--all');
const report = (program, label, strictAll = true) => {
  const diags = ts.getPreEmitDiagnostics(program).filter(d => strictAll || all || d.code < 2000 || ENFORCED.has(d.code));
  const host = {getCanonicalFileName: f => f, getCurrentDirectory: () => process.cwd(), getNewLine: () => '\n'};
  if (diags.length) console.error(ts.formatDiagnostics(diags.slice(0, 80), host));
  console.log(label + ': ' + (diags.length ? diags.length + ' error' + (diags.length === 1 ? '' : 's') : 'ok'));
  return diags.length;
};

const workerConfig = ts.getParsedCommandLineOfConfigFile('tsconfig.worker.json', {}, {...ts.sys, onUnRecoverableConfigFileDiagnostic: d => { throw new Error(String(d.messageText)); }});
let errors = report(ts.createProgram(workerConfig.fileNames, workerConfig.options), 'worker');

const index = readFileSync('web/index.html', 'utf8');
const vendored = new Set(['barcode.js', 'stock-qr.js', 'modules.js']);   // modules.js is built from web/modules/
// Loaded on demand into the same page scope: the admin screens and the photo studio.
const onDemand = ['admin.js', 'studio.js'];
const scripts = [...[...index.matchAll(/<script src="([^"]+)" defer><\/script>/g)].map(m => m[1]).filter(n => !vendored.has(n)), ...onDemand].map(n => 'web/' + n);
const webOptions = {target: ts.ScriptTarget.ES2022, lib: ['lib.es2023.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'], allowJs: true, checkJs: true, noEmit: true, module: ts.ModuleKind.ESNext,
  strict: false, skipLibCheck: true, types: [], noFallthroughCasesInSwitch: true, allowUnreachableCode: false, moduleDetection: ts.ModuleDetectionKind.Legacy};
const moduleFiles = ts.sys.readDirectory('web/modules', ['.js']);
errors += report(ts.createProgram([...scripts, ...moduleFiles, 'types/web.d.ts', 'types/bridge.d.ts'], webOptions), 'web (' + scripts.length + ' scripts)', false);
process.exit(errors ? 1 : 0);
