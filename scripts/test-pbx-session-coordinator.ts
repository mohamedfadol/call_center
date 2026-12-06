import assert from 'node:assert/strict';
import { PbxSessionCoordinator } from '../src/modules/grandstream/pbx-session-coordinator';
async function main() {
 const c = new PbxSessionCoordinator();
 const a = await c.acquire('a'); let entered = false;
 const next = c.acquire('a').then(release => { entered = true; return release; });
 const b = await c.acquire('b'); assert.equal(entered, false); b();
 a(); a(); const release = await next; assert.equal(entered, true); release();
 const again = await c.acquire('a'); again();
 console.log('PBX session coordinator fixtures passed');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
