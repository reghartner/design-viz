#!/usr/bin/env node
/* #1495 Version history from merged pull requests on main.

   Each merged PR on main that changed a spec becomes one version of it: at is the merge time,
   note the PR title with its number, by null (no user ids here) and author the merge commit's
   author name. A version is kept only if this build's validator accepts it after the same
   compatibility upgrade the viewer applies (validateSpec normalizes first); going back in time,
   history stops at the first version it rejects. A spec with topology declarations is stored
   standalone, resolved against its providers as they were at the same merge (canon.json at that
   commit). Limits are those of artifact Save (src/workbench/artifact-versions.js): at most 100
   copies and 20 MB of copies, oldest pruned first, numbers kept.

   Merges are read with `git log --first-parent --merges` on the ref (default origin/main when
   it exists, else main). Only GitHub merge commits ("Merge pull request #N from ...") count:
   squash and rebase merges, direct commits and other merges are not versions.

   The output is the artifact history format: history.json ({version:1, versions:[...]}, oldest
   first) and versions/<n>.spec.json.

   node tools/canon/history.mjs library [--registry canon.json] [--out workbench/library-history] [--ref <ref>]
     One folder per canon.json diagram with history, for the full Workbench image
     (deploy/workbench/README.md). Run it in a checkout with full git history, before docker build.
   node tools/canon/history.mjs spec <spec.json> --out <folder> [--repo <dir>] [--ref <ref>]
     One spec's history (python3 tools/build.py --artifact --artifact-spec <spec.json>). A
     relative spec path resolves against --repo when given.
   node tools/canon/history.mjs merge --git <folder> [--live <history.json>] --out <folder>
     Republishing a repo-built artifact: merge the live history.json just read from the artifact
     with that folder (mergeArtifactHistory). Writes history.json, the new copies and publish.json
     ({write:[paths], delete:[paths]}) to an empty folder. docs/build-entrypoints.md. */
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readFile,writeFile,mkdir,rm,readdir,realpath} from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';
import vm from 'node:vm';
import membership from './manifest.cjs';
import C from './core.cjs';

const exec=promisify(execFile);
const versionsSource=fileURLToPath(new URL('../../src/workbench/artifact-versions.js',import.meta.url));
const versionsContext=vm.createContext({});
vm.runInContext(readFileSync(versionsSource,'utf8'),versionsContext,{filename:versionsSource});
// One definition of the limits, the byte count and the merge: the ones artifact Save uses.
export const ARTIFACT_VERSION_LIMITS=Object.freeze({...versionsContext.ARTIFACT_VERSION_LIMITS});
const utf8Bytes=text=>versionsContext.artifactUtf8Bytes(text);
export function mergeArtifactHistory(input){return JSON.parse(JSON.stringify(versionsContext.mergeArtifactHistory(input)));}

function gitEnvironment(){
  const env={...process.env,GIT_TERMINAL_PROMPT:'0'};
  // Hook-style GIT_DIR/GIT_INDEX_FILE would point git at another repository.
  for(const key of Object.keys(env))if(key.startsWith('GIT_') && key!=='GIT_TERMINAL_PROMPT' && key!=='GIT_CONFIG_GLOBAL' && key!=='GIT_CONFIG_NOSYSTEM')delete env[key];
  return env;
}
async function git(repo,args){
  const {stdout}=await exec('git',['--no-pager','-C',repo,'-c','core.quotePath=false',...args],{encoding:'utf8',maxBuffer:512*1024*1024,env:gitEnvironment()});
  return stdout;
}
async function show(repo,commit,file){return git(repo,['show',commit+':'+file]);}

export async function defaultRef(repo){
  try{await git(repo,['rev-parse','--verify','--quiet','origin/main^{commit}']);return 'origin/main';}
  catch{return 'main';}
}

const PR=/^Merge pull request #(\d+) from \S+/;
/* The first-parent merges of ref, newest first, each with the files it changed against its
   first parent (the main line before the merge). */
