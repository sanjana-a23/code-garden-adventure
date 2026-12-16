(()=>{
 const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
 const RX=/(\/\/.*$|\/\*[\s\S]*?\*\/|^\s*#(?!include\b|define\b|pragma\b|ifdef\b|ifndef\b|endif\b|if\b|else\b|elif\b).*$)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|\b(import|public|private|protected|static|class|struct|interface|extends|implements|new|for|while|do|if|elif|else|switch|case|break|continue|return|def|const|let|var|function|async|await|in|from|using|namespace|sizeof|typedef)\b|\b(void|int|boolean|bool|String|Scanner|double|float|char|long|short|unsigned|auto|true|false|True|False|None|null|nullptr|std|cout|cin|endl)\b|\b(\d+)\b/gm;
 const hl=l=>{let o='',p=0;for(const m of l.matchAll(RX)){const c=m[1]?'c':m[2]?'s':m[3]?'k':m[4]?'t':'n';o+=esc(l.slice(p,m.index))+'<i class="'+c+'">'+esc(m[0])+'</i>';p=m.index+m[0].length}return o+esc(l.slice(p))};
 const raw={};
 const paint=(id,src)=>{raw[id]=src;$(id).innerHTML=src.split('\n').map(l=>'<span class="l">'+hl(l)+'</span>').join('')};
 document.querySelectorAll('#end .copy').forEach(b=>b.onclick=async()=>{
  const s=raw[b.dataset.for]||'';
  try{await navigator.clipboard.writeText(s)}catch(e){const a=document.createElement('textarea');a.value=s;document.body.appendChild(a);a.select();document.execCommand('copy');a.remove()}
  b.textContent='✅ Copied';setTimeout(()=>b.textContent='📋 Copy',1500);
 });
 const prev=finish;let outTm=0;
 finish=function(){
  prev();
  const builtSrc=(typeof window.getBuiltCode==='function')?window.getBuiltCode():((typeof built!=='undefined'&&built.length===L.length)?built.join('\n'):L.join('\n'));
  paint('cA',builtSrc);
  const o=$('outBox');
  o.value=(ld('cga_out')||{})[ORIG]||'';
  o.oninput=()=>{
   const m=ld('cga_out')||{};m[ORIG]=o.value;sv('cga_out',m);
   if(window.CGA_API){clearTimeout(outTm);outTm=setTimeout(()=>CGA_API.saveOutput(ORIG,o.value),250)}
  };
  paint('cB',ORIG);
  const n=CH.name||'Sprout',tail=' Saved to the leaderboard, '+n+'!',e=$('endTxt'),head=e.textContent.replace(tail,'');
  e.innerHTML=esc(head)+'\nSaved to the leaderboard, <b>'+esc(n)+'!</b>';
  $('end').scrollTop=0;
 };
})();
