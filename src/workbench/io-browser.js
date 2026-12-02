/* #1448: tools/build.py --artifact marks the page Claude publishes as a claude.ai artifact. Its
   cross-origin sandboxed frame refuses file pickers and downloads, so the adapter offers neither and
   the existing file-input and drag-and-drop fallbacks apply. */
function workbenchArtifactHost(document){
  return !!(document && typeof document.getElementById==='function' && document.getElementById('flowview-artifact-host'));
}
/* Bind platform calls at the browser edge. Tests can inject held operations. */
function createBuilderBrowserIO(document,window){
  var artifact=workbenchArtifactHost(document);
  return {
    downloads:!artifact,
    zipFiles:function(files){return storyBriefZip(files);},
    reader:function(){return new FileReader();},
    fetch:typeof fetch==='function'?function(url,options){return fetch(url,options);}:null,
    abortController:function(){return typeof AbortController==='function'?new AbortController():null;},
    objectUrl:function(text,mime){return URL.createObjectURL(new Blob([text],{type:mime}));},
    revokeUrl:function(url){URL.revokeObjectURL(url);},
    schedule:function(fn,ms){return setTimeout(fn,ms);},cancel:function(timer){clearTimeout(timer);},
    pickFile:!artifact && typeof window.showOpenFilePicker==='function'?function(options){return window.showOpenFilePicker(options);}:null,
    pickDirectory:!artifact && typeof window.showDirectoryPicker==='function'?function(options){return window.showDirectoryPicker(options);}:null,
    copyText:function(text){
      return typeof navigator!=='undefined' && navigator.clipboard && navigator.clipboard.writeText?
        navigator.clipboard.writeText(text):null;
    },
    copySvg:function(text){
      if(typeof navigator==='undefined' || !navigator.clipboard || !navigator.clipboard.write ||
        typeof window.ClipboardItem!=='function' || typeof window.Blob!=='function')return null;
      var blob=new window.Blob([text],{type:'image/svg+xml'}),item=new window.ClipboardItem({'image/svg+xml':blob});
      return navigator.clipboard.write([item]);
    },
    copySelection:function(){return document.execCommand('copy');}
  };
}
