/* Tempo words ("Allegro", "Andante sostenuto") without a number. In "楽譜" mode they are played at a
   typical speed, always marked as an estimate, and each one can be corrected in the settings.
   A number written at the same place always wins. */
const tempoWords=(()=>{
 const $=id=>document.getElementById(id),ON='score-viewer-tempo-words',SAVED='score-viewer-tempo-words-v1-';
 // [pattern, quarter notes per minute, also an everyday word]. Longer names come before shorter ones.
 const TERMS=[
  [/^prestissimo\b/,200],[/^presto\b/,180,1],
  [/^all(?:egr|\.)?(?:etto|tto)\b/,112],[/^(?:allegro\b|all\.?[°ºo](?!\p{L})|allo\b)/u,132],
  [/^viva(?:ce|cissimo)\b/,152],[/^vivo\b/,152,1],
  [/^mod(?:erato|\.?to)\b/,96],
  [/^(?:andantino|and\.?no)\b/,84],[/^(?:andante|and\.?te)\b/,76],
  [/^(?:adagio|adagietto|ad[°º])(?!\p{L})/u,66],[/^larghetto\b/,60],[/^lento\b/,54,1],[/^largo\b/,50,1],[/^grave\b/,44,1],
  [/^(?:sehr schnell)(?!\p{L})/u,168,1],[/^(?:schnell|rasch)(?!\p{L})/u,144,1],[/^lebhaft(?!\p{L})/u,132,1],[/^bewegt(?!\p{L})/u,112,1],
  [/^m(?:ä|ae)(?:ß|ss)ig(?!\p{L})/u,92,1],[/^sehr langsam(?!\p{L})/u,46,1],[/^langsam(?!\p{L})/u,56,1],
  [/^modéré(?!\p{L})/u,92,1],[/^(?:vif|animé)(?!\p{L})/u,144,1],[/^(?:lent|lentement)(?!\p{L})/u,54,1]
 ];
 // Words that may stand before the tempo word: "Meno, quasi Andantino", "Ziemlich langsam".
 const BEFORE=/^(?:un|po'?|poco|più|piu|meno|molto|assai|non|troppo|tanto|quasi|ma|tempo|di|sempre|sehr|ziemlich|nicht|zu|etwas|recht|assez|très|peu|plus|moins|very|molto)(?!\p{L})[\s,.]*/u;
 const PRIMO=/^(?:i|1|primo|1mo)[.°º]?\s*tempo\b|^tempo\s*(?:i|1|1mo|primo)(?![\p{L}\d])/u;
 // Common pairs that change the speed clearly.
 const PAIRS=[[/^all.*\bmoderato\b/,116],[/^all.*\b(?:non|ma)\b.*\btroppo\b/,120],[/^all.*\bviv(?:o|ace)\b/,152],[/^and.*\bsost/,69]];
 function guess(raw){
  const text=raw.replace(/\s+/g,' ').trim();
  // Stage directions are long or in parentheses; a text with its own "= 132" needs no estimate.
  if(!text||text.length>45||/^[(（\[]/.test(text)||/[=＝]\s*\d/.test(text))return null;
  const lower=text.toLowerCase();if(PRIMO.test(lower))return {word:text,previous:true};
  for(let rest=lower;rest;){
   const term=TERMS.find(([re])=>re.test(rest));
   if(term){
    // A lower-case "presto" or "largo" is usually an instruction to the singer, not a tempo.
    if(term[2]&&!/^\p{Lu}/u.test(text))return null;
    return {word:text,bpm:PAIRS.find(([re])=>re.test(rest))?.[1]||term[1]};
   }
   const skip=rest.match(BEFORE);if(!skip)return null;rest=rest.slice(skip[0].length);
  }
  return null;
 }
 const wordsOf=direction=>guess([...direction.querySelectorAll('direction-type > words')].map(w=>w.textContent).join(' '));
 let edits={},store='';
 const enabled=()=>$('tempo-words').checked;
 const keyOf=m=>(m.measure+1)+'|'+m.word;
 // marks: sorted {q, measure, bpm} and {q, measure, guess}. Returns one tempo per place, numbers first.
 function settle(marks){
  const numbers=marks.filter(m=>m.bpm),result=[];
  for(const m of marks){
   if(result.some(r=>Math.abs(r.q-m.q)<1e-6))continue;
   if(m.bpm){result.push(m);continue}
   if(numbers.some(n=>n.measure===m.measure&&Math.abs(n.q-m.q)<=1))continue;
   // "Tempo I" goes back to the speed before the last change.
   let normal=m.guess.bpm;
   if(m.guess.previous){const now=result.at(-1),before=result.findLast(r=>r.bpm!==now.bpm);if(!before)continue;normal=before.bpm}
   const e={q:m.q,measure:m.measure,word:m.guess.word,estimated:true,normal};
   e.bpm=edits[keyOf(e)]||normal;result.push(e);
  }
  return result;
 }
 function list(){
  const host=$('tempo-word-list');host.replaceChildren();
  if(!scoreXML){host.textContent='楽譜を開くと、見つかった言葉がここに並びます。';return}
  const found=musicTimeline(scoreXML,true).tempos.filter(t=>t.estimated);
  if(!found.length){host.textContent='数値のない速度の言葉は、この楽譜にはありません。';return}
  for(const t of found){
   const row=document.createElement('label'),input=document.createElement('input'),bar=measureLabels.label(t.measure);
   row.className='tempo-word';input.type='number';input.min=20;input.max=300;input.inputMode='numeric';input.value=t.bpm;
   row.append(`${t.measure+1}小節${bar!==String(t.measure+1)?'（'+bar+'）':''} ${t.word} ♩＝`,input,t.bpm===t.normal?' 推定':' 手直し済み');
   input.onchange=()=>{
    const v=Number(input.value);
    if(input.value!==''&&(!Number.isFinite(v)||v<20||v>300)){input.value=t.bpm;return}
    if(input.value===''||v===t.normal)delete edits[keyOf(t)];else edits[keyOf(t)]=v;
    save();
   };
   host.append(row);
  }
  const reset=document.createElement('button');reset.type='button';reset.textContent='すべて推定の速さに戻す';reset.disabled=!Object.keys(edits).length;
  reset.onclick=()=>{edits={};save()};host.append(reset);
 }
 function save(){
  try{if(Object.keys(edits).length)localStorage.setItem(store,JSON.stringify(edits));else localStorage.removeItem(store)}catch{}
  changed();list();
 }
 const changed=()=>{if(playing)stopPlayback('速度を変更したため停止しました')};
 // Corrections are kept by file name, so they survive a new version of the same score.
 function load(){
  store=SAVED+scoreFilename;edits={};
  try{const v=JSON.parse(localStorage.getItem(store));for(const k in v||{})if(v[k]>=20&&v[k]<=300)edits[k]=Number(v[k])}catch{}
  list();
 }
 try{const v=localStorage.getItem(ON);if(v!==null)$('tempo-words').checked=v==='1'}catch{}
 $('tempo-words').addEventListener('change',()=>{try{localStorage.setItem(ON,enabled()?'1':'0')}catch{}changed()});
 if(!scoreXML)list();
 return {wordsOf,settle,load,enabled,guess};
})();
