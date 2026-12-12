import {t} from './i18n.mjs';
import {esc} from './model.mjs';

export const miniFrequencyLimits={Equalizer90Hz:[30,90,.1],Equalizer250Hz:[100,300,.1],Equalizer500Hz:[310,800,.1],Equalizer1KHz:[800,2500,.1],Equalizer3KHz:[2600,5000,.1],Equalizer8KHz:[5100,18000,.1]};
export const fullFrequencyLimits={Equalizer31Hz:[30,300,.5],Equalizer63Hz:[30,300,.5],Equalizer125Hz:[30,300,.5],Equalizer250Hz:[30,300,.5],Equalizer500Hz:[300,2000,100],Equalizer1KHz:[300,2000,100],Equalizer2KHz:[300,2000,100],Equalizer4KHz:[2000,18000,100],Equalizer8KHz:[2000,18000,100],Equalizer16KHz:[2000,18000,100]};

export const miniBands=Object.keys(miniFrequencyLimits);
export const fullBands=Object.keys(fullFrequencyLimits);
const clamp=(value,min,max)=>Math.min(max,Math.max(min,value));
const xFor=hz=>Math.log10(clamp(hz,20,20000)/20)*100/3;
const yFor=gain=>(9-clamp(gain,-9,9))*100/18;
const signed=gain=>gain>0?'+'+gain:String(gain);

export function bandLimits(mini,eq,id){
  const ids=mini?miniBands:fullBands;
  const [min,max,step]=(mini?miniFrequencyLimits:fullFrequencyLimits)[id];
  const i=ids.indexOf(id);
  return [Math.max(min,eq.frequency[ids[i-1]]??min),Math.min(max,eq.frequency[ids[i+1]]??max),step];
}

export function dragValue([hz,gain],dx,dy,[low,high,step]){
  const target=hz*10**(3*dx);
  const freq=dx===0?hz:clamp(Math.round(Math.round(target/step)*step*10)/10,low,high);
  return [freq,clamp(Math.round(gain-dy*18),-9,9)];
}

export function eqCommand(mini,profile,id,previous,value){
  return {SetEqBand:{profile,band:{[mini?'Mini':'Full']:id},previous,value}};
}

export function curveCommand(mini,profile,previous,value){
  return {SetEqCurve:{profile,curve:{[mini?'Mini':'Full']:{previous,value}}}};
}

export function eqHistory(mini,initial){
  const ids=mini?miniBands:fullBands;
  const entries=[initial];
  let index=0;
  const matches=eq=>ids.every(id=>entries[index].frequency[id]===eq.frequency[id]&&entries[index].gain[id]===eq.gain[id]);
  return {
    matches,
    undo:()=>entries[index-1],
    redo:()=>entries[index+1],
    accept(value){
      if(value===entries[index-1])index--;
      else if(value===entries[index+1])index++;
      else if(!matches(value)){
        entries.splice(index+1,Infinity,value);
        if(entries.length>51)entries.shift();
        index=entries.length-1;
      }
    }
  };
}

// Horizontal tangents keep the interpolated guide within each pair of gains.
export function eqPath(eq,ids){
  const points=ids.map(id=>[xFor(eq.frequency[id]),yFor(eq.gain[id])]).sort((a,b)=>a[0]-b[0]);
  let [x,y]=points[0];
  let path=`M0 ${y} H${x}`;
  for(const [nextX,nextY] of points.slice(1)){
    const mid=(x+nextX)/2;
    path+=` C${mid} ${y} ${mid} ${nextY} ${nextX} ${nextY}`;
    x=nextX;y=nextY;
  }
  return path+' H100';
}

const ticks=[20,30,40,50,60,70,80,90,100,150,200,300,400,500,600,700,800,900,1000,1500,2000,3000,4000,5000,6000,7000,8000,9000,10000,15000,20000];
const major=new Set([20,50,100,200,500,1000,2000,5000,10000,20000]);
const shortHz=hz=>hz>=1000?hz/1000+'k':hz;
const pointText=(i,hz,gain)=>`${t('Banda')} ${i+1} · ${hz} Hz · ${signed(gain)} dB`;

