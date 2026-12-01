/* #1449 Artifact Workbench versions. DOM-free planning of one Save in a claude.ai artifact:
   which files a single artifact.publish(files) call writes and deletes.

   history.json is {version:1, versions:[{n, at, by, note, changes, bytes}]}, oldest first:
   n is the version number, at the ISO save time, by the saver's user id (null when not
   known), note the optional Save note, changes {added, removed, modified} against the
   version before it (null when not known) and bytes the UTF-8 size of versions/<n>.spec.json.

   A diagram also reaches its artifact when Claude publishes flowspec.json from outside the
   editor. So when there is no history yet, or the flowspec.json this view loaded differs from
   the newest stored copy, that file is recorded first as its own version, then the edit.
   Pruning keeps at most 100 copies and 20 MB of copies, oldest first, never the newest; one
   publish stays within 256 paths and under the size one save accepts. */
var ARTIFACT_VERSION_LIMITS={copies:100,bytes:20*1024*1024,paths:256,publishBytes:15*1024*1024};
var ARTIFACT_OUTSIDE_NOTE='Published outside the editor';

function artifactUtf8Bytes(text){
  var bytes=0;
  for(var i=0;i<text.length;i++){
    var code=text.charCodeAt(i);
    if(code<0x80)bytes+=1;
    else if(code<0x800)bytes+=2;
    else if(code>=0xd800 && code<0xdc00 && i+1<text.length){var next=text.charCodeAt(i+1);if(next>=0xdc00 && next<0xe000){bytes+=4;i++;}else bytes+=3;}
    else bytes+=3;
  }
  return bytes;
}

function artifactVersionPath(n){return 'versions/'+n+'.spec.json';}

/* history: the parsed history.json, or null when the artifact has none. Returns the entries
   oldest first, or null when it is not a version history this page wrote. */
function artifactHistoryVersions(history){
  if(history==null)return [];
  if(!history || typeof history!=='object' || history.version!==1 || !Array.isArray(history.versions))return null;
  var last=0;
  for(var i=0;i<history.versions.length;i++){
    var entry=history.versions[i];
    if(!entry || typeof entry!=='object' || !Number.isInteger(entry.n) || entry.n<=last || typeof entry.bytes!=='number' || !(entry.bytes>=0))return null;
    last=entry.n;
  }
  return history.versions.slice();
}

/* input: {history, published, newest, text, note, by, at, changes:{outside, edit}, limits}
   published: the flowspec.json text this view runs on; newest: the text of the newest stored
   copy (null when there is none or it could not be read); text: the diagram being saved.
   Returns {files, history, number, added, deleted} or {error}. */
function planArtifactSave(input){
  var limits=Object.assign({},ARTIFACT_VERSION_LIMITS,input.limits || {});
  var versions=artifactHistoryVersions(input.history);
  if(!versions)return {error:'history.json is not a version history this editor can extend.'};
  var changes=input.changes || {},files={},added=[],deleted=[];
  var last=versions.length?versions[versions.length-1].n:0;
  function record(text,entry){
    entry.n=++last;entry.bytes=artifactUtf8Bytes(text);
    versions.push(entry);added.push(entry.n);
    files[artifactVersionPath(entry.n)]={content:text,contentType:'application/json'};
  }
  if(!versions.length || input.newest!==input.published)
    record(input.published,{at:input.at,by:null,note:ARTIFACT_OUTSIDE_NOTE,changes:changes.outside || null});
  record(input.text,{at:input.at,by:input.by || null,note:typeof input.note==='string'?input.note.trim():'',changes:changes.edit || null});
  var total=versions.reduce(function(sum,entry){return sum+entry.bytes;},0);
  function paths(){return Object.keys(files).length+2;}
  while(versions.length>1 && (versions.length>limits.copies || total>limits.bytes)){
    var oldest=versions[0],path=artifactVersionPath(oldest.n),fresh=added.indexOf(oldest.n)>=0;
    if(!fresh && paths()>=limits.paths)break; // The rest is pruned by a later Save.
    versions.shift();total-=oldest.bytes;
    if(fresh){delete files[path];added.splice(added.indexOf(oldest.n),1);}
    else{files[path]=null;deleted.push(oldest.n);}
  }
  var history={version:1,versions:versions};
  files['flowspec.json']={content:input.text,contentType:'application/json'};
  files['history.json']={content:JSON.stringify(history,null,2),contentType:'application/json'};
  var size=Object.keys(files).reduce(function(sum,path){return sum+(files[path]?artifactUtf8Bytes(files[path].content):0);},0);
  if(size>limits.publishBytes)return {error:'This diagram is too large to save here: one save would be '+Math.ceil(size/1048576)+' MB, above the '+Math.floor(limits.publishBytes/1048576)+' MB a save accepts.'};
  return {files:files,history:history,number:last,added:added,deleted:deleted};
}
