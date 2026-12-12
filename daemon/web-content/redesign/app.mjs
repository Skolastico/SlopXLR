import {mixerPanel,paintLevel,syncMixer} from './mixer.mjs';
import {t as __tr,getLanguage,setLanguage,translateDocument} from './i18n.mjs';
import {watchStatus,refreshInterval,patchMixer} from './realtime.mjs';
import {library,trimCommand,mountWave,stopPreview,updateClip} from './soundboard.mjs';
import {miniBands,fullBands,equalizerChart,mountEqualizer,eqHistory,curveCommand,eqCommand} from './equalizer.mjs';
import {eqDefaults,eqGroups,readLifecycle,reverbDecayValues} from './priority.mjs';
import {micDetails,micView,micProcessing,displayMode,submix,physicalControls,lightingDetails,effects,sampler,deviceSettings,systemSettings,profiles,firmware} from './features.mjs';
import {request,command,devicePath} from './api.mjs';
import {faders,sampleSlots,sampleSlotName,inputs,appChannels,labels,actionKinds,media,esc,dirty,isMini,pct,volume,pageCount,freeSlot,moveBinding,newAction,newPage,describe,describeKeys,validateLayer} from './model.mjs';

const $=id=>document.getElementById(id);
const names={mixer:__tr('Mixer'),mic:__tr('Microfone'),controls:__tr('Controlos'),apps:__tr('Aplicações'),routing:__tr('Encaminhamento'),lighting:__tr('Iluminação'),settings:__tr('Definições'),diagnostics:__tr('Diagnóstico'),effects:__tr('Efeitos'),sampler:__tr('Sampler'),profiles:__tr('Perfis e ficheiros')};
const paths={effects:'M12 2l2.4 7.6L22 12l-7.6 2.4L12 22l-2.4-7.6L2 12l7.6-2.4Z',sampler:'M3 9v6M7 5v14M12 3v18M17 7v10M21 10v4',profiles:__tr('M3 6h7l2 3h9v12H3ZM3 6V3h7l2 3'),mixer:__tr('M4 4v16M12 4v16M20 4v16M1 9h6M9 15h6M17 7h6'),mic:__tr('M8 5a4 4 0 0 1 8 0v6a4 4 0 0 1-8 0ZM5 10v1a7 7 0 0 0 14 0v-1M12 18v4M8 22h8'),controls:__tr('M3 5h18M3 12h18M3 19h18M7 2v6M16 9v6M10 16v6'),apps:__tr('M3 3h7v7H3ZM14 3h7v7h-7ZM3 14h7v7H3ZM14 14h7v7h-7Z'),routing:__tr('M3 5h6v5H3ZM15 14h6v5h-6ZM6 10v6h9M9 7h9v7'),lighting:__tr('M9 18h6M10 21h4M8 14a6 6 0 1 1 8 0l-1 2H9Z'),settings:'M10 3h4l.7 2.4 2 .9 2.3-1.1 2 3.5-2 1.8v3l2 1.8-2 3.5-2.3-1.1-2 .9L14 21h-4l-.7-2.4-2-.9L5 18.8l-2-3.5 2-1.8v-3L3 8.7l2-3.5 2.3 1.1 2-.9ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',diagnostics:__tr('M3 12h4l3-8 4 16 3-8h4'),advanced:__tr('M4 4h16v16H4ZM8 8h8M8 12h8M8 16h5')};
export const ui={page:'mixer',serial:'',status:null,connected:false,busy:false,layer:null,savedLayer:null,liveLayer:null,apps:null,savedApps:null,appLive:null,tab:'actions',actionPage:0,button:0,channel:__tr('Music'),appPage:1,appEdit:null,adding:false,recording:false,undo:null,compare:false,stopped:false,lifeDraft:{},diagnostics:null,serviceError:'',actionsError:'',appsError:''};
let polling=false,currentRefresh,timer,lastRefresh=0,signature='',liveFeed,eventTimer,refreshPending=false;
const mixer=()=>ui.status?.mixers?.[ui.serial];
const layerDirty=()=>ui.layer&&dirty(ui.layer,ui.savedLayer);
const appsDirty=()=>ui.apps&&dirty(ui.apps,ui.savedApps);
const hasDraft=()=>layerDirty()||appsDirty()||ui.adding||ui.appEdit!==null||Boolean(library.clip)||Object.entries(ui.lifeDraft).some(([k,v])=>v!==undefined&&dirty(v,mixer()?.[k+'_commands']||[]));
const options=(items,value)=>items.map(([id,label])=>`<option value="${esc(id)}" ${String(value)===String(id)?'selected':''}>${esc(label)}</option>`).join('');
const heading=text=>`<div class="heading"><h1>${names[ui.page]}</h1><p>${text}</p></div>`;
const advancedLink=()=>'';
const attrCommand=value=>`data-command="${esc(JSON.stringify(value))}"`;
const channelName=f=>labels[mixer()?.fader_status?.[f]?.channel]||mixer()?.fader_status?.[f]?.channel||__tr('Sem canal');
const field=(id,label,content)=>`<div class="field"><label for="${id}">${label}</label>${content}</div>`;
function range(id,label,value,min,max,cmd,unit='',step=1){return field(id,`${label} · <output id="${id}-value">${value}${unit}</output>`,__tr`<input id="${id}" type="range" min="${min}" max="${max}" step="${step}" value="${value}" ${attrCommand(cmd)} data-unit="${esc(unit)}">`);}
let feedbackTimer;
function notify(text,error=false){
  const node=$('feedback');
  clearTimeout(feedbackTimer);
  node.textContent=text;
  node.hidden=false;
  node.classList.toggle('error',error);
  if(!error)feedbackTimer=setTimeout(()=>{node.hidden=true;},3500);
}
const sections=['mixer','mic','controls','apps','routing','sampler','effects','lighting','profiles','settings','diagnostics'];
const quickViews=['mixer','mic','controls','apps'];
function nav(full=false){
  const buttons=sections.filter(id=>!['effects','sampler'].includes(id)||!mixer()||Boolean(mixer()[id]))
    .map(id=>{const label=names[id];return `<button class="nav-button ${quickViews.includes(id)?'quick':''}" data-view="${id}" title="${label}" aria-label="${label}" ${ui.page===id?'aria-current="page"':''}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[id]}"></path></svg><span>${label}</span>
    </button>`;}).join('');
  if(full)return buttons;
  return buttons+`<button class="nav-button" id="more-button" aria-haspopup="dialog" aria-controls="more" ${quickViews.includes(ui.page)?'':'aria-current="page"'}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h.2M12 12h.2M20 12h.2" stroke-width="4"/></svg>
    <span>${__tr('Mais')}</span>
  </button>`;
}
function updateHeader(){
  const devices=Object.entries(ui.status?.mixers||{}),m=mixer();
  $('device').innerHTML=devices.length?options(devices.map(([id,m])=>[id,`${labels[m.hardware.device_type]||__tr('GoXLR')} · ${id.slice(-4)}`]),ui.serial):__tr('<option>Nenhum dispositivo ligado</option>');
  if(ui.serial&&!devices.some(([id])=>id===ui.serial))$('device').insertAdjacentHTML('beforeend',__tr`<option selected value="${esc(ui.serial)}">Dispositivo desligado · ${esc(ui.serial.slice(-4))}</option>`);
  $('device').disabled=ui.busy||movingLevels.size>0||hasDraft()||!devices.length;
  const profiles=[...new Set([...(ui.status?.files?.profiles||[]),m?.profile_name].filter(Boolean))];
  $('profile').innerHTML=profiles.length?options(profiles.map(p=>[p,p]),m?.profile_name):'<option>—</option>';
  $('profile').disabled=!ui.connected||ui.busy||movingLevels.size>0||hasDraft();$('save-profile').disabled=!ui.connected||ui.busy||movingLevels.size>0||hasDraft();
  let mode=__tr('Modo normal · faders controlam canais');
  if(ui.appLive?.runtime?.active){const r=ui.appLive.runtime;mode=__tr`Aplicações · ${labels[r.channel]||r.channel} · página ${r.page+1} de ${r.page_count}`;}
  else if(ui.liveLayer?.runtime?.active){const r=ui.liveLayer.runtime;mode=__tr`Ações · página ${r.page+1} · ${ui.liveLayer.pages?.[r.page]?.name||''}`;}
  $('runtime').textContent=ui.connected?mode:ui.serviceError?__tr('Serviço GoXLR indisponível'):__tr('Dispositivo desligado');
}
function baseMixer(){
  return heading(__tr('Volumes reais dos canais, saídas e atribuições físicas.'))+mixerPanel(mixer());
}
function paging(kind){const actions=kind==='actions',count=actions?ui.layer.pages.length:Math.max(pageCount(ui.apps,ui.channel),ui.appPage),page=actions?ui.actionPage+1:ui.appPage;return __tr`<div class="pages"><details><summary>${actions?__tr('Os mesmos botões, várias páginas de ações'):__tr('Os mesmos faders e botões, várias páginas de aplicações')}</summary><p>${actions?__tr('Cada página guarda cinco ações diferentes para A–D e Bleep.'):__tr('Cada página guarda quatro aplicações do canal escolhido, nas posições A–D.')}</p><small>${actions?__tr('No hardware: pressão longa no mute temporário entra/sai; no mesmo botão, dois cliques avançam e três recuam.'):__tr('No hardware: duplo clique no mute do canal entra; Bleep recua e mute temporário avança.')} Percorrer o editor não muda a página ativa no hardware.</small></details><div class="row"><button data-page-step="-1" data-kind="${kind}" ${count<2?'disabled':''}>Recuar no editor</button><strong>Página a editar ${page} de ${count}</strong><button data-page-step="1" data-kind="${kind}" ${count<2?'disabled':''}>Avançar no editor</button></div></div>`;}
function applicationModeMessage(){const message=ui.appLive?.runtime?.message||'';return `<p id="apps-mode-message" class="note section" role="status" ${message?'':'hidden'}>${esc(message)}</p>`;}
function readError(kind){const error=kind==='actions'?ui.actionsError:ui.appsError;return __tr`<p id="${kind}-read-error" class="error section" role="status" ${error?'':'hidden'}>${esc(error?__tr`Não foi possível atualizar ${kind==='actions'?__tr('as ações'):__tr('as aplicações')}. ${error} Os dados apresentados podem estar desatualizados; o rascunho foi conservado. A app tenta novamente automaticamente.`:'')}</p>`;}
function updateReadErrors(){for(const kind of ['actions','apps']){const error=kind==='actions'?ui.actionsError:ui.appsError,node=$(kind+'-read-error');if(node){node.hidden=!error;node.textContent=error?__tr`Não foi possível atualizar ${kind==='actions'?__tr('as ações'):__tr('as aplicações')}. ${error} Os dados apresentados podem estar desatualizados; o rascunho foi conservado. A app tenta novamente automaticamente.`:'';}const save=document.querySelector(`[data-save="${kind}"]`);if(save){const changed=kind==='actions'?layerDirty():appsDirty();save.disabled=ui.busy||Boolean(error)||!changed;const bar=save.closest('.toolbar'),restore=bar.querySelector('[data-restore]'),status=bar.querySelector('.muted');if(restore)restore.disabled=ui.busy||!changed;if(status)status.textContent=(changed?__tr('Alterações por guardar'):__tr('Configuração guardada'))+(kind==='apps'?__tr(' · guardar sai do modo de aplicações'):'');}}}
export function renderDisconnected(){return heading(ui.serviceError?__tr('Não foi possível contactar o serviço GoXLR.'):__tr('O serviço está disponível, mas o dispositivo não está ligado.'))+__tr`<p class="empty">${ui.serviceError?__tr('Abre o SlopXLR e verifica se o serviço está em execução.'):__tr('Verifica o cabo USB e a alimentação do GoXLR.')} As configurações em edição foram conservadas. A ligação é verificada automaticamente.</p>${ui.serviceError?`<p class="error">${esc(ui.serviceError)}</p>`:''}<div class="toolbar"><button data-reconnect>Voltar a ligar</button><a href="/diagnostics.html">Abrir diagnóstico</a></div>`;}
function saveBar(kind){const d=kind==='actions'?layerDirty():appsDirty();return __tr`<div class="toolbar section"><button class="primary" data-save="${kind}" ${d&&!(kind==='actions'?ui.actionsError:ui.appsError)?'':'disabled'}>Guardar ${kind==='actions'?__tr('ações'):__tr('aplicações')}</button><button data-restore="${kind}" ${d?'':'disabled'}>Repor alterações</button><span class="muted">${d?__tr('Alterações por guardar'):__tr('Configuração guardada')}${kind==='apps'?__tr(' · guardar sai do modo de aplicações'):''}</span></div>${ui.undo?__tr('<div class="row section"><span>Remoção no rascunho.</span><button data-undo>Anular remoção</button></div>'):''}`;}
function faderEditor(){const m=mixer();return `<div class="panel fader-editor">${faders.map(f=>{const s=m.fader_status[f];return __tr`<div class="setting"><div><h3>Fader ${f}</h3><p>Botão ${f}: ${s.mute_type===__tr('All')?__tr('mute de todas as saídas'):__tr`mute para ${esc(s.mute_type)}`}</p></div><div>${field(`fader-${f}`,__tr('Canal'),`<select id="fader-${f}" ${attrCommand({SetFader:[f,'$value']})}>${options(Object.keys(m.levels.volumes).filter(c=>c!==__tr('MicMonitor')).map(c=>[c,labels[c]||c]),s.channel)}</select>`)}${field(`mute-type-${f}`,__tr('Destino do mute'),`<select id="mute-type-${f}" ${attrCommand({SetFaderMuteFunction:[f,'$value']})}>${options([__tr('All'),__tr('ToStream'),__tr('ToVoiceChat'),__tr('ToPhones'),__tr('ToLineOut'),__tr('ToStream2'),__tr('ToStreams')].map(v=>[v,({All:__tr('Todas as saídas'),ToStream:__tr('Stream'),ToVoiceChat:__tr('Chat'),ToPhones:__tr('Auscultadores'),ToLineOut:__tr('Line Out'),ToStream2:__tr('Stream 2'),ToStreams:__tr('Ambos os streams')})[v]]),s.mute_type)}</select>`)}</div></div>`;}).join('')}</div>`;}
function actionDetail(a){switch(a.kind){
  case 'none':return __tr('<p class="note">Este botão não executa nenhuma ação nesta página.</p>');
  case 'play_sample':case 'stop_sample':{const slot=mixer()?.sampler?.banks?.[a.bank]?.[a.button],samples=slot?.samples||[],physical=ui.button<4?__tr`Botão ${faders[ui.button]}`:__tr('Bleep');return __tr`<p class="assignment-path"><strong>Página ${ui.actionPage+1} → ${physical}</strong><br>${a.kind==='play_sample'?__tr('Reproduzir'):__tr('Parar')} → Banco ${esc(a.bank)} → ${esc(sampleSlotName(a.button))}</p>`+field('action-bank',__tr('Banco de áudios'),`<select id="action-bank" data-action-field="bank">${options([__tr('A'),__tr('B'),__tr('C')].map(v=>[v,__tr`Banco ${v}`]),a.bank)}</select>`)+field('action-sample-button',__tr('Espaço de áudio nesse banco'),`<select id="action-sample-button" data-action-field="button">${options(sampleSlots,a.button)}</select>`)+__tr`<p class="note">${samples.length?__tr`${samples.length} áudio(s) associado(s): ${samples.map(v=>esc(v.name)).join(' · ')}. ${slot.order===__tr('Random')?__tr('Ordem aleatória.'):__tr('Ordem sequencial.')}`:__tr('Sem áudios associados. Adiciona um ficheiro a este espaço no Sampler.')}</p><button data-view="sampler">Gerir áudios no Sampler</button><p class="note">Os espaços Áudio 1–4 são virtuais: não são os botões físicos A–D. No Mini, o som sai pelo canal Sistema. Guarda as ações para aplicar esta associação ao hardware.</p>`;}
  case 'open_program':return field('action-path',__tr('Programa a abrir (.exe)'),__tr`<input id="action-path" data-action-field="path" value="${esc(a.path)}" placeholder="C:\\Program Files\\Aplicação\\programa.exe"><p class="note">Abrir um programa é diferente de controlar o seu áudio em Aplicações.</p>`);
  case 'media_key':return field('action-key',__tr('Comando multimédia'),`<select id="action-key" data-action-field="key">${options(media,a.key)}</select>`);
  case 'load_profile':return field('action-profile',__tr('Perfil a carregar'),__tr`<select id="action-profile" data-action-field="profile"><option value="">Escolher perfil…</option>${options((ui.status.files.profiles||[]).map(p=>[p,p]),a.profile)}</select>`);
  case 'toggle_mute':return field('action-fader',__tr('Fader a silenciar / reativar'),`<select id="action-fader" data-action-field="fader">${options(faders.map(f=>[f,__tr`Fader ${f} · ${channelName(f)}`]),a.fader)}</select>`);
  case 'shortcut':return field('action-shortcut',__tr('Combinação de teclas'),__tr`<button id="action-shortcut" data-record class="${ui.recording?'key-recording':''}">${ui.recording?__tr('Prime o atalho… Esc cancela'):a.keys.length?esc(describeKeys(a.keys)):__tr('Gravar atalho')}</button><p class="note">Ctrl, Alt, Shift ou Windows com uma tecla, ou F1–F24.</p>`);
  default:return __tr('<p class="error">Tipo de ação desconhecido. Usa a interface anterior para preservar esta configuração.</p>');
}}
function baseControls(){const m=mixer();if(ui.tab==='actions'&&!isMini(m))return heading(__tr('Canais dos faders e funções dos botões.'))+__tr`<p class="note">As páginas de ações personalizadas estão disponíveis apenas para o Mini nesta versão do serviço. Os controlos do GoXLR continuam disponíveis abaixo.</p>${faderEditor()}${advancedLink()}`;
  const tabs=__tr`<div class="toolbar"><button data-tab="actions" class="${ui.tab==='actions'?'selected':''}" aria-pressed="${ui.tab==='actions'}">Ações dos botões</button><button data-tab="faders" class="${ui.tab==='faders'?'selected':''}" aria-pressed="${ui.tab==='faders'}">Canais dos faders</button></div>`;
  if(ui.tab==='faders')return heading(__tr('Atribui canais aos faders e define a função dos seus botões.'))+tabs+faderEditor()+advancedLink();
  if(!ui.layer)return heading(__tr('Ações dos botões'))+tabs+`<p class="error">${esc(ui.actionsError||__tr('A carregar ações…'))}</p>`;
  const p=ui.layer.pages[ui.actionPage],a=p.actions[ui.button];
  return heading(__tr('No modo Ações, premir A–D ou Bleep executa a ação da página ativa. Configura aqui; consulta o modo ativo no cabeçalho.'))+tabs+readError('actions')+paging('actions')+__tr`<div class="action-setup"><div class="toolbar">${field('action-page',__tr('Página a editar'),`<select id="action-page">${options(ui.layer.pages.map((p,i)=>[i,p.name]),ui.actionPage)}</select>`)}<button data-new-page>Nova página</button><button data-copy-page>Duplicar</button><button data-remove-page ${ui.layer.pages.length<2?'disabled':''}>Remover página</button></div>${field('page-name',__tr('Nome desta página'),`<input id="page-name" maxlength="100" value="${esc(p.name)}">`)}<label class="row"><input id="actions-enabled" type="checkbox" ${ui.layer.enabled?'checked':''}>Ativar navegação no hardware ao guardar</label></div><div class="editor-grid section"><section><div class="hardware">${faders.map((f,i)=>__tr`<button data-button="${i}" class="${ui.button===i?'selected':''}" aria-pressed="${ui.button===i}"><strong>Botão ${f}</strong><span>${esc(describe(p.actions[i]))}</span><small>Normal: mute de ${esc(channelName(f))}</small></button>`).join('')}</div><div class="specials"><button data-button="4" class="${ui.button===4?'selected':''}" aria-pressed="${ui.button===4}"><strong>Bleep</strong><span>${esc(describe(p.actions[4]))}</span></button><button data-button="5" class="${ui.button===5?'selected':''}" aria-pressed="${ui.button===5}"><strong>Mute temporário do microfone</strong><span>Navegação reservada</span></button></div></section><section class="panel editor"><p class="note">A editar · Página ${ui.actionPage+1} · ${esc(p.name)}</p><h2>${ui.button<4?__tr`Botão ${faders[ui.button]}`:ui.button===4?__tr('Bleep'):__tr('Navegação')}</h2>${ui.button<5?__tr`${field('action-kind',__tr('O que faz ao premir?'),`<select id="action-kind">${options(Object.entries(actionKinds),a.kind)}</select>`)}${actionDetail(a)}<button data-test class="primary">Executar ação agora</button><p class="note">Este botão executa imediatamente esta ação no Windows ou no dispositivo, mesmo antes de guardar.</p>`:__tr('<p>Pressão longa: entrar / sair.<br>Dois cliques: página seguinte.<br>Três cliques: página anterior.</p>')}<details><summary>Cores nesta página</summary><div class="colors section"><label>Normal <input type="color" data-action-color="colours" value="${p.colours[ui.button]}"></label><label>Ao premir <input type="color" data-action-color="pressed_colours" value="${p.pressed_colours[ui.button]}"></label></div></details><p id="last-action" class="note" role="status">${esc(ui.liveLayer?.last_result?.message||'')}</p></section></div>${saveBar('actions')}`;
}
function applicationForm(){const a=ui.apps[ui.appEdit],add=ui.adding,slot=add?freeSlot(ui.apps,ui.channel):a.slot;return __tr`<form id="application-form" class="panel section"><div class="toolbar"><h2>${add?__tr('Adicionar aplicação'):__tr('Editar associação')}</h2><button type="button" data-close-app>Fechar</button></div>${add?field('running-app',__tr('Aplicação com áudio no Windows'),__tr`<select id="running-app" required><option value="">Escolher aplicação…</option>${options((ui.appLive?.running_applications||[]).filter(r=>!ui.apps.some(a=>a.executable.toLowerCase()===r.executable.toLowerCase())).map(r=>[r.executable,r.name]),'')}</select>`):__tr`<p class="note">Programa: ${esc(a.executable)}</p>`}${field('app-name',__tr('Nome'),`<input id="app-name" required maxlength="80" value="${esc(add?'':a.name)}">`)}<div class="form-grid">${field('binding-channel',__tr('Canal de áudio'),`<select id="binding-channel">${options([...new Set([...appChannels,...ui.apps.map(a=>a.channel)])].map(c=>[c,labels[c]||c]),add?ui.channel:a.channel)}</select>`)}${field('binding-page',__tr('Página'),`<input id="binding-page" type="number" min="1" max="100" required value="${Math.floor(slot/4)+1}">`)}${field('binding-fader',__tr('Posição A–D'),`<select id="binding-fader">${options(faders.map(f=>[f,f]),faders[slot%4])}</select>`)}</div><div class="form-grid">${field('binding-volume',__tr('Volume de reposição (%)'),`<input id="binding-volume" required type="number" min="0" max="100" value="${add?100:a.reset_volume}">`)}${field('binding-color',__tr('Cor no modo de aplicações'),`<input id="binding-color" type="color" value="${add?'#009dff':a.colour}">`)}</div><p id="position-feedback" class="note"></p><p class="note">Guardar aplicações encaminha o áudio dos programas para os canais escolhidos no Windows. Ao editar uma posição ocupada, as aplicações trocam de posição; ao adicionar, escolhe uma posição livre.</p><button class="primary" type="submit">${add?__tr('Adicionar ao rascunho'):__tr('Atualizar associação')}</button></form>`;}
export function renderApplications(){if(!isMini(mixer()))return heading(__tr('Áudio das aplicações'))+__tr('<p class="note">O controlo de aplicações por páginas está implementado apenas para o Mini no serviço atual.</p>')+advancedLink();if(!ui.apps)return heading(__tr('Áudio das aplicações'))+`<p class="error">${esc(ui.appsError||__tr('A carregar associações…'))}</p>`;
  const list=ui.apps.map((a,i)=>({...a,index:i})).filter(a=>a.channel===ui.channel&&Math.floor(a.slot/4)+1===ui.appPage);
  return heading(__tr('No modo Aplicações, cada fader ajusta o volume e o botão por baixo silencia a aplicação da mesma posição. Cada página tem até quatro aplicações.'))+readError('apps')+applicationModeMessage()+paging('apps')+__tr`<div class="toolbar">${field('app-channel',__tr('Canal a configurar'),`<select id="app-channel">${options([...new Set([...appChannels,...ui.apps.map(a=>a.channel)])].map(c=>[c,labels[c]||c]),ui.channel)}</select>`)}${field('app-page',__tr('Página a editar'),`<select id="app-page">${options(Array.from({length:Math.max(pageCount(ui.apps,ui.channel),ui.appPage)},(_,i)=>[i+1,__tr`Página ${i+1}`]),ui.appPage)}</select>`)}<button data-new-app-page>Nova página</button><button data-add-app>Adicionar aplicação</button></div><div class="hardware">${faders.map((f,i)=>{const a=list.find(a=>a.slot%4===i),r=ui.appLive?.runtime,active=r?.active&&r.channel===ui.channel&&r.page+1===ui.appPage;return __tr`<button class="app-slot" data-app-slot="${i}"><strong>Posição ${f}</strong><span>${a?esc(a.name):__tr('Sem aplicação')}</span><small>Fader ${f}: volume · Botão ${f}: silenciar</small><small>${active&&a?(r.pickup?.[i]?__tr`Move até ${r.volume?.[i]??a.reset_volume}% para ativar`:`${r.volume?.[i]??'—'}%${r.muted?.[i]?__tr(' · sem som'):''}`):__tr('Posição nesta página')}</small></button>`;}).join('')}</div>${ui.adding||ui.appEdit!==null?applicationForm():''}<div class="section">${list.length?list.map(a=>{const route=ui.appLive?.routes?.find(r=>r.executable.toLowerCase()===a.executable.toLowerCase()&&r.channel===a.channel);return __tr`<article class="app-row"><div><strong>${esc(a.name)}</strong><small>Posição ${faders[a.slot%4]} · ${esc(labels[a.channel]||a.channel)} · página ${Math.floor(a.slot/4)+1}</small></div><div><span class="muted">Volume de reposição</span><strong>${a.reset_volume}%</strong></div><button data-edit-app="${a.index}">Editar associação</button><button data-remove-app="${a.index}">Remover</button><p class="route-status ${route?.state==='error'?'error':''}">${esc(appsDirty()?__tr('Associações em edição · guarda para aplicar o encaminhamento.'):route?.message||__tr('A aguardar verificação do encaminhamento.'))}</p></article>`;}).join(''):__tr('<p class="empty">Esta página está vazia. Adiciona aplicações às posições A–D.</p>')}</div>${saveBar('apps')}<details open><summary>Avançar e recuar no hardware</summary><ol><li>Dois cliques no mute do fader do canal escolhido entram no modo de aplicações.</li><li>Bleep recua uma página; mute temporário do microfone avança.</li><li>Os faders e botões A–D controlam volume e mute das aplicações da página ativa.</li><li>Ao entrar, baixa primeiro os quatro faders até ao mínimo. Depois sobe cada um até ao volume indicado para o ativar sem saltos. Os LEDs mostram o volume da aplicação; ficam ténues durante a espera e apagados quando está silenciada. Não medem o som instantâneo.</li><li>Dois cliques no mute do fader usado para entrar saem do modo.</li><li>Manter Bleep e mute temporário premidos repõe os volumes de referência.</li></ol></details>`;
}
let selectedBand;
function eqData(){return isMini(mixer())?mixer().mic_status.equaliser_mini:mixer().mic_status.equaliser;}
function snapshotKey(slot){return `goxlr-${isMini(mixer())?'mini-':''}eq:${ui.serial}:${slot}`;}
function snapshot(slot){try{const v=JSON.parse(localStorage.getItem(snapshotKey(slot))||'null');return v&&(isMini(mixer())?miniBands:fullBands).every(id=>Number.isFinite(v.gain?.[id])&&Number.isFinite(v.frequency?.[id]))?v:null;}catch{return null;}}
function eqGraph(){
  const memories={};
  if(ui.compare)for(const slot of ['A','B']){
    const saved=snapshot(slot);
    if(saved)memories[slot]=saved;
  }
  return equalizerChart(isMini(mixer()),eqData(),selectedBand,memories);
}

