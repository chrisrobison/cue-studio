// Self-contained demonstration stems, synthesized as loopable PCM buffers.
// Paths in Cue become stable instrument presets. Replace with uploaded audio in a future adapter.
import {hash} from '../cue.js';
const TAU=Math.PI*2;
function synth(ctx,name,bpm,bars=4){
 const seconds=bars*4*60/bpm, rate=ctx.sampleRate, length=Math.round(seconds*rate);
 const buf=ctx.createBuffer(1,length,rate), out=buf.getChannelData(0), seed=hash(name);
 const rng=(()=>{let x=seed||1;return ()=>((x^=x<<13,x^=x>>>17,x^=x<<5,(x>>>0)/4294967296))})();
 const category=name.split('/')[0];
 const notes=[0,3,7,10,7,3,0,-2];const bassFreq=55*Math.pow(2,(seed%5)/12);
 const beat=60/bpm, step=beat/4;let noise=0;
 for(let i=0;i<length;i++){
  const t=i/rate, phase=t%beat, pos=Math.floor(t/step), sub=t%step, sample=0;
  if(category==='drums'){
    if(pos%4===0){const p=phase;sample+=Math.sin(TAU*(56*p+65*p*Math.exp(-p*30)))*Math.exp(-p*22)*.7}
    if(pos%8===4){const p=sub;noise=rng()*2-1;sample+=noise*Math.exp(-p*28)*.27}
    if(pos%2===0){const p=sub;noise=rng()*2-1;sample+=(noise-Math.sin(TAU*900*p)*.1)*Math.exp(-p*95)*.075}
  }else if(category==='bass'){
    const part=Math.floor(t/(beat*2))%8, p=t%(beat*2), freq=bassFreq*Math.pow(2,notes[(part+seed)%notes.length]/12);
    sample+=Math.sin(TAU*freq*p)*Math.exp(-p*3.4)*.43;
    sample+=Math.sin(TAU*2*freq*p)*Math.exp(-p*5)*.10;
  }else{
    const chord=Math.floor(t/(beat*4))%4;const base=[220,174.61,261.63,196][(chord+seed)%4],p=t%(beat*4);
    const env=.11+.5*Math.exp(-p*1.8);
    for(const ratio of [1,1.2,1.5])sample+=Math.sin(TAU*base*ratio*t)*env*.083;
  }
  out[i]=Math.max(-.95,Math.min(.95,sample));
 }
 // smooth wrap to avoid click
 const f=Math.min(700,Math.floor(length/20));for(let i=0;i<f;i++){const a=i/f;out[i]*=a;out[length-1-i]*=a}
 return buf;
}
export class AudioEngine{
 constructor(){this.ctx=null;this.nodes=new Map();this.cache=new Map();this.bpm=85;this.active=false}
 async start(){this.ctx??=new AudioContext();await this.ctx.resume();this.active=true}
 stop(){for(const n of this.nodes.values()){try{n.source.stop()}catch{}n.source.disconnect();n.gain.disconnect()}this.nodes.clear();this.active=false}
 sync(layers,t,bpm){if(!this.active||!this.ctx)return;this.bpm=bpm;
  const desired=new Set();
  for(const layer of layers.filter(x=>x.op==='play')){
   const key=layer.track, signature=`${layer.source}:${bpm}`;desired.add(key);
   let node=this.nodes.get(key);
   if(node?.signature!==signature){if(node){try{node.source.stop()}catch{}node.source.disconnect();node.gain.disconnect()}
    let b=this.cache.get(signature);if(!b){b=synth(this.ctx,layer.source,bpm);this.cache.set(signature,b)}
    const source=this.ctx.createBufferSource();source.buffer=b;source.loop=true;
    const gain=this.ctx.createGain();gain.gain.value=0;source.connect(gain).connect(this.ctx.destination);
    source.start(0,((t-layer.start)%b.duration+b.duration)%b.duration);
    node={source,gain,signature};this.nodes.set(key,node);
   }
   node.gain.gain.setTargetAtTime(Math.max(0,Math.min(1,layer.volume)),this.ctx.currentTime,.045);
  }
  for(const [key,n] of this.nodes){if(!desired.has(key)){try{n.source.stop()}catch{}n.source.disconnect();n.gain.disconnect();this.nodes.delete(key)}}
 }
}
