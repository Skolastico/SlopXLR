import {test} from 'node:test';
import assert from 'node:assert/strict';
import {watchStatus,patchMixer} from '../daemon/web-content/redesign/realtime.mjs';

test('status and patch notifications refresh immediately, reconnect and stop without late callbacks',t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const sockets=[],states=[];let updates=0;
 class Socket{constructor(url){this.url=url;sockets.push(this);}send(value){this.sent=JSON.parse(value);}close(){this.onclose?.();}}
 const feed=watchStatus('ws://localhost/api/websocket',()=>updates++,state=>states.push(state),Socket);
 const first=sockets[0];first.onopen();assert.deepEqual(first.sent,{id:1,data:'GetStatus'});
 first.onmessage({data:JSON.stringify({id:1,data:{Status:{mixers:{}}}})});
 first.onmessage({data:JSON.stringify({data:{Patch:[]}})});
 assert.equal(updates,2);assert(feed.connected);assert.deepEqual(states,[true]);
 first.onerror();assert(!feed.connected);assert.deepEqual(states,[true,false]);
 t.mock.timers.tick(1500);assert.equal(sockets.length,2);
 sockets[1].onmessage({data:JSON.stringify({data:{Status:{}}})});assert(feed.connected);
 feed.stop();sockets[1].onmessage({data:JSON.stringify({data:{Patch:[]}})});
 t.mock.timers.tick(3000);assert.equal(sockets.length,2);assert.equal(updates,3);assert(!feed.connected);
});

import {refreshInterval} from '../daemon/web-content/redesign/realtime.mjs';
test('fast fallback remains active during outages, partial errors and app discovery',()=>{
 const ui={connected:true,page:'mixer'};
 assert.equal(refreshInterval(false,ui),1500);
 assert.equal(refreshInterval(true,{...ui,page:'apps'}),1500);
 assert.equal(refreshInterval(true,{...ui,connected:false}),1500);
 assert.equal(refreshInterval(true,{...ui,actionsError:'timeout'}),1500);
 assert.equal(refreshInterval(true,{...ui,appsError:'timeout'}),1500);
 assert(refreshInterval(true,ui)>1500);
});

function mixer(){
 return {mixers:{M:{levels:{volumes:{Music:40}},fader_status:{A:{mute_state:'Unmuted'}}}}};
}
const volume=value=>({op:'replace',path:'/mixers/M/levels/volumes/Music',value});
test('incremental volume and mute edits are applied together without touching drafts',()=>{
 const status=mixer();
 assert(patchMixer(status,[volume(227),{op:'replace',path:'/mixers/M/fader_status/A/mute_state',value:'MutedToX'}]));
 assert.equal(status.mixers.M.levels.volumes.Music,227);
 assert.equal(status.mixers.M.fader_status.A.mute_state,'MutedToX');
});
test('partial, malformed and structural patches fall back without mutating earlier values',()=>{
 const status=mixer();
 for(const bad of [null,volume(-1),volume(300),volume(0.5),volume('0'),
   {...volume(2),op:'remove'}, {...volume(2),path:'/mixers/M/levels/volumes/__proto__'},
   {...volume(2),path:'/mixers/M/levels/volumes/Unknown'}, {...volume(2),path:'/mixers/X/levels/volumes/Music'},
   {...volume(2),path:'/mixers/M/fader_status/A/mute_state'}]){
   assert.equal(patchMixer(status,[volume(200),bad]),false);
   assert.deepEqual(status,mixer());
 }
 assert.equal(patchMixer(status,[]),false);
});
test('old and pre-snapshot WebSocket events cannot overwrite a reconnected mixer',t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const sockets=[],received=[];
 class Socket{constructor(){sockets.push(this);}send(){}close(){this.onclose?.();}}
 const feed=watchStatus('test',data=>received.push(data),()=>{},Socket);
 const send=(i,data)=>sockets[i].onmessage({data:JSON.stringify({data})});
 send(0,{Patch:[volume(0)]});
 send(0,{Status:mixer()});
 sockets[0].close();
 t.mock.timers.tick(1500);
 send(1,{Status:mixer()});
 send(0,{Patch:[volume(1)]});
 send(1,{Patch:[volume(3)]});
 assert.deepEqual(received,[undefined,undefined,[volume(3)]]);
 feed.stop();
});
