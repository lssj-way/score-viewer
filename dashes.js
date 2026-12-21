/* Dashed lines (<dashes>, e.g. "p - - - -" or "cresc. - - -"). OSMD 1.9.2 ignores them, so they
   are read from the original MusicXML and drawn into the finished SVG, one piece per system.
   Reading the original keeps lines whole when a section or range starts in the middle of one. */
const dashLines=(()=>{
 const UNIT=10,NS='http://www.w3.org/2000/svg',EPS=1e-6;
 let spans=[];
 const num=(el,path)=>Number(el.querySelector(path)?.textContent||0);
 // Start and end of every line as bar index and quarter offset in that bar.
 function load(xml){
  spans=[];
  try{
   const d=new DOMParser().parseFromString(xml,'application/xml');if(!d.querySelector('dashes'))return;
   [...d.querySelectorAll('score-partwise > part')].forEach((part,pi)=>{
    const events=[],lengths=[];let divisions=1;
    [...part.children].filter(e=>e.tagName==='measure').forEach((m,mi)=>{
     let pos=0,length=0;
     for(const el of m.children){
      if(el.tagName==='attributes')divisions=num(el,':scope > divisions')||divisions;
      const dur=num(el,':scope > duration')/divisions;
      if(el.tagName==='backup')pos-=dur;
      else if(el.tagName==='forward'||el.tagName==='note'&&!el.querySelector(':scope > chord'))pos+=dur;
      else if(el.tagName==='direction')for(const x of el.querySelectorAll(':scope > direction-type > dashes')){
       const y=x.getAttribute('default-y');
       events.push({type:x.getAttribute('type'),number:x.getAttribute('number')||'1',staff:num(el,':scope > staff')||1,m:mi,
        q:Math.max(0,pos+num(el,':scope > offset')/divisions),above:el.hasAttribute('placement')?el.getAttribute('placement')==='above':Number(y)>0,
        dash:Number(x.getAttribute('dash-length'))/10||1,space:Number(x.getAttribute('space-length'))/10||1,color:x.getAttribute('color')});
      }
      length=Math.max(length,pos);
     }
     lengths.push(length);
    });
    // Voices are written one after another, so sort by time; a line ends before the next begins.
    events.sort((a,b)=>a.m-b.m||a.q-b.q||(a.type==='stop'?0:1)-(b.type==='stop'?0:1));
    const open=[];
    for(const e of events){
     if(e.type==='start'){const i=open.findIndex(o=>o.number===e.number&&o.staff===e.staff);if(i>=0)open.splice(i,1);open.push(e);continue}
     if(e.type!=='stop')continue;
     let i=open.findIndex(o=>o.number===e.number&&o.staff===e.staff);if(i<0)i=open.findIndex(o=>o.number===e.number);if(i<0)continue;
     const s=open.splice(i,1)[0];let to=e.m,end=e.q;
     // An end on a barline belongs to the bar before it, not to the next system.
     if(end<EPS&&to>s.m){to--;end=lengths[to]}
     if(to>s.m||end>s.q+EPS)spans.push({...s,part:pi,to,end:end>=lengths[to]-EPS?Infinity:end});
    }
   });
  }catch(e){spans=[];console.error('dashes',e)}
 }
 // Positions relative to the staff line; absolute ones are not known yet during the layout.
 const relative=(p,axis,line)=>{let v=0;for(;p&&p!==line.PositionAndShape;p=p.Parent)v+=p.RelativePosition[axis];return v};
 const entryX=(measure,entry)=>measure.PositionAndShape.RelativePosition.x+entry.PositionAndShape.RelativePosition.x;
 const rightOf=measure=>measure.PositionAndShape.RelativePosition.x+measure.PositionAndShape.Size.width;
 function xAt(measure,column,q){
  const right=rightOf(measure);if(q===Infinity)return right;
  const at=new Map();
  for(const m of column)for(const s of m.staffEntries){const t=s.relInMeasureTimestamp.RealValue*4,x=entryX(m,s);if(!(at.get(t)<=x))at.set(t,x)}
  const points=[...at].sort((a,b)=>a[0]-b[0]);points.push([measure.parentSourceMeasure.Duration.RealValue*4,right]);
  let last=points[0];for(const p of points){if(q<=p[0]+EPS){const w=p[0]-last[0];return w>EPS?last[1]+(p[1]-last[1])*Math.max(0,(q-last[0])/w):p[1]}last=p}
  return right;
 }
 // Called while OSMD lays out the score (empty-staves.js), after the dynamics are placed and
 // before lyrics and staff distances, so that the lines get room of their own.
 function place(calculator){
  try{
   const sheet=calculator.graphicalMusicSheet.ParentMusicSheet,source=sheet.SourceMeasures,offset=sheet.measureOffset||0;
   for(const system of calculator.musicSystems)for(const staffLine of system.StaffLines){
    staffLine.dashes=[];if(!spans.length||!staffLine.Measures.length)continue;
    const staff=staffLine.ParentStaff,part=sheet.Instruments.indexOf(staff.ParentInstrument),number=staff.ParentInstrument.Staves.indexOf(staff)+1;
    const bars=staffLine.Measures.map(m=>({m,i:source.indexOf(m.parentSourceMeasure)+offset}));
    const column=m=>system.GraphicalMeasures.flat().filter(x=>x?.parentSourceMeasure===m.parentSourceMeasure);
    for(const s of spans){
     if(s.part!==part||s.staff!==number)continue;
     const mine=bars.filter(b=>b.i>=s.m&&b.i<=s.to);if(!mine.length)continue;
     const a=mine[0],b=mine[mine.length-1],begins=a.i===s.m,first=a.m.staffEntries[0];
     let x0=begins?xAt(a.m,column(a.m),s.q):first?entryX(a.m,first):a.m.PositionAndShape.RelativePosition.x,y=null;
     const x1=(b.i===s.to?xAt(b.m,column(b.m),s.end):rightOf(b.m))-.8;
     // Continue from the dynamic or word the line belongs to, at its height.
     if(begins){
      let best=2.5,box=null;
      for(const e of staffLine.AbstractExpressions||[]){
       const p=e.Label?.PositionAndShape||e.PositionAndShape;if(!p)continue;
       const x=relative(p,'x',staffLine),middle=relative(p,'y',staffLine)+(p.BorderTop+p.BorderBottom)/2;if(middle<2!==s.above)continue;
       const left=x+p.BorderLeft,right=x+p.BorderRight,d=Math.max(left-x0,x0-right,0);
       if(d<best&&right>left&&right<x1){best=d;box={right,middle}}
      }
      if(box){x0=Math.max(x0,box.right+.7);y=box.middle}
     }
     if(x1-x0<.6)continue;
     // Stay clear of the notes and slurs, and keep later items (lyrics, other staves) off the line.
     const calc=staffLine.SkyBottomLineCalculator,l=Math.max(0,x0);
     if(s.above){y=Math.min(y??0,-1.2,calc.getSkyLineMinInRange(l,x1)-.6);calc.updateSkyLineInRange(l,x1,y-.6)}
     else{y=Math.max(y??0,5.2,calc.getBottomLineMaxInRange(l,x1)+.6);calc.updateBottomLineInRange(l,x1,y+.6)}
     staffLine.dashes.push({x0,x1,y,dash:s.dash,space:s.space,color:s.color});
    }
   }
  }catch(e){console.error('dashes',e)}
 }
 function draw(engine){
  if(!spans.length)return;
  const svgs=engine.container.querySelectorAll('svg');
  (engine.GraphicSheet?.MusicPages||[]).forEach((page,pageIndex)=>{for(const system of page.MusicSystems)for(const staffLine of system.StaffLines){
   const origin=staffLine.PositionAndShape.AbsolutePosition;
   for(const s of staffLine.dashes||[]){
    const line=document.createElementNS(NS,'line');line.setAttribute('class','dash-line');line.setAttribute('pointer-events','none');
    for(const [k,v] of Object.entries({x1:origin.x+s.x0,x2:origin.x+s.x1,y1:origin.y+s.y,y2:origin.y+s.y,'stroke-width':.13}))line.setAttribute(k,v*UNIT);
    line.setAttribute('stroke-dasharray',s.dash*UNIT+' '+s.space*UNIT);line.setAttribute('stroke',/^#[0-9a-f]{6}$/i.test(s.color||'')?s.color:'#000');
    svgs[pageIndex]?.append(line);
   }
  }});
 }
 return {load,place,draw};
})();
