/* Safe prose formatting only. Graph labels and structured panel values remain literal.
   Parse the source, never generated HTML: code and link URLs are opaque. */
function proseCodeClose(source,start,length){
  var runs=/`+/g,run;runs.lastIndex=start;
  while((run=runs.exec(source))){if(run[0].length===length)return {index:run.index,end:runs.lastIndex};}
  return null;
}
function proseEmphasisClose(source,start,marker){
  var runs=/`+|\[[^\]\n]+\]\(https?:\/\/[^\s)]+\)|\*+/g,run;runs.lastIndex=start;
  while((run=runs.exec(source))){
    if(marker==='*' && /[\r\n]/.test(source.slice(start,run.index)))return null;
    if(run[0][0]==='`'){
      var code=proseCodeClose(source,runs.lastIndex,run[0].length);
      if(code)runs.lastIndex=code.end;
    }else if(run[0]===marker)return {index:run.index,end:runs.lastIndex};
  }
  return null;
}
function inlineMarkup(value, links){
  var source=String(value == null ? '' : value),html='',position=0,match;
  var tokens=/(`+)|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|(\*\*|\*)/g;
  while((match=tokens.exec(source))){
    html+=esc(source.slice(position,match.index));
    if(match[1]){
      var close=proseCodeClose(source,tokens.lastIndex,match[1].length);
      if(close){
        var code=source.slice(tokens.lastIndex,close.index).replace(/\r\n?|\n/g,' ');
        /* One padding space at each end separates a delimiter from quoted
           backticks; all-space code remains literal. */
        if(code[0]===' ' && code[code.length-1]===' ' && /[^ ]/.test(code))code=code.slice(1,-1);
        html+='<code>'+esc(code)+'</code>';
        tokens.lastIndex=close.end;
      }else html+=esc(match[0]);
    }else if(match[2]){
      html+=links===false ? esc(match[0]) : '<a class="ilink" href="'+esc(match[3])+'" target="_blank" rel="noopener">'+inlineMarkup(match[2],false)+'</a>';
    }else{
      var marker=match[4],next=source[tokens.lastIndex],canOpen=next && next!=='*' && source[match.index-1]!=='*' && (marker==='**' || !/\s/.test(next));
      var end=canOpen && proseEmphasisClose(source,tokens.lastIndex,marker);
      if(end){
        var tag=marker==='**'?'strong':'em';
        html+='<'+tag+'>'+inlineMarkup(source.slice(tokens.lastIndex,end.index),links)+'</'+tag+'>';
        tokens.lastIndex=end.end;
      }else html+=marker;
    }
    position=tokens.lastIndex;
  }
  return html+esc(source.slice(position));
}

/* Block lists share inline escaping and keep multiline code spans opaque.
   blocks (#1469, section text only): # headings (h4, h5, h6 below the section's h3), numbered
   lists that nest and mix with bullets, and rules (a line of ---, *** or ___). */
function proseLists(source,blocks){
  var lines=source.split('\n'),html='',plain='',stack=[],offset=0,ranges=[],runs=/`+/g,run;
  while((run=runs.exec(source))){
    var close=proseCodeClose(source,runs.lastIndex,run[0].length);
    if(close){ranges.push({start:run.index,end:close.end});runs.lastIndex=close.end;}
  }
  var rangeIndex=0;
  function flush(){html+=inlineMarkup(plain);plain='';}
  function top(){return stack[stack.length-1];}
  function closeList(){html+='</li></'+stack.pop().tag+'>';}
  function openList(tag,indent,start){
    html+='<'+tag+' class="prose-list"'+(tag==='ol' && start!==1?' start="'+start+'"':'')+'><li>';stack.push({indent:indent,tag:tag});
  }
  lines.forEach(function(line,index){
    while(rangeIndex<ranges.length && ranges[rangeIndex].end<=offset)rangeIndex++;
    var inCode=rangeIndex<ranges.length && ranges[rangeIndex].start<offset;
    var heading=blocks && !inCode && /^ {0,3}(#{1,6})[ \t]+(.*)$/.exec(line);
    var rule=blocks && !inCode && !heading && /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(line);
    var item=!inCode && !heading && !rule && (/^( *)([-+*])[ \t]+(.*)$/.exec(line) || blocks && /^( *)(\d{1,9})\.[ \t]+(.*)$/.exec(line));
    if(heading || rule){
      flush();while(stack.length)closeList();
      if(rule)html+='<hr class="prose-rule">';
      else{
        var level=Math.min(heading[1].length+3,6);
        html+='<h'+level+' class="prose-h">'+inlineMarkup(heading[2].replace(/[ \t]+#+[ \t]*$|[ \t]+$/,''))+'</h'+level+'>';
      }
    }else if(item){
      flush();
      var indent=item[1].length,tag=/^\d/.test(item[2])?'ol':'ul';
      while(stack.length && indent<top().indent)closeList();
      // A bullet after a number (or the reverse) at the same indent starts a new list.
      if(stack.length && indent===top().indent && top().tag!==tag)closeList();
      if(!stack.length || indent>top().indent)openList(tag,indent,tag==='ol'?parseInt(item[2],10):1);
      else html+='</li><li>';
      plain=item[3];
    }else if(stack.length && (inCode || (line.trim() && /^ */.exec(line)[0].length>top().indent))){
      plain+='\n'+line;
    }else{
      if(stack.length){flush();while(stack.length)closeList();}
      plain+=line+(index<lines.length-1?'\n':'');
    }
    offset+=line.length+1;
  });
  flush();while(stack.length)closeList();
  return html;
}

/* Backtick fences occupy their own lines, optionally with a language label.
   A longer fence can quote shorter fences. An unfinished fence extends to EOF,
   so editing a snippet never exposes its contents as prose/HTML. */
function proseMarkup(value,options){
  var source=String(value == null ? '' : value).replace(/\r\n?/g,'\n'),blocks=!!(options && options.blocks);
  var fences=/^ {0,3}(`{3,})([^`\n]*)$/gm,position=0,html='',match;
  while((match=fences.exec(source))){
    html+=proseLists(source.slice(position,match.index),blocks);
    var start=fences.lastIndex+(source[fences.lastIndex]==='\n'?1:0);
    var closing=new RegExp('^ {0,3}`{'+match[1].length+',}[ \\t]*$','gm');closing.lastIndex=start;
    var end=closing.exec(source),language=match[2].trim().split(/\s+/)[0];
    if(!/^[\w.+#-]+$/.test(language))language='';
    html+='<pre class="prose-code" tabindex="0" aria-label="Code block'+(language?' ('+esc(language)+')':'')+'"'+
      (language?' data-language="'+esc(language)+'"':'')+'><code class="prose-block-code">'+esc(source.slice(start,end?end.index:source.length))+'</code></pre>';
    position=end?closing.lastIndex:source.length;
    fences.lastIndex=position;
  }
  return html+proseLists(source.slice(position),blocks);
}

/* #1469: a collapsed section's one-line teaser skips leading headings and blank lines of its
   section text, so it never shows "# Overview". */
function proseTeaserText(value){
  return String(value == null ? '' : value).replace(/\r\n?/g,'\n').replace(/^(?:[ \t]*\n| {0,3}#{1,6}[ \t][^\n]*(?:\n|$))+/,'');
}
