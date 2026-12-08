import {createServer} from 'node:http';
import {expect} from './test.mjs';

/* #1448/#1449 claude.ai artifact frame emulation. Claude publishes the artifact editor page as
   artifact/index.html with the diagram beside it as artifact/flowspec.json. claude.ai shows
   that page in a cross-origin frame (measured 2026-11-30, epic #1447) whose sandbox has no
   allow-modals or allow-downloads: alert/confirm/prompt are ignored and the File System
   Access pickers throw "Cross origin sub frames aren't allowed to show a file picker".
   The host page reproduces that frame on a second, cross-site origin: a real loopback server
   at localhost, while the editor is served from 127.0.0.1. Both are local addresses, so
   Chromium's Local Network Access checks allow the frame, as they do for a public claude.ai
   page framing a public artifact origin. The editor frame records every dialog, picker and
   download-anchor call; none may happen. Desktop only. */
export const SANDBOX='allow-scripts allow-same-origin allow-forms allow-pointer-lock allow-popups';
export const FIXTURE=new URL('../fixtures/artifact-flowspec.json',import.meta.url);

function recordSandboxCalls(){
  if(!/\/artifact\/index\.html$/.test(location.pathname))return;
  const probe=window.__artifactProbe={calls:[],errors:[]};
  for(const [name,result] of [['alert',undefined],['confirm',false],['prompt',null]])
    window[name]=function(){probe.calls.push(name);return result;};
  // The real frame keeps these functions; calling one fails. The editor must not call them.
  for(const name of ['showOpenFilePicker','showDirectoryPicker','showSaveFilePicker'])
    window[name]=function(){probe.calls.push(name);return Promise.reject(new DOMException('Cross origin sub frames aren\'t allowed to show a file picker.','SecurityError'));};
  const click=HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click=function(){if(this.hasAttribute('download')){probe.calls.push('download '+this.download);return;}return click.call(this);};
  window.addEventListener('error',event=>probe.errors.push(String(event.message)));
  window.addEventListener('unhandledrejection',event=>probe.errors.push(String(event.reason && event.reason.message || event.reason)));
}

/* A stub of the claude.ai runtime (contract 0.2.99) in the editor frame: use('artifact') and
   use('user') (with profiles for names) resolve after the first run, as the shell's do. publish(files) records each call in
   sessionStorage (it survives the reload a conflict causes) and can reject with a code; on
   conflict it reloads the frame, as the shell reloads every view to the winning version. */
