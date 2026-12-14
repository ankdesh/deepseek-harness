/** Publication validation must reject incomplete evidence before any registry write. */
import test from 'node:test';import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';import{join,resolve,delimiter}from'node:path';import{createHash}from'node:crypto';import{spawnSync}from'node:child_process';
const parent=resolve(import.meta.dirname,'../../../TEMP_release_tests');mkdirSync(parent,{recursive:true});
const digest=(bytes,algorithm='sha256')=>createHash(algorithm).update(bytes).digest(algorithm==='sha512'?'base64':'hex');
function fixture(t){
 const root=mkdtempSync(join(parent,'publish-'));t.after(()=>rmSync(root,{recursive:true,force:true}));mkdirSync(join(root,'packages'));
 const archive=Buffer.from('candidate archive');writeFileSync(join(root,'packages/pkg.tgz'),archive);
 const roots={'@ankdesh/pkg':'1.0.0'};
 const manifest={releaseId:'test',sourceCommit:'source',consumerCommit:'consumer',sourceDirty:false,consumerDirty:false,packages:[{name:'@ankdesh/pkg',version:'1.0.0',dependencies:{},file:'pkg.tgz',sha256:digest(archive),integrity:'sha512-'+digest(archive,'sha512')}],profiles:{test:{roots}}};
 writeFileSync(join(root,'release-manifest.json'),JSON.stringify(manifest));
 mkdirSync(join(root,'test'));writeFileSync(join(root,'test/package.json'),JSON.stringify({dependencies:roots}));writeFileSync(join(root,'test/package-lock.json'),JSON.stringify({packages:{'':{dependencies:roots}}}));
 mkdirSync(join(root,'development'));for(const filename of ['package.json','package-lock.json'])writeFileSync(join(root,'development',filename),readFileSync(join(root,'test',filename)));
 const report=JSON.stringify({status:'passed',incomplete:false});
 for(const stage of ['fast','integration','release']){mkdirSync(join(root,'application-'+stage));writeFileSync(join(root,'application-'+stage,'summary.json'),report);}
 const records=[...['install','graph','config','help','lock','ci','locked-graph','locked-config','assembly','assembled-config'].map(stage=>({name:'test-'+stage,code:0})),...['fast','integration','release'].map(stage=>({name:'application-'+stage,code:0,consumerCommit:'consumer',sourceDirty:false,reportSha256:digest(report)}))];
 const productionLocks={test:Object.fromEntries(['package.json','package-lock.json'].map(filename=>[filename,digest(readFileSync(join(root,'test',filename)))]))};
 const developmentLock=Object.fromEntries(['package.json','package-lock.json'].map(filename=>[filename,digest(readFileSync(join(root,'development',filename)))]));
 const evidence={releaseId:'test',releaseManifestSha256:digest(readFileSync(join(root,'release-manifest.json'))),registryMode:'live-candidate',developmentLock,productionLocks,records};
 const save=()=>writeFileSync(join(root,'verification.json'),JSON.stringify(evidence));save();
 const run=(args=['--dry-run'],env={})=>spawnSync(process.execPath,[resolve(import.meta.dirname,'../publish.mjs'),'--from',root,'--verification',root,...args],{encoding:'utf8',env:{...process.env,...env}});
 return{root,evidence,save,run};
}
test('complete evidence validates the archive without a registry token or write',t=>{const f=fixture(t),result=f.run();assert.equal(result.status,0,result.stderr);assert.match(result.stdout,/publication is disabled/);});
test('public archive receipts require no registry token and leave raw reports out',t=>{
 const f=fixture(t),result=f.run(['--archive-only'],{NODE_AUTH_TOKEN:''});
 assert.equal(result.status,0,result.stderr);
 const receipt=JSON.parse(readFileSync(join(f.root,'promotion.json'),'utf8'));
 assert.equal(receipt.distribution,'release-assets');
 assert.equal(receipt.testReports['application-release'],f.evidence.records.at(-1).reportSha256);
 assert.throws(()=>readFileSync(join(f.root,'consumer-verification/application-release/summary.json')),{code:'ENOENT'});
 assert.deepEqual(JSON.parse(readFileSync(join(f.root,'consumer-verification/verification.json'),'utf8')),f.evidence);
});
test('a changed archive cannot pass publication validation',t=>{const f=fixture(t);writeFileSync(join(f.root,'packages/pkg.tgz'),'different');const result=f.run();assert.notEqual(result.status,0);assert.match(result.stderr,/Archive checksum differs/);});
test('missing consumer acceptance prevents publication',t=>{const f=fixture(t);f.evidence.records=f.evidence.records.filter(r=>r.name!=='application-release');f.save();const result=f.run();assert.notEqual(result.status,0);assert.match(result.stderr,/Missing consumer acceptance evidence/);});
test('a missing assembled-release check prevents publication',t=>{const f=fixture(t);f.evidence.records=f.evidence.records.filter(r=>r.name!=='test-assembled-config');f.save();const result=f.run();assert.notEqual(result.status,0);assert.match(result.stderr,/Missing verification: test-assembled-config/);});
test('a production lock cannot change after consumer verification',t=>{const f=fixture(t);writeFileSync(join(f.root,'test/package-lock.json'),readFileSync(join(f.root,'test/package-lock.json'),'utf8')+'\n');const result=f.run();assert.notEqual(result.status,0);assert.match(result.stderr,/no longer matches its tested checksum/);});
test('publishing supplies an explicit prerelease tag and creates a receipt after registry verification',t=>{
 const f=fixture(t),bin=join(f.root,'bin');mkdirSync(bin);
 writeFileSync(join(f.root,'package.json'),JSON.stringify({type:'commonjs'}));
 writeFileSync(join(bin,'npm'),`#!/usr/bin/env node
 const fs=require('fs'),path=require('path');const root=${JSON.stringify(f.root)},args=process.argv.slice(2);
 fs.appendFileSync(path.join(root,'commands.jsonl'),JSON.stringify(args)+'\\n');
 const state=path.join(root,'published');
 if(args[0]==='view'){
  if(!fs.existsSync(state)){console.error('E404');process.exit(1);}
  const manifest=JSON.parse(fs.readFileSync(path.join(root,'release-manifest.json'),'utf8'));console.log(JSON.stringify(process.env.FAKE_REGISTRY_INTEGRITY || manifest.packages[0].integrity));process.exit(0);
 }
 if(args[0]==='publish'&&args.includes('--tag')&&args[args.indexOf('--tag')+1]==='candidate'){fs.writeFileSync(state,'yes');process.exit(0);}
 console.error('Explicit prerelease tag is required');process.exit(1);
 `,{mode:0o755});
 const result=f.run([],{PATH:bin+delimiter+process.env.PATH,NODE_AUTH_TOKEN:'test-only'});assert.equal(result.status,0,result.stderr);
 const receipt=JSON.parse(readFileSync(join(f.root,'promotion.json'),'utf8'));assert.equal(receipt.releaseId,'test');assert.equal(receipt.productionLocks.test['package-lock.json'],digest(readFileSync(join(f.root,'consumer-verification/test/package-lock.json'))));
 const retry=f.run([],{PATH:bin+delimiter+process.env.PATH,NODE_AUTH_TOKEN:'test-only'});
 assert.equal(retry.status,0,retry.stderr);
 const conflict=f.run([],{PATH:bin+delimiter+process.env.PATH,NODE_AUTH_TOKEN:'test-only',FAKE_REGISTRY_INTEGRITY:'different'});
 assert.notEqual(conflict.status,0);
 assert.match(conflict.stderr,/Registry version conflicts/);
 const commands=readFileSync(join(f.root,'commands.jsonl'),'utf8').trim().split('\n').map(line=>JSON.parse(line));assert.deepEqual(commands.map(args=>args[0]),['view','publish','view','view','view','view']);
});

