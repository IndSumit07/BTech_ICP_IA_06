import {randomUUID} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createStreamHandlers} from './stream.js';
import multer from 'multer';
import {parseBuffer} from 'music-metadata';
import {v2 as cloudinary} from 'cloudinary';
import {asyncHandler,httpError,ok} from '../../app/security.js';
import {createTrackStore} from './tracks.js';

const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:32*1024*1024,files:1,fields:8}}).single('audio');
function preview(wav){
  let fmt, data;
  for(let pos=12;pos+8<=wav.length;){
    const len=wav.readUInt32LE(pos+4), end=pos+8+len;
    if(end>wav.length) break;
    if(wav.toString('ascii',pos,pos+4)==='fmt ') fmt=wav.subarray(pos+8,end);
    if(wav.toString('ascii',pos,pos+4)==='data') data=wav.subarray(pos+8,end);
    pos=end+(len%2);
  }
  if(!fmt||fmt.length<16||fmt.readUInt16LE()!==1||!data?.length) throw httpError(400,'INVALID_AUDIO','Upload a PCM WAV recording');
  const clip=data.subarray(0,fmt.readUInt32LE(8)*10);
  const hdr=Buffer.alloc(44);hdr.write('RIFF');hdr.writeUInt32LE(36+clip.length,4);hdr.write('WAVEfmt ',8);hdr.writeUInt32LE(16,16);fmt.copy(hdr,20,0,16);hdr.write('data',36);hdr.writeUInt32LE(clip.length,40);
  return Buffer.concat([hdr,clip]);
}
export function createFeature(ctx){
  const lib=createTrackStore(ctx.db);
  async function member(code,user){if(code) ctx.ports.rooms.requireMember(await ctx.ports.rooms.read(code),user.id);}
  function register({router}){
    const auth=ctx.authGuards.requireAuth;
    router.get('/tracks',auth,asyncHandler(async(req,res)=>{
      await member(req.query.roomCode,req.user);
      ok(res,await lib.listTracks(req.query));
    }));
    router.get('/tracks/:id',auth,asyncHandler(async(req,res)=>{
      await member(req.query.code,req.user);ok(res,await lib.getPlayable(req.params.id,req.query.code));
    }));
    const media=createStreamHandlers(lib,ctx,{secret:ctx.config.jwtSecret,ttlSec:ctx.config.streamUrlTtlSec});
    router.get('/tracks/:id/cover',media.serveCover);
    router.post('/tracks/:id/ticket',auth,media.issueTicket);
    router.get('/tracks/:id/stream',media.streamTrack);
    async function authorize(req,res,next){
      if(req.params.code)ctx.ports.rooms.requireHost(await ctx.ports.rooms.read(req.params.code),req.user.id);
      else if(req.user.role!=='ADMIN')throw httpError(403,'FORBIDDEN','Admin access required');
      next();
    }
    router.post(['/admin/tracks','/rooms/:code/tracks'],auth,asyncHandler(authorize),upload,asyncHandler(async(req,res)=>{
      const {title,artist,licence,genre,attribution=artist}=req.body;
      if(![title,artist,licence,genre,attribution].every(v=>typeof v==='string' && v.trim() && v.length<=300))throw httpError(400,'VALIDATION_ERROR','Complete all track and licence fields');
      if(!req.file||!['audio/wav','audio/wave','audio/x-wav'].includes(req.file.mimetype))throw httpError(400,'INVALID_AUDIO','A PCM WAV file is required');
      preview(req.file.buffer);
      const {format}=await parseBuffer(req.file.buffer,{mimeType:'audio/wav'});
      const id=randomUUID(),key=id+'.wav';
      await mkdir(lib.assetDir,{recursive:true});const file=join(lib.assetDir,key);await writeFile(file,req.file.buffer);
      if(ctx.config.cloudinaryUrl){
        const url=new URL(ctx.config.cloudinaryUrl);
        cloudinary.config({cloud_name:url.hostname,api_key:url.username,api_secret:url.password});
        await cloudinary.uploader.upload(file,{public_id:id,resource_type:'video',type:'authenticated'});
      }
      await lib.createTrack({id,title,artist,genre,licence,attribution,durationMs:Math.round(format.duration*1000),storageKey:key,storageProvider:'local',sizeBytes:req.file.size,createdBy:req.user.id,roomCode:req.params.code?.toUpperCase()||null});
      ok(res,await lib.getPlayable(id,req.params.code),'Track uploaded',201);
    }));
  }
  return {register,ports:{getPlayable:lib.getPlayable,stats:lib.stats},seed:lib.seed,ready:lib.ready};
}
