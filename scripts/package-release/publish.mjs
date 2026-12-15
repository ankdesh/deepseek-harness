/** Prepare verified public archives, or publish and verify a legacy registry release. */
import {createHash} from 'node:crypto';
import {openSync,closeSync,writeSync,readFileSync,writeFileSync,mkdtempSync,rmSync,mkdirSync,existsSync,cpSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {parseArgs} from 'node:util';
import {requiredChecks,validateSamApproval} from './release-policy.mjs';
const {values}=parseArgs({options:{from:{type:'string'},verification:{type:'string'},'sam-verification':{type:'string'},'approve-existing':{type:'boolean'},'archive-only':{type:'boolean'},'receipt-out':{type:'string'},'dry-run':{type:'boolean',default:false}}});
if(!values.from||!values.verification)throw new Error('Usage: publish.mjs --from RELEASE_DIRECTORY --verification VERIFIED_DIRECTORY [--dry-run] [--archive-only]');
const directory=resolve(values.from),manifest=JSON.parse(readFileSync(join(directory,'release-manifest.json'),'utf8'));
const hash=(bytes,algo='sha256')=>createHash(algo).update(bytes).digest(algo==='sha512'?'base64':'hex');
if(manifest.measurementOnly)throw new Error('A measurement-only baseline cannot be published.');
if(manifest.sourceDirty)throw new Error('A local dirty candidate cannot be published.');
if(manifest.consumerDirty||!manifest.consumerCommit)throw new Error('Publication requires a recorded clean consumer commit.');
const verificationDirectory=resolve(values.verification);
const samVerificationDirectory=resolve(values['sam-verification']??verificationDirectory);
const manifestChecksum=hash(readFileSync(join(directory,'release-manifest.json')));
const shared=Boolean(manifest.samFlows);
const archiveOnly=Boolean(values['archive-only']);
if(values['approve-existing']&&(!shared||!values['receipt-out']||existsSync(values['receipt-out'])))throw new Error('Existing approval requires a shared release and a new --receipt-out directory.');
const receiptDirectory=values['approve-existing']?resolve(values['receipt-out']):directory;
const approvals={};
let policy,specMode='full';
if(shared){
 if(manifest.samFlows.dirty||!manifest.samFlows.commit)throw new Error('Publication requires a recorded clean sam-flows commit.');
 if(readFileSync(join(directory,'release-manifest.sha256'),'utf8').trim()!==manifestChecksum)throw new Error('Release manifest checksum differs.');
 policy=JSON.parse(readFileSync(join(verificationDirectory,'release-policy.json')));
 if(Boolean(policy.existing)!==Boolean(values['approve-existing']))throw new Error('The approval mode differs from the verification policy.');
 if(policy.existing){
  const original=JSON.parse(readFileSync(join(directory,'promotion.json')));
  if(archiveOnly!==(original.distribution==='release-assets'))throw new Error('Approval must use the original release distribution.');
  if(original.existing||original.releaseId!==manifest.releaseId||original.releaseManifestSha256!==manifestChecksum||policy.scope==='joint'||policy.other!=='unaffected'||!/^[0-9a-f]{40}$/.test(policy.consumerCommit))throw new Error('Existing approval requires a published release and one exact application commit.');
 }
 const checks=requiredChecks(policy);
 specMode=checks.spec2gds;
 const samIdentity=policy.existing&&policy.scope==='sam-flows'?{...manifest,samFlows:{...manifest.samFlows,commit:policy.consumerCommit}}:manifest;
 approvals['sam-flows']=checks['sam-flows']==='unaffected'?{status:'unaffected',reason:policy.reason}:validateSamApproval(samVerificationDirectory,samIdentity,manifestChecksum,checks['sam-flows'],policy);
}
let evidenceBytes,evidence;
let assistantRecord;
const specCommit=policy?.existing&&policy.scope==='spec2gds'?policy.consumerCommit:manifest.consumerCommit;
const acceptance=['application-fast','application-integration','application-release'];
const assistantAcceptance='application-assistant';
if(specMode!=='unaffected'){
 evidenceBytes=readFileSync(join(verificationDirectory,'verification.json'));
 evidence=JSON.parse(evidenceBytes);
 if(evidence.registryMode!=='live-candidate'||evidence.releaseManifestSha256!==manifestChecksum||evidence.releaseId!==manifest.releaseId||!evidence.records.length)throw new Error('Consumer verification is incomplete or failed.');
 const failed=evidence.records.filter(r=>r.required!==false&&r.code!==0);
 const headless=evidence.records.find(r=>r.name==='application-headless'&&!r.sourceDirty&&r.consumerCommit===specCommit);
 if(shared&&specMode!=='assistant'&&!headless)throw new Error('Missing spec2gds headless request verification.');
 assistantRecord=evidence.records.find(r=>r.name===assistantAcceptance&&!r.sourceDirty&&r.consumerCommit===specCommit);
 const deferred=specMode==='assistant'&&policy?.scope==='sam-flows'&&policy?.other==='defer'&&failed.length===1
  &&failed[0].name===assistantAcceptance&&failed[0].failureKind==='test';
 if((failed.length&&!deferred)||(specMode==='short'&&policy?.other==='defer'&&!deferred))throw new Error('Consumer verification is incomplete or failed.');
 for(const profile of Object.keys(manifest.profiles))for(const stage of ['install','graph','config','help','lock','ci','locked-graph','locked-config','assembly','assembled-config'])if(!evidence.records.some(r=>r.name===profile+'-'+stage&&r.code===0))throw new Error(`Missing verification: ${profile}-${stage}`);
 for(const [profile,definition]of Object.entries(manifest.profiles))if(definition.packages?.includes('@ankdesh/ankdesh-web-runtime')&&!evidence.records.some(r=>r.name===profile+'-web-start'&&r.code===0))throw new Error(`Missing verification: ${profile}-web-start`);
 if(specMode==='full')for(const stage of acceptance)if(!evidence.records.some(r=>r.name===stage&&r.code===0&&!r.sourceDirty&&r.consumerCommit===specCommit))throw new Error(`Missing consumer acceptance evidence: ${stage}`);
 if(specMode==='assistant'){
  if(!assistantRecord)throw new Error('Missing Assistant-focused Spec2GDS acceptance evidence.');
  const reportPath=join(verificationDirectory,assistantAcceptance,'summary.json');
  const reportBytes=readFileSync(reportPath);
  const report=JSON.parse(reportBytes);
  if(assistantRecord.reportSha256!==hash(reportBytes))throw new Error('Assistant-focused Spec2GDS report checksum differs.');
  const requiredSuites=['assistant-units','assistant-browser','e2e-assistant'];
  if(deferred){
   if(assistantRecord.code!==1||report.status!=='failed'||report.failureKind!=='test'||!report.incomplete
    ||!requiredSuites.every(id=>report.suites.some(s=>s.id===id&&['passed','failed'].includes(s.status)))){
    throw new Error('Deferred Assistant evidence does not contain completed test failures.');
   }
  }else if(assistantRecord.code!==0||report.status!=='passed'||report.incomplete
    ||!requiredSuites.every(id=>report.suites.some(s=>s.id===id&&s.status==='passed'))){
   throw new Error('Assistant-focused Spec2GDS acceptance report is missing or incomplete.');
  }
 }
 if(shared)approvals.spec2gds={status:deferred?'deferred':specMode==='full'||specMode==='assistant'?'approved':'checked',commit:specCommit,mode:specMode,profiles:Object.keys(manifest.profiles),node:evidence.node,platform:manifest.platform,arch:manifest.arch,evidenceSha256:hash(evidenceBytes),...(deferred?{reason:policy.reason}:{})};
}else approvals.spec2gds={status:'unaffected',reason:policy.reason};
for(const p of manifest.packages) {
 const bytes=readFileSync(join(directory,'packages',p.file));
 if(hash(bytes)!==p.sha256||'sha512-'+hash(bytes,'sha512')!==p.integrity)throw new Error(`Archive checksum differs: ${p.name}`);
}
const productionLocks={},consumerFiles=[];
const developmentLock={};
 if(specMode==='full'||specMode==='assistant')for(const filename of ['package.json','package-lock.json']){
 const bytes=readFileSync(join(verificationDirectory,'development',filename));
 if(evidence.developmentLock?.[filename]!==hash(bytes))throw new Error('Verified development lock no longer matches its tested checksum.');
 developmentLock[filename]=hash(bytes);consumerFiles.push({profile:'development',filename,bytes});
}
const testReports={};
if(specMode==='full')for(const stage of acceptance){
 const record=evidence.records.find(r=>r.name===stage);
 const bytes=readFileSync(join(verificationDirectory,stage,'summary.json'));
 const summary=JSON.parse(bytes);
 if(record.reportSha256!==hash(bytes)||summary.status!=='passed'||summary.incomplete)throw new Error(`Consumer acceptance report differs or is incomplete: ${stage}`);
 testReports[stage]=hash(bytes);
 if(!archiveOnly)consumerFiles.push({profile:stage,filename:'summary.json',bytes});
}
if(specMode==='assistant'&&assistantRecord){
 const bytes=readFileSync(join(verificationDirectory,assistantAcceptance,'summary.json'));
 if(assistantRecord.reportSha256!==hash(bytes))throw new Error('Assistant report checksum differs from its verification record.');
 testReports[assistantAcceptance]=hash(bytes);
 consumerFiles.push({profile:assistantAcceptance,filename:'summary.json',bytes});
}
if(specMode==='full'||specMode==='assistant')for(const [profile,definition]of Object.entries(manifest.profiles)){
 if(!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(profile))throw new Error('Invalid release profile name.');
 productionLocks[profile]={};
 for(const filename of ['package.json','package-lock.json',...(!archiveOnly&&existsSync(join(verificationDirectory,profile,'measurements.json'))?['measurements.json']:[])]){
  const bytes=readFileSync(join(verificationDirectory,profile,filename));
  if(evidence.productionLocks?.[profile]?.[filename]!==hash(bytes))throw new Error(`Verified production file no longer matches its tested checksum: ${profile}/${filename}`);
  const parsed=JSON.parse(bytes);
  if(filename!=='measurements.json'){
   const dependencies=filename==='package.json'?parsed.dependencies:parsed.packages?.['']?.dependencies;
   if(JSON.stringify(Object.entries(dependencies||{}).sort())!==JSON.stringify(Object.entries(definition.roots||{}).sort()))throw new Error(`Verified production roots differ for ${profile}/${filename}`);
  }
  productionLocks[profile][filename]=hash(bytes);consumerFiles.push({profile,filename,bytes});
 }
}
if(values['dry-run']){writeSync(process.stdout.fd, `Verified ${manifest.packages.length} archives; publication is disabled.\n`);process.exit(0);}
if(!archiveOnly){
 if(!process.env.NODE_AUTH_TOKEN)throw new Error('NODE_AUTH_TOKEN with package access is required.');
 async function npm(args) {
  const temp=mkdtempSync(join(directory,'TEMP_publish-')),stdout=join(temp,'stdout'),stderr=join(temp,'stderr');
  const out=openSync(stdout,'w'),err=openSync(stderr,'w');
  try {
   const code=await new Promise((done,fail)=>{const child=spawn('npm',[...args,'--registry=https://npm.pkg.github.com','--cache',join(directory,'TEMP_npm_cache')],{env:process.env,stdio:['ignore',out,err]});child.on('error',fail);child.on('close',done);});
   return {code,stdout:readFileSync(stdout,'utf8'),stderr:readFileSync(stderr,'utf8')};
  }finally{closeSync(out);closeSync(err);rmSync(temp,{recursive:true,force:true});}
 }
 // Required install dependencies precede consumers. Peer cycles do not constrain archive publication.
 const pending=new Map(manifest.packages.map(p=>[p.name,p])),order=[];
 while(pending.size){const next=[...pending.values()].find(p=>Object.keys(p.dependencies).every(n=>!pending.has(n)));if(!next)throw new Error('Required install dependencies form a cycle.');pending.delete(next.name);order.push(next);}
 for(const p of order) {
  const before=await npm(['view',`${p.name}@${p.version}`,'dist.integrity','--json']);
  if(before.code===0){if(JSON.parse(before.stdout)!==p.integrity)throw new Error(`Registry version conflicts: ${p.name}`);}
  else {
   if(values['approve-existing'])throw new Error(`An existing release package is unavailable: ${p.name}`);
   if(!/E404|404 Not Found/.test(before.stderr))throw new Error(`Registry access failed for ${p.name}: ${before.stderr}`);
   // npm requires an explicit tag for prerelease versions. Promotion uses the release receipt.
   const result=await npm(['publish',join(directory,'packages',p.file),'--ignore-scripts','--tag','candidate']);if(result.code!==0)throw new Error(`Publication failed for ${p.name}: ${result.stderr}`);
  }
  const after=await npm(['view',`${p.name}@${p.version}`,'dist.integrity','--json']);
  if(after.code!==0||JSON.parse(after.stdout)!==p.integrity)throw new Error(`Published bytes do not match: ${p.name}`);
  console.log(`Verified ${p.name}@${p.version}`);
 }
}
const consumerDirectory=join(receiptDirectory,'consumer-verification');mkdirSync(consumerDirectory,{recursive:true});
if(evidenceBytes)writeFileSync(join(consumerDirectory,'verification.json'),evidenceBytes);
if(shared&&approvals['sam-flows'].status!=='unaffected'){
 const target=join(consumerDirectory,'sam-flows');mkdirSync(target,{recursive:true});
 cpSync(join(samVerificationDirectory,'sam-flows','approval.json'),join(target,'approval.json'));
 if(approvals['sam-flows'].status==='approved'){
  for(const file of Object.keys(approvals['sam-flows'].verifiedFiles)){
   const destination=join(target,'verified',file);
   mkdirSync(dirname(destination),{recursive:true});
   cpSync(join(samVerificationDirectory,'sam-flows','verified',file),destination);
  }
 }
}
for(const {profile,filename,bytes}of consumerFiles){mkdirSync(join(consumerDirectory,profile),{recursive:true});writeFileSync(join(consumerDirectory,profile,filename),bytes);}
writeFileSync(join(receiptDirectory,'promotion.json'),JSON.stringify({releaseId:manifest.releaseId,sourceCommit:manifest.sourceCommit,upstreamCommit:manifest.upstreamCommit,releaseManifestSha256:manifestChecksum,verificationSha256:evidenceBytes&&hash(evidenceBytes),developmentLock,productionLocks,testReports,testResults:evidence?.records,...(archiveOnly?{distribution:'release-assets'}:{}),...(shared?{scope:policy.scope,existing:!!policy.existing,approvals}:{})},null,2)+'\n');