function stubClaude(config){
  if(!/\/artifact\/index\.html$/.test(location.pathname))return;
  const KEY='artifact-stub-publishes';
  const calls=()=>{try{return JSON.parse(sessionStorage.getItem(KEY) || '[]');}catch(error){return [];}};
  /* #1465 config.metadata {id}: artifact.metadata(refs) answers that id for every ref and records
     the refs in window.__metadataCalls; without it the namespace has no metadata (an older runtime).
     With config.metadata.hold the answer waits until the test calls window.__releaseMetadata().
     config.clipboard 'record' or 'reject': navigator.clipboard.writeText records the text in
     window.__clipboard, or rejects as a frame without clipboard permission does. */
  window.__metadataCalls=[];
  const metadata=config.metadata?{metadata(refs){window.__metadataCalls.push([...refs]);
    const answer=()=>Object.fromEntries(refs.map(ref=>[ref,{id:config.metadata.id,title:'',type:null}]));
    if(config.metadata.hold)return new Promise(resolve=>{window.__releaseMetadata=()=>resolve(answer());});
    return Promise.resolve(answer());}}:{};
  if(config.clipboard){
    window.__clipboard=[];
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:Object.freeze({writeText(text){
      if(config.clipboard==='reject')return Promise.reject(new DOMException('Write permission denied.','NotAllowedError'));
      window.__clipboard.push(String(text));return Promise.resolve();}})});
  }
  const artifact=Object.freeze({...metadata,publish(files){
    const list=calls();list.push(files);sessionStorage.setItem(KEY,JSON.stringify(list));
    const reject=config.reject && (!config.reject.once || list.length===1)?config.reject.code:null;
    // A test can hold a publish open (window.__holdPublish, a promise) to act while it is in flight.
    if(!reject)return Promise.resolve(window.__holdPublish).then(()=>({version:'v'+list.length}));
    if(reject==='conflict')setTimeout(()=>location.reload(),100);
    return Promise.reject({code:reject,message:'stub '+reject});
  }});
  const id=config.userId===undefined?'user-1':config.userId;
  // profiles(ids): config.profiles maps an id to its display name; other ids resolve to name "".
  const names=config.profiles || {};
  const user=Object.freeze({canEdit:()=>Promise.resolve(config.canEdit!==false),isOwner:()=>Promise.resolve(false),
    can:()=>Promise.resolve(null),id:()=>Promise.resolve(id),me:()=>Promise.resolve({id,name:'',email:null,canEdit:config.canEdit!==false}),
    profiles:ids=>Promise.resolve(Object.fromEntries(ids.map(one=>[one,{id:one,name:names[one] || '',isMe:one===id}])))});
  /* #1464 db: config.db (path -> document data) seeds the store; without it use('db') is null.
     Documents and the log of page writes persist in sessionStorage, so a reload sees the same
     store (as the real db does). window.__stubDb.put() writes as an agent would.
     config.dbFailSet {path: n} rejects the next n page writes to that path ('unavailable');
     config.dbFailDelete {path: n} does the same for deletes. */
  let db=null;
  if(config.db){
    const STORE='artifact-stub-db',copy=value=>value===undefined?undefined:JSON.parse(JSON.stringify(value));
    let saved=null;try{saved=JSON.parse(sessionStorage.getItem(STORE) || 'null');}catch(error){saved=null;}
    const docs=new Map(Object.entries(saved?saved.docs:config.db)),log=saved?saved.log:[],failures=saved?saved.failures:Object.assign({},config.dbFailSet || {}),listeners=new Map();
    const deleteFailures=saved && saved.deleteFailures?saved.deleteFailures:Object.assign({},config.dbFailDelete || {});
    const persist=()=>sessionStorage.setItem(STORE,JSON.stringify({docs:Object.fromEntries(docs),log,failures,deleteFailures}));persist();
    const snap=path=>({id:path.split('/').pop(),exists:docs.has(path),data:()=>copy(docs.get(path)),metadata:{fromCache:false,hasPendingWrites:false}});
    const notify=path=>(listeners.get(path) || new Set()).forEach(next=>setTimeout(()=>next(snap(path)),0));
    db=Object.freeze({doc(path){return Object.freeze({id:path.split('/').pop(),path,
      get:()=>Promise.resolve(snap(path)),
      set(data){
        if(failures[path]>0){failures[path]--;persist();return Promise.reject({code:'unavailable',message:'stub write failure'});}
        log.push({op:'set',path,data:copy(data)});docs.set(path,copy(data));persist();notify(path);return Promise.resolve();},
      update(data){if(!docs.has(path))return Promise.reject({code:'invalid_argument',message:'no document'});log.push({op:'update',path,data:copy(data)});docs.set(path,Object.assign(copy(docs.get(path)),copy(data)));persist();notify(path);return Promise.resolve();},
      delete(){
        if(deleteFailures[path]>0){deleteFailures[path]--;persist();return Promise.reject({code:'unavailable',message:'stub delete failure'});}
        log.push({op:'delete',path});docs.delete(path);persist();notify(path);return Promise.resolve();},
      onSnapshot(next){if(!listeners.has(path))listeners.set(path,new Set());listeners.get(path).add(next);setTimeout(()=>next(snap(path)),0);return ()=>listeners.get(path).delete(next);}});}});
    window.__stubDb={log,put(path,data){docs.set(path,copy(data));persist();notify(path);},state:()=>({docs:Object.fromEntries([...docs].map(([key,value])=>[key,copy(value)])),log:copy(log)})};
  }
  /* #1511 config.comments: use('comments') answers a recording customAnchors stub whose domAnchor
     is purely positional from <html>, ids ignored, as claude.ai's is (contract 0.2.78). The log is
     window.__comments {registrations, callbacks, placed, compose}; window.__cssPath(el) gives the
     shell's path. config.comments 'refuse' rejects the registration, as an undeclared capability
     does; 'hold' keeps it pending until the test calls window.__releaseComments(). Without it
     use('comments') is null. window.__asked lists every use() name. */
  let comments=null;
  window.__asked=[];
  if(config.comments){
    const log=window.__comments={registrations:0,callbacks:null,placed:[],compose:[]};
    const cssPath=el=>{
      const parts=[];
      for(let n=el;n && n.parentElement;n=n.parentElement){
        const same=Array.prototype.filter.call(n.parentElement.children,c=>c.tagName===n.tagName);
        parts.unshift(n.tagName.toLowerCase()+':nth-of-type('+(same.indexOf(n)+1)+')');
      }
      return ['html'].concat(parts).join(' > ');
    };
    window.__cssPath=cssPath;
    window.__center=el=>{const r=el.getBoundingClientRect();return {x:r.left+r.width/2+scrollX,y:r.top+r.height/2+scrollY};};
    const controller={
      placed(map){log.placed.push(JSON.parse(JSON.stringify(map)));},
      compose(anchor,at,opts){log.compose.push({anchor,at:at instanceof Element?'element':at,opts});return Promise.resolve({opened:true});},
      domAnchor(el,ev){if(!el.isConnected)throw new TypeError('not in document');return [cssPath(el),ev?{x:ev.clientX+scrollX,y:ev.clientY+scrollY}:window.__center(el)];},
      open(){return Promise.resolve();},exitMode(){},release(){},areas:false};
    comments=Object.freeze({customAnchors(callbacks){
      log.registrations++;log.callbacks=callbacks;
      if(config.comments==='refuse')return Promise.reject({code:'not_granted',message:'not declared'});
      if(config.comments==='hold')return new Promise(resolve=>{window.__releaseComments=()=>resolve(controller);});
      return Promise.resolve(controller);
    }});
  }
  window.claude=Object.freeze({use:name=>{window.__asked.push(name);return new Promise(resolve=>setTimeout(()=>resolve(
    name==='artifact'?(config.artifact===false?null:artifact):name==='user'?user:name==='db'?db:name==='comments'?comments:null),0));}});
}

