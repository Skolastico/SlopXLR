import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ui,applyAuxiliary,renderDisconnected,renderMixer,renderControls,renderApplications,renderMic,renderRouting} from '../daemon/web-content/redesign/app.mjs';
import {newPage} from '../daemon/web-content/redesign/model.mjs';
import {sampleAssignments} from '../daemon/web-content/redesign/features.mjs';
const fullBands=['Equalizer31Hz','Equalizer63Hz','Equalizer125Hz','Equalizer250Hz','Equalizer500Hz','Equalizer1KHz','Equalizer2KHz','Equalizer4KHz','Equalizer8KHz','Equalizer16KHz'];
const miniBands=['Equalizer90Hz','Equalizer250Hz','Equalizer500Hz','Equalizer1KHz','Equalizer3KHz','Equalizer8KHz'];
const eq=ids=>({gain:Object.fromEntries(ids.map(k=>[k,0])),frequency:Object.fromEntries(ids.map((k,i)=>[k,90+i*100]))});
function fixture(type='Mini'){const m={hardware:{device_type:type},fader_status:Object.fromEntries(['A','B','C','D'].map((f,i)=>[f,{channel:['Mic','Chat','Music','System'][i],mute_state:'Unmuted',mute_type:'All'}])),levels:{volumes:Object.fromEntries(['Mic','Chat','Music','System','Game','Console','LineIn','Sample','Headphones','LineOut','MicMonitor'].map(c=>[c,128]))},mic_status:{mic_type:'Dynamic',mic_gains:{Dynamic:63},equaliser:eq(fullBands),equaliser_mini:eq(miniBands),noise_gate:{enabled:true,threshold:-54,attenuation:100},compressor:{threshold:0,makeup_gain:5}},router:{Microphone:{Headphones:true,BroadcastMix:false}}};ui.status={mixers:{test:m},files:{profiles:['Default']}};ui.serial='test';ui.layer={enabled:true,pages:[newPage('One'),newPage('Two')]};ui.savedLayer=structuredClone(ui.layer);ui.actionPage=0;ui.button=0;ui.tab='actions';ui.apps=[{name:'<Spotify>',executable:'player.exe',channel:'Music',slot:0,colour:'#009dff',reset_volume:75}];ui.savedApps=structuredClone(ui.apps);ui.channel='Music';ui.appPage=1;ui.adding=false;ui.appEdit=null;ui.appLive={routes:[],runtime:{active:true,channel:'Music',page:0,page_count:1,pickup:[true,false,false,false],volume:[75,null,null,null]}};ui.compare=false;return m;}
test('mixer renders real input and output data without simulated meters',()=>{fixture();const html=renderMixer();assert.equal((html.match(/data-volume=/g)||[]).length,8);assert(html.includes('50%'));assert(!html.includes('simulado'));});
test('reserved navigation never exposes an arbitrary action editor',()=>{fixture();ui.button=5;const html=renderControls();assert(!html.includes('id="action-kind"'));assert(html.includes('Três cliques'));});
test('applications show pickup, preparation and safe runtime messages',()=>{fixture();ui.appLive.runtime.message='Precisas de <quatro canais> livres.';const html=renderApplications();assert(html.includes('Move até 75%'));assert(html.includes('&lt;Spotify&gt;'));assert(!html.includes('data-app-volume'));assert(html.includes('baixa primeiro os quatro faders'));assert(html.includes('Não medem o som instantâneo'));assert(html.includes('Precisas de &lt;quatro canais&gt; livres.'));assert(html.includes('id="apps-mode-message"'));ui.appLive.runtime.active=false;assert(renderApplications().includes('Precisas de &lt;quatro canais&gt; livres.'));});
test('Mini/full model gating and EQ use only the available capabilities',()=>{fixture();assert(renderMic().includes('SetEqMiniGain'));assert(!renderMic().includes('&quot;SetEqGain&quot;'));fixture('Full');assert(renderControls().includes('apenas para o Mini'));assert(renderApplications().includes('apenas para o Mini'));assert(renderMic().includes('eq-Equalizer16KHz'));assert(!renderMic().includes('eq-Equalizer90Hz'));});
test('routing follows the real router orientation and command names',()=>{fixture();const html=renderRouting();assert(html.includes('Microfone'));assert(html.includes('SetRouter'));assert(html.includes('BroadcastMix'));});
test('sample actions reveal the physical destination and actual audio list safely',()=>{const m=fixture();m.sampler={banks:{B:{BottomRight:{order:'Random',samples:[{name:'<intro>.wav'}]}}}};ui.button=2;ui.layer.pages[0].actions[2]={kind:'play_sample',bank:'B',button:'BottomRight'};const html=renderControls();assert(html.includes('Página 1 → Botão C'));assert(html.includes('Áudio 4 · Inferior direito'));assert(html.includes('&lt;intro&gt;.wav'));assert(html.includes('Ordem aleatória'));assert(!html.includes('/ BottomRight'));});
test('saved sampler associations distinguish play and stop across pages and exclude other slots',()=>{fixture();ui.savedLayer.pages[0].actions[0]={kind:'play_sample',bank:'A',button:'TopLeft'};ui.savedLayer.pages[1].actions[4]={kind:'stop_sample',bank:'A',button:'TopLeft'};ui.layer.pages[0].actions[2]={kind:'play_sample',bank:'A',button:'TopLeft'};const html=sampleAssignments(ui.savedLayer,'A','TopLeft');assert(html.includes('Botão A'));assert(html.includes('Bleep'));assert(html.includes('Página 2'));assert(html.includes('Reproduzir'));assert(html.includes('Parar'));assert(!html.includes('Botão C'));assert(sampleAssignments(ui.savedLayer,'B','TopLeft').includes('Sem botão físico associado'));});
test('partial read failures preserve drafts and do not mask the successful area',()=>{fixture();ui.layer.pages[0].name='Rascunho';ui.apps[0].name='Editado';const layer=structuredClone(ui.layer),apps=structuredClone(ui.apps);applyAuxiliary([{status:'rejected',reason:new Error('<USB>')},{status:'fulfilled',value:{applications:[],runtime:{active:false}}}]);assert.deepEqual(ui.layer,layer);assert.deepEqual(ui.apps,apps);assert.equal(ui.actionsError,'<USB>');assert.equal(ui.appsError,'');assert(renderControls().includes('&lt;USB&gt;'));assert.match(renderControls(),/data-save="actions" disabled/);applyAuxiliary([{status:'fulfilled',value:ui.savedLayer},{status:'rejected',reason:new Error('Aplicações indisponíveis')}]);assert.equal(ui.actionsError,'');assert.equal(ui.appsError,'Aplicações indisponíveis');assert.deepEqual(ui.layer,layer);assert.deepEqual(ui.apps,apps);applyAuxiliary([{status:'fulfilled',value:ui.savedLayer},{status:'fulfilled',value:{applications:ui.savedApps}}]);assert.equal(ui.appsError,'');});
test('service failures and missing hardware have distinct recovery instructions',()=>{fixture();ui.serviceError='<timeout>';assert(renderDisconnected().includes('contactar o serviço'));assert(renderDisconnected().includes('&lt;timeout&gt;'));ui.serviceError='';assert(renderDisconnected().includes('cabo USB'));assert(!renderDisconnected().includes('Abre o GoXLR Personalizado'));});