let historyKey,edits,editor;
function historyButtons(){
  const key=JSON.stringify([ui.serial,mixer().mic_profile_name,isMini(mixer())]);
  if(historyKey!==key||!edits.matches(eqData())){
    edits=eqHistory(isMini(mixer()),eqData());
    historyKey=key;
  }
  return ['undo','redo'].map((action,i)=>`<button data-eq-history="${action}" aria-keyshortcuts="Control+${i?'Y':'Z'}" title="Ctrl+${i?'Y':'Z'}" ${edits[action]()?'':'disabled'}>${i?__tr('Refazer'):__tr('Desfazer')}</button>`).join('');
}

function bindEqualizer(){
  const serial=ui.serial,m=mixer(),root=document.querySelector('.eq-editor');
  if(!root||!m||ui.busy)return;
  const mini=isMini(m),previous=eqData(),profile=m.mic_profile_name,history=edits;
  async function submit(packet,value,focus,success){
    if(ui.busy||!ui.connected||ui.serial!==serial||!root.isConnected)return;
    ui.busy=true;
    root.setAttribute('aria-busy','true');
    root.inert=true;
    updateHeader();
    try{
      await command(serial,packet);
      history.accept(value);
      if(success)notify(success);
    }catch(error){
      notify(error.message,true);
    }finally{
      if(polling)await currentRefresh;
      ui.busy=false;
      await refresh();
      if(ui.page==='mic'&&serial===ui.serial&&!ui.stopped){
        render();
        if(focus&&document.activeElement===document.body)$(focus)?.focus({preventScroll:true});
      }
    }
  }
  function commit(packet,focus){
    const {band,value:[hz,gain]}=packet.SetEqBand;
    const id=band.Mini??band.Full;
    return submit(packet,{frequency:{...previous.frequency,[id]:hz},gain:{...previous.gain,[id]:gain}},focus);
  }
  editor={
    previous,mini,
    apply(value,success){
      if(!value||history.matches(value))return;
      return submit(curveCommand(mini,profile,previous,value),value,null,success);
    },
    adjust(id,field,value,focus){
      const pair=[previous.frequency[id],previous.gain[id]],next=pair.slice();
      next[field]=value;
      return commit(eqCommand(mini,profile,id,pair,next),focus);
    }
  };
  mountEqualizer(root,{mini,eq:previous,profile,select:id=>{selectedBand=id;},commit});
}

