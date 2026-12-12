import {t as __tr} from './i18n.mjs';
import {esc} from './model.mjs';
export const library={folder:'',selected:null,clip:null};
const clean=p=>p.replaceAll('\\','/');
export const sampleUrl=file=>'/files/samples/'+clean(file).split('/').map(encodeURIComponent).join('/');
export function folderEntries(files,folder=''){
 const prefix=folder?folder+'/':'',folders=new Set(),samples=[];
 for(const [file,entry] of Object.entries(files||{})){const path=clean(file);if(!path.startsWith(prefix))continue;const rest=path.slice(prefix.length),i=rest.indexOf('/');if(i>=0)folders.add(rest.slice(0,i));else samples.push({file,name:entry.name||rest});}
 return {folders:[...folders].sort((a,b)=>a.localeCompare(b)),samples:samples.sort((a,b)=>a.name.localeCompare(b.name))};
}
export function audioLibrary(files){const {folders,samples}=folderEntries(files.samples,library.folder),clip=library.clip;
 return __tr`<section class="panel section"><h2>Biblioteca de áudio</h2><p class="note">Ouve os ficheiros antes de os associares. A pré-escuta usa a saída de áudio do navegador; a reprodução dos botões usa o GoXLR.</p><div class="toolbar"><button data-sample-parent ${library.folder?'':'disabled'}>Pasta anterior</button><strong>${esc(library.folder||__tr('Biblioteca'))}</strong><button data-daemon="${esc(JSON.stringify({OpenPath:__tr('Samples')}))}">Abrir pasta para importar áudios</button></div><div class="sample-library">${folders.map(f=>__tr`<button data-sample-folder="${esc(library.folder?library.folder+'/'+f:f)}">Pasta · ${esc(f)}</button>`).join('')}${samples.map(f=>__tr`<button data-sample-select="${esc(f.file)}" aria-pressed="${library.selected===f.file}">${esc(f.name)}</button>`).join('')}${!folders.length&&!samples.length?__tr('<p class="empty">Esta pasta ainda não tem áudios. Abre a pasta para adicionar ficheiros.</p>'):''}</div>${library.selected?__tr`<section class="section"><h3>${esc(clean(library.selected).split('/').pop())}</h3><audio id="sample-preview" controls preload="metadata" src="${esc(sampleUrl(library.selected))}"></audio><p id="wave-status" class="note" role="status">A preparar forma de onda…</p><svg id="sample-wave" viewBox="0 0 600 140" role="img" aria-label="Forma de onda${clip?__tr(' com início e fim ajustáveis'):''}"><path id="sample-peaks" stroke="var(--muted)" fill="none"/><rect id="sample-region" y="0" height="140" fill="var(--accent)" opacity="0.15"/><line id="sample-start-line" y1="0" y2="140" stroke="var(--accent)" stroke-width="3"/><line id="sample-stop-line" y1="0" y2="140" stroke="var(--accent)" stroke-width="3"/></svg>${clip?__tr`<form data-sample-clip><h3>Cortar · banco ${clip.bank}, botão ${esc(clip.button)}</h3><p class="note">Arrasta na forma de onda ou usa os controlos abaixo. O ficheiro original é conservado.</p><label for="clip-start">Início · <output id="clip-start-value">${clip.start}%</output></label><input id="clip-start" name="start" type="range" min="0" max="100" step="0.1" value="${clip.start}"><label for="clip-stop">Fim · <output id="clip-stop-value">${clip.stop}%</output></label><input id="clip-stop" name="stop" type="range" min="0" max="100" step="0.1" value="${clip.stop}"><div class="toolbar"><button type="submit" class="primary">Guardar corte no botão</button><button type="button" data-clip-close>Fechar corte</button></div></form>`:''}</section>`:''}</section>`;
}
let waveform=null,loading=null,generation=0,drag=null;
export function stopPreview(){document.getElementById('sample-preview')?.pause();generation++;drag=null;}
export function updateClip(){const clip=library.clip;if(!clip)return;clip.start=Number(document.getElementById('clip-start').value);clip.stop=Number(document.getElementById('clip-stop').value);document.getElementById('clip-start-value').textContent=clip.start+'%';document.getElementById('clip-stop-value').textContent=clip.stop+'%';paintSelection();}
function paintSelection(){const clip=library.clip,start=(clip?.start||0)*6,stop=(clip?.stop??100)*6;for(const [id,x] of [['sample-start-line',start],['sample-stop-line',stop]]){const e=document.getElementById(id);e?.setAttribute('x1',x);e?.setAttribute('x2',x);}const r=document.getElementById('sample-region');r?.setAttribute('x',start);r?.setAttribute('width',Math.max(0,stop-start));}
async function decodeWave(file){if(waveform?.file===file)return waveform;if(loading?.file===file)return loading.promise;
 const promise=(async()=>{const response=await fetch(sampleUrl(file));if(!response.ok)throw new Error(__tr('Não foi possível ler o ficheiro.'));const bytes=await response.arrayBuffer();if(bytes.byteLength>64*1024*1024)throw new Error(__tr('Ficheiro grande: usa os controlos de percentagem para cortar.'));const context=new OfflineAudioContext(1,1,44100),audio=await context.decodeAudioData(bytes),channel=audio.getChannelData(0),size=Math.ceil(channel.length/400),peaks=[];for(let i=0;i<400;i++){let peak=0;for(let j=i*size;j<Math.min((i+1)*size,channel.length);j++)peak=Math.max(peak,Math.abs(channel[j]));peaks.push(peak);}return {file,duration:audio.duration,path:peaks.map((p,i)=>__tr`M ${i*1.5} ${70-p*65} L ${i*1.5} ${70+p*65}`).join(' ')};})();loading={file,promise};try{const result=await promise;waveform=result;return result;}finally{if(loading?.promise===promise)loading=null;}}
