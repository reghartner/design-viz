/* #1449 Artifact Workbench versions. DOM-free planning of one Save in a claude.ai artifact:
   which files a single artifact.publish(files) call writes and deletes.

   history.json is {version:1, versions:[{n, at, by, note, changes, bytes}]}, oldest first:
   n is the version number, at the ISO save time, by the saver's user id (null when not
   known), note the optional Save note, changes {added, removed, modified} against the
   version before it (null when not known) and bytes the UTF-8 size of versions/<n>.spec.json.
   A version generated from a merged pull request (#1495, tools/canon/history.mjs) has by null,
   note the PR title with its number, and author the merge commit's author name (text only).

   A diagram also reaches its artifact when Claude publishes flowspec.json from outside the
   editor. So when there is no history yet, or the flowspec.json this view loaded differs from
   the newest stored copy, that file is recorded first as its own version, then the edit.
   Pruning keeps at most 100 copies and 20 MB of copies, oldest first. It never prunes the
   copies this Save adds, even when they alone exceed 20 MB; the size one publish accepts still
   refuses an oversize Save. One publish stays within 256 paths. */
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

/* Change counts between two diagram texts, as compareDocuments reports them; null when either
   side is missing or cannot be read. Save records them (#1449); History computes them for
   entries without them (#1460). Needs the validator bundle (normalize, compareDocuments). */
function artifactChangeCounts(before,after){
  if(typeof before!=='string')return null;
  try{
    var side=function(text){return {authored:normalize(JSON.parse(text)),resolved:normalize(JSON.parse(text)),ledger:null};};
    var counts={added:0,removed:0,modified:0};
    compareDocuments(side(before),side(after)).forEach(function(entry){if(counts[entry.status]!=null)counts[entry.status]++;});
    return counts;
  }catch(ex){return null;}
}

/* #1460: entries whose changes are null or missing (a history an agent wrote, for example) get
   counts computed from the stored copies, the version before against this one. The oldest has
   no earlier copy. Display only: nothing writes history.json from viewing. */
function artifactCountsNeeded(versions){
  var out=[];
  for(var i=1;i<versions.length;i++){var changes=versions[i].changes;if(!changes || typeof changes!=='object')out.push({n:versions[i].n,from:versions[i-1].n});}
  return out;
}
function artifactEntryChanges(entry,previous,text){
  if(entry.changes && typeof entry.changes==='object')return entry.changes;
  if(typeof previous!=='string' || typeof text!=='string')return null;
  return artifactChangeCounts(previous,text);
}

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

/* input: {history, published, newest, text, note, by, at, changes:{outside, edit}, proposal, limits}
   proposal (#1464): the at of an accepted agent proposal, recorded on the edit's entry so a
   reload knows that proposal was already saved.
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
  record(input.text,Object.assign({at:input.at,by:input.by || null,note:typeof input.note==='string'?input.note.trim():'',changes:changes.edit || null},
    typeof input.proposal==='string' && input.proposal?{proposal:input.proposal}:{}));
  var total=versions.reduce(function(sum,entry){return sum+entry.bytes;},0);
  function paths(){return Object.keys(files).length+2;}
  // Only copies older than this Save are pruned: the ones it adds are always at the end.
  while(versions.length>added.length && (versions.length>limits.copies || total>limits.bytes)){
    // The platform's 256 paths per publish outrank the caps. A history needing more deletions
    // than fit (this editor never writes one) loses what fits now; later Saves finish pruning.
    // Refusing instead would block saving.
    if(paths()>=limits.paths)break;
    var oldest=versions.shift();total-=oldest.bytes;
    files[artifactVersionPath(oldest.n)]=null;deleted.push(oldest.n);
  }
  var history={version:1,versions:versions};
  files['flowspec.json']={content:input.text,contentType:'application/json'};
  files['history.json']={content:JSON.stringify(history,null,2),contentType:'application/json'};
  var size=Object.keys(files).reduce(function(sum,path){return sum+(files[path]?artifactUtf8Bytes(files[path].content):0);},0);
  if(size>limits.publishBytes)return {error:'This diagram is too large to save here: one save would be '+Math.ceil(size/1048576)+' MB, above the '+Math.floor(limits.publishBytes/1048576)+' MB a save accepts.'};
  return {files:files,history:history,number:last,added:added,deleted:deleted};
}

/* #1495 Republishing an artifact built from a spec in a repository: the live history.json (with
   the versions saved inside the artifact) merged with the versions tools/canon/history.mjs
   generates from the merged PRs on main.
   input: {live, git, limits}. live: the parsed live history.json, or null when the artifact has
   none. git: [{n, at, note, author, text}], oldest first (n optional).
   Every live entry and stored copy is kept as it is, never renumbered. Only git versions newer
   (by at) than the newest live entry are appended, numbered after the last live one. With no
   live versions the git numbers are kept, so a generated history whose oldest versions were
   pruned still says how many were removed. Appended versions have by
   null (no user id) and author the merge commit's author name. Pruning follows Save: at most 100
   copies and 20 MB of copies, oldest first, never the copies this merge adds.
   Returns {files, history, added, deleted} or {error}. files are the paths one
   artifact.publish(files) writes: history.json and the new copies, null for a pruned copy. */
