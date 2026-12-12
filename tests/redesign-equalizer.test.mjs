import test from 'node:test';
import assert from 'node:assert/strict';
import {eqHistory,curveCommand,bandLimits,dragValue,eqCommand,equalizerChart,fullBands,miniBands} from '../daemon/web-content/redesign/equalizer.mjs';
import {eqDefaults} from '../daemon/web-content/redesign/priority.mjs';

function settings(ids){
  return {frequency:eqDefaults(ids),gain:Object.fromEntries(ids.map(id=>[id,0]))};
}

test('Mini drag uses a logarithmic frequency scale and clamps both axes',()=>{
  const limits=bandLimits(true,settings(miniBands),'Equalizer250Hz');
  assert.deepEqual(limits,[100,300,.1]);
  assert.deepEqual(dragValue([250,-6],Math.log10(200/250)/3,-1/6,limits),[200,-3]);
  assert.deepEqual(dragValue([196.3,-3],0,1/18,limits),[196.3,-4]);
  assert.deepEqual(dragValue([250,-6],2,-2,limits),[300,9]);
  assert.deepEqual(dragValue([250,-6],-2,2,limits),[100,-9]);
});

test('Full-size drag respects adjacent bands and each hardware step',()=>{
  const eq=settings(fullBands);
  eq.frequency.Equalizer1KHz=700;
  const limits=bandLimits(false,eq,'Equalizer500Hz');
  assert.deepEqual(limits,[300,700,100]);
  assert.deepEqual(dragValue([500,0],.02,0,limits),[600,0]);
  assert.deepEqual(dragValue([500,0],.3,0,limits),[700,0]);
  assert.deepEqual(dragValue([31.5,0],.01,0,bandLimits(false,eq,'Equalizer31Hz')),[34,0]);
});

test('Chart selects a valid band after switching device and displays A/B guides',()=>{
  for(const [mini,ids,count] of [[true,miniBands,6],[false,fullBands,10]]){
    const eq=settings(ids);
    const html=equalizerChart(mini,eq,'missing',{A:eq,B:eq});
    assert.equal(html.match(/class="eq-point"/g).length,count);
    assert.equal(html.match(/aria-pressed="true"/g).length,1);
    assert.ok(html.includes('value="'+ids[0]+'" selected'));
    assert.match(html,/id="eq-db" type="number" min="-9" max="9"/);
    assert.equal(html.match(/<path class="eq-ref/g).length,2);
    assert.doesNotMatch(html,/NaN|undefined|Infinity/);
  }
});

test('An edit binds the two new values to the original profile, model and band state',()=>{
  assert.deepEqual(eqCommand(true,'Voice','Equalizer250Hz',[250,-6],[196.3,-3]),{
    SetEqBand:{profile:'Voice',band:{Mini:'Equalizer250Hz'},previous:[250,-6],value:[196.3,-3]}
  });
});

test('undo, redo, branch and external edits respect the active EQ curve',()=>{
 const first=settings(miniBands),history=eqHistory(true,first);
 const second=structuredClone(first),other=structuredClone(first);
 second.gain.Equalizer250Hz=-3;
 other.frequency.Equalizer250Hz=221;
 assert.equal(history.undo(),undefined);
 history.accept(second);
 assert(history.matches(structuredClone(second)));
 assert(!history.matches(other));
 history.accept(history.undo());
 assert(history.matches(first));
 assert.equal(history.redo(),second);
 history.accept(history.redo());
 assert(history.matches(second));
 history.accept(history.undo());
 history.accept(other);
 assert.equal(history.redo(),undefined);
 assert.equal(history.undo(),first);
});
test('EQ history stays bounded and entire curves are sent in one guarded command',()=>{
 const first=settings(fullBands),history=eqHistory(false,first);
 for(let i=1;i<=200;i++){
  const value=structuredClone(first);
  value.frequency.Equalizer16KHz=14000+(i%40)*100;
  history.accept(value);
 }
 let steps=0;
 while(history.undo()){history.accept(history.undo());steps++;}
 assert.equal(steps,50);
 const target=history.redo();
 assert.deepEqual(curveCommand(false,'Studio',first,target),{
   SetEqCurve:{profile:'Studio',curve:{Full:{previous:first,value:target}}}
 });
});