// Registers the host server for the calling spec file and returns its helpers.
export function artifactHost(test){
  let hostPage='',host;
  test.beforeAll(async()=>{
    // Unspecified address: dual-stack, so localhost reaches it over ::1 or 127.0.0.1.
    host=createServer((req,res)=>{res.writeHead(200,{'Content-Type':'text/html'});res.end(hostPage);});
    await new Promise(resolve=>host.listen(0,resolve));
  });
  test.afterAll(async()=>{if(host)await new Promise(resolve=>host.close(resolve));});
  /* frameHost (#1465): serve the artifact from https://<frameHost>/artifact/ instead of the
     fixture origin, as claude.ai serves it from <artifact uuid>.frame.claudeusercontent.com. The
     page's own files there are answered from the fixture server; nothing leaves the machine. */
  async function openArtifact(page,server,audit,{claude=null,frameHost=null}={}){
    const url='http://localhost:'+host.address().port+'/claude-frame.html';
    const origin=frameHost?'https://'+frameHost:server.origin;
    hostPage='<!doctype html><meta charset="utf-8"><title>Artifact host</title>'+
      '<style>html,body{margin:0;height:100%}iframe{display:block;border:0;width:100%;height:100%}</style>'+
      '<iframe title="Artifact" sandbox="'+SANDBOX+'" src="'+origin+'/artifact/index.html"></iframe>';
    // The audit aborts other origins; this one exact page goes through to the host server.
    await audit.mockExternal(url,route=>route.continue());
    if(frameHost)for(const name of ['index.html','flowspec.json','history.json'])
      await audit.mockExternal(origin+'/artifact/'+name,async route=>route.fulfill({response:await route.fetch({url:server.origin+'/artifact/'+name})}));
    // The editor reads history.json at load (#1450); a freshly published artifact has none.
    const history=origin+'/artifact/history.json';audit.allowStatus(404,value=>value===history);
    await page.addInitScript(recordSandboxCalls);
    if(claude)await page.addInitScript(stubClaude,claude);
    await page.goto(url);
    const frame=page.frame({url:origin+'/artifact/index.html'});
    expect(frame,'the editor frame loaded from the artifact origin').not.toBeNull();
    expect(new URL(page.url()).origin).not.toBe(server.origin);
    return {editor:page.frameLocator('iframe'),frame};
  }
  return {openArtifact};
}
// #1456: the page opens read-only; an editor chooses Edit to open the Workbench editor.
export async function editArtifact(editor){
  await editor.locator('#artifact-reader').getByRole('button',{name:'Edit',exact:true}).click();
  await expect(editor.locator('#workbench-workspace')).toBeVisible();
}
export async function probe(frame){return frame.evaluate(()=>window.__artifactProbe);}
// #1464: the stub db's documents and the page's writes to it, in order.
export async function dbState(frame){return frame.evaluate(()=>window.__stubDb.state());}
export async function publishes(frame){return frame.evaluate(()=>JSON.parse(sessionStorage.getItem('artifact-stub-publishes') || '[]'));}