async function pullRequestMerges(repo,ref){
  const out=await git(repo,['log','--first-parent','--merges','--diff-merges=first-parent','--name-only',
    '--format=%x1e%H%x1f%cI%x1f%an%x1f%B%x1f',ref,'--']);
  const merges=[];
  for(const chunk of out.split('\x1e').slice(1)){
    const [hash,date,author,body,rest='']=chunk.split('\x1f');
    const lines=body.split('\n'),match=PR.exec(lines[0] || '');
    if(!match)continue;
    const title=lines.slice(1).map(line=>line.trim()).find(Boolean);
    merges.push({hash,at:new Date(date).toISOString(),author,note:(title || 'Pull request')+' (#'+match[1]+')',
      files:new Set(rest.split('\n').map(line=>line.trim()).filter(Boolean))});
  }
  return merges;
}

const own=(value,key)=>!!value && typeof value==='object' && Object.hasOwn(value,key);
function declaresTopology(spec){
  return own(spec,'topologyImports') || own(spec,'topologyExports') ||
    C.sections(spec).some(section=>own(section.diagram,'topologyImports') || own(section.diagram,'topologyExports'));
}
/* A spec with topology declarations, resolved against the providers canon.json lists at the same
   commit (an unlisted spec gets a temporary identity, as tools/canon/local-imports.mjs does).
   Throws when canon.json or a provider is missing there. */
async function resolveAtCommit(repo,commit,spec){
  const entries=membership.entries(JSON.parse(await show(repo,commit,'canon.json')));
  const byId=new Map(entries.map(entry=>[entry.id,entry]));
  let consumer=JSON.parse(JSON.stringify(spec)),authored;
  const independent=!(consumer.page.canon && typeof consumer.page.canon.id==='string' && consumer.page.canon.id);
  if(independent){
    authored=consumer.page.canon;let id='workbench-draft',suffix=2;
    while(byId.has(id))id='workbench-draft-'+suffix++;
    consumer.page.canon={version:1,id,kind:'design',owner:'group:default/workbench-draft'};
  }
  const loaded=new Map([[consumer.page.canon.id,consumer]]);
  async function load(id){
    if(loaded.has(id))return;
    const entry=byId.get(id);
    if(!entry)throw new Error('Topology import references missing spec '+id+' at '+commit);
    const provider=membership.spec(JSON.parse(await show(repo,commit,entry.path)),entry);
    loaded.set(id,provider);
    for(const dependency of C.topologyDependencies(provider))await load(dependency);
  }
  for(const dependency of C.topologyDependencies(consumer))await load(dependency);
  const resolved=C.materializeTopology(Array.from(loaded.values()))[0];
  if(independent){if(authored===undefined)delete resolved.page.canon;else resolved.page.canon=authored;}
  return resolved;
}
/* The stored copy of one version, or null when this build rejects it. */
async function acceptedCopy(repo,commit,text,entry){
  try{
    let spec=JSON.parse(text);
    if(entry)spec=membership.spec(spec,entry);
    let stored=text;
    if(declaresTopology(spec)){
      spec=await resolveAtCommit(repo,commit,spec);
      // The form tools/canon/local-imports.mjs prints, which an artifact publishes as flowspec.json.
      stored=JSON.stringify(spec).replace(/</g,'\\u003c')+'\n';
    }
    const errors=(entry?C.validate(spec):[]).concat(C.validateSpec(spec).errors);
    return errors.length?null:stored;
  }catch{return null;}
}

function prune(versions,limits){
  const caps={...ARTIFACT_VERSION_LIMITS,...(limits || {})};
  let total=versions.reduce((sum,version)=>sum+version.bytes,0);
  while(versions.length>1 && (versions.length>caps.copies || total>caps.bytes))total-=versions.shift().bytes;
  return versions;
}

/* repo: a checkout; spec: the spec path relative to its top level; entry: its canon.json
   membership ({id, owner}) or null. Returns [{n, at, by, note, author, changes, bytes, text}],
   oldest first. */
export async function gitSpecVersions({repo,spec,ref,entry=null,limits,merges}){
  ref=ref || await defaultRef(repo);
  const file=spec.split(path.sep).join('/'),accepted=[];
  for(const merge of merges || await pullRequestMerges(repo,ref)){
    if(!merge.files.has(file))continue;
    let text;
    try{text=await show(repo,merge.hash,file);}catch{break;}
    const stored=await acceptedCopy(repo,merge.hash,text,entry);
    if(stored==null)break;
    accepted.push({at:merge.at,by:null,note:merge.note,author:merge.author,changes:null,bytes:utf8Bytes(stored),text:stored});
  }
  return prune(accepted.reverse().map((version,i)=>({n:i+1,...version})),limits);
}

