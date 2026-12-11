import {test} from 'node:test';
import assert from 'node:assert/strict';
import {verifyBuildImages} from './verify-build-images.mjs';

const project='inblack-ci-1234-abcd';
const services=['api-1','api-2','worker','mock-game','mock-pay','web'];

test('inspect six project-scoped image tags directly, without container IDs',()=>{
 const calls=[], messages=[];
 verifyBuildImages((cmd,args)=>calls.push([cmd,...args]),project,message=>messages.push(message));
 assert.equal(messages.length,6);
 assert.deepEqual(calls,services.map(service=>[
  'docker','image','inspect','--format','{{.Id}}',project+'-'+service+':latest'
 ]));
});

test('any missing image fails the gate instead of silently passing',()=>{
 for(const missing of services){
  const calls=[];
  const error=new Error('No such image: '+missing);
  assert.throws(()=>verifyBuildImages((cmd,args)=>{
   calls.push(args.at(-1));
   if(args.at(-1)===project+'-'+missing+':latest')throw error;
  },project,()=>{}),candidate=>candidate===error);
  assert.equal(calls.length,services.indexOf(missing)+1);
 }
});
