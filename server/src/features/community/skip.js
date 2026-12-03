import {reject} from './queue.js';
export const skipFields={skipItemId:String,skipVoters:[String]};
export function takeNext(room){
  room.skipVoters=[];
  room.skipItemId=null;
  if(!room.queue.length) return null;
  room.queueVersion++;
  return room.queue.shift();
}
export async function reconcile(room,effects,ports,publish,ballot){
  const occurrence=room.currentItem?.id;
  if(ballot && (!occurrence || ballot.currentItemId!==occurrence)) reject(409,'The playing track changed');
  const active=new Set(Array.from(await ports.rooms.activeIds(room.code),String));
  if(ballot && !active.has(ballot.userId)) reject(403,'Join the room to vote');
  const votes=new Set(room.skipItemId===occurrence ? room.skipVoters.filter(id=>active.has(id)) : []);
  if(ballot) votes.add(ballot.userId);
  room.skipItemId=occurrence ?? null;
  room.skipVoters=[...votes];
  const needed=Math.max(1,Math.ceil(active.size*(room.settings.skipThresholdPct ?? 60)/100));
  const progress={votes:votes.size,needed,currentItemId:occurrence ?? null};
  effects.push(()=>publish(room.code,'skip:progress',progress));
  if(occurrence && votes.size>=needed) await ports.playback.advance(room,{reason:'VOTE_SKIP',expectedVersion:room.playback.version},effects);
  return progress;
}