export function historyDocument(versions){
  return {version:1,versions:versions.map(({text,...entry})=>entry)};
}
export async function writeHistoryFolder(folder,versions){
  await mkdir(path.join(folder,'versions'),{recursive:true});
  for(const version of versions)await writeFile(path.join(folder,'versions',version.n+'.spec.json'),version.text);
  await writeFile(path.join(folder,'history.json'),JSON.stringify(historyDocument(versions),null,2)+'\n');
}

async function topLevel(repo){return realpath((await git(repo,['rev-parse','--show-toplevel'])).trim());}
function within(file,directory){
  const relative=path.relative(directory,file);
  return !relative || (relative!=='..' && !relative.startsWith('..'+path.sep) && !path.isAbsolute(relative));
}
async function physical(file){
  const suffix=[];let current=path.resolve(file);
  for(;;){
    try{return path.join(await realpath(current),...suffix);}
    catch(error){if(error.code!=='ENOENT' || path.dirname(current)===current)throw error;suffix.unshift(path.basename(current));current=path.dirname(current);}
  }
}

/* The full Workbench image: one folder per canon.json diagram that has history, under output
   (served beside workbench/diagrams.json; tools/canon/library.mjs points at it). The generator
   owns output: every run replaces it whole, so history of a diagram no longer in canon.json is
   not published. It refuses an existing non-empty folder without its marker file (one it did
   not write). Returns {ref, written: {id: number of versions}}. */
const LIBRARY_MARKER='.flowview-library-history';
export async function publishLibraryHistory({repo='.',registryPath='canon.json',output='workbench/library-history',ref,limits}={}){
  const top=await topLevel(repo),registry=await realpath(registryPath),root=path.dirname(registry);
  const destination=await physical(output);
  if(within(destination,path.join(root,'diagrams')))throw new Error('Output must be outside the diagram source directory: its versions/*.spec.json would be read as diagrams.');
  ref=ref || await defaultRef(top);
  let existing=null;
  try{existing=await readdir(destination);}catch(error){if(error.code!=='ENOENT')throw error;}
  if(existing && existing.length && !existing.includes(LIBRARY_MARKER))
    throw new Error('Output '+output+' holds files this generator did not write; choose an empty or new folder.');
  const merges=await pullRequestMerges(top,ref),histories=[];
  for(const entry of membership.entries(JSON.parse(await readFile(registry,'utf8')))){
    const spec=path.relative(top,path.join(root,entry.path));
    const versions=await gitSpecVersions({repo:top,spec,ref,entry:{id:entry.id,owner:entry.owner},limits,merges});
    if(versions.length)histories.push([entry.id,versions]);
  }
  // Everything is read before the old output goes.
  await rm(destination,{recursive:true,force:true});
  await mkdir(destination,{recursive:true});
  await writeFile(path.join(destination,LIBRARY_MARKER),'Generated by tools/canon/history.mjs library (#1495). Each run replaces this folder.\n');
  const written={};
  for(const [id,versions] of histories){await writeHistoryFolder(path.join(destination,id),versions);written[id]=versions.length;}
  return {ref,written};
}

/* One spec's history; uses its canon.json membership when the repository lists it. A relative
   spec path resolves against repo when one is given. */
export async function publishSpecHistory({repo,spec,output,ref,limits}){
  const source=repo?path.resolve(repo,spec):path.resolve(spec);
  const top=await topLevel(repo || path.dirname(source));
  const file=await realpath(source),relative=path.relative(top,file);
  if(!within(file,top))throw new Error('The spec must be inside the repository: '+spec);
  let entry=null;
  try{
    const listed=membership.entries(JSON.parse(await readFile(path.join(top,'canon.json'),'utf8')));
    const found=listed.find(item=>path.join(top,item.path)===file);
    if(found)entry={id:found.id,owner:found.owner};
  }catch(error){if(error.code!=='ENOENT')throw error;}
  ref=ref || await defaultRef(top);
  const versions=await gitSpecVersions({repo:top,spec:relative,ref,entry,limits});
  await replaceHistoryFolder(output);
  await writeHistoryFolder(output,versions);
  return {ref,versions:versions.length};
}
// Only an empty folder or one this tool wrote (history.json and versions/) is replaced.
async function replaceHistoryFolder(folder){
  let names;
  try{names=await readdir(folder);}catch(error){if(error.code==='ENOENT')return;throw error;}
  if(names.some(name=>name!=='history.json' && name!=='versions'))throw new Error('Choose an empty output folder: '+folder+' holds other files.');
  await rm(path.join(folder,'versions'),{recursive:true,force:true});
  await rm(path.join(folder,'history.json'),{force:true});
}

