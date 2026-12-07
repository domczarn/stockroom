// Cloudflare Workers globals the worker code uses (kept small on purpose: no extra packages).
interface D1Result<T = any> { results: T[]; success: boolean; meta: any; }
interface D1PreparedStatement { bind(...values: any[]): D1PreparedStatement; first<T = any>(column?: string): Promise<T | null>; run<T = any>(): Promise<D1Result<T>>; all<T = any>(): Promise<D1Result<T>>; raw<T = any[]>(): Promise<T[]>; }
interface D1Database { prepare(query: string): D1PreparedStatement; batch<T = any>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>; exec(query: string): Promise<any>; }
interface ExecutionContext { waitUntil(promise: Promise<any>): void; passThroughOnException(): void; }
declare module 'cloudflare:email' { export class EmailMessage { constructor(from: string, to: string, raw: any); } }
// Injected by scripts/build.mjs when the worker is bundled.
declare const assets: Record<string, any>;
declare const staticAssets: {names: string[]; base: string};
