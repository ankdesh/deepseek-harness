/** Run the consumer acceptance profiles against the verified candidate installation. */
import {cpSync,existsSync,globSync,lstatSync,mkdirSync,openSync,closeSync,readFileSync,realpathSync,renameSync,symlinkSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawn,execFileSync} from 'node:child_process';
import {parseArgs} from 'node:util';
import {createHash} from 'node:crypto';
import {candidateManifest} from './consumer-manifest.mjs';
import {stageSpecCandidate} from './spec2gds-candidate.mjs';
const {values}=parseArgs({options:{consumer:{type:'string'},development:{type:'string'},verification:{type:'string'},from:{type:'string'},short:{type:'boolean'},mode:{type:'string'},suite:{type:'string'},browser:{type:'string'}}});
if(!values.consumer||!values.development||!values.verification)throw new Error('Usage: acceptance.mjs --consumer SPEC2GDS_ROOT --development VERIFIED_DEVELOPMENT_DIRECTORY --verification VERIFIED_PROFILE_DIRECTORY');
const mode=values.mode||(values.short?'short':'full');
if(!['assistant','full','short'].includes(mode))throw new Error('Acceptance mode must be assistant, full, or short.');
if(values.suite&&mode!=='assistant')throw new Error('--suite can be used only with Assistant acceptance mode.');
const assistantSuites=['assistant-units','assistant-browser','e2e-assistant'];
const requestedSuites=values.suite?[values.suite]:assistantSuites;
if(requestedSuites.some(suite=>!assistantSuites.includes(suite)))throw new Error(`Unknown Assistant suite: ${values.suite}`);
const consumer=resolve(values.consumer),development=resolve(values.development),verification=resolve(values.verification);
const npmBin=process.env.DSH_RELEASE_NPM||'npm';
const read=path=>JSON.parse(readFileSync(path,'utf8'));
const evidencePath=join(verification,'verification.json'),evidence=read(evidencePath);
const developmentEvidence=read(join(development,'verification.json'));
if(evidence.registryMode!=='live-candidate'||developmentEvidence.registryMode!=='live-candidate'||developmentEvidence.releaseManifestSha256!==evidence.releaseManifestSha256||!developmentEvidence.records.some(r=>r.name==='development-build'&&r.code===0)||developmentEvidence.records.some(r=>r.code!==0))throw new Error('Development build and production profiles must use the same verified candidate archives.');
const application=join(consumer,'ai-assistant'),built=join(development,'development');
for(const filename of ['package.json','package-lock.json'])if(createHash('sha256').update(readFileSync(join(built,filename))).digest('hex')!==evidence.developmentLock?.[filename])throw new Error('Production verification uses a different development lock or manifest.');
const candidate=read(join(development,'release-manifest.json'));
const versions=new Map(candidate.packages.map(p=>[p.name,p.version]));
for(const path of ['package.json','bundles/web/package.json','bundles/headless/package.json','bundles/replay/package.json']){
 const manifest=candidateManifest(read(join(application,path)),versions);
 if(JSON.stringify(manifest)!==JSON.stringify(read(join(built,path))))throw new Error(`Consumer package differs from the verified development build: ${path}`);
}
const consumerCommit=execFileSync('git',['rev-parse','HEAD'],{cwd:consumer,encoding:'utf8'}).trim();
const sourceDirty=Boolean(execFileSync('git',['status','--porcelain'],{cwd:consumer,encoding:'utf8'}).trim());
if(sourceDirty)throw new Error('Use a clean spec2gds checkout for acceptance.');
if(values.from&&existsSync(join(application,'scripts/harness-archives.mjs'))){
 for(const path of ['package.json','bundles/web/package.json','bundles/headless/package.json','bundles/replay/package.json']){
  cpSync(join(built,path),join(application,path));
 }
 await stageSpecCandidate(application,resolve(values.from),candidate,read(join(built,'package-lock.json')),evidence.releaseManifestSha256);
 execFileSync(npmBin,['ci','--ignore-scripts','--no-audit','--no-fund'],{cwd:application,stdio:'inherit'});
 for(const path of ['lib',...globSync('bundles/*/lib',{cwd:built})]){
  cpSync(join(built,path),join(application,path),{recursive:true});
 }
}else{
 const target=realpathSync(join(built,'node_modules')),modules=join(application,'node_modules');
 if(existsSync(modules)||(()=>{try{return lstatSync(modules).isSymbolicLink();}catch(error){if(error.code==='ENOENT')return false;throw error;}})()){
  if(realpathSync(modules)!==target)throw new Error('Consumer node_modules must use the verified development installation. Use a clean consumer checkout.');
 }else symlinkSync(target,modules,'dir');
}
const output=join(verification,'acceptance-runs',`${Date.now()}-${process.pid}`);mkdirSync(output,{recursive:true});
const env={...process.env,TMPDIR:output,npm_config_cache:join(output,'TEMP_npm_cache')};
if(mode!=='assistant'){
 const fd=openSync(join(verification,'headless.log'),'w');
 let code;
 try{code=await new Promise((done,fail)=>{const child=spawn(process.execPath,['--test','--test-force-exit','tests/harness.integration.test.mjs'],{cwd:values.from?application:built,env,stdio:['ignore',fd,fd]});child.on('error',fail);child.on('close',done);});}finally{closeSync(fd);}
 evidence.records.push({name:'application-headless',code,consumerCommit,sourceDirty});
 writeFileSync(evidencePath,JSON.stringify(evidence,null,2)+'\n');
 process.exitCode=code===0?0:1;
}
if(mode==='assistant'){
const reportDirectory=join(verification,'application-assistant');mkdirSync(reportDirectory,{recursive:true});
const summaryPath=join(reportDirectory,'summary.json'),logs=join(reportDirectory,'logs');mkdirSync(logs,{recursive:true});
const developmentLock=read(join(development,'verification.json')).developmentLock;
const uiLockPath=join(consumer,'tests/ui-scenarios/package-lock.json');
const uiLockSha256=existsSync(uiLockPath)?createHash('sha256').update(readFileSync(uiLockPath)).digest('hex'):null;
const npmVersion=execFileSync(npmBin,['--version'],{cwd:application,encoding:'utf8'}).trim();
const fingerprint=createHash('sha256').update(JSON.stringify({
 consumerCommit,releaseManifestSha256:evidence.releaseManifestSha256,sourceCommit:candidate.sourceCommit,
 developmentLock,node:process.version,npm:npmVersion,uiLockSha256,browser:values.browser||'',
 suites:assistantSuites,
 commands:{'assistant-units':['npm','test'],'assistant-browser':['npm','run','test:ui'],
  'e2e-assistant':['npm','run','test:e2e','--project','assistant']},
})).digest('hex');
let previous;
if(existsSync(summaryPath)){
 try{previous=read(summaryPath)}catch{}
 if(previous?.fingerprint!==fingerprint)previous=undefined;
}
const suites=assistantSuites.map(id=>{
 const old=previous?.suites?.find(suite=>suite.id===id);
 const logPath=join(logs,`${id}.log`);
 const sameLog=old?.outputSha256&&existsSync(logPath)
  &&createHash('sha256').update(readFileSync(logPath)).digest('hex')===old.outputSha256;
 return old?.status==='passed'&&sameLog?{...old,reused:true}:{id,status:requestedSuites.includes(id)?'pending':'skipped',exitCode:null};
});
let testFailures=0,setupFailures=0;
const writeSummary=()=>{
 const selected=suites.filter(suite=>requestedSuites.includes(suite.id));
 const failed=selected.some(suite=>suite.status==='failed');
 const complete=assistantSuites.every(id=>suites.some(suite=>suite.id===id&&suite.status==='passed'));
 const summary={schemaVersion:1,mode:'assistant',status:failed?'failed':complete?'passed':'partial',
  incomplete:!complete,fingerprint,consumerCommit,sourceCommit:candidate.sourceCommit,
  releaseManifestSha256:evidence.releaseManifestSha256,toolVersions:{node:process.version,npm:npmVersion},
  failureKind:setupFailures?'setup':testFailures?'test':null,
  testSettings:{browser:values.browser||null,uiLockSha256},requiredSuites:assistantSuites,
  selectedSuites:requestedSuites,suites};
 const temporary=join(reportDirectory,`.summary-${process.pid}.tmp`);
 writeFileSync(temporary,JSON.stringify(summary,null,2)+'\n');renameSync(temporary,summaryPath);
 return summary;
};
writeSummary();
for(const suite of suites){
 if(!requestedSuites.includes(suite.id)||suite.status==='passed')continue;
 suite.status='running';suite.error=undefined;writeSummary();
 let command=npmBin,args,cwd=application;
 if(suite.id==='assistant-units')args=['--prefix',application,'test'];
 if(suite.id==='assistant-browser')args=['--prefix',application,'run','test:ui'];
 if(suite.id==='e2e-assistant'){
  const uiRoot=join(consumer,'tests/ui-scenarios');
  if(!values.browser||!existsSync(values.browser)){
   suite.status='failed';suite.exitCode=1;suite.error='Playwright module is unavailable.';setupFailures++;
   writeSummary();continue;
  }
  cwd=uiRoot;args=['--prefix',uiRoot,'run','test:e2e','--','--project','assistant'];
 }
 const logPath=join(logs,`${suite.id}.log`),fd=openSync(logPath,'w');let code;
 try{
  code=await new Promise((done,fail)=>{
   const child=spawn(command,args,{cwd,env,stdio:['ignore',fd,fd]});
   child.once('error',fail);child.once('close',done);
  });
 }catch(error){suite.status='failed';suite.exitCode=1;suite.error=String(error.message).slice(0,240);setupFailures++;}
 finally{closeSync(fd);}
 if(code!==undefined){
  suite.exitCode=code;suite.status=code===0?'passed':'failed';
  if(code!==0){suite.error=`Command exited with code ${code}.`;testFailures++;}
 }
 suite.outputSha256=createHash('sha256').update(readFileSync(logPath)).digest('hex');
 writeSummary();
}
const summary=writeSummary();
const summaryBytes=readFileSync(summaryPath);
evidence.records=evidence.records.filter(record=>record.name!=='application-assistant');
evidence.records.push({name:'application-assistant',code:summary.status==='passed'&&!summary.incomplete?0:1,
 consumerCommit,sourceDirty,reportSha256:createHash('sha256').update(summaryBytes).digest('hex'),
 failureKind:summary.failureKind||'setup',required:true});
writeFileSync(evidencePath,JSON.stringify(evidence,null,2)+'\n');
console.log(`application-assistant: ${summary.status}; ${assistantSuites.filter(id=>suites.find(suite=>suite.id===id)?.status==='passed').length}/${assistantSuites.length} required suites passed`);
if(testFailures||setupFailures)process.exitCode=1;
}
if(mode==='full'){
let failed=false;
for(const profile of ['fast','integration','release']){
 const destination=join(output,profile),args=['scripts/test-all.sh',profile,...(profile==='integration'?['--scope','assistant,shared']:[]),'--output',destination];
 const fd=openSync(join(output,profile+'.log'),'w');
 let code;
 try{code=await new Promise((done,fail)=>{const child=spawn('bash',args,{cwd:consumer,env,stdio:['ignore',fd,fd]});child.on('error',fail);child.on('close',done);});}finally{closeSync(fd);}
 const summaryPath=join(destination,'summary.json');
 const summary=existsSync(summaryPath)?read(summaryPath):undefined;
 const success=code===0&&summary?.status==='passed'&&!summary.incomplete;
 const name='application-'+profile;evidence.records=evidence.records.filter(r=>r.name!==name);
 evidence.records.push({name,code:success?0:(code||1),consumerCommit,sourceDirty,reportSha256:existsSync(summaryPath)?createHash('sha256').update(readFileSync(summaryPath)).digest('hex'):null});
 if(existsSync(destination))cpSync(destination,join(verification,name),{recursive:true});
 writeFileSync(evidencePath,JSON.stringify(evidence,null,2)+'\n');
 console.log(`${name}: ${success?'passed':'failed or incomplete'}`);if(!success)failed=true;
}
if(failed)process.exitCode=1;
}
