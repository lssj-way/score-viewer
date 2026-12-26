/* Gradual tempo changes (rit., rall., accel. …) and fermatas for the "楽譜" tempo mode.
   Everything here is an estimate; the select "tempo-shape" sets how strong it is, or turns it off.
   tempoShape.segments() turns the tempo marks into pieces {q, end, from, to} (quarter notes per
   minute, linear in the score position); tempoPlan() in playback.js reads time from them. */
const tempoShape=(()=>{
 const control=document.getElementById('tempo-shape'),KEY='score-viewer-tempo-shape',EPS=1e-6;
 // A fermata is a wait squeezed into the last moment of its note, so that every note ending there is
 // held, notes before it keep their speed, and the time map stays continuous.
 const HOLD=1e-3;
 try{const v=localStorage.getItem(KEY);if([...control.options].some(o=>o.value===v))control.value=v}catch{}
 control.addEventListener('change',()=>{try{localStorage.setItem(KEY,control.value)}catch{}if(playing)stopPlayback('速度を変更したため停止しました')});
 const strength=()=>({none:0,light:.5,normal:1,strong:1.5})[control.value]??1;
 const RETURN=/(?:^|[\s,])(?:a|in)\s+tempo(?!\p{L})|(?:^|\s)tempo\s*(?:i|1|1mo|primo)(?![\p{L}\d])|^(?:i|1)[.°º]?\s*tempo\b|au mouvement|im zeitma/u;
 const WORDS=[
  [/(?<!\p{L})all?arg(?:ando|are|\.|:|$)/u,.65],
  [/(?<!\p{L})(?:rit(?:ard|en|\.|:|\s|,|$)|rall(?:ent|\.|:|\s|,|$)|trattenendo|trattenuto|zurückhalt|retenu|en retenant|cédez)/u,.7],
  [/(?<!\p{L})(?:accel|affrett(?:ando|\.|:)|string(?:endo|\.|:)|incalz(?:ando|\.|:)|beschleunig|drängend|en pressant|serrez)/u,1.25]
 ];
 const SLIGHT=/(?<!\p{L})(?:poco|un p[oòó]['’]?|etwas|un peu)(?!\p{L})/u,MUCH=/(?<!\p{L})(?:molto|assai|sehr|très)(?!\p{L})/u,LONG=/poco a poco|nach und nach|peu à peu/u;
 function read(direction){
  const word=[...direction.querySelectorAll('direction-type > words')].map(w=>w.textContent).join(' ').replace(/\s+/g,' ').trim();
  // "(rapido) cresc. e affrett.": only what follows the remark counts.
  const t=word.toLowerCase().replace(/^[(（\[][^)）\]]*[)）\]]\s*/,'');
  if(!t||word.length>45||/^[(（\[]/.test(t))return null;
  const found=WORDS.find(([re])=>re.test(t)),long=LONG.test(t),back=RETURN.test(t);
  if(!found)return back?{back}:null;
  let ratio=found[1];const near=t.replace(LONG,'');
  if(SLIGHT.test(near))ratio=ratio<1?.85:1.12;else if(MUCH.test(near))ratio=ratio<1?.55:1.4;
  return {back,word,ratio,long};
 }
 // Fermatas that sound together are one wait. It comes at the end of the shortest of them: longer
 // notes are still sounding there, so every note with a fermata is held at least once.
 function waits(list){
  const result=[];
  for(const f of [...list].sort((a,b)=>a.end-b.end||b.start-a.start)){
   const last=result.at(-1);
   if(!last||f.start>=last.end-EPS)result.push({start:f.start,end:f.end,length:f.end-f.start});
  }
  return result;
 }
 // One key per written mark, so that corrections survive a new version of the score where possible.
 const idOf=r=>`${r.measure+1}|${+r.position.toFixed(3)}|${r.word}`,waitId=(q,m,boundaries)=>`${m+1}|${+(q-boundaries[m]).toFixed(3)}|fermata`;
 const AMOUNT={none:0,light:.5,normal:1,strong:1.5},WAIT={none:0,short:.5,normal:1,long:2,longer:3};
 /* marks: settled tempo marks; lead: the tempo at the start; shapes: read() results with q, measure
    and, where the score has a dashed line or bracket, its end as "range". edits: corrections by id:
    {amount, curve, end:{measure, position}} for ramps and {wait} for fermatas.
    The result also carries .spans and .holds for the editor. */
 function segments(lead,marks,shapes,fermatas,boundaries,edits={}){
  const k=strength(),finish=boundaries.at(-1),steady=marks.filter(m=>m.q>EPS);
  const ramps=k?shapes.filter(s=>s.ratio&&s.q<finish-EPS):[],backs=k?shapes.filter(s=>s.back):[],holds=k?waits(fermatas):[];
  const note=m=>m.estimated?{word:m.word,note:m.bpm===m.normal?'推定':'手直し'}:{};
  const barAfter=(m,n)=>boundaries[Math.min(m+n,boundaries.length-1)];
  const measureAt=q=>{let m=0;while(m+1<boundaries.length-1&&boundaries[m+1]<=q+EPS)m++;return m};
  const nextOf=(list,q,limit,at='q')=>list.find(e=>e[at]>q+EPS&&e[at]<=limit+EPS);
  const first=(...lists)=>q=>Math.min(...lists.flat().map(e=>e.q).filter(x=>x>=q-EPS));
  const restore=first(steady,backs),again=first(ramps);
  // Where a ramp stops, and where the normal tempo is back. "given" is an end that is written in
  // the score or chosen by the user; without one the end is estimated.
  function limits(r,given){
   const limit=Math.max(barAfter(r.measure,r.long?12:4),given??0),slower=r.ratio<1;
   const stop=Math.min(...[nextOf(steady,r.q,limit)?.q,nextOf(backs,r.q,limit)?.q,nextOf(ramps.filter(x=>x.ratio<1!==slower),r.q,limit)?.q].filter(q=>q!==undefined));
   if(given!==undefined){
    const end=Math.min(given,stop,finish);if(end===stop)return {end,resume:stop,stop};
    // The reached tempo lasts through a fermata at the end, then until "a tempo" if one is near.
    const hold=holds.find(h=>h.end>end+EPS&&h.start<=end+1+EPS&&h.end<=stop+EPS);let resume=hold?hold.end:end;
    const m=measureAt(resume-EPS),back=restore(resume),next=again(Math.max(resume,r.q+EPS*2)),bar=barAfter(m,1);
    if(back<=barAfter(m,4)+EPS)resume=Math.min(back,next);else if(next<=bar+EPS)resume=next;else if(bar-resume<=1+EPS)resume=bar;
    return {end,resume,stop};
   }
   const hold=nextOf(holds,r.q,limit,'end');
   if(hold&&hold.start<stop-EPS){
    const end=hold.start>r.q+EPS?hold.start:hold.end,wide=barAfter(measureAt(hold.end-EPS),3);
    const next=[...steady,...backs,...ramps].map(e=>e.q).filter(q=>q>=hold.end-EPS&&q<=wide+EPS).sort((a,b)=>a-b)[0];
    // Notes under the fermata keep the slow tempo; a tempo change inside it comes first.
    const inside=nextOf(steady,hold.start,hold.end-EPS*2);
    return {end,resume:inside?Math.max(end,inside.q):next??hold.end,stop};
   }
   if(stop<Infinity)return {end:stop,resume:stop,stop};
   const end=barAfter(r.measure,r.long?4:2);return {end,resume:end,stop};
  }
  const spans=[];
  for(const r of ramps){
   const id=idOf(r),last=spans.at(-1),range=r.range>r.q+.25?r.range:undefined,slower=r.ratio<1;
   // The same instruction in another part, or "poco rit. … rit.", is one movement.
   if(last&&r.q<last.end-EPS&&last.slower===slower){
    last.members.push(id);
    if(Math.abs(Math.log(r.ratio))>Math.abs(Math.log(last.ratio))){last.ratio=r.ratio;last.word=r.word}
    // A written end beats an estimated one; of several written ends the last counts.
    if(last.chosen||last.written&&!range)continue;
    const l=limits(r,range);
    if(l.end>last.end||range&&!last.written)Object.assign(last,l,{written:!!range});
    continue;
   }
   const edit=edits[id]||{},chosen=edit.end&&boundaries[edit.end.measure]+edit.end.position;
   const own=chosen>r.q+EPS,l=limits(r,own?chosen:range);
   if(last&&r.q<last.resume-EPS)last.resume=Math.max(last.end,r.q);
   if(!last||r.q>last.end-EPS)spans.push({id,members:[id],measure:r.measure,start:r.q,slower,ratio:r.ratio,word:r.word,edit,chosen:own,written:!own&&!!range,...l});
  }
  const pieces=[],put=(q,end,from,to,info)=>{if(end>q+EPS)pieces.push({q,end,from,to,...info})};
  let q=0,base=lead.bpm,info=note(lead);
  const flat=until=>{for(const m of steady){if(m.q<=q+EPS){if(m.q>q-EPS){base=m.bpm;info=note(m)}continue}if(m.q>=until-EPS)break;put(q,m.q,base,base,info);q=m.q;base=m.bpm;info=note(m)}put(q,until,base,base,info);q=until};
  let current=null;
  for(const s of spans){
   if(s.start>q+EPS){flat(s.start);current=null}
   for(const m of steady)if(Math.abs(m.q-s.start)<=EPS){base=m.bpm;info=note(m);current=null}
   if(backs.some(b=>Math.abs(b.q-s.start)<=EPS))current=null;
   const from=current??base,goal=base*s.ratio**(AMOUNT[s.edit.amount]??k),to=s.slower?Math.min(from,goal):Math.max(from,goal);
   const about={word:s.word,note:Object.keys(s.edit).length?'手直し':'推定',shaped:true,show:[from,to]};
   if(s.edit.curve==='now')put(s.start,s.end,to,to,{...about,show:[to,to]});
   else if(s.edit.curve==='late'){
    // Mostly near the end: a curve made of short straight pieces.
    const n=12,at=i=>s.start+(s.end-s.start)*i/n,speed=i=>from+(to-from)*(i/n)**2.5;
    for(let i=0;i<n;i++)put(at(i),at(i+1),speed(i),speed(i+1),about);
   }else put(s.start,s.end,from,to,about);
   put(s.end,s.resume,to,to,{...about,show:[to,to]});q=s.resume;current=to;s.from=from;s.to=to;
  }
  // The last flat stretch, and everything when there are no ramps.
  flat(Math.max(finish,q));
  if(!pieces.length)pieces.push({q:0,end:finish,from:base,to:base,...info});
  for(const h of holds){
   h.measure=measureAt(h.end-EPS);h.id=waitId(h.end,h.measure,boundaries);h.edit=edits[h.id]||{};h.wait=0;
   const i=pieces.findIndex(p=>p.q<h.end-EPS&&p.end>=h.end-EPS);if(i<0)continue;
   const p=pieces[i],a=h.end-HOLD;if(a<=p.q)continue;
   const speed=x=>p.from+(p.to-p.from)*(x-p.q)/(p.end-p.q),slow=speed(h.end);
   h.wait=Math.min(4,Math.max(.6,h.length*.8*60/slow))*(WAIT[h.edit.wait]??k);if(!h.wait)continue;
   pieces.splice(i,1,{...p,end:a,to:speed(a)},{q:a,end:h.end,from:slow,to:slow,wait:h.wait,word:'フェルマータ',shaped:true},...(p.end>h.end+EPS?[{...p,q:h.end,from:slow}]:[]));
  }
  return Object.assign(pieces,{spans,holds});
 }
 // A text that is drawn in one piece of a longer instruction also counts.
 const gradual=text=>{const t=text.toLowerCase();return WORDS.some(([re])=>re.test(t))};
 return {read,segments,strength,idOf,gradual};
})();
