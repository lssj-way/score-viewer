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
  const word=[...direction.querySelectorAll('direction-type > words')].map(w=>w.textContent).join(' ').replace(/\s+/g,' ').trim(),t=word.toLowerCase();
  if(!word||word.length>45||/^[(（\[]/.test(word))return null;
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
 /* marks: settled tempo marks; lead: the tempo at the start; shapes: read() results with q and measure. */
 function segments(lead,marks,shapes,fermatas,boundaries){
  const k=strength(),finish=boundaries.at(-1),steady=marks.filter(m=>m.q>EPS);
  const ramps=k?shapes.filter(s=>s.ratio&&s.q<finish-EPS):[],backs=k?shapes.filter(s=>s.back):[],holds=k?waits(fermatas):[];
  const note=m=>m.estimated?{word:m.word,note:m.bpm===m.normal?'推定':'手直し'}:{};
  const barAfter=(m,n)=>boundaries[Math.min(m+n,boundaries.length-1)];
  const measureAt=q=>{let m=0;while(m+1<boundaries.length-1&&boundaries[m+1]<=q+EPS)m++;return m};
  const nextOf=(list,q,limit,at='q')=>list.find(e=>e[at]>q+EPS&&e[at]<=limit+EPS);
  // Where a ramp stops, and where the normal tempo is back.
  function limits(r){
   const limit=barAfter(r.measure,r.long?12:4),slower=r.ratio<1;
   const stop=Math.min(...[nextOf(steady,r.q,limit)?.q,nextOf(backs,r.q,limit)?.q,nextOf(ramps.filter(x=>x.ratio<1!==slower),r.q,limit)?.q].filter(q=>q!==undefined));
   const hold=nextOf(holds,r.q,limit,'end');
   if(hold&&hold.start<stop-EPS){
    const end=hold.start>r.q+EPS?hold.start:hold.end,wide=barAfter(measureAt(hold.end-EPS),3);
    const next=[...steady,...backs,...ramps].map(e=>e.q).filter(q=>q>=hold.end-EPS&&q<=wide+EPS).sort((a,b)=>a-b)[0];
    // Notes under the fermata keep the slow tempo; a tempo change inside it comes first.
    const inside=nextOf(steady,hold.start,hold.end-EPS*2);
    return {end,resume:inside?Math.max(end,inside.q):next??hold.end};
   }
   if(stop<Infinity)return {end:stop,resume:stop};
   const end=barAfter(r.measure,r.long?4:2);return {end,resume:end};
  }
  const spans=[];
  for(const r of ramps){
   const last=spans.at(-1),l=limits(r);
   // The same instruction in another part, or "poco rit. … rit.", is one movement.
   if(last&&r.q<last.end-EPS&&last.ratio<1===r.ratio<1){
    if(Math.abs(Math.log(r.ratio))>Math.abs(Math.log(last.ratio))){last.ratio=r.ratio;last.word=r.word}
    if(l.end>last.end){last.end=l.end;last.resume=l.resume}
    continue;
   }
   if(last&&r.q<last.resume-EPS)last.resume=Math.max(last.end,r.q);
   if(!last||r.q>last.end-EPS)spans.push({start:r.q,ratio:r.ratio,word:r.word,...l});
  }
  const pieces=[],put=(q,end,from,to,info)=>{if(end>q+EPS)pieces.push({q,end,from,to,...info})};
  let q=0,base=lead.bpm,info=note(lead),si=0;
  const flat=until=>{for(const m of steady){if(m.q<=q+EPS){if(m.q>q-EPS){base=m.bpm;info=note(m)}continue}if(m.q>=until-EPS)break;put(q,m.q,base,base,info);q=m.q;base=m.bpm;info=note(m)}put(q,until,base,base,info);q=until};
  let current=null;
  for(const s of spans){
   if(s.start>q+EPS){flat(s.start);current=null}
   for(const m of steady)if(Math.abs(m.q-s.start)<=EPS){base=m.bpm;info=note(m);current=null}
   if(backs.some(b=>Math.abs(b.q-s.start)<=EPS))current=null;
   const from=current??base,goal=base*s.ratio**k,to=s.ratio<1?Math.min(from,goal):Math.max(from,goal),about={word:s.word,note:'推定',shaped:true};
   put(s.start,s.end,from,to,about);put(s.end,s.resume,to,to,about);q=s.resume;current=to;
  }
  // The last flat stretch, and everything when there are no ramps.
  flat(Math.max(finish,q));
  if(!pieces.length)pieces.push({q:0,end:finish,from:base,to:base,...info});
  for(const h of holds){
   const i=pieces.findIndex(p=>p.q<h.end-EPS&&p.end>=h.end-EPS);if(i<0)continue;
   const p=pieces[i],a=h.end-HOLD;if(a<=p.q)continue;
   const speed=x=>p.from+(p.to-p.from)*(x-p.q)/(p.end-p.q),slow=speed(h.end);
   const wait=Math.min(4,Math.max(.6,h.length*.8*60/slow))*k;
   pieces.splice(i,1,{...p,end:a,to:speed(a)},{q:a,end:h.end,from:slow,to:slow,wait,word:'フェルマータ',shaped:true},...(p.end>h.end+EPS?[{...p,q:h.end,from:slow}]:[]));
  }
  return pieces;
 }
 return {read,segments,strength};
})();
