(()=>{
const W=1672,H=941,rnd=n=>Math.random()*n|0,mix=a=>[...a].sort(()=>Math.random()-.5);
const escHtml=s=>String(s).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
const HOUSE='<svg viewBox="0 0 24 24" width="50" fill="#fff"><path d="M12 3 2 12h3v9h5v-6h4v6h5v-9h3z"/></svg>';
const root=document.createElement('div');root.id='mg';document.body.appendChild(root);
let st,clock,paused,score,left,game,sEl,ac;
const beep=(...f)=>{try{ac=ac||new(window.AudioContext||window.webkitAudioContext)();f.forEach((v,i)=>{const o=ac.createOscillator(),g=ac.createGain(),t=ac.currentTime+i*.09;o.frequency.value=v;g.gain.setValueAtTime(.12,t);g.gain.exponentialRampToValueAtTime(.001,t+.15);o.connect(g).connect(ac.destination);o.start(t);o.stop(t+.16)})}catch(e){}};
const good=()=>beep(660,990),bad=()=>beep(220,170);

const fit=()=>{if(st)st.style.transform=`translate(-50%,-50%) scale(${Math.min(innerWidth/W,innerHeight/H)})`};
addEventListener('resize',fit);
const el=(x,y,w,h,html='',cls='',fn)=>{const d=document.createElement('div');d.className=cls;d.style.cssText=`left:${x}px;top:${y}px;width:${w}px;height:${h}px`;d.innerHTML=html;if(fn)d.onclick=()=>{if(!paused)fn(d)};st.appendChild(d);return d};
const tap=(x,y,w,h,fn,html='',cls='hot')=>{const d=el(x,y,w,h,html,cls);d.onclick=fn;return d};
const coins=n=>{const c=(+ld('cga_coins')||0)+(n||0);if(n)sv('cga_coins',c);return c};
const lv=g=>(ld('cga_lv')||{})[g]||1;
const add=n=>{score=Math.max(0,score+n);if(sEl)sEl.textContent='⭐ Score: '+score};
const flash=(d,c)=>{d.classList.add(c);setTimeout(()=>d.classList.remove(c),450)};
const burst=(x,y,ch='✨')=>{for(let i=0;i<8;i++){const d=el(x-20,y-20,40,40,ch,'bit');d.style.setProperty('--x',Math.cos(i*.785)*130+'px');d.style.setProperty('--y',Math.sin(i*.785)*130+'px');setTimeout(()=>d.remove(),600)}};

function getUploadedProgram(){
 let orig='',lines=[];
 if(window.CGA_CODE){
  orig=window.CGA_CODE.getOrig()||'';
  lines=window.CGA_CODE.getLines()||[];
 }
 if((!orig||lines.length<2)&&$('src')&&$('src').value.trim()){
  orig=$('src').value.replace(/\uFEFF/g,'').replace(/\r\n?/g,'\n');
  lines=orig.split('\n').filter(l=>l.trim().length>0).map(l=>l.replace(/\s+$/,''));
 }
 if(!orig||lines.length<2){
  const cached=ld('cga_last_code');
  if(cached&&cached.orig){
   orig=String(cached.orig).replace(/\r\n?/g,'\n');
   lines=orig.split('\n').filter(l=>l.trim().length>0).map(l=>l.replace(/\s+$/,''));
  }
 }
 if(!orig||lines.length<2)return null;
 return {orig,lines};
}

function describeToken(tok,line){
 const t=tok.trim();
 const role=typeof explain==='function'?explain(line):'Part of your uploaded code';
 return `${t} — ${role}`;
}

function extractCodeTokens(prog){
 const words=[];
 const seen=new Set();
 const rawTokens=prog.orig.match(/[A-Za-z_]\w*|\d+/g)||[];
 for(const w of rawTokens){
  if(!seen.has(w)){seen.add(w);words.push(w)}
 }
 if(words.length<6){
  for(const ln of prog.lines){
   const parts=ln.trim().split(/\s+/).filter(Boolean);
   for(const p of parts){
    const s=p.slice(0,18);
    if(!seen.has(s)){seen.add(s);words.push(s)}
   }
  }
 }
 return words;
}

function buildMemoryPairs(prog){
 const pairs=[];
 const usedKeys=new Set();
 for(let i=0;i<prog.lines.length&&pairs.length<6;i++){
  const ln=prog.lines[i];
  const tks=(ln.match(/[A-Za-z_]\w*|\d+/g)||[]).filter(w=>!usedKeys.has(w));
  if(tks.length){
   const w=tks[0];
   usedKeys.add(w);
   const shortLn=ln.trim().slice(0,28)+(ln.trim().length>28?'…':'');
   pairs.push([w,w,`Line ${i+1}: ${shortLn}`]);
  }
 }
 for(let i=0;i<prog.lines.length&&pairs.length<6;i++){
  const key=`L${i+1}`;
  if(usedKeys.has(key))continue;
  usedKeys.add(key);
  const shortLn=prog.lines[i].trim().slice(0,30)+(prog.lines[i].trim().length>30?'…':'');
  pairs.push([key,`Line ${i+1}`,shortLn]);
 }
 return pairs.slice(0,6);
}

function buildDynamicQuestions(prog){
 const qs=[];
 const lines=prog.lines;
 const tokens=extractCodeTokens(prog);
 const allExplanations=[
  'A secret note! The computer ignores it.',
  'Borrowing tools from another toolbox!',
  'A recipe! Give it a name, use it any time.',
  'A blueprint for making things.',
  'A yes-or-no question. The answer picks the path!',
  'A loop! Round and round it goes.',
  'Hands the answer back. Here you go!',
  'Shouts a message on the screen!',
  'A labelled box that keeps something safe.',
  'Closes the door we opened before.',
  'Opens a door. The lines inside stick together.',
  'Calls a helper to do a job!',
  'One step. The computer goes line by line.'
 ];
 for(let i=0;i<lines.length-1;i++){
  const cur=lines[i].trim().slice(0,44),ans=lines[i+1].trim().slice(0,44);
  const dist=mix(lines.map(l=>l.trim().slice(0,44)).filter(l=>l!==ans)).slice(0,3);
  if(dist.length>=1){
   while(dist.length<3)dist.push(lines[(i+dist.length)%lines.length].trim().slice(0,44)+' ');
   qs.push([`Which line comes right after:\n"${cur}"?`,ans,...dist]);
  }
 }
 for(let i=0;i<lines.length;i++){
  const ans=typeof explain==='function'?explain(lines[i]):'One step. The computer goes line by line.';
  const dist=mix(allExplanations.filter(e=>e!==ans)).slice(0,3);
  const snippet=lines[i].trim().slice(0,46);
  qs.push([`What does Line ${i+1} do?\n"${snippet}"`,ans,...dist]);
 }
 for(let i=0;i<lines.length;i++){
  const tks=lines[i].match(/[A-Za-z_]\w*|\d+/g)||[];
  if(!tks.length)continue;
  const w=tks[rnd(tks.length)];
  const masked=lines[i].trim().replace(w,'____').slice(0,48);
  const dist=mix(tokens.filter(t=>t!==w)).slice(0,3);
  if(dist.length>=2){
   while(dist.length<3)dist.push(w+'_'+(dist.length+1));
   qs.push([`Which word fits the blank in Line ${i+1}?\n"${masked}"`,w,...dist]);
  }
 }
 return qs.length?mix(qs):[[`How many lines are in your code?`,String(lines.length),String(lines.length+1),String(Math.max(1,lines.length-1)),String(lines.length+2)]];
}

function showNeedCode(){
 screen();
 st.classList.add('menu');
 el(0,40,W,100,'🎮 Mini Games','title');
 tap(30,35,90,90,close,HOUSE,'home');
 const box=el(336,240,1000,430,'<div class="box"><h2>Upload Your Code First!</h2><p>Every mini-game uses your real uploaded PDF, TXT, or code file.</p></div>');
 const b=document.createElement('button');
 b.textContent='📄 Upload or Paste Code';
 b.onclick=()=>{close();if(typeof toWelcome==='function')toWelcome()};
 box.firstChild.appendChild(b);
}

function screen(key,art=key){
 clearInterval(clock);paused=false;score=0;sEl=null;root.innerHTML='';
 st=document.createElement('div');st.className='st';root.appendChild(st);root.style.display='block';fit();
 if(!key)return;
 if(ART[art])st.style.backgroundImage=`url(${ART[art]})`;
}
function close(){clearInterval(clock);root.style.display='none'}
function over(title,won=true){
 clearInterval(clock);paused=true;const n=lv(game);let c=0;
 if(won){c=5+n;coins(c);const m=ld('cga_lv')||{};m[game]=n+1;sv('cga_lv',m);beep(523,659,784,1047)}else bad();
 const o=el(0,0,W,H,'','shade');
 o.innerHTML=`<div class="box"><h2>${escHtml(title)}</h2><p>${won?`Level ${n} complete! +${c} coins`:'So close! Try this level again.'}</p></div>`;
 for(const[t,f]of[[won?'Next level':'Try again',()=>G[game]()],['Mini games',menu]]){
  const b=document.createElement('button');b.textContent=t;b.onclick=f;o.firstChild.appendChild(b);
 }
}
function hud(s,t,secs){
 sEl=el(...s,'','pill');add(0);
 if(game!=='sticker')el(...(game==='bubble'?[728,840,222,68]:[725,862,230,56]),'🌸 Level '+lv(game),'pill');
 if(t){
  left=secs;const e=el(...t,'⏱ Time: '+left+'s','pill');
  clock=setInterval(()=>{if(paused)return;e.textContent='⏱ Time: '+(--left)+'s';if(left<=0)over('Time’s up!',false)},1000);
 }
}
const pause=(x,y,w,h,html,cls)=>tap(x,y,w,h,()=>{if(paused)return;paused=true;const o=tap(0,0,W,H,()=>{paused=false;o.remove()},'<div class="box"><h2>Paused</h2><p>Tap to keep playing</p></div>','shade')},html,cls);
const home=(x=1575,y=125)=>tap(x,y,88,88,menu,HOUSE,'home');
const loop=fn=>{const me=st,run=()=>{if(st!==me||!me.isConnected)return;if(!paused)fn();requestAnimationFrame(run)};run()};

function menu(){
 if(!getUploadedProgram())return showNeedCode();
 screen();st.classList.add('menu');el(0,30,W,100,'🎮 Mini Games','title');el(1350,40,280,70,'🪙 Coins: '+coins(),'pill');tap(30,35,90,90,close,HOUSE,'home');
 const all=['memory','catch','jigsaw','bubble','sticker','fish'],done=all.reduce((a,g)=>a+lv(g)-1,0);
 el(0,872,W,50,[[1,'First Win'],[10,'Code Star'],[30,'Garden Queen']].map(([n,t])=>`${done>=n?'🏆':'🔒'} ${t} (${n===1?'1 level':n+' levels'})`).join(' &nbsp; '),'badges');
 ['Code Memory Match','Catch the Keyword','Code Jigsaw','Bubble Pop','Sticker Collection','Keyword Fishing'].forEach((n,i)=>tap(95+(i%3)*510,160+(i/3|0)*355,462,335,()=>G[all[i]](),`<b>${n}</b><img src="${ART[all[i]]}" alt=""><span>▶ Level ${lv(all[i])}</span>`,'card'));
}

function target(words,show,items,goal,hit,miss){
 let t,n=0;
 const next=()=>{
  let pool=mix(words);
  while(pool.length<items.length)pool=pool.concat(mix(words));
  const set=pool.slice(0,items.length);
  t=set[rnd(set.length)];
  show.textContent=t;
  items.forEach((d,i)=>{d.word.textContent=set[i];d.reset&&d.reset()});
 };
 items.forEach(d=>d.node.onclick=()=>{
  if(paused)return;
  if(d.word.textContent===t){add(10);good();hit(d);if(++n>=goal)return setTimeout(()=>over('You did it!'),500);setTimeout(next,450)}
  else{add(-2);bad();miss(d)}
 });
 next();
}

const G={
 memory(){
  const prog=getUploadedProgram();if(!prog)return showNeedCode();
  game='memory';screen('memory');const n=lv(game);hud([155,32,245,70],[1315,30,325,75],Math.max(35,75-n*5));home(30,25);pause(1555,130,88,88,'⏸','home');
  let open=[],done=0;const pairs=buildMemoryPairs(prog),totalPairs=pairs.length;
  const m=el(1345,825,300,82,`⭐ Matches: 0/${totalPairs}`,'pill');
  const cardsData=mix(pairs.flatMap(([key,a,b])=>[[key,a],[key,b]]));
  cardsData.forEach(([key,text],i)=>{
   const d=el([492,687,881,1075][i%4],[232,426,621][i/4|0],178,178,'','mcard',elNode=>{
    if(open.length>1||elNode.textContent)return;
    elNode.textContent=text;elNode.style.fontSize=text.length>16?'17px':'24px';
    elNode.classList.add('faceup');beep(500);open.push({d:elNode,key});
    if(open.length<2)return;
    const[a,b]=open;
    if(a.key===b.key){add(10);good();open=[];m.textContent=`⭐ Matches: ${++done}/${totalPairs}`;if(done===totalPairs)setTimeout(()=>over('All matched!'),600)}
    else setTimeout(()=>{for(const c of open){c.d.textContent='';c.d.classList.remove('faceup')}open=[]},Math.max(500,1100-n*80));
   });
  });
 },
 catch(){
  const prog=getUploadedProgram();if(!prog)return showNeedCode();
  game='catch';screen('catch','catchBg');const n=lv(game);hud([30,34,232,70],[272,30,252,72],45);home(1578,28);pause(1555,808,108,108);tap(1555,690,90,90,G.catch,'↻','home');
  const words=extractCodeTokens(prog);
  const show=el(1264,88,232,70,'','word'),count=Math.min(6,3+n);
  const holes=[[603,480],[980,480],[1350,480],[585,730],[980,735],[1390,735]].slice(0,count).map(([x,y])=>{el(x-150,y-42,300,84,'','hole');const clip=el(x-140,y-200,280,200,'','clip');const s=document.createElement('div');s.className='sq';s.innerHTML=`<img src="${ART.squirrel}" alt=""><b></b>`;clip.appendChild(s);el(x-150,y,300,44,'','rim');return{node:s,word:s.lastChild,x,y,up:0,reset(){s.className='sq';this.up=performance.now()+rnd(400)}}});
  const hammer=el(360,330,130,150,'<i></i>','hammer');
  const swing=d=>{hammer.style.left=d.x-10+'px';hammer.style.top=d.y-260+'px';flash(hammer,'bonk')};
  loop(()=>{const t=performance.now(),p=Math.max(1100,2800-n*250);holes.forEach((d,i)=>{if(d.node.classList.contains('hit'))return;d.node.classList.toggle('down',(t-d.up+i*p/count)%p>p*.78)})});
  target(words,show,holes,5+n,d=>{swing(d);d.node.classList.add('hit');burst(d.x,d.y-110,'⭐')},d=>{swing(d);flash(d.node,'tease');const s=el(d.x-90,d.y-250,180,50,'Hehe, missed! 😝','say');setTimeout(()=>s.remove(),700)});
 },
 bubble(){
  const prog=getUploadedProgram();if(!prog)return showNeedCode();
  game='bubble';screen('bubble','bubbleBg');const n=lv(game);hud([48,18,314,78],[1342,18,282,78],Math.max(35,55-n*2));home();pause(40,828,244,90);tap(1404,826,232,90,G.bubble);
  const words=extractCodeTokens(prog);
  const show=el(772,205,184,46,'','word plain'),col=['#9cc9ff','#ffa6d2','#d5b0f7','#b8e58a','#ffd27a'];
  const b=[...Array(Math.min(13,6+n))].map((_,i)=>{const size=125+rnd(55),d=el(0,0,size,size,'','bub');d.style.setProperty('--c',col[i%5]);const o={node:d,word:d,size,reset(){d.classList.remove('popped');this.x=425+rnd(1120-size);this.y=325+rnd(470-size);const v=.5+n*.25;this.vx=(Math.random()-.5)*v*2;this.vy=(Math.random()-.5)*v*2}};return o});
  loop(()=>b.forEach((o,i)=>{o.x+=o.vx;o.y+=o.vy+Math.sin(performance.now()/400+i)*.4;if(o.x<420||o.x+o.size>1560)o.vx*=-1,o.x=Math.max(420,Math.min(o.x,1560-o.size));if(o.y<320||o.y+o.size>800)o.vy*=-1,o.y=Math.max(320,Math.min(o.y,800-o.size));o.node.style.left=o.x+'px';o.node.style.top=o.y+'px'}));
  target(words,show,b,5+n,o=>{o.node.classList.add('popped');burst(o.x+o.size/2,o.y+o.size/2,'🫧')},o=>flash(o.node,'no'));
 },
 fish(){
  const prog=getUploadedProgram();if(!prog)return showNeedCode();
  game='fish';screen('fish','fishBg');const n=lv(game);hud([32,38,282,70],[1320,32,318,76],60);home();pause(18,835,240,85);tap(1410,835,245,85,G.fish);
  const show=el(850,205,200,66,'','wood'),col=['#f9a8d0','#ffd36b','#cbb2f5','#b9df7a','#f79ccb','#a9cdfb'],words=extractCodeTokens(prog);
  const sv_=document.createElement('div');sv_.innerHTML='<svg viewBox="0 0 1672 941" width="1672" height="941" fill="none" stroke-linecap="round"><path stroke="#8a4b2a" stroke-width="9"/><path stroke="#fff" stroke-width="3"/><g><circle r="17" fill="#ff5f98" stroke="#fff" stroke-width="4"/><path d="M0 17v14q0 12-12 6" stroke="#6a4a7a" stroke-width="4"/></g></svg>';sv_.style.cssText='left:0;top:0;pointer-events:none;z-index:3';st.appendChild(sv_);
  const[rod,line,hk]=sv_.firstChild.children;let t,got=0,h={x:620,y:600},aim={x:620,y:600},caught=null,wait=0;
  const f=[...Array(Math.min(7,4+n))].map((_,i)=>{const d=el(0,0,210,110,`<svg viewBox="0 0 210 110"><path d="M10 55C30 5 120 0 160 45L205 12Q188 55 205 98L160 65C120 110 30 105 10 55Z" fill="${col[i%6]}" stroke="#fff" stroke-width="4"/><circle cx="38" cy="45" r="6" fill="#3b1b5e"/></svg><b></b>`,'fish');d.style.pointerEvents='none';return{d,x:600+rnd(800),y:400+rnd(340),v:(rnd(2)?1:-1)*(.9+n*.2+Math.random()),p:i}});
  const next=()=>{let pool=mix(words);while(pool.length<f.length)pool=pool.concat(mix(words));const set=pool.slice(0,f.length);t=set[rnd(set.length)];show.textContent=t;f.forEach((o,i)=>o.d.lastChild.textContent=set[i])};next();
  const water=el(540,360,1100,450,'','');water.style.cssText+=';cursor:crosshair;touch-action:none;z-index:2';
  const cast=e=>{if(paused||caught)return;const r=st.getBoundingClientRect();aim={x:(e.clientX-r.left)*W/r.width,y:(e.clientY-r.top)*H/r.height};beep(420)};
  water.onpointerdown=e=>{cast(e);burst(aim.x,aim.y,'💧')};water.onpointermove=e=>{if(e.buttons)cast(e)};
  el(640,830,400,50,'Tap or drag the water to cast 🎣','pill').style.fontSize='22px';
  loop(()=>{const T=performance.now()/1000,tx=570,ty=243,g=caught?{x:600,y:250}:aim;
   h.x+=(g.x-h.x)*(caught?.045:.07);h.y+=(g.y-h.y)*(caught?.045:.07);const by=h.y+(caught?0:Math.sin(T*4)*5);
   line.setAttribute('d',`M${tx} ${ty}Q${(tx+h.x)/2+Math.sin(T*3)*12} ${(ty+by)/2+(caught?0:30)} ${h.x} ${by-17}`);hk.setAttribute('transform',`translate(${h.x} ${by})`);
   if(Math.random()<.02){const c=el(h.x-30,by+5,60,22,'','ripple');setTimeout(()=>c.remove(),900)}
   for(const o of f){if(o===caught){o.x=h.x-105;o.y=h.y+5}else{o.x+=o.v;if(o.x<560||o.x>1430){o.v*=-1;o.x=Math.max(560,Math.min(o.x,1430))}}
    const y=o===caught?o.y:o.y+Math.sin(T*2+o.p)*14;o.d.style.left=o.x+'px';o.d.style.top=y+'px';o.d.firstChild.style.transform=o===caught?'rotate('+(90+Math.sin(T*18)*15)+'deg)':o.v>0?'scaleX(-1)':'';
    if(!caught&&T>wait&&Math.hypot(o.x+105-h.x,y+55-h.y)<55){if(o.d.lastChild.textContent===t){caught=o;add(10);good();burst(h.x,h.y,'💦');const me=st;setTimeout(()=>{if(st!==me)return;burst(620,300,'💖');caught=null;o.x=1430;o.v=-Math.abs(o.v);aim={x:620,y:600};wait=performance.now()/1000+1;if(++got>=6+n)over('You did it!');else next()},1300)}else{add(-2);bad();wait=T+1;o.v*=-1;flash(o.d,'no');burst(h.x,h.y,'💧')}}}});
 },
 sticker(){
  const prog=getUploadedProgram();if(!prog)return showNeedCode();
  game='sticker';screen('sticker');hud([32,30,282,76]);home();pause(22,838,228,84);tap(1388,838,262,84,menu);
  const list=buildDynamicQuestions(prog);
  let got=+ld('cga_stk')||0,page=Math.min(2,got/8|0),slips=0,pick;
  const E=['🐰','🦄','🍓','🌸','👑','🎀','🌈','🍰','🐥','💎','🌷','🦋','🌙','🍭','🐼','⭐'];
  const have=el(1325,30,315,76,'','pill'),head=el(590,226,280,48,'','qhead'),q=el(452,285,528,465,'','panel');let cells=[];
  const album=()=>{cells.forEach(c=>c.remove());have.textContent=`🎁 Stickers: ${got} / 24`;cells=[...Array(8)].map((_,i)=>{const k=page*8+i,x=[1062,1258,1457][i%3],y=[308,475,645][i/3|0];return k>=got?el(x,y,168,158,'?','lock'):page?el(x,y,168,158,E[(k-8)%E.length],'emo'):el(x,y,1,1)})};
  const show=()=>{
   album();pick=null;
   if(got>=24){head.textContent='Album complete!';q.innerHTML='<p>All 24 stickers are yours 🌟</p>';return}
   const a=list[got%list.length];
   head.textContent=`Question ${got+1} / 24`;
   q.innerHTML=`<p>${escHtml(a[0]).replace(/\n/g,'<br>')}</p>`;
   mix(a.slice(1)).forEach(o=>{
    const b=document.createElement('button');b.textContent=o;
    b.onclick=()=>{pick=b;q.querySelectorAll('button').forEach(y=>y.classList.toggle('sel',y===b))};
    q.appendChild(b);
   });
  };
  tap(1000,520,55,90,()=>{page=(page+2)%3;album()},'‹','home');
  tap(1612,520,55,90,()=>{page=(page+1)%3;album()},'›','home');
  tap(570,805,335,88,()=>{
   if(!pick||paused)return;
   const curQ=list[got%list.length];
   if(pick.textContent===curQ[1]){
    add(10);good();page=got/8|0;sv('cga_stk',++got);album();burst(1340,500,'💖');
    if(got%8===0){if(!slips)coins(20);return setTimeout(()=>over(slips?'Page complete!':'Perfect page! +20 bonus'),700)}
    setTimeout(()=>{page=got/8|0;show()},700);
   }else{slips++;bad();flash(pick,'no')}
  });
  show();
 },
 jigsaw(){
  const prog=getUploadedProgram();if(!prog)return showNeedCode();
  game='jigsaw';screen('jigsaw');const n=lv(game);hud([32,30,282,76],[1320,28,318,80],Math.max(30,75-n*5));home();pause(22,840,228,84);tap(1415,840,235,84,G.jigsaw);
  const lines=prog.lines;
  const chunkSize=Math.min(5,lines.length);
  const maxStart=Math.max(1,lines.length-chunkSize+1);
  const start=((n-1)*2)%maxStart;
  const code=lines.slice(start,start+chunkSize);
  const slot=Array(code.length).fill(null),order=mix([...code.keys()]),A=el(418,295,375,462,'','panel list'),B=el(858,298,684,458,'','panel list');
  const draw=()=>{
   A.innerHTML=B.innerHTML='';
   const make=(p,i,fn)=>{
    const b=document.createElement('button');
    b.textContent=i==null?'':code[i];
    b.style.whiteSpace='pre';
    b.style.textAlign='left';
    b.onclick=()=>{if(!paused){beep(500);fn()}};
    p.appendChild(b);
   };
   order.forEach(i=>{if(!slot.includes(i))make(A,i,()=>{slot[slot.indexOf(null)]=i;draw()})});
   slot.forEach((i,p)=>make(B,i,()=>{slot[p]=null;draw()}));
  };
  tap(1040,783,335,90,()=>{
   if(paused)return;
   if(slot.every((i,p)=>i!=null&&code[i]===code[p])){add(50+left);over('Program complete! 🐱')}
   else{bad();flash(B,'no')}
  });
  draw();
 }
};

const btn=(t,f,c)=>{const b=document.createElement('button');b.innerHTML=t;b.className=c||'';b.onclick=f;return b};
const art=$('title').querySelector('.art')||$('title');
art.append(btn('<svg viewBox="0 0 24 16"><path fill="#a873d8" d="M6 1h12q6 1 6 10 0 5-4 4l-4-3H8l-4 3Q0 16 0 11 0 2 6 1"/><path stroke="#fff" stroke-width="1.6" d="M4 6h6M7 3v6"/><circle cx="17" cy="6" r="1.8" fill="#fff"/></svg>Mini Games',menu,'sign2'));
$('end').querySelector('.row').after(btn('🎮 Play Mini Games: take a fun little break!',menu,'mgBig'));
window.CGA_MG={menu,openGame:g=>G[g]&&G[g](),close};
})();