export async function mountWave(){if(!library.selected||!document.getElementById('sample-wave'))return;const file=library.selected,token=++generation;paintSelection();const audio=document.getElementById('sample-preview');audio.addEventListener('play',()=>{const c=library.clip;if(c&&Number.isFinite(audio.duration)&&(audio.currentTime<audio.duration*c.start/100||audio.currentTime>=audio.duration*c.stop/100))audio.currentTime=audio.duration*c.start/100;});audio.addEventListener('timeupdate',()=>{const c=library.clip;if(c&&audio.currentTime>=audio.duration*c.stop/100){audio.pause();audio.currentTime=audio.duration*c.start/100;}});audio.addEventListener('error',()=>{if(document.getElementById('wave-status'))document.getElementById('wave-status').textContent=__tr('Este ficheiro não pode ser ouvido no navegador. A reprodução pelo serviço GoXLR pode suportar outros formatos.');});
 const svg=document.getElementById('sample-wave');svg.addEventListener('pointerdown',e=>{if(!library.clip)return;const rect=svg.getBoundingClientRect(),value=Math.max(0,Math.min(100,(e.clientX-rect.left)/rect.width*100));drag=Math.abs(value-library.clip.start)<Math.abs(value-library.clip.stop)?'start':'stop';svg.setPointerCapture(e.pointerId);move(e);});svg.addEventListener('pointermove',move);svg.addEventListener('pointerup',()=>drag=null);svg.addEventListener('pointercancel',()=>drag=null);
 try{const data=await decodeWave(file);if(token!==generation||file!==library.selected)return;document.getElementById('sample-peaks')?.setAttribute('d',data.path);document.getElementById('wave-status').textContent=__tr`Duração: ${data.duration.toFixed(1)} segundos${library.clip?__tr(' · pré-escuta limitada ao corte escolhido'):''}.`;}catch(e){if(token===generation&&document.getElementById('wave-status'))document.getElementById('wave-status').textContent=__tr('Forma de onda indisponível. ')+e.message;}}
function move(e){if(!drag||!library.clip)return;const rect=e.currentTarget.getBoundingClientRect(),value=Math.round(Math.max(0,Math.min(100,(e.clientX-rect.left)/rect.width*100))*10)/10,c=library.clip;document.getElementById('clip-'+drag).value=drag==='start'?Math.min(value,c.stop-.1):Math.max(value,c.start+.1);updateClip();}

export function trimCommand(clip, start, end) {
  if (!(start >= 0 && start < end && end <= 100)) {
    throw new Error(__tr('O início deve ficar antes do fim.'));
  }
  const {profile, bank, button, index, file, previous} = clip;
  return {SetSampleTrim: {profile, bank, button, index, file, previous, range: [start, end]}};
}

export function sampleLookup(samples) {
  if (!samples) return () => true;
  const names = new Set();
  for (const key of Object.keys(samples)) {
    const path = clean(key).toLowerCase();
    names.add(path);
    names.add(path.split('/').pop());
  }
  return file => names.has(clean(file).toLowerCase());
}