/* Republishing a repo-built artifact: the files to publish, from the live history.json and a
   folder this tool wrote. */
export async function mergeHistoryFolder({gitFolder,live,output}){
  const generated=JSON.parse(await readFile(path.join(gitFolder,'history.json'),'utf8'));
  if(!generated || generated.version!==1 || !Array.isArray(generated.versions))throw new Error(gitFolder+'/history.json is not a generated history.');
  const git=[];
  for(const entry of generated.versions)git.push({n:entry.n,at:entry.at,note:entry.note,author:entry.author,text:await readFile(path.join(gitFolder,'versions',entry.n+'.spec.json'),'utf8')});
  const result=mergeArtifactHistory({live:live===undefined?null:live,git});
  if(result.error)throw new Error(result.error);
  try{if((await readdir(output)).length)throw new Error('Choose an empty output folder: '+output);}catch(error){if(error.code!=='ENOENT')throw error;}
  const write=[],remove=[];
  for(const [name,file] of Object.entries(result.files)){
    if(file===null){remove.push(name);continue;}
    await mkdir(path.dirname(path.join(output,name)),{recursive:true});
    await writeFile(path.join(output,name),file.content);write.push(name);
  }
  await writeFile(path.join(output,'publish.json'),JSON.stringify({write:write.sort(),delete:remove.sort()},null,2)+'\n');
  return {added:result.added,deleted:result.deleted,write,remove};
}

function options(args,flags){
  const out={positional:[]};
  while(args.length){
    const arg=args.shift();
    if(!arg.startsWith('--')){out.positional.push(arg);continue;}
    if(!Object.hasOwn(flags,arg))throw new Error('Unknown argument: '+arg);
    const value=args.shift();
    if(!value || value.startsWith('--'))throw new Error('Missing value for '+arg);
    if(Object.hasOwn(out,flags[arg]))throw new Error('Repeated argument: '+arg);
    out[flags[arg]]=value;
  }
  return out;
}
async function main(args){
  const command=args.shift();
  if(command==='library'){
    const o=options(args,{'--registry':'registryPath','--out':'output','--ref':'ref','--repo':'repo'});
    if(o.positional.length)throw new Error('Unexpected argument: '+o.positional[0]);
    const {ref,written}=await publishLibraryHistory(o);
    const ids=Object.keys(written);
    console.log('Library history from merged PRs on '+ref+': '+(ids.length?ids.map(id=>id+' ('+written[id]+')').join(', '):'no diagram has history')+'.');
  }else if(command==='spec'){
    const o=options(args,{'--out':'output','--ref':'ref','--repo':'repo'});
    if(o.positional.length!==1 || !o.output)throw new Error('Usage: history.mjs spec <spec.json> --out <folder> [--repo <dir>] [--ref <ref>]');
    const {ref,versions}=await publishSpecHistory({...o,spec:o.positional[0]});
    console.log('Wrote '+versions+' version'+(versions===1?'':'s')+' from merged PRs on '+ref+' to '+o.output);
  }else if(command==='merge'){
    const o=options(args,{'--git':'gitFolder','--live':'live','--out':'output'});
    if(o.positional.length || !o.gitFolder || !o.output)throw new Error('Usage: history.mjs merge --git <folder> [--live <history.json>] --out <folder>');
    const live=o.live?JSON.parse(await readFile(o.live,'utf8')):null;
    const {added,deleted}=await mergeHistoryFolder({gitFolder:o.gitFolder,live,output:o.output});
    console.log('Appended '+(added.length?'versions '+added.join(', '):'no version')+(deleted.length?'; pruned '+deleted.join(', '):'')+'. Publish the files listed in '+path.join(o.output,'publish.json')+'.');
  }else throw new Error('Usage: history.mjs library|spec|merge ... (see the header of tools/canon/history.mjs)');
}
const invoked=process.argv[1]?await realpath(process.argv[1]).catch(()=>null):null;
if(invoked && import.meta.url===pathToFileURL(invoked).href){
  main(process.argv.slice(2)).catch(error=>{console.error(error.message);process.exitCode=1;});
}
