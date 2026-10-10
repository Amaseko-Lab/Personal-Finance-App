/* PHASE 0 RESEARCH ONLY. Synthetic data, separate loopback origin/profile.
 * Run: node docs/research/secure-sync-phase0/capabilities.cjs
 * No app imports, no production DB, no suite selection, no dependencies added.
 */
const { chromium } = require('@playwright/test');
const http = require('node:http');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
(async () => {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'meridian-phase0-'));
  const server = http.createServer((req, res) => { res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' }); res.end('<!doctype html><title>Isolated Phase 0 capability research</title>'); });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  let context;
  const results = { scope: 'synthetic capability probe only; not production SQLite, Chrome PWA or Android certification', date: new Date().toISOString(), originType: 'isolated loopback secure context', host: process.platform, cases: {} };
  try {
    const launch = () => chromium.launchPersistentContext(profile, { headless: true, ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {}) });
    context = await launch(); let page = await context.newPage(); await page.goto(origin);
    results.cases.initial = await page.evaluate(async () => {
      const output = { userAgent: navigator.userAgent, secureContext: isSecureContext, isolated: crossOriginIsolated, visibility: document.visibilityState };
      async function probe(name, fn) { try { output[name] = await fn(); } catch (e) { output[name] = { error: e.name, message: e.message }; } }
      const bytes = new TextEncoder().encode('phase0-synthetic-data');
      await probe('primitives', async () => {
        const tests = {};
        for (const [name, alg, uses] of [ ['AES-GCM', {name:'AES-GCM',length:256}, ['encrypt','decrypt']], ['ECDSA-P256', {name:'ECDSA',namedCurve:'P-256'}, ['sign','verify']], ['ECDH-P256', {name:'ECDH',namedCurve:'P-256'}, ['deriveBits']], ['Ed25519', {name:'Ed25519'}, ['sign','verify']], ['X25519', {name:'X25519'}, ['deriveBits']] ]) {
          try { const key = await crypto.subtle.generateKey(alg, false, uses); tests[name] = 'generate succeeded'; if (name === 'ECDSA-P256' || name === 'Ed25519') { const params = name === 'Ed25519' ? {name} : {name:'ECDSA',hash:'SHA-256'}; tests[name] = await crypto.subtle.verify(params, key.publicKey, await crypto.subtle.sign(params,key.privateKey,bytes),bytes); } }
          catch(e) { tests[name] = e.name; }
        }
        for(const name of ['HKDF','PBKDF2']) { try { const key = await crypto.subtle.importKey('raw',new Uint8Array(32),name,false,['deriveBits']); const params = name === 'HKDF' ? {name,hash:'SHA-256',salt:new Uint8Array(16),info:bytes} : {name,hash:'SHA-256',salt:new Uint8Array(16),iterations:1000}; tests[name] = (await crypto.subtle.deriveBits(params,key,256)).byteLength === 32; } catch(e) { tests[name]=e.name; } }
        tests['SHA-256'] = (await crypto.subtle.digest('SHA-256',bytes)).byteLength === 32;
        return tests;
      });
      await probe('storage', async () => ({ persistedBefore: await navigator.storage.persisted(), requestResult: await navigator.storage.persist(), estimate: await navigator.storage.estimate() }));
      await probe('opfs', async () => { const root=await navigator.storage.getDirectory(); const file=await root.getFileHandle('synthetic-sentinel.txt',{create:true}); const writer=await file.createWritable(); await writer.write('phase0-sentinel'); await writer.close(); return (await (await file.getFile()).text()) === 'phase0-sentinel'; });
      await probe('opfsWorkerSync', async () => { const source = `onmessage = async () => { try { const root=await navigator.storage.getDirectory(); const file=await root.getFileHandle('worker-sentinel',{create:true}); const access=await file.createSyncAccessHandle(); access.write(new TextEncoder().encode('worker')); access.flush(); access.close(); postMessage({ok:true}); } catch(e) { postMessage({ok:false,error:e.name,message:e.message}); } };`; const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'})); const worker=new Worker(url); try { return await new Promise((resolve,reject) => { const t=setTimeout(()=>reject(new Error('worker timeout')),10000); worker.onmessage=e=>{clearTimeout(t);resolve(e.data);}; worker.onerror=e=>{clearTimeout(t);reject(new Error(e.message));}; worker.postMessage('start'); }); } finally { worker.terminate(); URL.revokeObjectURL(url); } });
      await probe('keyPersistenceSetup', async () => {
        const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
        const nonce=crypto.getRandomValues(new Uint8Array(12)); const aad=new TextEncoder().encode('phase0-capability-context');
        const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv:nonce,additionalData:aad},key,bytes);
        let exportRejected=false, wrongAadRejected=false;
        try { await crypto.subtle.exportKey('raw',key); } catch(e) { exportRejected=e.name === 'InvalidAccessError'; }
        try { await crypto.subtle.decrypt({name:'AES-GCM',iv:nonce,additionalData:new Uint8Array([1])},key,cipher); } catch(e) { wrongAadRejected=e.name === 'OperationError'; }
        const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('phase0-key',1);r.onupgradeneeded=()=>r.result.createObjectStore('keys');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
        await new Promise((resolve,reject)=>{const tx=db.transaction('keys','readwrite');tx.objectStore('keys').put({key,nonce,aad,cipher},'sample');tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);}); db.close();
        return {extractable:key.extractable,exportRejected,wrongAadRejected,sameOriginKeyUseWorks:new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:nonce,additionalData:aad},key,cipher)) === 'phase0-synthetic-data'};
      }); return output;
    });
    async function readBack() { return page.evaluate(async () => {
      let opfs; try { const root=await navigator.storage.getDirectory(); opfs=await (await (await root.getFileHandle('synthetic-sentinel.txt')).getFile()).text(); } catch(e) { opfs=e.name; }
      const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('phase0-key',1);r.onupgradeneeded=()=>r.result.createObjectStore('keys');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
      const record=await new Promise((resolve,reject)=>{const r=db.transaction('keys').objectStore('keys').get('sample');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);}); db.close();
      if (!record) return {opfs,key:'missing'};
      let exportRejected=false; try { await crypto.subtle.exportKey('raw',record.key); } catch(e) { exportRejected=e.name === 'InvalidAccessError'; }
      const plain=new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:record.nonce,additionalData:record.aad},record.key,record.cipher));
      return {opfs,key:'present',extractable:record.key.extractable,exportRejected,plaintextMatches:plain==='phase0-synthetic-data'};
    }); }
    await page.reload(); results.cases.reload=await readBack();
    await context.close(); context=await launch(); page=await context.newPage(); await page.goto(origin); results.cases.browserRestart=await readBack();
    const cdp=await context.newCDPSession(page); await cdp.send('Storage.clearDataForOrigin',{origin,storageTypes:'all'}); await page.reload(); results.cases.explicitSiteDataClear=await readBack();
    results.unmeasured=['actual installed desktop Chrome PWA','Android Chrome PWA','OS reboot or power loss','natural browser eviction','background suspension and Android process kill','production CSP and SQLite SAH pool','Argon2id memory/latency','WebAuthn PRF'];
    await fs.writeFile(path.join(__dirname,'capabilities.results.json'),JSON.stringify(results,null,2)+'\n');
    console.log(JSON.stringify(results,null,2));
  } finally {
    if(context) await context.close(); server.close();
    const resolved=path.resolve(profile), tempRoot=path.resolve(os.tmpdir());
    if(path.dirname(resolved) !== tempRoot || !path.basename(resolved).startsWith('meridian-phase0-')) throw new Error('unsafe research cleanup path');
    await fs.rm(resolved,{recursive:true,force:true});
  }
})().catch(e => { console.error(e); process.exitCode=1; });
