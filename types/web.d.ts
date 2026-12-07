// Globals the app's page scripts get from outside: vendored libraries and small window hooks.
declare const dialogPolyfill: {registerDialog(dialog: HTMLDialogElement): void};
interface Window {
  stockroomQrMatrix?: (value: string) => {size: number; data: Uint8Array; get(row: number, col: number): number};
  stockroomPasskeys?: any;
  JsBarcode?: any;
  Tesseract?: any;
  [key: string]: any;
}
declare const JsBarcode: any;
declare var module: any;
declare const BarcodeDetector: any;
// The app reads DOM nodes loosely (event.target.closest(...), $('id').value). These keep the checker on what
// matters here (undefined names, wrong calls into the app's own functions) instead of DOM casting noise.
interface EventTarget { [key: string]: any }
interface Element { [key: string]: any }
interface HTMLElement { [key: string]: any }
interface Navigator { standalone?: boolean }
interface File { trim?: never }
