/* OSMD draws the title in one line at a fixed size, so a long one is cut off at both sides.
   It is made smaller first; when that is not enough it is also broken into lines. On a phone the
   sheet is wider than the screen, so the title is fitted to the part that shows before scrolling, or kept
   large enough to read when the whole sheet is scaled down (画面幅に合わせる). */
const scoreTitle=(()=>{
 const UNIT=10,SIZE=4,SMALL=2.6,PHONE=2,SCALED=3.4,MARGIN=3,originals=new WeakMap(),centers=new WeakMap();let context=null;
 function widthOf(text,size,family){
  context??=document.createElement('canvas').getContext('2d');context.font=`${size*UNIT}px "${family}"`;return context.measureText(text).width/UNIT;
 }
 // Breaks after spaces and Japanese punctuation or before an opening bracket where possible.
 function wrap(text,fits){
  const lines=[];let line='',good=0;
  for(const c of text){
   if(/[(（〜]/.test(c)&&line)good=line.length;
   if(line&&!fits(line+c)){
    const at=good>line.length*.4?good:line.length;lines.push(line.slice(0,at).trim());line=line.slice(at).trimStart();good=0;
   }
   line+=c;if(/[\s、。・，]/.test(c))good=line.length;
  }
  if(line.trim())lines.push(line.trim());return lines;
 }
 // Called right before every render: the width depends on the window and the zoom.
 function fit(engine){
  const label=engine.Sheet?.Title,rules=engine.EngravingRules,box=engine.container;if(!label?.text||!rules)return;
  if(!originals.has(label))originals.set(label,{text:label.text,bottom:rules.TitleBottomDistance});
  const {text,bottom}=originals.get(label),family=rules.DefaultFontFamily||'Times New Roman';
  label.text=text;rules.SheetTitleHeight=SIZE;rules.TitleBottomDistance=bottom;
  const sheet=box.clientWidth||box.parentElement?.clientWidth||0;let seen=sheet;
  for(let e=box.parentElement;e;e=e.parentElement)if(e.clientWidth)seen=Math.min(seen,e.clientWidth);
  const narrow=seen<sheet-1,scaled=narrow&&document.getElementById('fit-width')?.checked,small=scaled?SCALED:narrow?PHONE:SMALL;if(scaled)seen=sheet;
  const room=seen/engine.Zoom/UNIT-MARGIN*2,width=widthOf(text,SIZE,family);
  if(narrow&&!scaled&&room>10)centers.set(label,seen/engine.Zoom/UNIT/2);else centers.delete(label);
  if(!(room>10)||width<=room)return;
  rules.SheetTitleHeight=Math.max(small,SIZE*room/width*.98);
  if(widthOf(text,rules.SheetTitleHeight,family)<=room)return;
  const lines=wrap(text,t=>widthOf(t,small,family)<=room);
  label.text=lines.join('\n');rules.TitleBottomDistance=bottom+(lines.length-1)*small*1.2;
 }
 // Called after OSMD has put the title in the middle of the whole sheet.
 function place(calculator){
  const sheet=calculator.graphicalMusicSheet,x=centers.get(sheet?.ParentMusicSheet?.Title);
  if(x&&sheet.Title)sheet.Title.PositionAndShape.RelativePosition.x=x;
 }
 return {fit,place};
})();
