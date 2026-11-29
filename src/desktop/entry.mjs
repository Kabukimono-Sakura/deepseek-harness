import {statSync} from 'node:fs';
export const name='companion-desktop-bridge';
export const inject=['sessionController','workspaceRegistry'];
// Profile hot reload reuses ESM modules. Reload our implementation only when its
// source changed, after Cordis disposes the previous listener and HTTP server.
export async function apply(ctx,config){
  const url=new URL('./bridge.mjs',import.meta.url);
  url.searchParams.set('revision',String(statSync(new URL('./bridge.mjs',import.meta.url)).mtimeMs));
  return (await import(url.href)).apply(ctx,config);
}