function baseMic(){const m=mixer(),s=m.mic_status,mini=isMini(m),eq=eqData(),eqSimple=displayMode(m,'equaliser')===__tr('Simple');return heading(__tr('Ajusta a entrada, o equalizador e o processamento da voz.'))+__tr`<nav class="mic-jump" aria-label="${__tr('Navegar no microfone')}">
    <button data-jump="mic-eq">Equalizador</button><button data-jump="mic-input">Entrada</button><button data-jump="gate-block">Gate</button><button data-jump="compressor-block">Compressor</button>
  </nav><div class="grid-two mic-top"><section class="panel" id="mic-eq" tabindex="-1"><div class="eq-heading"><h2>Equalizador</h2><span>${mini?6:10} ${__tr('bandas')}</span></div>${eqGraph()}<div class="toolbar">${micView(m,'equaliser',__tr('Equaliser'),__tr('Vista do EQ'))}<button data-eq-reset>Repor EQ</button>${historyButtons()}</div>${eqSimple?`<div class="bands">${eqGroups(mini?miniBands:fullBands).map((group,i)=>range(`eq-group-${i}`,[__tr('Graves'),__tr('Médios'),__tr('Agudos')][i],Math.round(group.reduce((v,id)=>v+eq.gain[id],0)/group.length),-9,9,{EqGroup:i},__tr(' dB'))).join('')}</div>`:''}<div class="bands" ${eqSimple?'hidden':''}>${(mini?miniBands:fullBands).map(id=>range(`eq-${id}`,__tr`${eq.frequency[id]} Hz`,eq.gain[id],-9,9,{[mini?__tr('SetEqMiniGain'):__tr('SetEqGain')]:[id,'$number']},__tr(' dB'))).join('')}</div><div class="toolbar section"><button data-snapshot="A">Guardar A</button><button data-snapshot="B">Guardar B</button><button data-compare aria-pressed="${ui.compare}">Comparar A/B</button><button data-apply-eq="A" ${snapshot(__tr('A'))?'':'disabled'}>Aplicar A</button><button data-apply-eq="B" ${snapshot(__tr('B'))?'':'disabled'}>Aplicar B</button></div><p class="note">Ganhos por banda, não uma medição acústica. A/B fica neste computador por dispositivo; aplicar altera o áudio real.</p></section><section class="panel" id="mic-input" tabindex="-1"><h2>Entrada e ganho</h2><div class="section"><label for="mic-meter">Sinal do microfone · <output id="mic-db">A medir…</output></label><meter id="mic-meter" min="-60" max="0" low="-35" high="-10" optimum="-20" value="-60"></meter><svg id="mic-history" class="eq-chart" viewBox="0 0 600 120" role="img" aria-label="Histórico do sinal e limiar do gate"><line id="mic-gate-line" x1="0" x2="600" stroke="var(--muted)" stroke-dasharray="5 5"/><path id="mic-signal" fill="none" stroke="var(--accent)" stroke-width="2"/></svg><p id="mic-signal-state" class="note" role="status">Fala normalmente para ajustar o ganho. O sinal é medido antes do processamento; a linha tracejada indica o limiar configurado do gate.</p>${field('mic-type',__tr('Tipo de microfone'),`<select id="mic-type" ${attrCommand({SetMicrophoneType:'$value'})}>${options([[__tr('Dynamic'),__tr('XLR dinâmico')],[__tr('Condenser'),__tr('XLR condensador · Phantom')],[__tr('Jack'),__tr('3,5 mm')]],s.mic_type)}</select>`)}${range('mic-gain',__tr('Ganho'),s.mic_gains[s.mic_type],0,s.mic_type===__tr('Jack')?60:72,{SetMicrophoneGain:[s.mic_type,'$number']},__tr(' dB'))}<button ${attrCommand({SaveMicProfile:[]})}>Guardar perfil do microfone</button></div></section></div><div class="grid-two section dynamics"><section class="panel" id="gate-block" tabindex="-1"><h2>Gate</h2><div class="section">${micView(m,'gate',__tr('NoiseGate'),__tr('Vista do gate'))}${field('gate-enabled',__tr('Ativar gate'),`<input id="gate-enabled" type="checkbox" ${s.noise_gate.enabled?'checked':''} ${attrCommand({SetGateActive:'$checked'})}>`)}${range('gate-threshold',__tr('Limiar'),s.noise_gate.threshold,-59,0,{SetGateThreshold:'$number'},__tr(' dB'))}${range('gate-attenuation',__tr('Atenuação'),s.noise_gate.attenuation,0,100,{SetGateAttenuation:'$number'},'%')}${displayMode(m,'gate')===__tr('Advanced')?micProcessing(m,'gate'):''}</div></section><section class="panel" id="compressor-block" tabindex="-1"><h2>Compressor</h2><div class="section">${micView(m,'compressor',__tr('Compressor'),__tr('Vista do compressor'))}${range('compressor-threshold',__tr('Limiar'),s.compressor.threshold,-40,0,{SetCompressorThreshold:'$number'},__tr(' dB'))}${range('compressor-gain',__tr('Ganho de compensação'),s.compressor.makeup_gain,0,24,{SetCompressorMakeupGain:'$number'},__tr(' dB'))}${displayMode(m,'compressor')===__tr('Advanced')?micProcessing(m,'compressor'):''}</div></section></div>${advancedLink()}`;}
