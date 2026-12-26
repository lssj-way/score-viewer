/* Tap "rit.", "accel." … or a fermata in the score to choose how it is played. The choices are kept
   on this device by file name; the calculation itself is in tempo-shape.js. */
const tempoEdit=(()=>{
 const $=id=>document.getElementById(id),SAVED='score-viewer-tempo-edits-v1-',NEAR=.26;
 let edits={},store='',cache={xml:null},fermatas=[],painting=0;
 const words=new Map(); // <text> element -> {measure, position, text}
 const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e};
 const manual=()=>Number($('bpm').value);
 function timeline(){
  if(cache.xml!==scoreXML||cache.words!==tempoWords.enabled())cache={xml:scoreXML,words:tempoWords.enabled(),data:musicTimeline(scoreXML)};
  return cache.data;
 }
 // Remembers where every gradual tempo word and fermata of a drawn score stands.
 function index(engine){
  for(const t of words.keys())if(!t.isConnected)words.delete(t);
  fermatas=fermatas.filter(f=>f.node.isConnected);
  const sheet=engine.Sheet,source=sheet?.SourceMeasures||[],offset=engine.measureOffset||0;
  const bar=t=>{let i=source.length-1;while(i>0&&source[i].AbsoluteTimestamp.RealValue>t+1e-6)i--;return i};
  for(const page of engine.GraphicSheet?.MusicPages||[])for(const system of page.MusicSystems)for(const line of system.StaffLines){
   for(const e of line.AbstractExpressions){
    const node=e.Label?.SVGNode?.querySelector?.('text'),text=node?.textContent.trim();if(!text||!tempoShape.gradual(text))continue;
    const time=(e.sourceMultiExpression||e.SourceExpression?.ParentMultiTempoExpression||e.SourceExpression?.ParentMultiExpression)?.AbsoluteTimestamp?.RealValue;if(!(time>=0))continue;
    const i=bar(time);const info={measure:i+offset,position:(time-source[i].AbsoluteTimestamp.RealValue)*4,text};
    // OSMD sometimes draws a word twice in the same place; a tap may land on either copy.
    for(const t of node.closest('.staffline')?.querySelectorAll('text')||[node])if(t===node||t.textContent.trim()===text&&t.getAttribute('x')===node.getAttribute('x')&&t.getAttribute('y')===node.getAttribute('y')){words.set(t,info);t.classList.add('tempo-mark')}
   }
   for(const m of line.Measures)for(const entry of m.staffEntries)for(const voice of entry.graphicalVoiceEntries){
    const note=voice.vfStaveNote;
    for(const mark of note?.modifiers||[])if(/^a@[au]$/.test(mark.type||''))try{
     // VexFlow does not say which path is the fermata: draw it once more, find its twin, drop the copy.
     const parent=mark.context.parent,before=parent.lastElementChild;mark.draw();
     const copy=parent.lastElementChild;if(copy===before)continue;const d=copy.getAttribute('d');copy.remove();
     const node=[...note.attrs?.el?.querySelectorAll('path')||[]].find(p=>p.getAttribute('d')===d);if(!node)continue;
     node.classList.add('tempo-mark');
     fermatas.push({node,part:sheet.Instruments.indexOf(m.ParentStaff.ParentInstrument),measure:source.indexOf(m.parentSourceMeasure)+offset,position:entry.relInMeasureTimestamp.RealValue*4});
    }catch(e){console.error('fermata',e)}
   }
  }
  clearTimeout(painting);painting=setTimeout(paint,50);
 }
 // OSMD may join two directions at one place into one text, so either may contain the other.
 const shapeOf=(info,tl)=>tl.shapes.filter(s=>s.ratio&&s.measure===info.measure&&Math.abs(s.position-info.position)<NEAR&&(s.word.includes(info.text)||info.text.includes(s.word))).sort((a,b)=>Math.abs(a.position-info.position)-Math.abs(b.position-info.position))[0];
 const spanOf=(info,tl,tempo)=>{const s=shapeOf(info,tl),id=s&&tempoShape.idOf(s);return id&&tempo.spans.find(x=>x.members.includes(id))};
 const holdOf=(f,tl,tempo)=>{
  const mine=tl.fermatas.filter(x=>x.measure===f.measure&&Math.abs(x.at-f.position)<NEAR).sort((a,b)=>(a.part!==f.part)-(b.part!==f.part))[0];
  return mine&&tempo.holds.find(h=>h.end>mine.start+1e-6&&h.end<=mine.end+1e-6);
 };
 function paint(){
  const any=Object.keys(edits).length>0&&!!scoreXML;let tl,tempo;if(any){tl=timeline();tempo=scoreTempo(tl,manual())}
  const mark=(node,x)=>node.classList.toggle('tempo-edited',!!x&&Object.keys(x.edit).length>0);
  for(const [node,info] of words)mark(node,any&&spanOf(info,tl,tempo));
  for(const f of fermatas)mark(f.node,any&&holdOf(f,tl,tempo));
  const n=Object.keys(edits).length,reset=$('tempo-edit-reset');reset.disabled=!n;reset.textContent=n?`記号ごとの手直しをすべて自動に戻す（${n}か所）`:'記号ごとの手直しはありません';
 }
 function change(id,values){
  const next={...edits[id],...values};for(const k in next)if(next[k]===undefined)delete next[k];
  if(Object.keys(next).length)edits[id]=next;else delete edits[id];save();
 }
 function save(){
  try{if(Object.keys(edits).length)localStorage.setItem(store,JSON.stringify(edits));else localStorage.removeItem(store)}catch{}
  if(playing)stopPlayback('速度を変更したため停止しました');paint();
 }
 // "47小節の2拍目まで", "47小節の終わりまで"
 function until(q,tl){
  const B=tl.boundaries;let m=0;while(m+1<B.length-1&&B[m+1]<q-1e-6)m++;
  const label=measureLabels.label(m),name=(m+1)+'小節'+(label!==String(m+1)?'（'+label+'）':'');
  if(Math.abs(B[m+1]-q)<1e-6)return name+'の終わりまで';
  const beat=(q-B[m])*(tl.meters[m]?.beatType||4)/4,whole=Math.abs(beat-Math.round(beat))<1e-6;
  return name+(whole?`の${Math.round(beat)}拍目まで`:`の${Math.floor(beat)+1}拍目の途中まで`);
 }
 // Every beat of the first two bars, then the ends of the next bars, up to the next tempo change.
 function ends(span,tl){
  const B=tl.boundaries,list=[],last=B.length-2;
  for(let m=span.measure;m<=Math.min(span.measure+8,last);m++){
   if(m<span.measure+2){const step=4/(tl.meters[m]?.beatType||4);for(let q=B[m]+step;q<B[m+1]-1e-6;q+=step)list.push([m,q-B[m]])}
   list.push([m,B[m+1]-B[m]]);
  }
  return list.map(([measure,position])=>({measure,position:+position.toFixed(4),q:B[measure]+position})).filter(e=>e.q>span.start+.2&&e.q<=span.stop+1e-6);
 }
 function row(label,options,value,onchange){
  const box=el('label','tempo-edit-row',label+' '),select=el('select');
  for(const [v,text] of options){const o=el('option','',text);o.value=v;select.append(o)}
  select.value=value;select.onchange=()=>onchange(select.value);box.append(select);return box;
 }
 function buttons(box,bars,edited,reset){
  const line=el('div','tempo-edit-buttons'),play=el('button','','▶ ここを試聴'),back=el('button','','自動に戻す');play.type=back.type='button';
  play.onclick=()=>playScore({from:Math.max(1,bars[0]),to:Math.min(total,bars[1])});
  back.disabled=!edited;back.onclick=reset;line.append(play,back);box.append(line);
  if($('tempo-mode').value!=='score'){
   const b=el('button','','テンポを「楽譜」に切り替える');b.type='button';
   b.onclick=()=>{$('tempo-mode').value='score';$('tempo-mode').dispatchEvent(new Event('change'));b.parentNode.remove()};
   const p=el('div','tempo-edit-note','今は「指定」（一定の速さ）なので、この設定は使われません。 ');p.append(b);box.append(p);
  }
 }
 const off='「設定」の「rit.・accel.・フェルマータの効き具合」が「なし」なので、一定の速さで再生します。';
 const barOf=(q,tl)=>{let m=0;while(m+1<tl.boundaries.length-1&&tl.boundaries[m+1]<=q+1e-6)m++;return m+1};
 function rampPanel(info){
  if(!scoreXML)return null;const tl=timeline();if(!shapeOf(info,tl))return null;
  const box=el('div','tempo-edit');
  const draw=()=>{
   box.replaceChildren(el('div','tempo-edit-title','速さの変わり方'));
   if(!tempoShape.strength()){box.append(el('div','tempo-edit-note',off));return}
   const span=spanOf(info,tl,scoreTempo(tl,manual()));if(!span){box.append(el('div','tempo-edit-note','ここでは速さは変わりません。'));return}
   const {id,edit}=span,set=v=>{change(id,v);draw()};
   const other={...edits};other[id]={...edit};delete other[id].end;
   const auto=scoreTempo(tl,manual(),other).spans.find(x=>x.id===id)||span;
   const a=Math.round(span.from),z=Math.round(span.to);
   box.append(el('div','tempo-edit-now',`${span.word}　♩＝${a}${a!==z?'→'+z:'（変わらない）'}　${until(span.end,tl)}`));
   box.append(row('変化の大きさ',[['','自動'],['none','変えない'],['light','控えめ'],['normal','標準'],['strong','大きめ']],edit.amount||'',v=>set({amount:v||undefined})));
   box.append(row('変化の仕方',[['','均等に'],['late','最後に大きく'],['now','すぐに']],edit.curve||'',v=>set({curve:v||undefined})));
   const list=ends(auto,tl),key=e=>e.measure+'|'+e.position,now=edit.end?key(edit.end):'';
   if(edit.end&&!list.some(e=>key(e)===now))list.unshift({...edit.end,q:tl.boundaries[edit.end.measure]+edit.end.position});
   box.append(row('どこまで',[['',`自動（${auto.written?'楽譜の破線':'推定'}：${until(auto.end,tl)}）`],...list.map(e=>[key(e),until(e.q,tl)])],now,v=>{const e=list.find(e=>key(e)===v);set({end:e?{measure:e.measure,position:e.position}:undefined})}));
   box.append(el('div','tempo-edit-note','そのあとは「a tempo」などまでその速さを保ち、近くになければ元の速さに戻ります。'));
   buttons(box,[barOf(span.start,tl)-1,barOf(span.resume,tl)],Object.keys(edit).length,()=>{delete edits[id];save();draw()});
  };
  draw();return box;
 }
 function fermataPanel(f){
  const tl=timeline(),box=el('div','tempo-edit');
  const draw=()=>{
   box.replaceChildren();
   if(!tempoShape.strength()){box.append(el('div','tempo-edit-note',off));return}
   const hold=holdOf(f,tl,scoreTempo(tl,manual()));if(!hold){box.append(el('div','tempo-edit-note','ここでは待ちません。'));return}
   const {id,edit}=hold;
   box.append(el('div','tempo-edit-now',hold.wait?`書かれた長さのあと、約${hold.wait.toFixed(1)}秒のばします`:'のばしません'));
   box.append(row('待つ長さ',[['','自動'],['none','のばさない'],['short','短め'],['normal','標準'],['long','長め'],['longer','とても長め']],edit.wait||'',v=>{change(id,{wait:v||undefined});draw()}));
   buttons(box,[barOf(hold.start,tl)-1,barOf(hold.end,tl)],Object.keys(edit).length,()=>{delete edits[id];save();draw()});
  };
  draw();return box;
 }
 // The fermata under a screen point; exact says the point is on the sign itself.
 function fermataAt(x,y){
  if(!scoreXML)return null;const pad=matchMedia('(pointer: coarse)').matches?16:8;let best=null,near=Infinity;
  for(const f of fermatas){
   const r=f.node.getBoundingClientRect();if(!r.width)continue;
   const dx=Math.max(r.left-x,0,x-r.right),dy=Math.max(r.top-y,0,y-r.bottom);if(dx>pad||dy>pad)continue;
   const d=dx*dx+dy*dy;if(d<near){near=d;best=f}
  }
  return best&&{node:best.node,exact:near===0,panel:()=>fermataPanel(best)};
 }
 function load(){
  store=SAVED+scoreFilename;edits={};
  try{const v=JSON.parse(localStorage.getItem(store));if(v&&typeof v==='object')for(const k in v)if(v[k]&&typeof v[k]==='object')edits[k]=v[k]}catch{}
  paint();
 }
 $('tempo-edit-reset').onclick=()=>{edits={};save()};paint();
 return {index,load,edits:()=>edits,panel:text=>words.has(text)?rampPanel(words.get(text)):null,fermataAt};
})();
