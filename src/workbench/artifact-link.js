/* #1465 The artifact page's own claude.ai link, and the handoff "Work with an agent" copies.
   claude.ai serves an artifact page from <artifact uuid>.frame.claudeusercontent.com, and its
   claude.ai/artifact/<id> id is that uuid as a 22-character base58 number (Bitcoin alphabet),
   left-padded with "1" (checked on two artifacts, epic #1462). The format is undocumented, so
   the reader confirms a link with artifact.metadata() before using it. DOM-free. */
var ARTIFACT_LINK_PLACEHOLDER='[paste this artifact\'s link]';
var ARTIFACT_LINK_BASE58='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
var ARTIFACT_LINK_UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// The 22-character id of a uuid (any case), or null when it is not a uuid.
function artifactLinkId(uuid){
  if(typeof uuid!=='string')return null;
  var hex=uuid.toLowerCase();
  if(!ARTIFACT_LINK_UUID.test(hex))return null;
  hex=hex.replace(/-/g,'');
  // Base-256 digits, most significant first; repeated division by 58 (no BigInt needed).
  var bytes=[],digits='',index,remainder,value;
  for(index=0;index<32;index+=2)bytes.push(parseInt(hex.slice(index,index+2),16));
  while(bytes.some(function(byte){return byte>0;})){
    remainder=0;
    for(index=0;index<bytes.length;index++){
      value=remainder*256+bytes[index];
      bytes[index]=Math.floor(value/58);remainder=value%58;
    }
    digits=ARTIFACT_LINK_BASE58.charAt(remainder)+digits;
  }
  while(digits.length<22)digits='1'+digits;
  return digits;
}

// The uuid of an artifact frame host, lower case, or null for any other host.
function artifactFrameUuid(hostname){
  if(typeof hostname!=='string')return null;
  var match=/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.frame\.claudeusercontent\.com$/i.exec(hostname);
  return match?match[1].toLowerCase():null;
}

function artifactLink(uuid){
  var id=artifactLinkId(uuid);
  return id?'https://claude.ai/artifact/'+id:null;
}

// What the button copies: the link, or the placeholder when the page could not confirm it.
function artifactHandoffText(link){
  return 'Change the Flowview diagram in this claude.ai artifact: '+(link || ARTIFACT_LINK_PLACEHOLDER)+'. '+
    'First read its agent guide: the file agent/README.md in that artifact (Artifact tool, action read, path agent/README.md). '+
    'Send your change as a proposal as the guide says; I will review it in the page.';
}

/* The confirmed link of the page this window shows, or null. Never rejects. artifact is the
   use('artifact') namespace; metadata() is absent on older runtimes, and its answer is only
   compared here, never shown or sent anywhere. */
function artifactOwnLink(win,artifact){
  var uuid=null;
  try{uuid=artifactFrameUuid(win.location.hostname);}catch(ex){uuid=null;}
  var link=artifactLink(uuid);
  if(!link || !artifact || !('metadata' in artifact) || typeof artifact.metadata!=='function')return Promise.resolve(null);
  return Promise.resolve().then(function(){return artifact.metadata([link]);}).then(function(answers){
    var answer=answers && Object.prototype.hasOwnProperty.call(answers,link)?answers[link]:null;
    return answer && answer.id===uuid?link:null;
  }).catch(function(){return null;});
}
