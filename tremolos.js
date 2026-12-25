/* Two-note tremolos (<tremolo type="start"/"stop">): two notes of the full value whose stems are
   joined by thick beams. OSMD 1.9.2 throws the number of strokes away and draws no beams, so they
   are read from the original MusicXML and drawn into the finished SVG. Playback alternates. */
const tremolos=(()=>{
 const NS='http://www.w3.org/2000/svg',THICK=5,STEP=7.5,SLOPE=.3,FLAGS={eighth:1,'16th':2,'32nd':3,'64th':4};
 let pairs=[];
 const text=(el,path)=>el.querySelector(':scope > '+path)?.textContent.trim();
 const markOf=note=>note.querySelector(':scope > notations > ornaments > tremolo[type="start"], :scope > notations > ornaments > tremolo[type="stop"]');
 // Every pair of one bar: the notes (chords included), quarter offsets, staff, voice and strokes.
 function barPairs(measure,state){
  const found=[],open=new Map();let pos=0,last=null;
  for(const el of measure.children){
   if(el.tagName==='attributes'){state.divisions=Number(text(el,'divisions'))||state.divisions;for(const c of el.querySelectorAll(':scope > clef'))state.clefs[c.getAttribute('number')||'1']=c;continue}
   const dur=Number(text(el,'duration')||0)/state.divisions;
   if(el.tagName==='backup'){pos-=dur;continue}if(el.tagName==='forward'){pos+=dur;continue}
   if(el.tagName!=='note'||el.querySelector(':scope > grace'))continue;
   if(el.querySelector(':scope > chord')){last?.notes.push(el);continue}
   const voice=text(el,'voice')||'1',mark=markOf(el);last=null;
   if(mark){
    last={notes:[el],q:pos,staff:text(el,'staff')||'1',voice};
    if(mark.getAttribute('type')==='start')open.set(voice,{a:last,strokes:Math.max(1,Math.min(5,parseInt(mark.textContent,10)||3)),type:text(el,'type'),clefs:{...state.clefs}});
    else if(open.has(voice)){found.push({...open.get(voice),b:last});open.delete(voice)}
   }
   pos+=dur;
  }
  return found;
 }
 const bars=part=>[...part.children].filter(e=>e.tagName==='measure');
 const each=(d,use)=>{if(d.querySelector('tremolo[type="start"]'))[...d.querySelectorAll('score-partwise > part')].forEach((part,pi)=>{
  const state={divisions:1,clefs:{}};bars(part).forEach((m,mi)=>{for(const p of barPairs(m,state))use(p,pi,mi,m)})})};
 // Display XML: both stems must point the same way. Without a written direction the note farthest
 // from the middle line decides; with several voices on the staff the first goes up, others down.
 function prepare(d){
  each(d,({a,b,clefs},pi,mi,measure)=>{
   if(a.staff!==b.staff)return;
   const all=[...a.notes,...b.notes];let stem=all.map(n=>text(n,'stem')).find(s=>s==='up'||s==='down');
   if(!stem){
    const others=[...measure.querySelectorAll(':scope > note')].filter(n=>!n.querySelector(':scope > rest')&&(text(n,'staff')||'1')===a.staff).map(n=>text(n,'voice')||'1').filter(v=>v!==a.voice);
    if(others.length)stem=others.every(v=>Number(a.voice)<Number(v))?'up':'down';
   }
   if(!stem){
    const clef=clefs[a.staff],sign=clef&&text(clef,'sign')||'G',line=Number(clef&&text(clef,'line'))||{G:2,F:4,C:3}[sign]||2;
    // Diatonic step on the middle line: the clef's own note plus two steps per line.
    const middle=({G:32,F:24,C:28}[sign]??32)+(3-line)*2+7*Number(clef&&text(clef,'clef-octave-change')||0);
    const far=all.map(n=>'CDEFGAB'.indexOf(text(n,'pitch > step'))+7*Number(text(n,'pitch > octave'))-middle).filter(Number.isFinite);
    stem=Math.max(...far)>=-Math.min(...far)?'down':'up';
   }
   for(const n of all){
    let s=n.querySelector(':scope > stem');
    if(!s){s=d.createElement('stem');n.insertBefore(s,n.querySelector(':scope > notehead, :scope > notehead-text, :scope > staff, :scope > beam, :scope > notations, :scope > lyric, :scope > play, :scope > listen'))}
    s.textContent=stem;
   }
  });
 }
 function load(xml){
  pairs=[];
  try{each(new DOMParser().parseFromString(xml,'application/xml'),({a,b,strokes,type},part,measure)=>pairs.push({part,measure,strokes,type,voice:a.voice,a:{q:a.q,staff:a.staff},b:{q:b.q,staff:b.staff}}))}
  catch(e){console.error('tremolo',e)}
 }
 // The drawn notes of every pair on these systems.
 function drawn(sheet,systems,use){
  if(!pairs.length)return;
  const offset=sheet.measureOffset||0,entries=new Map(),name=(...k)=>k.join('|');
  systems.forEach(({system,page})=>{for(const line of system.StaffLines){
   const staff=line.ParentStaff,part=sheet.Instruments.indexOf(staff.ParentInstrument),number=staff.ParentInstrument.Staves.indexOf(staff)+1;
   for(const m of line.Measures){const mi=sheet.SourceMeasures.indexOf(m.parentSourceMeasure)+offset;
    for(const s of m.staffEntries)for(const v of s.graphicalVoiceEntries){
     const note=v.vfStaveNote;if(!note?.getStemExtents||v.parentVoiceEntry.IsGrace)continue;
     entries.set(name(part,mi,number,v.parentVoiceEntry.ParentVoice.VoiceId,(s.relInMeasureTimestamp.RealValue*4).toFixed(3)),{note,page});
    }}
  }});
  for(const p of pairs){
   const [a,b]=[p.a,p.b].map(n=>entries.get(name(p.part,p.measure,n.staff,p.voice,n.q.toFixed(3))));
   if(a&&b)try{use(p,a.note,b.note,a.page)}catch(e){console.warn('tremolo',e)}
  }
 }
 const stemmed=note=>note.hasStem()&&!!note.getStem();
 // Before the skyline is measured: lengthen stems so that both end on one beam line of moderate
 // slope. Slurs, dynamics and bar numbers then keep clear of them.
 function fit(calculator){
  try{drawn(calculator.graphicalMusicSheet.ParentMusicSheet,calculator.musicSystems.map(system=>({system})),(p,a,b)=>{
   if(p.a.staff!==p.b.staff||!stemmed(a)||!stemmed(b)||a.getStemDirection()!==b.getStemDirection()||FLAGS[p.type])return;
   const dir=a.getStemDirection(),xa=a.getStemX(),xb=b.getStemX(),ya=a.getStemExtents().topY,yb=b.getStemExtents().topY,run=xb-xa;if(!(run>0))return;
   const rise=Math.max(-SLOPE*run,Math.min(SLOPE*run,yb-ya)),start=dir===1?Math.min(ya,yb-rise):Math.max(ya,yb-rise);
   for(const [n,y,to] of [[a,ya,start],[b,yb,start+rise]]){const s=n.getStem();s.setExtension(s.getExtension()+(y-to)*dir)}
  })}catch(e){console.error('tremolo',e)}
 }
 function draw(engine){
  if(!pairs.length)return;
  const svgs=engine.container.querySelectorAll('svg'),systems=(engine.GraphicSheet?.MusicPages||[]).flatMap((p,page)=>p.MusicSystems.map(system=>({system,page})));
  try{drawn(engine.Sheet,systems,(p,a,b,page)=>{
   let x0,x1,y0,y1,step;const stems=[];
   if(stemmed(a)&&stemmed(b)){
    const dir=a.getStemDirection(),same=dir===b.getStemDirection(),skip=(FLAGS[p.type]||0)*STEP;
    x0=a.getStemX();x1=b.getStemX();y0=a.getStemExtents().topY;y1=b.getStemExtents().topY;step=same?dir*STEP:STEP;
    // Notes on two staves end far apart: keep the slope moderate and lengthen the stems to the beams.
    const run=x1-x0,rise=Math.max(-SLOPE*run,Math.min(SLOPE*run,y1-y0));
    if(Math.abs(y1-y0-rise)>.5){
     const from=!same?(y0+y1-rise)/2:dir===1?Math.min(y0,y1-rise):Math.max(y0,y1-rise);
     for(const [x,tip,to] of [[x0,y0,from],[x1,y1,from+rise]])if(Math.abs(to-tip)>.5)stems.push([x,tip,to]);
     y0=from;y1=from+rise;
    }
    if(same){y0+=dir*skip;y1+=dir*skip}else{const h=((p.strokes-1)*STEP+THICK)/2;y0-=h;y1-=h}
    // Joined to the stems only for half notes: black notes joined this way would read as 32nds.
    if(p.type==='half'){x0-=.75;x1+=.75}else{const inset=Math.min(6,(x1-x0)*.2),k=(y1-y0)/(x1-x0);x0+=inset;x1-=inset;y0+=k*inset;y1-=k*inset}
    if(dir!==1&&same){y0-=THICK;y1-=THICK}
   }else{
    // Whole notes have no stems: the beams float between the heads.
    const mean=n=>n.getYs().reduce((s,y)=>s+y,0)/n.getYs().length,h=((p.strokes-1)*STEP+THICK)/2;
    x0=a.getAbsoluteX()+a.getGlyphWidth()+5;x1=b.getAbsoluteX()-5;y0=mean(a);y1=mean(b);
    const lean=Math.max(-SLOPE*(x1-x0),Math.min(SLOPE*(x1-x0),y1-y0)),middle=(y0+y1)/2;y0=middle-lean/2-h;y1=middle+lean/2-h;step=STEP;
   }
   if(!(x1-x0>2))return;
   const g=document.createElementNS(NS,'g');g.setAttribute('class','tremolo-beams');g.setAttribute('pointer-events','none');
   const color=a.getStem?.()?.getStyle?.()?.strokeStyle;if(color)g.setAttribute('fill',color);
   for(const [x,from,to] of stems){const q=document.createElementNS(NS,'path');q.setAttribute('d',`M${x-.75} ${from}H${x+.75}V${to}H${x-.75}Z`);g.append(q)}
   for(let i=0;i<p.strokes;i++){const d=i*step,q=document.createElementNS(NS,'path');q.setAttribute('d',`M${x0} ${y0+d}L${x1} ${y1+d}L${x1} ${y1+d+THICK}L${x0} ${y0+d+THICK}Z`);g.append(q)}
   svgs[page]?.append(g);
  })}catch(e){console.error('tremolo',e)}
 }
 // Playback: the two notes (or chords) alternate at the written speed for the length of both.
 // Events of one bar and part, each with `trem` {type, strokes, flags} where the note has one.
 const tag=el=>{const m=markOf(el);return m&&{type:m.getAttribute('type'),strokes:Math.max(1,Math.min(5,parseInt(m.textContent,10)||3)),flags:FLAGS[text(el,'type')]||0,voice:text(el,'voice')||'1'}};
 function alternate(events){
  if(!events.some(e=>e.trem))return events;
  const out=events.filter(e=>!e.trem),open=new Map(),marked=events.filter(e=>e.trem);
  const groups=[];for(const e of marked){const g=groups.at(-1);if(g&&g[0].trem.voice===e.trem.voice&&g[0].trem.type===e.trem.type&&Math.abs(g[0].start-e.start)<1e-6)g.push(e);else groups.push([e])}
  for(const g of groups){
   const {type,voice,strokes,flags}=g[0].trem;
   if(type==='start'){if(open.has(voice))out.push(...open.get(voice));open.set(voice,g);continue}
   const first=open.get(voice);open.delete(voice);if(!first){out.push(...g);continue}
   const from=first[0].start,length=g[0].start+g[0].duration-from,count=Math.max(2,Math.round(length*2**(strokes+flags))),unit=length/count;
   for(let k=0;k<count;k++)for(const e of k%2?g:first)out.push({...e,start:from+k*unit,duration:unit,tieStart:false,tieStop:false});
  }
  for(const g of open.values())out.push(...g);
  return out;
 }
 return {prepare,load,fit,draw,tag,alternate};
})();
