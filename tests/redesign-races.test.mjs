import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as model from '../daemon/web-content/redesign/model.mjs';
import {t} from '../daemon/web-content/redesign/i18n.mjs';

const source=fs.readFileSync(new URL('../daemon/web-content/redesign/app.mjs',import.meta.url),'utf8');
function fixture(){
 const pending=[],timers=[];
 const status={mixers:{A:{hardware:{device_type:'Mini'}},B:{hardware:{device_type:'Mini'}}},config:{},files:{}};
 const context=vm.createContext({...model,__tr:t,structuredClone,library:{clip:null},
  setTimeout:fn=>{timers.push(fn);return timers.length;},clearTimeout(){},
  devicePath:(area,serial)=>`/api/${area}/${serial}`,
  request:async path=>path==='/api/get-devices'?status:new Promise((resolve,reject)=>pending.push({path,resolve,reject}))
 });
 vm.runInContext(source.replace(/^import .*;\r?$/gm,'').replace(/\bexport /g,'')
  .replace("if(typeof document!=='undefined')boot();",'')+`
  render=()=>{};updateHeader=()=>{};updateReadErrors=()=>{};syncLiveValues=()=>{};
  globalThis.app={ui,refresh};`,context);
 const {ui,refresh}=context.app;
 Object.assign(ui,{serial:'A',connected:true,status});
 return {ui,refresh,pending,timers};
}

test('switching devices discards delayed configurations and schedules the new device',async()=>{
 const {ui,refresh,pending,timers}=fixture();
 const first=refresh();await new Promise(setImmediate);
 assert.deepEqual(pending.map(p=>p.path),['/api/button-actions/A','/api/application-controls/A']);
 ui.serial='B';ui.layer=ui.savedLayer=ui.apps=ui.savedApps=ui.liveLayer=ui.appLive=null;
 await refresh();
 pending[0].resolve({enabled:true,pages:[model.newPage('Only on A')]});
 pending[1].resolve({applications:[{name:'Only on A'}]});
 await first;
 assert.equal(ui.layer,null);assert.equal(ui.apps,null);assert.equal(timers.length,1);
 timers.shift()();await new Promise(setImmediate);
 assert.deepEqual(pending.slice(2).map(p=>p.path),['/api/button-actions/B','/api/application-controls/B']);
 pending[2].resolve({enabled:true,pages:[model.newPage('Only on B')]});
 pending[3].resolve({applications:[{name:'Only on B'}]});
 await new Promise(setImmediate);
 assert.equal(ui.layer.pages[0].name,'Only on B');assert.equal(ui.apps[0].name,'Only on B');
});

test('late read failures for a previous device do not mark the selected device as failed',async()=>{
 const {ui,refresh,pending}=fixture();
 const first=refresh();await new Promise(setImmediate);
 ui.serial='B';pending[0].reject(new Error('A disconnected'));pending[1].reject(new Error('A disconnected'));
 await first;
 assert.equal(ui.actionsError,'');assert.equal(ui.appsError,'');assert.equal(ui.serviceError,'');
});

test('the recorder preserves navigation shortcuts and gives them readable labels',()=>{
 let keydown;
 const {ui}=fixture();
 const context=vm.createContext({...model,__tr:t,ui,notify:()=>{},render:()=>{},
  document:{addEventListener:(type,handler)=>{keydown=handler;}}});
 vm.runInContext(source.match(/document\.addEventListener\('keydown',event=>\{.*?\}\);/)[0],context);
 for(const [code,key,vk] of [['Space',' ',32],['Enter','Enter',13],['Tab','Tab',9],['Backspace','Backspace',8],['Delete','Delete',46],['ArrowLeft','ArrowLeft',37],['ArrowUp','ArrowUp',38],['ArrowRight','ArrowRight',39],['ArrowDown','ArrowDown',40]]){
  ui.recording=true;ui.layer={pages:[model.newPage('Shortcuts')]};ui.actionPage=0;ui.button=0;
  ui.layer.pages[0].actions[0]=model.newAction('shortcut');
  keydown({preventDefault(){},code,key,ctrlKey:true,altKey:false,shiftKey:false,metaKey:false,repeat:false});
  assert.deepEqual(Array.from(ui.layer.pages[0].actions[0].keys),[17,vk]);
  assert(!/[\u0000-\u001f]/.test(model.describeKeys([17,vk])));
 }
});
