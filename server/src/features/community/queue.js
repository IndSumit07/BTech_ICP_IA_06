import { randomUUID } from 'node:crypto';

export function reject(status, message) {
  throw Object.assign(new Error(message), {status, code: ({400:'VALIDATION_ERROR',403:'FORBIDDEN',404:'NOT_FOUND',409:'CONFLICT',429:'RATE_LIMIT'})[status]});
}
export const queueFields = {
  queue: [{_id:false, id:{type:String,required:true}, trackId:String, addedBy:String, addedAt:Number, votes:[String]}],
  queueVersion:{type:Number,default:0}
};
export function queueView(room) {
  return {version:room.queueVersion, items:room.queue.map(({id,trackId,addedBy,addedAt,votes})=>({id,trackId,addedBy,addedAt,votes:[...votes]}))};
}
export async function editQueue(room, user, event, data, library) {
  const elevated = ['HOST','DJ'].includes(user.role);
  const uid = String(user.userId);
  if (event === 'queue:add') {
    if (!elevated && room.settings.whoCanAdd !== 'EVERYONE') reject(403,'Only DJs may add tracks here');
    if (typeof data.trackId !== 'string' || !data.trackId.trim()) reject(400,'Choose a track');
    await library.getPlayable(data.trackId, room.code);
    room.queue.push({id:randomUUID(), trackId:data.trackId, addedBy:uid, addedAt:Date.now(), votes:[]});
  } else if (event === 'queue:reorder') {
    if (!elevated) reject(403,'DJ controls required');
    if (data.baseVersion !== room.queueVersion) reject(409,'Queue changed. Try again.');
    const byId = new Map(room.queue.map(item=>[item.id,item]));
    if (!Array.isArray(data.itemIds) || data.itemIds.length !== byId.size || new Set(data.itemIds).size !== byId.size || data.itemIds.some(id=>!byId.has(id))) reject(400,'Send each queue item once');
    room.queue = data.itemIds.map(id=>byId.get(id));
  } else {
    const index = room.queue.findIndex(item=>item.id===data.itemId);
    if (index < 0) reject(404,'Queue item is gone');
    const item = room.queue[index];
    if (event === 'queue:remove') {
      if (!elevated && item.addedBy !== uid) reject(403,'Remove only your own tracks');
      room.queue.splice(index,1);
    } else if (event === 'queue:vote') {
      item.votes = item.votes.includes(uid) ? item.votes.filter(id=>id!==uid) : [...item.votes,uid];
      room.queue.sort((a,b)=>b.votes.length-a.votes.length || a.addedAt-b.addedAt || a.id.localeCompare(b.id));
    } else reject(400,'Unknown queue operation');
  }
  room.queueVersion++;
  return queueView(room);
}
