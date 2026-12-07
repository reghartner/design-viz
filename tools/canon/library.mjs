#!/usr/bin/env node
/* Publish reviewed specs as static data; no GitHub credentials in HTML. */
import {readdir,readFile,realpath,stat} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import {registry,atomicJSON,canonLibrary,materializeEntries} from './registry.mjs';
import {digest} from './drift.mjs';
import C from './core.cjs';
import {prepareCanonSnapshot} from './entity-diagrams.mjs';

export async function loadCanonDiagrams(file='canon.json',{authorize=()=>true,...options}={}){
  const library=await canonLibrary(file),specs=[];
  for(const entry of library.entries)if(await authorize(entry))specs.push(entry.spec);
  return prepareCanonSnapshot(library.specs,{...options,authorize:spec=>specs.some(s=>s.page.canon.id===spec.page.canon.id)});
}

/* #1495 tools/canon/history.mjs writes library-history/<id>/history.json beside the output from
   the merged PRs on main. The entry points at it only when it exists, so a build without the
   generator offers no History. */
const HISTORY_ID=/^[a-z0-9]+(?:-[a-z0-9]+)*$/;
async function libraryHistory(id,output){
  if(!HISTORY_ID.test(id))return undefined;
  const relative='library-history/'+id+'/history.json';
  try{return (await stat(path.join(path.dirname(path.resolve(output)),...relative.split('/')))).isFile()?relative:undefined;}
  catch(error){if(error.code==='ENOENT' || error.code==='ENOTDIR')return undefined;throw error;}
}
async function libraryFromEntries(entries,output){
  const ids=new Map();
  for(const entry of entries){
    const label=entry.filename || entry.id;
    if(typeof entry.id!=='string' || !entry.id.trim() || entry.id.length>200)throw new Error(label+': every library diagram needs an ID of 1–200 characters.');
    if(ids.has(entry.id))throw new Error('Duplicate canon ID '+entry.id+': '+ids.get(entry.id)+' and '+label);
    ids.set(entry.id,label);
    if((await stat(entry.filename)).size>30*1024*1024)throw new Error(label+': diagram exceeds 30 MB.');
  }
  entries=materializeEntries(entries);
  return {version:3,diagrams:await Promise.all(entries.map(async entry=>{
    const label=entry.filename || entry.id;
    const rendered=entry.resolvedSpec || entry.spec;
    const errors=C.validate(rendered).concat(C.validateSpec(rendered).errors);
    if(errors.length)throw new Error('Invalid diagram '+label+': '+errors.join('; '));
    const counts={nodes:0,steps:0,panels:0},services=[],exports=new Set();
    for(const section of C.sections(entry.spec))for(const name of Object.keys(section.diagram.topologyExports || {}))exports.add(name);
    for(const section of C.sections(rendered)){
      for(const node of Object.values(section.diagram.nodes || {}))if(typeof node?.title==='string' && node.title.trim() && !services.includes(node.title))services.push(node.title);
      counts.nodes+=Object.keys(section.diagram.nodes || {}).length;
      counts.steps+=(section.diagram.steps || []).length;
      counts.panels+=(section.diagram.panels || []).length;
    }
    const specUrl=path.relative(path.dirname(path.resolve(output)),await realpath(entry.filename)).split(path.sep).map(encodeURIComponent).join('/');
    if(Buffer.byteLength(JSON.stringify(rendered))>30*1024*1024)throw new Error(label+': resolved diagram exceeds 30 MB.');
    // Optional author-owned discovery metadata; validated above with the spec.
    const {description,tags}=entry.spec.page;
    const history=await libraryHistory(entry.id,output);
    return {id:entry.id,title:entry.title || entry.spec.page.title || entry.id,
      ...(entry.folder?{folder:entry.folder}:{}),...(description!=null?{description}:{}),...(tags!=null?{tags}:{}),
      contentText:C.contentSearchText(rendered),canon:entry.spec.page.canon,counts,services,boundServices:C.serviceSummaries(rendered),exports:Array.from(exports).sort(),specUrl,revision:digest(entry.spec),...(history?{history}:{})};
  }))};
}
export async function buildLibrary(registryPath,output='workbench/diagrams.json'){return libraryFromEntries((await registry(registryPath)).entries,await physicalPath(output));}

/* Only regular JSON files under the chosen directory are inputs. Never follow
   symlinks into another repository or publish files merely because they exist. */