function sharedFixture(t,{scope='joint',other='check',failedAssistant=false,missingSample=false}={}){
 const f=fixture(t);
 const path=join(f.root,'release-manifest.json');
 const manifest=JSON.parse(readFileSync(path));
 manifest.samFlows={commit:'sam-commit',dirty:false,profiles:{'workflow-runner':{roots:{}}}};
 const bytes=JSON.stringify(manifest);
 writeFileSync(path,bytes);
 const checksum=digest(bytes);
 writeFileSync(join(f.root,'release-manifest.sha256'),checksum+'\n');
 f.evidence.releaseManifestSha256=checksum;
 f.evidence.records.push({name:'application-headless',consumerCommit:manifest.consumerCommit,sourceDirty:false,code:0});
 const summary={status:failedAssistant?'failed':'passed',incomplete:failedAssistant,failureKind:failedAssistant?'test':null,suites:[
  {id:'assistant-units',status:failedAssistant?'failed':'passed'},
  {id:'assistant-browser',status:'passed'},{id:'e2e-assistant',status:'passed'},
 ]};
 const summaryBytes=JSON.stringify(summary);mkdirSync(join(f.root,'application-assistant'));
 writeFileSync(join(f.root,'application-assistant/summary.json'),summaryBytes);
 f.evidence.records.push({name:'application-assistant',consumerCommit:manifest.consumerCommit,sourceDirty:false,
  code:failedAssistant?1:0,reportSha256:digest(summaryBytes),failureKind:failedAssistant?'test':undefined,required:true});
 f.save();
 writeFileSync(join(f.root,'release-policy.json'),JSON.stringify({scope,other,reason:'Confirmed fixture failure in spec2gds',pilot:'0.2.2-ankdesh.1'}));
 const verified=join(f.root,'sam-flows/verified');mkdirSync(verified,{recursive:true});
 const files={'package.json':{},'package-lock.json':{packages:{}},'harness.lock.json':{releaseId:manifest.releaseId,releaseManifestSha256:checksum}};
 const verifiedFiles={};
 for(const [name,data] of Object.entries(files)){
  const content=JSON.stringify(data);writeFileSync(join(verified,name),content);verifiedFiles[name]=digest(content);
 }
 const records=['install','build','workflow-author-config','workflow-runner-config','workflow-runner-ai-config','unit','scripted','web'];
 if(!missingSample)records.push('sample');
 const sam={mode:'full',status:'passed',releaseId:manifest.releaseId,releaseManifestSha256:checksum,commit:manifest.samFlows.commit,profiles:['workflow-runner'],records,verifiedFiles};
 writeFileSync(join(f.root,'sam-flows/approval.json'),JSON.stringify(sam));
 return f;
}
test('joint publication requires deterministic evidence tied to the same candidate',t=>{
 const joint=sharedFixture(t);
 assert.equal(joint.run().status,0);
 const missing=sharedFixture(t,{missingSample:true});
 const failed=missing.run();
 assert.notEqual(failed.status,0);assert.match(failed.stderr,/Missing sam-flows verification: sample/);
});
test('only a reviewed Assistant-specific failure can defer spec2gds',t=>{
 const deferral=sharedFixture(t,{scope:'sam-flows',other:'defer',failedAssistant:true});
 const success=deferral.run();assert.equal(success.status,0,success.stderr);
 const unknown=sharedFixture(t,{scope:'sam-flows',failedAssistant:true}).run();
 assert.notEqual(unknown.status,0);assert.match(unknown.stderr,/verification is incomplete or failed/);
 const early=sharedFixture(t,{scope:'joint',other:'defer',failedAssistant:true}).run();
 assert.notEqual(early.status,0);assert.match(early.stderr,/joint release requires both/);
});
