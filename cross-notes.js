/* Notes with an x notehead (laughs, shouts, speech): the rhythm is played, never a pitch.
   Both playback and MP3 export go through crossNotes.schedule. */
const crossNotes=(()=>{
 const control=document.getElementById('cross-sound'),KEY='score-viewer-cross-sound';
 try{const v=localStorage.getItem(KEY);if([...control.options].some(o=>o.value===v))control.value=v}catch{}
 control.addEventListener('change',()=>{try{localStorage.setItem(KEY,control.value)}catch{}});
 const is=note=>note.querySelector(':scope > notehead')?.textContent.trim().toLowerCase()==='x';
 const buffers=new WeakMap();
 function noiseBuffer(context){
  let b=buffers.get(context);
  if(!b){b=context.createBuffer(1,context.sampleRate*2,context.sampleRate);const d=b.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=Math.random()*2-1;buffers.set(context,b)}
  return b;
 }
 // Parts with the piano tone are quieter than sung tones, so their x notes are too.
 const LEVEL={noise:{piano:.45,sung:.8},click:{piano:.3,sung:.6}};
 function schedule(context,destination,at,duration,tone,track=true){
  const mode=control.value;if(mode==='none')return;
  const level=LEVEL[mode][tone==='piano'?'piano':'sung'],gain=context.createGain(),g=gain.gain;
  let source,last=gain,length;
  g.setValueAtTime(0,at);
  if(mode==='click'){
   // Lower than the metronome's tick, with a falling pitch so that no note is heard.
   length=Math.min(duration,.05);source=context.createOscillator();source.type='triangle';
   source.frequency.setValueAtTime(900,at);source.frequency.exponentialRampToValueAtTime(300,at+length);
   g.linearRampToValueAtTime(level,at+Math.min(.002,length/4));g.exponentialRampToValueAtTime(level*.001,at+length);
   source.connect(gain);
  }else{
   // A percussive burst, then a faint breath for the rest of the note so its length is heard.
   length=duration;source=context.createBufferSource();source.buffer=noiseBuffer(context);source.loop=true;
   const attack=Math.min(.004,length/8),burst=Math.min(.09,length*.6),release=Math.min(.03,length*.2);
   g.linearRampToValueAtTime(level,at+attack);g.exponentialRampToValueAtTime(level*.12,at+burst);
   g.setValueAtTime(level*.12,at+length-release);g.linearRampToValueAtTime(0,at+length);
   last=context.createBiquadFilter();last.type='bandpass';last.frequency.value=1500;last.Q.value=.7;
   source.connect(last);last.connect(gain);
  }
  gain.connect(destination);if(track)sources.add(source);
  source.onended=()=>{if(track)sources.delete(source);source.disconnect();last.disconnect();gain.disconnect()};
  // A random offset keeps several parts laughing together from adding up as one identical noise.
  if(mode==='noise')source.start(at,Math.random()*1.9);else source.start(at);
  source.stop(at+length+.012);
 }
 return {is,schedule};
})();