export function equalizerChart(mini,eq,selected,memories){
  const ids=mini?miniBands:fullBands;
  const active=ids.includes(selected)?selected:ids[0];
  const [low,high,step]=bandLimits(mini,eq,active);
  const hz=eq.frequency[active],gain=eq.gain[active],path=eqPath(eq,ids);
  return `<div class="eq-editor">
    <div class="eq-readout">
      <output id="eq-reading">${pointText(ids.indexOf(active),hz,gain)}</output>
      <span id="eq-limits">${low}–${high} Hz</span>
      ${Object.keys(memories).map(slot=>`<span class="eq-ref eq-${slot}">${slot}</span>`).join('')}
    </div>
    <div class="eq-surface">
      <div class="eq-plot" role="group" aria-label="${t('Bandas do equalizador')}" aria-describedby="eq-help">
        <span class="eq-region" style="left:${xFor(low)}%;width:${xFor(high)-xFor(low)}%"></span>
        ${ticks.map(hz=>`<span class="eq-v ${major.has(hz)?'major':''}" style="left:${xFor(hz)}%">${major.has(hz)?`<span class="tick-${hz}">${shortHz(hz)}</span>`:''}</span>`).join('')}
        ${[9,6,3,0,-3,-6,-9].map(g=>`<span class="eq-h ${g===0?'zero':''}" style="top:${yFor(g)}%"><span>${signed(g)}</span></span>`).join('')}
        <span class="eq-unit-y">dB</span><span class="eq-unit-x">Hz</span>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <path class="eq-fill" d="${path} V50 H0 Z"/>
          ${Object.entries(memories).map(([slot,data])=>`<path class="eq-ref eq-${slot}" d="${eqPath(data,ids)}"/>`).join('')}
          <path class="eq-line" d="${path}"/>
        </svg>
        <span class="eq-guide" style="left:${xFor(hz)}%"></span>
        ${ids.map((id,i)=>`<button type="button" class="eq-point" id="point-${id}" data-band="${id}"
          aria-pressed="${active===id}" aria-label="${esc(pointText(i,eq.frequency[id],eq.gain[id]))}" aria-describedby="eq-help"
          style="left:${xFor(eq.frequency[id])}%;top:${yFor(eq.gain[id])}%">${i+1}</button>`).join('')}
      </div>
    </div>
    <p id="eq-help" class="note">${t('Arrasta um ponto na horizontal para mudar os Hz e na vertical para mudar os dB. Larga para aplicar ou usa Esc para cancelar.')}</p>
    <div class="eq-fine">
      <label>${t('Banda')}<select id="eq-select">${ids.map((id,i)=>`<option value="${id}" ${active===id?'selected':''}>${i+1}</option>`).join('')}</select></label>
      <label>${t('Frequência (Hz)')}<input id="eq-hz" type="number" min="${low}" max="${high}" step="${step}" value="${hz}" required></label>
      <label>${t('Ganho (dB)')}<input id="eq-db" type="number" min="-9" max="9" step="1" value="${gain}" required></label>
      <button type="button" id="eq-flat">${t('Repor a 0 dB')}</button>
    </div>
  </div>`;
}