async function directoryEntries(directory){
  const entries=[],root=await realpath(directory);
  async function walk(folder){
    const children=await readdir(folder,{withFileTypes:true});
    children.sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0);
    for(const child of children){
      const filename=path.join(folder,child.name);
      if(child.isDirectory()){await walk(filename);continue;}
      if(!child.isFile() || !child.name.toLowerCase().endsWith('.json'))continue;
      let spec;
      try{spec=JSON.parse(await readFile(filename,'utf8'));}
      catch(error){throw new Error(filename+': '+error.message);}
      if(!spec?.page || !Object.hasOwn(spec.page,'canon'))continue;
      entries.push({filename,folder:path.relative(root,folder).split(path.sep).join('/'),id:spec.page.canon?.id,spec});
    }
  }
  await walk(root);
  return entries;
}

export async function buildLibraryFromDirectory(directory,output='workbench/diagrams.json'){return libraryFromEntries(await directoryEntries(directory),await physicalPath(output));}

/* Resolve existing ancestors too: a not-yet-created output can still sit
   beneath a symlinked directory that aliases a source location. */
async function physicalPath(filename){
  let current=path.resolve(filename);const suffix=[];
  while(true){
    try{return path.join(await realpath(current),...suffix);}
    catch(error){
      if(error.code!=='ENOENT' || path.dirname(current)===current)throw error;
      suffix.unshift(path.basename(current));current=path.dirname(current);
    }
  }
}
function withinDirectory(filename,directory){
  const relative=path.relative(directory,filename);
  return !relative || (relative!=='..' && !relative.startsWith('..'+path.sep) && !path.isAbsolute(relative));
}

export async function publishLibrary({registryPath,diagramsDir,output='workbench/diagrams.json',thumbnails=false}={}){
  if(registryPath && diagramsDir)throw new Error('Choose --diagrams or --registry, not both.');
  if(!registryPath && !diagramsDir)registryPath='canon.json';
  const destination=path.resolve(output),physicalDestination=await physicalPath(destination);
  let library,entries,assetRoot;
  if(registryPath){
    if(path.resolve(registryPath)===destination || await realpath(registryPath)===physicalDestination)throw new Error('Output must not overwrite the source registry.');
    if(path.basename(registryPath)==='canon.json'){
      const directory=path.join(path.dirname(path.resolve(registryPath)),'diagrams');
      if(withinDirectory(destination,directory) || withinDirectory(physicalDestination,await physicalPath(directory)))throw new Error('Output must be outside the diagram source directory.');
    }
    const source=await registry(registryPath);
    if((await Promise.all(source.entries.map(entry=>realpath(entry.filename)))).includes(physicalDestination))throw new Error('Output must not overwrite a source spec.');
    entries=source.entries;assetRoot=await realpath(path.dirname(registryPath));
  }else{
    const directory=path.resolve(diagramsDir);
    if(withinDirectory(destination,directory) || withinDirectory(physicalDestination,await realpath(directory)))throw new Error('Output must be outside the diagram source directory.');
    entries=await directoryEntries(directory);assetRoot=await realpath(directory);
  }
  const snapshots=thumbnails?await Promise.all(entries.map(entry=>readFile(entry.filename))):null;
  library=await libraryFromEntries(entries,physicalDestination);
  if(thumbnails){
    const {captureLibraryThumbnails}=await import('./thumbnails.mjs');
    await captureLibraryThumbnails({entries:materializeEntries(entries),library,output:physicalDestination,assetRoot});
    for(let i=0;i<entries.length;i++)if(!(await readFile(entries[i].filename)).equals(snapshots[i]))throw new Error('Source changed during thumbnail publication: '+entries[i].filename);
  }
  if(Buffer.byteLength(JSON.stringify(library,null,2)+'\n')>30*1024*1024)throw new Error('Library exceeds 30 MB.');
  await atomicJSON(destination,library);
  return library;
}

async function main(args){
  const options={},flags={'--registry':'registryPath','--diagrams':'diagramsDir','--out':'output'};
  while(args.length){
    const arg=args.shift();
    if(arg==='--thumbnails'){if(options.thumbnails)throw new Error('Repeated argument: '+arg);options.thumbnails=true;continue;}
    if(!Object.hasOwn(flags,arg))throw new Error('Unknown argument: '+arg);
    const key=flags[arg];
    const value=args.shift();
    if(!value || value.startsWith('--'))throw new Error('Missing value for '+arg);
    if(Object.hasOwn(options,key))throw new Error('Repeated argument: '+arg);
    options[key]=value;
  }
  if(options.registryPath && options.diagramsDir)throw new Error('Choose --diagrams or --registry, not both.');
  const library=await publishLibrary(options);
  console.log('Published '+library.diagrams.length+' diagrams to '+(options.output || 'workbench/diagrams.json'));
}
if(process.argv[1] && import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
  main(process.argv.slice(2)).catch(error=>{console.error(error.message);process.exitCode=1;});
}