export function renderRouting(){const r=mixer().router,ins=Object.keys(r),outs=Object.keys(r[ins[0]]||{});return heading(__tr('Entradas nas linhas; saídas nas colunas. Cada seleção liga uma rota real.'))+__tr`<div class="scroll panel"><table class="routes"><thead><tr><th scope="col">Entrada / saída</th>${outs.map(o=>`<th scope="col">${esc(labels[o]||o)}</th>`).join('')}</tr></thead><tbody>${ins.map(i=>`<tr><th scope="row">${esc(({Microphone:__tr('Microfone'),Samples:__tr('Samples')})[i]||labels[i]||i)}</th>${outs.map(o=>__tr`<td><label><input type="checkbox" aria-label="${esc(i)} para ${esc(o)}" ${r[i][o]?'checked':''} ${attrCommand({SetRouter:[i,o,'$checked']})}></label></td>`).join('')}</tr>`).join('')}</tbody></table></div>${advancedLink()}`;}
function hex(c){return /^[0-9a-f]{6}$/i.test(c||'')?'#'+c:'#009dff';}
function baseLighting(){const l=mixer().lighting;return heading(__tr('Cores normais do perfil. Os modos de ações e aplicações podem usar cores temporárias.'))+`<div class="channels">${faders.filter(f=>l.faders?.[f]).map(f=>{const c=l.faders[f].colours;return __tr`<section class="panel"><h2>Fader ${f}</h2><div class="preview section" style="background:${hex(c.colour_one)}"></div><div class="colors"><label>Cor superior <input type="color" data-fader-color="${f}" data-part="colour_one" value="${hex(c.colour_one)}"></label><label>Cor inferior <input type="color" data-fader-color="${f}" data-part="colour_two" value="${hex(c.colour_two)}"></label></div></section>`;}).join('')}</div>${advancedLink()}`;}
function baseSettings(){return heading(__tr('Preferências e configuração do dispositivo.'))+__tr`<section class="panel"><h2>Movimento dos faders</h2>${field('lock-faders',__tr('Bloquear movimentos dos faders'),`<input id="lock-faders" type="checkbox" ${mixer().settings.lock_faders?'checked':''} ${attrCommand({SetLockFaders:'$checked'})}>`)}<p class="note">Os ajustes de volume e processamento alteram o dispositivo. Guarda o perfil para conservar esses ajustes. Ações e aplicações têm gravações próprias nas respetivas áreas.</p></section>${advancedLink()}`;}
export function renderDiagnostics(){
 const d=ui.diagnostics;
 const controls=__tr`<div class="toolbar"><button data-refresh-diagnostics>Atualizar diagnóstico</button><a href="/diagnostics.html">Diagnóstico completo e exportação</a></div>`;
 const title=heading(__tr('Ligação atual e histórico do serviço.'));
 if(!d)return title+controls+`<p role="status">${ui.diagnosticError?esc(ui.diagnosticError):__tr('A consultar o registo…')}</p>`;
 const health=!d.log_available?__tr('Registo ainda indisponível.'):
   !d.last_usb_issue?__tr('Sem falhas USB registadas.'):
   d.recovery?__tr('Última falha USB com recuperação registada.'):__tr('Última falha USB sem recuperação registada posterior.');
 const duration=d.recovery_seconds==null?'':` · ${esc(String(d.recovery_seconds))} s`;
 const latency=d.latency;
 const ms=value=>Number.isFinite(value)?value.toLocaleString(getLanguage(),{maximumFractionDigits:2})+' ms':'—';
 const sessions=(d.previous_sessions||[]).slice().reverse().map(session=>
   `<li><time>${esc(session.start)}</time><span>${__tr('Desconexões')} · ${esc(String(session.disconnects))} &nbsp; ${__tr('Erros USB')} · ${esc(String(session.usb_errors))}</span></li>`).join('');
 const items=(d.events||[]).slice().reverse().map(e=>
   `<li><time>${esc(e.time)}</time><span class="${e.kind==='issue'||e.kind==='disconnect'?'error':''}">${esc(e.message)}</span></li>`).join('');
 return title+controls+`<section class="panel usb-health">
   <h2>${ui.connected?__tr('Dispositivo ligado'):__tr('Sem ligação ao dispositivo')}</h2>
   <p role="status">${health}${duration}</p>
   ${d.log_available?`<dl>
     <div><dt>${__tr('Início do serviço')}</dt><dd>${esc(d.session_start||'—')}</dd></div>
     <div><dt>${__tr('Desconexões')}</dt><dd>${d.disconnects??'—'}</dd></div>
     <div><dt>${__tr('Erros USB')}</dt><dd>${d.usb_errors??'—'}</dd></div>
   </dl><p class="note">${d.session_start?__tr('Contagens desta sessão. Uma desconexão pode gerar vários erros.'):__tr('Contagens do registo disponível. O início da sessão não consta do ficheiro.')}</p>`:''}
   ${latency?`<h3>${__tr('Tempo de resposta USB')}</h3>
     <dl>
       <div><dt>P95</dt><dd>${ms(latency.p95_ms)}</dd></div>
       <div><dt>${__tr('Máximo')}</dt><dd>${ms(latency.max_ms)}</dd></div>
       <div><dt>${__tr('Pedidos na sessão')}</dt><dd>${esc(String(latency.total))}</dd></div>
       <div><dt>${__tr('Pedidos falhados')}</dt><dd>${esc(String(latency.failed))}</dd></div>
     </dl>
     <p class="note">${__tr('Últimos pedidos medidos')} · ${esc(String(latency.samples))}. ${__tr('O P95 é o tempo que 95% dos pedidos não ultrapassaram. Inclui todos os dispositivos ligados ao serviço.')}</p>`:''}
   ${sessions?`<h3>${__tr('Sessões anteriores')}</h3><ol>${sessions}</ol>`:''}
   ${items?`<h3>${__tr('Eventos recentes')}</h3><ol>${items}</ol>`:''}
 </section>`;
}
export function renderMixer(){return baseMixer()+submix(mixer());}
export function renderMic(){return baseMic()+micDetails(mixer())+__tr('<p class="note">Guarda o perfil do microfone para conservar os ajustes e as vistas escolhidas após reiniciar o serviço.</p>');}
export function renderControls(){return baseControls()+(ui.tab==='faders'||!isMini(mixer())?physicalControls(mixer(),ui.status.files):'');}
export function renderLighting(){return baseLighting()+lightingDetails(mixer());}