export function mountEqualizer(root,{mini,eq,profile,select,commit}){
  const ids=mini?miniBands:fullBands;
  const plot=root.querySelector('.eq-plot');
  const get=id=>root.querySelector('#'+id);
  const menu=get('eq-select'),frequency=get('eq-hz'),level=get('eq-db');
  const current=id=>[eq.frequency[id],eq.gain[id]];
  let drag=null;

  function show(id,[hz,gain]){
    const preview={frequency:{...eq.frequency,[id]:hz},gain:{...eq.gain,[id]:gain}};
    const path=eqPath(preview,ids),x=xFor(hz)+'%';
    plot.querySelector('.eq-line').setAttribute('d',path);
    plot.querySelector('.eq-fill').setAttribute('d',path+' V50 H0 Z');
    plot.querySelector('.eq-guide').style.left=x;
    const point=get('point-'+id);
    point.style.left=x;
    point.style.top=yFor(gain)+'%';
    const label=pointText(ids.indexOf(id),hz,gain);
    point.setAttribute('aria-label',label);
    get('eq-reading').textContent=label;
    frequency.value=hz;
    level.value=gain;
  }

  function activate(id){
    if(drag)return;
    select(id);
    menu.value=id;
    for(const node of plot.querySelectorAll('[data-band]')){
      node.setAttribute('aria-pressed',String(node.dataset.band===id));
    }
    const [low,high,step]=bandLimits(mini,eq,id);
    Object.assign(frequency,{min:low,max:high,step});
    get('eq-limits').textContent=`${low}–${high} Hz`;
    const region=plot.querySelector('.eq-region');
    region.style.left=xFor(low)+'%';
    region.style.width=xFor(high)-xFor(low)+'%';
    show(id,current(id));
  }

  function apply(id,value,focus){
    const previous=current(id);
    if(value[0]===previous[0]&&value[1]===previous[1])return;
    commit(eqCommand(mini,profile,id,previous,value),focus);
  }

  function move(event){
    if(!drag||drag.pointer!==event.pointerId)return;
    const {id,x,y,width,height}=drag;
    const dx=event.clientX-x,dy=event.clientY-y;
    drag.value=dragValue(current(id),Math.abs(dx)<3?0:dx/width,Math.abs(dy)<3?0:dy/height,bandLimits(mini,eq,id));
    show(id,drag.value);
  }

  function finish(cancel){
    if(!drag)return;
    const {point,pointer,id,value}=drag;
    drag=null;
    delete root.dataset.dragging;
    if(point.hasPointerCapture(pointer))point.releasePointerCapture(pointer);
    if(cancel)show(id,current(id));
    else apply(id,value,point.id);
  }

  plot.addEventListener('pointerdown',event=>{
    const point=event.target.closest('[data-band]');
    if(!point||drag||event.button!==0||!event.isPrimary)return;
    event.preventDefault();
    point.focus({preventScroll:true});
    const id=point.dataset.band;
    activate(id);
    const {width,height}=plot.getBoundingClientRect();
    point.setPointerCapture(event.pointerId);
    root.dataset.dragging='true';
    drag={id,point,pointer:event.pointerId,x:event.clientX,y:event.clientY,width,height,value:current(id)};
  });
  plot.addEventListener('pointermove',move);
  plot.addEventListener('pointerup',event=>{
    if(drag?.pointer===event.pointerId){move(event);finish(false);}
  });
  for(const type of ['pointercancel','lostpointercapture']){
    plot.addEventListener(type,event=>{if(drag?.pointer===event.pointerId)finish(true);});
  }
  plot.addEventListener('click',event=>{
    if(event.target.dataset.band&&!event.detail)activate(event.target.dataset.band);
  });
  plot.addEventListener('keydown',event=>{
    if(event.key==='Escape'){finish(true);return;}
    const id=event.target.dataset.band;
    if(drag||!id||!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home'].includes(event.key))return;
    event.preventDefault();
    activate(id);
    const [low,high,step]=bandLimits(mini,eq,id);
    let [hz,gain]=current(id);
    const amount=event.shiftKey?step:Math.max(step,Math.round(hz*.02/step)*step);
    if(event.key==='ArrowLeft'||event.key==='ArrowRight'){
      hz=clamp(Math.round((hz+(event.key==='ArrowLeft'?-amount:amount))*10)/10,low,high);
    }else{
      gain=event.key==='Home'?0:clamp(gain+(event.key==='ArrowUp'?1:-1),-9,9);
    }
    apply(id,[hz,gain],event.target.id);
  });
  menu.onchange=()=>activate(menu.value);
  get('eq-flat').onclick=()=>apply(menu.value,[eq.frequency[menu.value],0],'eq-flat');
  for(const input of [frequency,level]){
    input.onkeydown=event=>{
      if(event.key==='Enter'){event.preventDefault();input.blur();}
      if(event.key==='Escape'){show(menu.value,current(menu.value));input.blur();}
    };
    input.onchange=event=>{
      event.stopPropagation();
      if(frequency.reportValidity()&&level.reportValidity()){
        apply(menu.value,[frequency.valueAsNumber,level.valueAsNumber],input.id);
      }
    };
  }
}