function mergeArtifactHistory(input){
  var limits=Object.assign({},ARTIFACT_VERSION_LIMITS,input.limits || {});
  var versions=artifactHistoryVersions(input.live==null?null:input.live);
  if(!versions)return {error:'The live history.json is not a version history this editor can extend.'};
  var newest=versions.reduce(function(max,entry){var time=Date.parse(entry.at);return time>max?time:max;},-Infinity);
  var last=versions.length?versions[versions.length-1].n:0,keepNumbers=!versions.length,files={},added=[],deleted=[];
  (input.git || []).forEach(function(version){
    var time=Date.parse(version && version.at);
    if(!(time>newest) || typeof version.text!=='string')return;
    newest=time;
    last=keepNumbers && Number.isInteger(version.n) && version.n>last?version.n:last+1;
    var entry={n:last,at:version.at,by:null,note:typeof version.note==='string'?version.note:'',
      author:typeof version.author==='string' && version.author?version.author:null,changes:null,bytes:artifactUtf8Bytes(version.text)};
    versions.push(entry);added.push(entry.n);
    files[artifactVersionPath(entry.n)]={content:version.text,contentType:'application/json'};
  });
  var total=versions.reduce(function(sum,entry){return sum+entry.bytes;},0);
  while(versions.length>added.length && (versions.length>limits.copies || total>limits.bytes)){
    // As in planArtifactSave: the paths one publish accepts outrank the caps.
    if(Object.keys(files).length+1>=limits.paths)break;
    var oldest=versions.shift();total-=oldest.bytes;
    files[artifactVersionPath(oldest.n)]=null;deleted.push(oldest.n);
  }
  var history={version:1,versions:versions};
  files['history.json']={content:JSON.stringify(history,null,2),contentType:'application/json'};
  return {files:files,history:history,added:added,deleted:deleted};
}

/* #1450 History. Rows newest first; removed counts the pruned versions older than the oldest
   stored copy (numbers start at 1). null for a history this editor did not write. */
function artifactHistoryRows(history){
  var versions=artifactHistoryVersions(history);
  if(!versions)return null;
  return {rows:versions.slice().reverse(),removed:versions.length?versions[0].n-1:0};
}

/* Choosing version a compares it with the stored version before it (null: none stored);
   choosing a and b compares the older with the newer. null for a version not stored. */
function artifactComparePair(versions,a,b){
  var numbers=versions.map(function(entry){return entry.n;}),at=numbers.indexOf(a);
  if(at<0)return null;
  if(b===undefined)return {from:at>0?numbers[at-1]:null,to:a};
  if(numbers.indexOf(b)<0 || a===b)return null;
  return {from:Math.min(a,b),to:Math.max(a,b)};
}

/* "N changes since you last looked". remembered: the newest version number this browser has
   looked at, or null. First visits (and unusable values) only remember the newest; a later
   visit offers the newer versions, from the oldest stored one when the remembered version
   was pruned. The caller writes through artifactRememberVersion and recomputes. */
function artifactSinceLastLooked(versions,remembered){
  if(!versions.length)return {remember:null,banner:null};
  var newest=versions[versions.length-1].n;
  if(!Number.isInteger(remembered) || remembered<1 || remembered>newest)return {remember:newest,banner:null};
  if(remembered===newest)return {remember:null,banner:null};
  var stored=versions.some(function(entry){return entry.n===remembered;});
  var from=stored?remembered:versions.filter(function(entry){return entry.n>remembered;})[0].n;
  if(from===newest)return {remember:newest,banner:null};
  return {remember:null,banner:{from:from,to:newest,count:newest-remembered,pruned:!stored}};
}

/* The remembered version only moves forward: every write is max(remembered, candidate).
   Candidates: the newer version of any comparison the viewer opens, the newest stored version
   when they dismiss the banner, and the version their own Save created. */
function artifactRememberVersion(remembered,candidate){
  function usable(value){return Number.isInteger(value) && value>=1;}
  if(!usable(candidate))return usable(remembered)?remembered:null;
  return usable(remembered)?Math.max(remembered,candidate):candidate;
}
