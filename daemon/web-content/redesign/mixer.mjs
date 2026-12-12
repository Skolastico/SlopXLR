import {t} from './i18n.mjs';
import {esc,inputs,labels,faders,pct} from './model.mjs';

const paths={
  Mic:'M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0ZM5 11a7 7 0 0 0 14 0M12 18v4M9 22h6',
  Music:'M9 17V6l12-3v11M9 9l12-3M9 17a3.5 3 0 1 1-7 0 3.5 3 0 0 1 7 0M21 14a3.5 3 0 1 1-7 0 3.5 3 0 0 1 7 0',
  Chat:'M21 13a5 5 0 0 1-5 5H9l-6 4V8a5 5 0 0 1 5-5h8a5 5 0 0 1 5 5ZM8 9h8M8 13h5',
  System:'M3 4h18v13H3ZM12 17v4M8 21h8',
  Game:'M8 6h8c3 0 4 2 5 7l1 5c0 3-3 3-5 0l-2-2H9l-2 2c-2 3-5 3-5 0l1-5c1-5 2-7 5-7ZM6 11h4m-2-2v4m7-1h.1m2-2h.1',
  Sample:'M3 8v8m5-12v16m5-12v8m5-10v12m4-8v4',
  Console:'M5 4h14v16H5ZM8 8h8M9 16h.1',
  LineIn:'M13 4h7v16h-7M3 12h12m-5-5 5 5-5 5',
  LineOut:'M10 4H3v16h7M8 12h13m-5-5 5 5-5 5',
  Headphones:'M3 16v-4a9 9 0 0 1 18 0v4M3 13h5v8H6a3 3 0 0 1-3-3ZM21 13h-5v8h2a3 3 0 0 0 3-3Z',
  MicMonitor:'M7 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0ZM3 11a7 7 0 0 0 14 0M10 18v4M19 5q5 4 1 10',
  edit:'M4 16 16 4l4 4L8 20l-5 1ZM13 7l4 4',
  sound:'M3 9h4l5-4v14l-5-4H3ZM16 9q3 3 0 6M19 6q6 6 0 12',
  muted:'M3 9h4l5-4v14l-5-4H3ZM16 10l5 5m0-5-5 5'
};
const icon=id=>`<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[id]||paths.Sample}"/></svg>`;
const outputs=['Headphones','LineOut','MicMonitor'];
const ticks=[100,75,50,25,0].map(n=>`<span>${n}</span>`).join('');
const muteText=muted=>muted?t('Reativar som'):t('Silenciar');
const muteLabel=(muted,c)=>muteText(muted)+' · '+labels[c];

export function mixerPanel(m){
  const volumes=m.levels.volumes;
  const assigned=new Set();
  function slider(c){
    const value=pct(volumes[c]),id=(outputs.includes(c)?'out-':'vol-')+c;
    const binding=outputs.includes(c)?`data-output="${c}"`:`data-volume="${c}"`;
    return `<div class="level">
      <input id="${id}" aria-label="${t('Volume de')} ${esc(labels[c])}" type="range" min="0" max="100" value="${value}" ${binding} data-unit="%" style="--level:${value}%">
      <output for="${id}" id="${id}-value">${value}%</output>
    </div>`;
  }
  function strip(f){
    const {channel:c,mute_state}=m.fader_status[f];
    const available=Object.hasOwn(volumes,c)&&Object.hasOwn(labels,c)&&!assigned.has(c);
    if(available)assigned.add(c);
    const muted=mute_state!=='Unmuted';
    return `<article class="channel">
      <button class="assignment" data-fader-open="${f}" title="${t('Editar canal e função de mute')}" aria-label="${t('Editar canal e função de mute')} · Fader ${f}">Fader ${f}${icon('edit')}</button>
      <h3>${icon(c)}${esc(labels[c]||c||t('Sem canal'))}</h3>
      ${available?`<div class="rail"><div class="scale" aria-hidden="true">${ticks}</div>${slider(c)}</div>`:''}
      <button data-mute="${f}" aria-pressed="${muted}" aria-label="${esc(muteLabel(muted,c))}">
        ${icon('sound')}${icon('muted')}<span>${muteText(muted)}</span>
      </button>
    </article>`;
  }
  function group(title,ids,kind){
    const visible=ids.filter(c=>!assigned.has(c)&&Object.hasOwn(volumes,c));
    if(!visible.length)return '';
    return `<section class="panel mix-group ${kind}"><h2>${title}</h2><div>${visible.map(c=>`<div class="mix-row">
      <h3>${icon(c)}${esc(labels[c])}</h3>${slider(c)}</div>`).join('')}</div></section>`;
  }
  const bank=faders.map(strip).join('');
  return `<div class="mix-layout">
    <section class="panel mix-bank"><h2>${t('Faders físicos')}</h2><div class="strips">${bank}</div>
    <p class="note">${t('Seleciona um fader para editar o canal e a função de mute.')}</p></section>
    ${group(t('Saídas'),outputs,'mix-outputs')}
    ${group(t('Outros canais'),inputs,'mix-inputs')}
  </div>`;
}

export function paintLevel(input,value){
  input.value=value;
  input.style.setProperty('--level',value+'%');
  input.parentElement.querySelector('output').textContent=value+'%';
}

export function syncMixer(m,root,protectedInputs){
  for(const input of root.querySelectorAll('[data-volume],[data-output]')){
    const c=input.dataset.volume||input.dataset.output;
    const value=pct(m.levels.volumes[c]);
    if(!protectedInputs.has(input)&&!input.matches(':active')&&input.valueAsNumber!==value)paintLevel(input,value);
  }
  for(const button of root.querySelectorAll('[data-mute]')){
    const {channel,mute_state}=m.fader_status[button.dataset.mute];
    const muted=mute_state!=='Unmuted';
    if(button.getAttribute('aria-pressed')!==String(muted)){
      button.setAttribute('aria-pressed',String(muted));
      button.setAttribute('aria-label',muteLabel(muted,channel));
      button.querySelector('span').textContent=muteText(muted);
    }
  }
}
