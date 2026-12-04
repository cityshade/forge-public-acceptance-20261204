import {createApp} from './server.mjs';
import {fileURLToPath} from 'node:url';
const port=Number(process.env.PORT||4173);
if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Invalid port');
const app=await createApp(fileURLToPath(new URL('./data/',import.meta.url)));
app.listen(port,'127.0.0.1',()=>console.log('Local prototype: http://127.0.0.1:'+port));
