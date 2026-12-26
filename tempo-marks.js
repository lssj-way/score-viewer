/* Metronome marks ("♩ = 60") next to tempo words. OSMD 1.9.2 draws a metronome mark at a fixed
   place above the bar and does not look at the words there, so "With love (♩ = 42)" ended up as two
   layers on top of each other. The mark is moved to the right of its words, on the same baseline. */
const tempoMarks=(()=>{
 const UNIT=10,GAP=.8,BASE=.4; // BASE: OSMD puts the baseline of a label this much above its position
 let marks=[],measureContext=null;
 // OSMD keeps neither parentheses="yes" nor which words share a <direction> with the mark.
 // Both are appended to <beat-unit> in the display XML and taken off again in create().
 function prepare(d){
  for(const m of d.querySelectorAll('direction > direction-type > metronome')){
   const unit=m.querySelector(':scope > beat-unit');if(!unit||!m.querySelector(':scope > per-minute'))continue;
   const words=[...m.closest('direction').querySelectorAll('direction-type > words')].some(w=>w.textContent.trim());
   unit.textContent=unit.textContent.trim()+(m.getAttribute('parentheses')==='yes'?'|p':'')+(words?'|w':'');
  }
 }
 const stavesOf=calc=>calc.graphicalMusicSheet.MeasureList.flat().filter(Boolean);
 function reset(){marks=[]}
 // Wraps createMetronomeMark for one tempo expression.
 function create(calculator,original,expression){
  const [unit,...flags]=String(expression.beatUnit||'').split('|'),kept=expression.beatUnit;
  const before=new Set(stavesOf(calculator).filter(m=>m.hasMetronomeMark));
  // OSMD puts the mark on the first staff even when that part is left out here, and it disappeared.
  const source=expression.ParentMultiTempoExpression?.SourceMeasureParent,row=calculator.graphicalMusicSheet.MeasureList.find(r=>r?.some(m=>m?.parentSourceMeasure===source))||[];
  const shown=m=>m?.ParentStaffLine?.Measures?.length>0,number=expression.StaffNumber,first=row.findIndex(shown);
  if(kept)expression.beatUnit=unit;
  if(first>=0&&!shown(row[Math.max(number-1,0)]))expression.StaffNumber=first+1;
  try{original.call(calculator,expression)}finally{expression.beatUnit=kept;expression.StaffNumber=number}
  const measure=stavesOf(calculator).find(m=>m.hasMetronomeMark&&!before.has(m));if(!measure)return;
  const mark=measure.getVFStave().getModifiers().slice(-1)[0];
  // VexFlow writes the parentheses only after a name; a blank one is enough.
  if(flags.includes('p'))mark.tempo.name=' ';
  marks.push({measure,mark,joined:flags.includes('w'),time:expression.ParentMultiTempoExpression.AbsoluteTimestamp.RealValue});
 }
 function widthOf(mark){
  measureContext??=document.createElement('canvas').getContext('2d');
  const text=(s,weight)=>{measureContext.font=`${weight} ${mark.font.size}pt ${mark.font.family}`;return measureContext.measureText(s).width};
  const {name,bpm,dots,duration}=mark.tempo,flag=/^(8|16|32|64)/.test(duration)?8:0;
  return ((name?text(name,'bold')+text(' (','normal'):0)+17+flag+(dots||0)*5+text(' = '+bpm+(name?')':''),'normal'))/UNIT;
 }
 const timeOf=e=>(e.sourceMultiExpression||e.SourceExpression?.ParentMultiTempoExpression||e.SourceExpression?.ParentMultiExpression)?.AbsoluteTimestamp?.RealValue;
 // Called once all words are placed and before lyrics and staff distances.
 function place(calculator){
  for(const {measure,mark,joined,time} of marks)try{
   const line=measure.ParentStaffLine;if(!line)continue;
   const stave=measure.getVFStave(),width=widthOf(mark),left=measure.PositionAndShape.RelativePosition.x,sky=line.SkyBottomLineCalculator;
   const x0=left+(measure.beginInstructionsWidth||0)+mark.shift_x/UNIT,y0=(stave.getYForTopText(1)+mark.shift_y-stave.getYForLine(0))/UNIT;
   const labels=line.AbstractExpressions.filter(e=>e.Label?.Label?.text?.trim()).map(e=>{
    const p=e.Label.PositionAndShape,at=p.RelativePosition;
    return {e,p,left:at.x+p.BorderLeft,right:at.x+p.BorderRight,top:at.y+p.BorderTop,bottom:at.y+p.BorderBottom,same:Math.abs(timeOf(e)-time)<1e-6};
   }).filter(b=>b.bottom<1);
   const tempoWord=b=>b.e.SourceExpression?.ParentMultiTempoExpression||[1,3].includes(b.e.Label.Label.fontStyle);
   const partner=labels.filter(b=>b.same&&(joined||tempoWord(b))).sort((a,b)=>b.right-a.right)[0];
   const end=line.PositionAndShape.Size.width;
   let x,y;
   if(partner&&partner.right+GAP+width<=end){
    x=partner.right+GAP;
    // Words and mark share one baseline; both go up if notes are in the way of the mark.
    y=Math.min(partner.p.RelativePosition.y,sky.getSkyLineMinInRange(x,x+width));
    if(y<partner.p.RelativePosition.y-1e-6){partner.p.RelativePosition.y=y;sky.updateSkyLineInRange(partner.left,partner.right,y+partner.p.BorderTop)}
    y-=BASE;
   }else if(partner||labels.some(b=>b.left<x0+width&&b.right>x0&&b.top<y0&&b.bottom>y0-2)){
    // No room beside the words, or words that belong to something else: above them.
    x=Math.max(0,Math.min(partner?partner.left:x0,end-width));y=sky.getSkyLineMinInRange(x,x+width)-.5;
   }else continue;
   sky.updateSkyLineInRange(x,x+width,y-2.6);
   const draw=mark.draw;
   mark.draw=function(st){this.shift_y=0;this.shift_y=st.getYForLine(0)+y*UNIT-st.getYForTopText(1);return draw.call(this,st,st.getX()+(x-left)*UNIT-this.x-this.shift_x)};
  }catch(e){console.error('tempo mark',e)}
 }
 return {prepare,reset,create,place};
})();
