import test from 'node:test';
import assert from 'node:assert/strict';
import {editQueue} from './queue.js';
test('votes converge, toggle and enforce ownership and reorder version',async()=>{
 const room={code:'R',settings:{whoCanAdd:'EVERYONE'},queue:[],queueVersion:0};
 const edit=(event,data,userId='a',role='LISTENER')=>editQueue(room,{userId,role},event,data,{getPlayable:async()=>({})});
 await edit('queue:add',{trackId:'one'}); await edit('queue:add',{trackId:'two'},'b');
 const [a,b]=room.queue;
 await edit('queue:vote',{itemId:b.id}); assert.equal(room.queue[0].id,b.id);
 await edit('queue:vote',{itemId:b.id}); assert.deepEqual(b.votes,[]);
 await assert.rejects(edit('queue:remove',{itemId:b.id}),{status:403});
 await assert.rejects(edit('queue:reorder',{}),{status:403});
 await assert.rejects(edit('queue:reorder',{baseVersion:0},'a','DJ'),{status:409});
 await edit('queue:reorder',{baseVersion:4,itemIds:[b.id,a.id]},'a','DJ');
 assert.equal(room.queue[0].id,b.id);
});
