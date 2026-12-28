import * as L from '../_build/js/release/build/logic/game/game.js';import {makeHost} from './autotune/host-mock.mjs';import fs from 'fs';
const h=makeHost({});h.loadAssist=()=>'on';const say=(n)=>(...a)=>console.log(n,a.map(x=>typeof x+':'+(x&&x.constructor&&x.constructor.name)+':'+(typeof x==='object'?JSON.stringify(x)+' keys '+Object.keys(x)+' isArray '+Array.isArray(x):String(x))).join(' | '));
h.online={open:say('open'),send:say('send'),rtt:()=>0.1,note:say('note'),leave:say('leave'),broken:say('broken')};
h.render=new Proxy({},{get:(_,k)=>k==='showTrail'?say('trail'):()=>0});
L.init(h,1);L.menuCmd('play',0,0);L.menuCmd('set',0,2);L.menuCmd('go',0,0);L.onlineStart(true,2,false);
try{L.onlineMessage('ready','',[1,0]);for(let i=0;i<300;i++)L.fixedUpdate(1/240);L.frameUpdate(1/60);console.log('ok')}catch(e){console.log('ERR',e.stack)}
const s=fs.readFileSync('_build/js/release/build/logic/game/game.js','utf8');const show=(re,n)=>{const i=s.search(re);console.log('-----',re,i);if(i>=0)console.log(s.slice(i,i+n))};
show(/function \S*online__message/,2600);show(/function \S*online__hear/,2500);show(/function \S*online__ready/,900);show(/\S*host__online__send\b.*=>/,300);show(/\S*host__show__trail\b.*=>/,200);console.log(s.slice(-1500));
