import {randomBytes} from 'node:crypto';
import {mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {MongoMemoryServer} from 'mongodb-memory-server';
import {startServer} from '../src/app/main.js';

const dbPath=fileURLToPath(new URL('../data/demo-db/',import.meta.url));
await mkdir(dbPath,{recursive:true});
const db=await MongoMemoryServer.create({instance:{dbPath,dbName:'pulsesync'}});
try {
  const port=Number(process.env.PORT||5000);
  const server=await startServer({host:'127.0.0.1',env:{PORT:String(port),MONGO_URI:db.getUri('pulsesync'),JWT_SECRET:randomBytes(32).toString('hex'),CLIENT_URL:'http://localhost:'+port}});
  for(const {feature} of server.features) await feature.seed?.();
  console.log('PulseSync demo ready at http://localhost:'+server.port);
  async function shutdown(){await server.stop();await db.stop({doCleanup:false});process.exit(0);}
  process.once('SIGINT',shutdown);process.once('SIGTERM',shutdown);
} catch(err){await db.stop({doCleanup:false});throw err;}
