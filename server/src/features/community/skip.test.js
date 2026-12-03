import test from 'node:test';
import assert from 'node:assert/strict';
import {reconcile,takeNext} from './skip.js';
test('three distinct active voters advance once and stale ballots fail',async()=>{
 const room={currentItem:{id:'x'},queue:[],skipVoters:[],settings:{skipThresholdPct:60},playback:{version:4}};
 let advances=0;
 const ports={rooms:{activeIds:()=>['a','a','b','c','d']},playback:{advance:()=>{advances++;room.currentItem=takeNext(room);}}};
 const vote=userId=>reconcile(room,[],ports,()=>{},{userId,currentItemId:'x'});
 for(const id of ['a','a','b']) await vote(id);
 assert.equal(advances,0);
 await vote('c'); await assert.rejects(vote('d'),{status:409}); assert.equal(advances,1);
});