function distributionSettings(){return __tr`<section class="panel"><h2><label for="app-language">Idioma</label></h2><select id="app-language"><option value="pt-PT" ${getLanguage()==='pt-PT'?'selected':''}>Português</option><option value="en" ${getLanguage()==='en'?'selected':''}>English</option></select><p class="note">Aplicação beta testada no GoXLR Mini. O GoXLR completo ainda não foi validado fisicamente.</p></section><section class="panel section"><h2>Atualizações da aplicação</h2><p id="update-status" role="status">${__tr('Versão')} 0.1.0-beta.2</p><div class="toolbar"><button data-check-update>Verificar atualizações</button><a href="https://github.com/Skolastico/SlopXLR/releases" target="_blank" rel="noopener noreferrer">Ver versões no GitHub</a><button data-install-update hidden>Instalar atualização</button></div></section><details class="panel section"><summary>Opções avançadas</summary><p><a href="/index.html">Interface anterior</a></p></details>`;}
export function renderSettings(){return '<div class="settings-start">'+baseSettings()+distributionSettings()+'</div>'+deviceSettings(mixer(),ui.status.files,ui.lifeDraft)+systemSettings(ui.status.config)+__tr`<section class="panel section"><h2>Encerrar aplicação</h2><p class="note">Encerra o serviço, incluindo as ações dos botões. O serviço executa as ações automáticas configuradas nesta página.</p><button data-stop-daemon>Encerrar serviço GoXLR</button></section>`+firmware(mixer(),ui.status,ui.serial);}
export function renderEffects(){return heading(__tr('Presets e processamento dos efeitos de voz.'))+effects(mixer(),ui.status.files);}
export function renderSampler(){return heading(isMini(mixer())?__tr('Soundboard por software para o Mini, com bancos virtuais e ações nos botões.'):__tr('Bancos, botões e biblioteca de áudio do sampler.'))+sampler(mixer(),ui.status.files,ui.savedLayer);}
export function renderProfiles(){return heading(__tr('Perfis do dispositivo, microfone e biblioteca de ficheiros.'))+profiles(mixer(),ui.status.files);}
const views={mixer:renderMixer,mic:renderMic,controls:renderControls,apps:renderApplications,routing:renderRouting,lighting:renderLighting,settings:renderSettings,diagnostics:renderDiagnostics,effects:renderEffects,sampler:renderSampler,profiles:renderProfiles};

function addSectionJump(main){
  if(!['settings','profiles','lighting','sampler','effects'].includes(ui.page))return;
  const sections=[...main.querySelectorAll('section.panel > h2')];
  const heading=main.querySelector('.heading');
  if(!heading||sections.length<3)return;
  const jump=document.createElement('select');
  jump.className='section-jump';
  const label=__tr('Ir para uma secção…');
  jump.setAttribute('aria-label',label);
  jump.add(new Option(label,''));
  sections.forEach((section,i)=>jump.add(new Option(section.textContent,String(i))));
  jump.onchange=()=>{
    const title=sections[jump.value];
    if(!title)return;
    jump.value='';
    title.tabIndex=-1;
    title.focus({preventScroll:true});
    title.parentElement.scrollIntoView({block:'start'});
  };
  heading.append(jump);
}

function render(focus){
  const main=$('main');
  if(ui.stopped){
    $('navigation').innerHTML='';
    $('device').disabled=true;
    $('profile').disabled=true;
    $('save-profile').disabled=true;
    $('runtime').textContent=__tr('Serviço encerrado');
    main.innerHTML=heading(__tr('Serviço encerrado.'))+__tr('<p class="empty">O áudio deixou de ser controlado por esta aplicação. Para voltar a usar, abre o SlopXLR.</p>');
    return;
  }
  $('navigation').innerHTML=nav();
  main.dataset.viewName=ui.page;
  updateHeader();
  if(!mixer()||!ui.connected){
    main.innerHTML=ui.page==='diagnostics'?renderDiagnostics():ui.page==='settings'?heading(__tr('Preferências e configuração do dispositivo.'))+distributionSettings()+systemSettings(ui.status?.config||{}):renderDisconnected();
    return;
  }
  stopPreview();
  main.innerHTML=views[ui.page]();
  addSectionJump(main);
  if(ui.page==='sampler')mountWave();
  if(ui.page==='mic')bindEqualizer();
  if(ui.busy)main.querySelectorAll('button,input,select,textarea').forEach(e=>e.disabled=true);
  if(focus)$(focus)?.focus();
  positionFeedback();
}
function positionFeedback(){if(!$('application-form'))return;const slot=(Number($('binding-page').value)-1)*4+faders.indexOf($('binding-fader').value),channel=$('binding-channel').value,occupied=ui.apps.find((a,i)=>i!==ui.appEdit&&a.channel===channel&&a.slot===slot);$('position-feedback').textContent=occupied?(ui.adding?__tr`Posição ocupada por ${occupied.name}. Escolhe uma posição livre.`:__tr`Ao guardar esta edição, troca a posição com ${occupied.name}.`):__tr('Posição livre.');}
function layerConfig(data){return {enabled:data.enabled,pages:structuredClone(data.pages).map(p=>({...p,colours:p.colours||Array(6).fill('#009dff'),pressed_colours:p.pressed_colours||Array(6).fill('#ffffff')}))};}
export function applyAuxiliary(results){
 const [actions,apps]=results;
 ui.actionsError=actions.status==='rejected'?actions.reason.message||__tr('Leitura indisponível.'):'';
 ui.appsError=apps.status==='rejected'?apps.reason.message||__tr('Leitura indisponível.'):'';
 if(actions.status==='fulfilled'){ui.liveLayer=actions.value;const config=layerConfig(ui.liveLayer);if(!layerDirty()){ui.savedLayer=structuredClone(config);ui.layer=config;ui.actionPage=Math.min(ui.actionPage,ui.layer.pages.length-1);}}
 if(apps.status==='fulfilled'){ui.appLive=apps.value;if(!appsDirty()&&!ui.adding&&ui.appEdit===null){ui.savedApps=structuredClone(ui.appLive.applications);ui.apps=structuredClone(ui.savedApps);}}
}
// Preserve the slider node, focus and pointer capture while the device replies.
// Rapid keyboard changes replace the waiting value for that channel.
const movingLevels=new Map();
async function sendLevel(input){
  const channel=input.dataset.volume||input.dataset.output;
  const serial=ui.serial;
  const profile=mixer().profile_name;
  const waiting=movingLevels.has(input);
  movingLevels.set(input,volume(input.value));
  if(waiting)return;
  updateHeader();
  let confirmed=false;
  try{
    while(ui.serial===serial&&ui.connected&&profile===mixer().profile_name){
      const target=movingLevels.get(input);
      await command(serial,{SetVolume:[channel,target]});
      if(target===movingLevels.get(input)){
        confirmed=mixer()?.levels.volumes[channel]===target;
        break;
      }
    }
  }catch(error){
    notify(error.message,true);
  }finally{
    movingLevels.delete(input);
    updateHeader();
    if(!confirmed)scheduleRefresh();
  }
}

function receiveStatus(patch){
  if(ui.stopped)return;
  if(!ui.connected||ui.busy||polling||eventTimer||refreshPending||!patchMixer(ui.status,patch)){
    scheduleRefresh();
    return;
  }
  if(ui.page==='mixer'&&!document.hidden)syncLiveValues();
}
function scheduleRefresh(){if(ui.stopped)return;if(polling||ui.busy){refreshPending=true;return;}if(!eventTimer)eventTimer=setTimeout(()=>{eventTimer=null;if(polling||ui.busy)refreshPending=true;else refresh();},50);}
function syncLiveValues(){if(ui.busy)return;
  const modeMessage=$('apps-mode-message');if(modeMessage){const message=ui.appLive?.runtime?.message||'';modeMessage.hidden=!message;modeMessage.textContent=message;}
 if(ui.page==='mixer')syncMixer(mixer(),$('main'),movingLevels);
 if(ui.page==='apps'){const r=ui.appLive?.runtime,active=r?.active&&r.channel===ui.channel&&r.page+1===ui.appPage;for(const slot of document.querySelectorAll('[data-app-slot]')){const i=Number(slot.dataset.appSlot),a=ui.apps?.find(a=>a.channel===ui.channel&&a.slot===(ui.appPage-1)*4+i),note=slot.querySelector('small:last-child');if(note)note.textContent=active&&a?(r.pickup?.[i]?__tr`Move até ${r.volume?.[i]??a.reset_volume}% para ativar`:`${r.volume?.[i]??'—'}%${r.muted?.[i]?__tr(' · sem som'):''}`):__tr('Posição nesta página');}}
}
async function refresh(){
  if(polling||ui.busy||ui.stopped)return;
  // This read includes all notifications already received, even during a write.
  clearTimeout(eventTimer);
  eventTimer=null;
  refreshPending=false;
  currentRefresh=readStatus();
  return currentRefresh;
}
async function readStatus(){polling=true;lastRefresh=Date.now();const wasConnected=ui.connected;let serial=ui.serial;try{
  const status=await request('/api/get-devices');if(ui.stopped)return;ui.status=status;if(!ui.serial)ui.serial=Object.keys(status.mixers||{})[0]||'';ui.connected=Boolean(mixer());ui.serviceError='';
  serial=ui.serial;
  if(ui.connected&&isMini(mixer())){const results=await Promise.allSettled([request(devicePath('button-actions',serial)),request(devicePath('application-controls',serial))]);if(ui.stopped||serial!==ui.serial){refreshPending=!ui.stopped;return;}applyAuxiliary(results);}
  else if(ui.connected){ui.liveLayer=null;ui.appLive=null;ui.actionsError=ui.appsError='';}
  updateReadErrors();
  if(ui.connected)syncLiveValues();
  if(ui.page==='diagnostics'&&wasConnected!==ui.connected&&!readingDiagnostics)diagnostics();
  updateHeader();const next=JSON.stringify([mixer(),ui.liveLayer,ui.appLive,ui.status.config,ui.status.files,ui.status.firmware]);const editing=ui.busy||movingLevels.size>0||ui.recording||Boolean(document.querySelector(".eq-editor[data-dragging]"))||document.activeElement?.matches('input,select,textarea,button')||Boolean($('application-form'))||Boolean(library.clip)||Boolean($('stop-confirmation'))||Boolean($('sample-preview')&&!$('sample-preview').paused);if(wasConnected!==ui.connected||(next!==signature&&!editing)){signature=next;render();}
}catch(error){if(ui.stopped||serial!==ui.serial)return;ui.connected=false;ui.serviceError=error.message;updateHeader();render();}finally{polling=false;if(refreshPending){refreshPending=false;scheduleRefresh();}}}
async function write(work,success){
  if(ui.busy||!ui.connected){notify(__tr('Aguarda a ligação ao dispositivo.'),true);return;}
  const page=ui.page,main=$('main'),focus=document.activeElement;
  const id=focus?.id,muted=focus?.dataset.mute;
  ui.busy=true;
  ui.recording=false;
  main.setAttribute('aria-busy','true');
  main.inert=true;
  updateHeader();
  try{
    await work();
    notify(success);
  }catch(error){
    notify(error.message||__tr('A operação não foi concluída.'),true);
  }finally{
    if(polling)await currentRefresh;
    ui.busy=false;
    await refresh();
    main.inert=false;
    main.removeAttribute('aria-busy');
    render();
    if(page===ui.page&&document.activeElement===document.body){
      const target=muted?main.querySelector(`[data-mute="${muted}"]`):id&&$(id);
      if(target)target.focus({preventScroll:true});
    }
  }
}
async function save(kind){const serial=ui.serial;if(kind==='actions'?ui.actionsError:ui.appsError)throw new Error(__tr('Aguarda a atualização das configurações antes de guardar.'));if(kind==='actions'){validateLayer(ui.layer,ui.status.files.profiles||[]);const submitted=structuredClone(ui.layer);await write(async()=>{const remote=layerConfig(await request(devicePath('button-actions',serial)));if(dirty(remote,ui.savedLayer))throw new Error(__tr('As ações foram alteradas noutra janela. Copia as tuas alterações antes de repor e voltar a editar.'));await request(devicePath('button-actions',serial),{method:__tr('POST'),body:submitted});ui.savedLayer=submitted;ui.undo=null;},__tr('Ações guardadas.'));}else{const submitted=structuredClone(ui.apps);await write(async()=>{const remote=await request(devicePath('application-controls',serial));if(dirty(remote.applications,ui.savedApps))throw new Error(__tr('As aplicações foram alteradas noutra janela. Copia as tuas alterações antes de repor e voltar a editar.'));await request(devicePath('application-controls',serial),{method:__tr('POST'),body:submitted});ui.savedApps=submitted;ui.undo=null;},__tr('Aplicações guardadas. O modo de aplicações foi fechado; o encaminhamento será verificado pelo serviço.'));}}
function replaceValues(value,input){
 if(value?.SetSampleTrim){
   const edit=value.SetSampleTrim;
   return {SetSampleTrim:{...edit,range:replaceValues(edit.range,input)}};
 }
 if(Array.isArray(value))return value.map(v=>replaceValues(v,input));if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,replaceValues(v,input)]));return value==='$nullable'?(input.value||null):value==='$hold'?input.value==='hold':value==='$value'?input.value:value==='$number'?(input.hasAttribute('data-reverb-decay')?reverbDecayValues[Number(input.value)]:Number(input.value)):value==='$volume'?volume(input.value):value==='$checked'?input.checked:value;}