import {renderDiagnostics} from '../daemon/web-content/redesign/app.mjs';
test('diagnostics distinguish missing logs from a clean session and escape driver events',()=>{
 fixture();
 ui.page='diagnostics';
 ui.diagnostics={log_available:false};
 assert.match(renderDiagnostics(),/indisponível/);
 ui.diagnostics={log_available:true,session_start:'12:00:00',disconnects:1,usb_errors:3,
  last_usb_issue:{},recovery:{},recovery_seconds:0,events:[{time:'12:01:00',message:'<input>',kind:'issue'}]};
 const html=renderDiagnostics();
 assert.match(html,/&lt;input&gt;/);
 assert.match(html,/0 s/);
 assert.match(html,/Desconexões/);
});

test('diagnostics show the previous sessions and measured USB latency independently',()=>{
 ui.diagnostics={log_available:false,latency:{samples:256,total:400,failed:1,p95_ms:4.2,max_ms:55},
   previous_sessions:[{start:'<last>',disconnects:2,usb_errors:4}]};
 const html=renderDiagnostics();
 assert.match(html,/P95/);
 assert.match(html,/4[.,]2 ms/);
 assert.match(html,/55 ms/);
 assert.match(html,/&lt;last&gt;/);
 assert.doesNotMatch(html,/<last>/);
});

test('physical strips follow reassigned channels and leave a single slider per input and output',()=>{
 const m=fixture();
 m.fader_status.A.channel='Headphones';
 m.fader_status.A.mute_state='MutedToX';
 m.fader_status.C.channel='Game';
 const html=renderMixer();
 assert.equal((html.match(/data-volume=/g)||[]).length,8);
 assert.equal((html.match(/data-output=/g)||[]).length,3);
 assert.equal((html.match(/data-mute=/g)||[]).length,4);
 assert.match(html,/data-mute="A" aria-pressed="true"/);
 assert.equal((html.match(/id="out-Headphones"/g)||[]).length,1);
 assert.equal((html.match(/id="vol-Mic"/g)||[]).length,1);
 assert.ok(html.indexOf('id="out-Headphones"')<html.indexOf('data-mute="A"'));
 assert.ok(html.indexOf('id="vol-Game"')<html.indexOf('data-mute="C"'));
 assert.ok(html.indexOf('id="vol-Mic"')>html.indexOf('data-mute="D"'));
});