let readingDiagnostics=false;
async function diagnostics(){
 if(readingDiagnostics||ui.stopped)return;
 readingDiagnostics=true;
 try{ui.diagnostics=await request('/api/diagnostics');ui.diagnosticError='';}
 catch(error){ui.diagnostics=null;ui.diagnosticError=error.message;}
 finally{readingDiagnostics=false;}
 if(ui.page==='diagnostics'&&!ui.stopped)render();
}
let micPolling=false,micSerial='',micPoints=[];
async function pollMicLevel(){if(micPolling||ui.page!=='mic'||!ui.connected||ui.busy||document.hidden)return;micPolling=true;const serial=ui.serial;try{const result=await request('/api/command',{method:__tr('POST'),body:{GetMicLevel:serial}});if(ui.page!=='mic'||serial!==ui.serial)return;const db=Number(result.MicLevel);if(!Number.isFinite(db))throw new Error(__tr('Leitura indisponível'));if(micSerial!==serial){micSerial=serial;micPoints=[];}micPoints.push(Math.max(-60,Math.min(0,db)));if(micPoints.length>80)micPoints.shift();if(!$('mic-meter'))return;$('mic-meter').value=db;$('mic-db').textContent=db.toFixed(1)+__tr(' dB');const threshold=mixer().mic_status.noise_gate.threshold,y=-threshold*2;for(const a of ['y1','y2'])$('mic-gate-line').setAttribute(a,y);$('mic-signal').setAttribute('d',micPoints.map((v,i)=>`${i?__tr('L'):__tr('M')} ${i*600/79} ${-v*2}`).join(' '));$('mic-signal-state').textContent=db>=-10?__tr('Sinal muito alto: reduz o ganho para evitar saturação.'):db<-35?__tr('Sinal baixo: fala normalmente e ajusta o ganho se necessário.'):mixer().mic_status.noise_gate.enabled&&db<threshold?__tr('Sinal abaixo do limiar configurado do gate.'):__tr('Sinal na zona recomendada. A linha tracejada indica o limiar do gate.');}catch{$('mic-db')&&($('mic-db').textContent=__tr('Leitura indisponível'));}finally{micPolling=false;}}
function boot(){
  translateDocument();
  $('more').addEventListener('click',e=>{if(e.target===$('more'))$('more').close();});
  matchMedia('(max-width: 720px)').addEventListener('change',()=>{if($('more').open)$('more').close();});
  const initial=location.hash.slice(1);if(Object.hasOwn(names,initial))ui.page=initial;
  document.addEventListener('click',async event=>{const b=event.target.closest('button');if(!b||b.disabled)return;try{
    if((ui.adding||ui.appEdit!==null)&&(b.dataset.pageStep||b.hasAttribute('data-new-app-page')||b.hasAttribute('data-add-app')||b.dataset.appSlot!==undefined||b.dataset.editApp!==undefined)){notify(__tr('Conclui ou fecha a associação antes de editar outra posição.'),true);return;}
    if(b.dataset.eqHistory){
      await editor.apply(edits[b.dataset.eqHistory]());return;
    }
    if(b.hasAttribute('data-eq-reset')){
      const ids=editor.mini?miniBands:fullBands;
      await editor.apply({frequency:eqDefaults(ids),gain:Object.fromEntries(ids.map(id=>[id,0]))},__tr('Equalizador reposto. Guarda o perfil para conservar.'));return;
    }
    if(b.closest('[data-lifecycle]')&&b.type!=='submit'){const form=b.closest('[data-lifecycle]'),key=form.dataset.lifecycle,rows=readLifecycle(form,ui.lifeDraft[key]??mixer()[key+'_commands']??[]);if(b.hasAttribute('data-life-add'))rows.push({SaveProfile:[]});if(b.dataset.lifeRemove!==undefined)rows.splice(Number(b.dataset.lifeRemove),1);if(b.dataset.lifeMove!==undefined){const i=Number(b.dataset.lifeMove),j=i+Number(b.dataset.delta);[rows[i],rows[j]]=[rows[j],rows[i]];}ui.lifeDraft[key]=b.hasAttribute('data-life-reset')?undefined:rows;render();return;}
    if(b.dataset.jump){const part=$(b.dataset.jump);part.focus({preventScroll:true});part.scrollIntoView({block:'start'});return;}
    if(b.id==='more-button'){$('more-list').innerHTML=nav(true);$('more').showModal();return;}
    if(b.dataset.view){if($('more').open)$('more').close();if(ui.adding||ui.appEdit!==null){notify(__tr('Conclui a associação ou fecha o formulário antes de mudar de área.'),true);return;}$('feedback').hidden=true;ui.page=b.dataset.view;ui.recording=false;history.replaceState(null,'','#'+ui.page);render();$('main').focus({preventScroll:true});window.scrollTo({top:0,behavior:'instant'});if(ui.page==='diagnostics')await diagnostics();else if(ui.page==='apps')scheduleRefresh();return;}
    if(library.clip&&(b.dataset.sampleFolder!==undefined||b.dataset.sampleSelect!==undefined||b.hasAttribute('data-sample-parent')||b.dataset.waveBank)){notify(__tr('Guarda o corte ou fecha-o antes de escolher outro áudio.'),true);return;}
    if(b.dataset.sampleFolder!==undefined){library.folder=b.dataset.sampleFolder;library.selected=null;library.clip=null;render();return;}
    if(b.hasAttribute('data-sample-parent')){library.folder=library.folder.split('/').slice(0,-1).join('/');library.selected=null;library.clip=null;render();return;}
    if(b.dataset.sampleSelect!==undefined){library.selected=b.dataset.sampleSelect;library.clip=null;render();return;}
    if(b.hasAttribute('data-clip-close')){library.clip=null;render();return;}
    if(b.dataset.waveBank){const sample=mixer().sampler.banks[b.dataset.waveBank][b.dataset.waveButton].samples[Number(b.dataset.waveIndex)];library.selected=sample.name;library.clip={serial:ui.serial,profile:mixer().profile_name,previous:[sample.start_pct,sample.stop_pct],bank:b.dataset.waveBank,button:b.dataset.waveButton,index:Number(b.dataset.waveIndex),file:sample.name,start:sample.start_pct,stop:sample.stop_pct};render();$('sample-wave').scrollIntoView({block:'center',behavior:'smooth'});return;}
    if(b.hasAttribute('data-check-update')){b.disabled=true;$('update-status').textContent=__tr('A verificar atualizações…');try{const result=await request('/api/app-update',{signal:AbortSignal.timeout(30000)});$('update-status').textContent=result.status?.state==='error'?result.status.message:result.available?__tr('Versão')+' '+result.version:__tr(result.message||'A versão instalada está atualizada.');const install=document.querySelector('[data-install-update]');install.hidden=!result.available;install.dataset.version=result.version||'';}catch(e){$('update-status').textContent=__tr('Não foi possível verificar atualizações.')+' '+e.message;}finally{b.disabled=false;}return;}
    if(b.hasAttribute('data-install-update')){if(hasDraft()){notify(__tr('Guarda ou repõe as alterações em edição antes de encerrar.'),true);return;}if(!confirm(__tr('A atualização irá encerrar a aplicação. Guarda as alterações antes de continuar.')))return;await request('/api/app-update',{method:'POST',body:{version:b.dataset.version}});notify(__tr('A atualização foi iniciada. A aplicação será encerrada depois de verificar o pacote.'));return;}
    if(b.hasAttribute('data-reconnect')){await refresh();return;}
    if(b.id==='save-profile'){await write(()=>command(ui.serial,{SaveProfile:[]}),__tr('Perfil guardado.'));return;}
    if(b.dataset.mute){const f=b.dataset.mute,muted=mixer().fader_status[f].mute_state!==__tr('Unmuted');await write(()=>command(ui.serial,{SetFaderMuteState:[f,muted?__tr('Unmuted'):__tr('MutedToX')]}),__tr('Mute atualizado.'));return;}
    if(b.dataset.faderOpen){ui.page='controls';history.replaceState(null,'','#controls');ui.tab='faders';render(`fader-${b.dataset.faderOpen}`);return;}
    if(b.dataset.tab){ui.tab=b.dataset.tab;ui.recording=false;render();return;}
    if(b.dataset.button!==undefined){ui.button=Number(b.dataset.button);ui.recording=false;render('action-kind');return;}
    if(b.dataset.pageStep){const delta=Number(b.dataset.pageStep);if(b.dataset.kind==='actions')ui.actionPage=(ui.actionPage+delta+ui.layer.pages.length)%ui.layer.pages.length;else{const n=Math.max(pageCount(ui.apps,ui.channel),ui.appPage);ui.appPage=(ui.appPage-1+delta+n)%n+1;}ui.recording=false;ui.adding=false;ui.appEdit=null;render();return;}
    if(b.hasAttribute('data-new-page')||b.hasAttribute('data-copy-page')){const p=b.hasAttribute('data-copy-page')?structuredClone(ui.layer.pages[ui.actionPage]):newPage(__tr`Página ${ui.layer.pages.length+1}`);if(b.hasAttribute('data-copy-page'))p.name+=__tr(' · cópia');ui.layer.pages.push(p);ui.actionPage=ui.layer.pages.length-1;render('page-name');return;}
    if(b.hasAttribute('data-remove-page')&&ui.layer.pages.length>1){ui.undo={kind:'actions',index:ui.actionPage,value:ui.layer.pages.splice(ui.actionPage,1)[0]};ui.actionPage=Math.max(0,ui.actionPage-1);render();return;}
    if(b.hasAttribute('data-undo')&&ui.undo){const u=ui.undo;if(u.kind==='actions')ui.layer.pages.splice(u.index,0,u.value);else{const other=ui.apps.find(a=>a.channel===u.value.channel&&a.slot===u.value.slot);if(other)other.slot=freeSlot(ui.apps,other.channel);ui.apps.splice(u.index,0,u.value);}ui.undo=null;render();return;}
    if(b.dataset.restore){if(b.dataset.restore==='actions')ui.layer=structuredClone(ui.savedLayer);else ui.apps=structuredClone(ui.savedApps);ui.actionPage=Math.min(ui.actionPage,ui.layer?.pages.length-1||0);ui.appEdit=null;ui.adding=false;ui.undo=null;ui.recording=false;render();return;}
    if(b.dataset.save){await save(b.dataset.save);return;}
    if(b.hasAttribute('data-record')){ui.recording=!ui.recording;render('action-shortcut');return;}
    if(b.hasAttribute('data-test')){const action=structuredClone(ui.layer.pages[ui.actionPage].actions[ui.button]);await write(()=>request(devicePath('button-actions',ui.serial)+'/test',{method:__tr('POST'),body:action}),__tr('Ação executada. Confirma o resultado no destino.'));return;}
    if(b.hasAttribute('data-new-app-page')){ui.appPage=Math.min(100,Math.max(pageCount(ui.apps,ui.channel),ui.appPage)+1);ui.appEdit=null;ui.adding=false;render();return;}
    if(b.hasAttribute('data-add-app')||b.dataset.appSlot!==undefined){const slot=b.dataset.appSlot!==undefined?(ui.appPage-1)*4+Number(b.dataset.appSlot):freeSlot(ui.apps,ui.channel);const i=ui.apps.findIndex(a=>a.channel===ui.channel&&a.slot===slot);ui.adding=i<0;ui.appEdit=i<0?null:i;render(i<0?'running-app':'app-name');if(i<0){$('binding-page').value=Math.floor(slot/4)+1;$('binding-fader').value=faders[slot%4];positionFeedback();}return;}
    if(b.dataset.editApp!==undefined){ui.appEdit=Number(b.dataset.editApp);ui.adding=false;render('app-name');return;}
    if(b.hasAttribute('data-close-app')){ui.appEdit=null;ui.adding=false;render();return;}
    if(b.dataset.removeApp!==undefined){const i=Number(b.dataset.removeApp);ui.undo={kind:'apps',index:i,value:ui.apps.splice(i,1)[0]};ui.appEdit=null;ui.adding=false;render();return;}
    if(b.dataset.snapshot){try{localStorage.setItem(snapshotKey(b.dataset.snapshot),JSON.stringify(eqData()));notify(__tr`Memória ${b.dataset.snapshot} guardada neste computador.`);render();}catch{notify(__tr('Não foi possível guardar a memória neste computador.'),true);}return;}
    if(b.hasAttribute('data-compare')){ui.compare=!ui.compare;render();return;}
    if(b.dataset.applyEq){
      await editor.apply(snapshot(b.dataset.applyEq),__tr`Memória ${b.dataset.applyEq} aplicada.`);return;
    }
    if(b.hasAttribute('data-refresh-diagnostics')){await diagnostics();return;}
    if(b.hasAttribute('data-stop-cancel')){$('stop-confirmation')?.close();return;}
    if(b.hasAttribute('data-stop-daemon')||b.hasAttribute('data-stop-confirmed')){if(hasDraft()){notify(__tr('Guarda ou repõe as alterações em edição antes de encerrar.'),true);return;}if(!b.hasAttribute('data-stop-confirmed')){const dialog=document.createElement('dialog');dialog.id='stop-confirmation';dialog.setAttribute('aria-labelledby','stop-title');dialog.innerHTML=__tr('<h2 id="stop-title">Encerrar o serviço GoXLR?</h2><p>O controlo do áudio e as ações dos botões serão interrompidos. Para voltar a usar, abre novamente o SlopXLR.</p><div class="toolbar"><button data-stop-cancel autofocus>Cancelar</button><button data-stop-confirmed>Encerrar serviço</button></div>');dialog.addEventListener('close',()=>dialog.remove(),{once:true});document.body.append(dialog);dialog.showModal();return;}$('stop-confirmation')?.close();ui.busy=true;render();try{await request('/api/command',{method:__tr('POST'),body:{Daemon:__tr('StopDaemon')}});ui.stopped=true;ui.connected=false;clearInterval(timer);clearTimeout(eventTimer);liveFeed?.stop();stopPreview();window.scrollTo({top:0,behavior:'instant'});notify(__tr('Serviço encerrado.'));}catch(error){notify(__tr('Não foi possível confirmar o encerramento. ')+error.message,true);}finally{ui.busy=false;render();}return;}
    if(b.dataset.confirm&&!confirm(b.dataset.confirm))return;
    if(b.dataset.firmware){const packet=b.dataset.firmware==='latest'?{RunFirmwareUpdate:[ui.serial,null,false]}:b.dataset.firmware==='continue'?{ContinueFirmwareUpdate:ui.serial}:{ClearFirmwareState:ui.serial};await write(()=>request('/api/command',{method:__tr('POST'),body:packet}),__tr('Pedido de firmware enviado. Acompanha o estado nesta área.'));return;}
    if(b.dataset.daemon){
      const action=JSON.parse(b.dataset.daemon);
      await write(()=>request('/api/command',{method:'POST',body:{Daemon:action}}),
        b.dataset.success||(action.OpenPath?__tr('Pasta aberta.'):__tr('Preferência guardada.')));
      return;
    }
    if(b.dataset.command){await write(()=>command(ui.serial,JSON.parse(b.dataset.command)),__tr('Configuração guardada.'));}
  }catch(e){notify(e.message,true);}});
  document.addEventListener('input',event=>{const e=event.target;if(e.dataset.volume||e.dataset.output){paintLevel(e,e.valueAsNumber);return;}if(e.id==='clip-start'||e.id==='clip-stop'){updateClip();return;}if(e.type==='range'&&$(e.id+'-value')){$(e.id+'-value').textContent=e.hasAttribute('data-reverb-decay')?reverbDecayValues[Number(e.value)]+__tr(' ms'):e.value+(e.dataset.unit||'');return;}if(e.id==='page-name')ui.layer.pages[ui.actionPage].name=e.value;if(e.dataset.actionField)ui.layer.pages[ui.actionPage].actions[ui.button][e.dataset.actionField]=e.dataset.actionField==='key'?Number(e.value):e.value;if(e.dataset.actionColor)ui.layer.pages[ui.actionPage][e.dataset.actionColor][ui.button]=e.value;if(['binding-channel','binding-page','binding-fader'].includes(e.id))positionFeedback();updateHeader();updateReadErrors();});
  document.addEventListener('change',async event=>{
 if(event.target.id==='app-language'){if(hasDraft()){event.target.value=getLanguage();notify(__tr('Guarda ou repõe as alterações em edição antes de encerrar.'),true);return;}setLanguage(event.target.value);location.reload();return;}const e=event.target;try{
    if(!e.checkValidity()){e.reportValidity();return;}
    if(e.closest('[data-lifecycle]')){const form=e.closest('[data-lifecycle]'),key=form.dataset.lifecycle;ui.lifeDraft[key]=readLifecycle(form,ui.lifeDraft[key]??mixer()[key+'_commands']??[]);render();return;}
    if(e.dataset.command&&ui.page==='mic'){
      const cmd=JSON.parse(e.dataset.command);
      if(Object.hasOwn(cmd,'EqGroup')){
        const value=structuredClone(editor.previous);
        for(const id of eqGroups(editor.mini?miniBands:fullBands)[cmd.EqGroup])value.gain[id]=Number(e.value);
        await editor.apply(value,__tr('Equalizador ajustado.'));return;
      }
      const key=Object.keys(cmd)[0];
      if(/^SetEq(Mini)?(Gain|Freq)$/.test(key)){
        if(e.value!==''&&e.reportValidity())await editor.adjust(cmd[key][0],key.endsWith('Gain')?1:0,e.valueAsNumber,e.id);
        else if(e.value==='')render(e.id);
        return;
      }
    }
    if(e.dataset.colourCommand){const {command:cmd,args,position}=JSON.parse(e.dataset.colourCommand);args[position]=e.value.slice(1);await write(()=>command(ui.serial,{[cmd]:args.length===1?args[0]:args}),__tr('Iluminação atualizada.'));return;}
    if(e.dataset.daemon){await write(()=>request('/api/command',{method:__tr('POST'),body:{Daemon:replaceValues(JSON.parse(e.dataset.daemon),e)}}),__tr('Preferência guardada.'));return;}
    if(e.id==='device'){if(hasDraft()||ui.busy)return;ui.serial=e.value;ui.lifeDraft={};ui.actionsError=ui.appsError='';ui.layer=ui.savedLayer=ui.apps=ui.savedApps=ui.liveLayer=ui.appLive=null;ui.actionPage=0;ui.appPage=1;ui.undo=null;ui.adding=false;ui.appEdit=null;signature='';await refresh();render();return;}
    if(e.id==='profile'){await write(()=>command(ui.serial,{LoadProfile:[e.value,true]}),__tr('Perfil carregado.'));return;}
    if(e.dataset.actionField){render(e.id);return;}
    if(e.id==='action-page'){ui.actionPage=Number(e.value);ui.recording=false;render('action-page');return;}
    if(e.id==='action-kind'){ui.layer.pages[ui.actionPage].actions[ui.button]=newAction(e.value);ui.recording=false;render('action-kind');return;}
    if(e.id==='actions-enabled'){ui.layer.enabled=e.checked;render('actions-enabled');return;}
    if(e.id==='page-name'||e.dataset.actionField||e.dataset.actionColor){render(e.id);return;}
    if(e.id==='app-channel'||e.id==='app-page'){if(ui.adding||ui.appEdit!==null){e.value=e.id==='app-channel'?ui.channel:ui.appPage;notify(__tr('Conclui a associação ou fecha o formulário antes de mudar de página.'),true);return;}if(e.id==='app-channel'){ui.channel=e.value;ui.appPage=1;}else ui.appPage=Number(e.value);ui.adding=false;ui.appEdit=null;render(e.id);return;}
    if(e.id==='running-app'){const r=ui.appLive.running_applications.find(a=>a.executable===e.value);if(r){$('app-name').value=r.name;$('binding-volume').value=r.volume;}return;}
    if(e.dataset.volume||e.dataset.output){await sendLevel(e);return;}
    if(e.dataset.faderColor){const c=mixer().lighting.faders[e.dataset.faderColor].colours;const next={...c,[e.dataset.part]:e.value.slice(1)};await write(()=>command(ui.serial,{SetFaderColours:[e.dataset.faderColor,next.colour_one,next.colour_two]}),__tr('Cor do fader atualizada.'));return;}
    if(e.dataset.command){if(e.value===''&&e.tagName===__tr('SELECT')&&!e.dataset.command.includes('$nullable'))return;await write(()=>command(ui.serial,replaceValues(JSON.parse(e.dataset.command),e)),__tr('Ajuste aplicado.'));}
  }catch(error){notify(error.message,true);}});
  document.addEventListener('submit',async event=>{const form=event.target;if(form.hasAttribute('data-sample-clip')){event.preventDefault();const clip=library.clip,sample=mixer()?.sampler?.banks[clip.bank]?.[clip.button]?.samples[clip.index];if(clip.serial!==ui.serial||clip.profile!==mixer()?.profile_name||sample?.name!==clip.file){notify(__tr('O áudio associado foi alterado. Fecha o corte e volta a escolher o ficheiro.'),true);return;}const start=Number(form.elements.start.value),stop=Number(form.elements.stop.value);if(start>=stop){notify(__tr('O início deve ficar antes do fim.'),true);return;}await write(async()=>{await command(clip.serial,trimCommand(clip,start,stop));library.clip=null;},__tr('Corte aplicado. Guarda o perfil para o conservar.'));return;}if(form.hasAttribute('data-firmware-file')){event.preventDefault();const path=form.elements.path.value.trim();if(!path.toLowerCase().endsWith('.bin')){notify(__tr('Escolhe um ficheiro de firmware .bin.'),true);return;}if(!confirm(__tr('Atualizar o GoXLR com este ficheiro? O áudio será interrompido.')))return;await write(()=>request('/api/command',{method:__tr('POST'),body:{RunFirmwareUpdate:[ui.serial,path,false]}}),__tr('Ficheiro enviado para validação. Acompanha o estado do firmware.'));return;}if(form.dataset.profileForm||form.dataset.lifecycle){event.preventDefault();try{let cmd;if(form.dataset.profileForm){const suffix=form.dataset.profileForm,name=form.elements.name.value.trim(),operation=event.submitter?.value;if(!name)throw new Error(__tr('Escreve um nome para o perfil.'));const list=ui.status.files[suffix===__tr('Profile')?'profiles':'mic_profiles']||[];if(list.includes(name))throw new Error(__tr('Já existe um perfil com este nome. Escolhe outro nome.'));cmd=operation==='recover'?{RecoverProfileCopy:{profile:form.dataset.current,copy:name,microphone:suffix==='MicProfile'}}:{[operation==='new'?__tr('New')+suffix:__tr('Save')+suffix+__tr('As')]:name};}else{const commands=readLifecycle(form,ui.lifeDraft[form.dataset.lifecycle]??mixer()[form.dataset.lifecycle+'_commands']??[]);if(commands.some(c=>Object.entries(c).some(([k,v])=>k.startsWith(__tr('Load'))&&!(Array.isArray(v)?v[0]:v))))throw new Error(__tr('Escolhe um perfil para cada ação de carregamento.'));cmd={[__tr('Set')+({shutdown:__tr('Shutdown'),sleep:__tr('Sleep'),wake:__tr('Wake')})[form.dataset.lifecycle]+__tr('Commands')]:commands};}await write(async()=>{await command(ui.serial,cmd);if(form.dataset.lifecycle)delete ui.lifeDraft[form.dataset.lifecycle];},cmd.RecoverProfileCopy?__tr('Cópia recuperada. O perfil ativo foi mantido.'):__tr('Configuração guardada.'));}catch(e){notify(e.message,true);}return;}if(event.target.id!=='application-form')return;event.preventDefault();try{const channel=$('binding-channel').value,slot=(Number($('binding-page').value)-1)*4+faders.indexOf($('binding-fader').value),name=$('app-name').value.trim(),reset_volume=Number($('binding-volume').value),colour=$('binding-color').value;if(!name||!Number.isInteger(slot)||slot<0||slot>=400||!Number.isFinite(reset_volume)||reset_volume<0||reset_volume>100)throw new Error(__tr('Completa o nome, a posição e o volume de reposição.'));let swapped=false;if(ui.adding){const r=ui.appLive.running_applications.find(a=>a.executable===$('running-app').value);if(!r)throw new Error(__tr('Escolhe uma aplicação com áudio.'));if(ui.apps.some(a=>a.channel===channel&&a.slot===slot))throw new Error(__tr('Essa posição está ocupada. Escolhe outra posição.'));ui.apps.push({name,executable:r.executable,channel,slot,reset_volume,colour});}else{swapped=moveBinding(ui.apps,ui.appEdit,channel,slot);Object.assign(ui.apps[ui.appEdit],{name,reset_volume,colour});}ui.channel=channel;ui.appPage=Math.floor(slot/4)+1;ui.appEdit=null;ui.adding=false;render();notify(swapped?__tr('As aplicações trocaram de posição no rascunho. Guarda para aplicar.'):__tr('Associação atualizada no rascunho. Guarda para aplicar.'));}catch(e){notify(e.message,true);}});
  document.addEventListener('keydown',event=>{if(!ui.recording)return;event.preventDefault();if(event.key===__tr('Escape')){ui.recording=false;render();return;}if(event.repeat||[__tr('Control'),__tr('Alt'),__tr('Shift'),__tr('Meta')].includes(event.key))return;let key=/^Key[A-Z]$/.test(event.code)?event.code.charCodeAt(3):/^Digit\d$/.test(event.code)?event.code.charCodeAt(5):/^F(\d+)$/.test(event.key)?111+Number(event.key.slice(1)):({Enter:13,Space:32,Tab:9,Backspace:8,Delete:46,ArrowLeft:37,ArrowUp:38,ArrowRight:39,ArrowDown:40})[event.code];if(!key||(!event.ctrlKey&&!event.altKey&&!event.shiftKey&&!event.metaKey&&!(key>=112&&key<=135))){notify(__tr('Usa uma combinação de teclas ou F1–F24.'),true);return;}ui.layer.pages[ui.actionPage].actions[ui.button].keys=[event.ctrlKey?17:0,event.altKey?18:0,event.shiftKey?16:0,event.metaKey?91:0,key].filter(Boolean);ui.recording=false;render('action-shortcut');});
  document.addEventListener('keydown',event=>{
    if(ui.page!=='mic'||!ui.connected||ui.busy||ui.recording||event.defaultPrevented||!event.ctrlKey||event.altKey||event.target.closest('input,textarea,select,[contenteditable]')||document.querySelector('.eq-editor[data-dragging]'))return;
    const key=event.key.toLowerCase();
    if(key!=='z'&&key!=='y')return;
    event.preventDefault();
    if(!event.repeat)editor?.apply(key==='y'||event.shiftKey?edits.redo():edits.undo());
  });
  window.addEventListener('beforeunload',e=>{if(hasDraft()){e.preventDefault();e.returnValue='';}});
  window.addEventListener('hashchange',()=>{const page=location.hash.slice(1);if(Object.hasOwn(names,page)){if(ui.adding||ui.appEdit!==null){history.replaceState(null,'','#'+ui.page);notify(__tr('Conclui a associação ou fecha o formulário antes de mudar de área.'),true);return;}ui.page=page;ui.recording=false;render();if(page==='diagnostics')diagnostics();else if(page==='apps')scheduleRefresh();window.scrollTo({top:0,behavior:'instant'});}});
  window.addEventListener('pagehide',()=>{clearInterval(timer);clearTimeout(eventTimer);liveFeed?.stop();});
  $('navigation').innerHTML=nav();const socketUrl=new URL('/api/websocket',location.href);socketUrl.protocol=location.protocol==='https:'?'wss:':'ws:';liveFeed=watchStatus(socketUrl.href,receiveStatus,connected=>{const line=document.querySelector('.version-line');
    line.dataset.live=String(connected);
    line.textContent=connected?__tr('Em tempo real'):__tr('Por intervalos');
    line.title=__tr('Interface principal · GoXLR Utility · ')+(connected?__tr('Atualizações em tempo real'):__tr('Atualizações periódicas'));
  });refresh();timer=setInterval(()=>{
    if(Date.now()-lastRefresh>=refreshInterval(liveFeed.connected,ui))refresh();
  },1500);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)scheduleRefresh();});
  document.addEventListener('focusout',event=>{
    if(ui.page==='mixer'&&event.target.matches('input[type=range]')){
      queueMicrotask(()=>{if(ui.page==='mixer'&&ui.connected)syncLiveValues();});
    }
  });
  if(ui.page==='diagnostics')diagnostics();
  const micTimer=setInterval(pollMicLevel,250);window.addEventListener('pagehide',()=>clearInterval(micTimer));
}
if(typeof document!=='undefined')boot();
