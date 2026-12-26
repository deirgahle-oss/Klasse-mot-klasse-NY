// Run explicitly against a configured preview/test database. This exercises the
// actual function and database. --write also creates and removes a test competition.
import assert from 'node:assert/strict';
import {createServer} from 'vite';

if(!process.env.NETLIFY_DB_URL)throw Error('Integrasjonstesten krever en konfigurert testdatabase.');
const server=await createServer({server:{middlewareMode:true},appType:'custom'});
let gameId;
let failed=false;
let lastOperation='setup';
const realFetch=globalThis.fetch;
const organizerId='integration-organizer';
let signedInAs=organizerId;
globalThis.fetch=(input,options)=>{
 if(input==='https://identity.example.test/user'){
  return Promise.resolve(signedInAs?Response.json({id:signedInAs,confirmed_at:new Date().toISOString()}):new Response(null,{status:401}));
 }
 return realFetch(input,options);
};
globalThis.netlifyIdentityContext={url:'https://identity.example.test',token:'integration-fixture'};
try {
 const {default:handler}=await server.ssrLoadModule('/netlify/functions/game.mts');
 const call=async(op,extra={},expectedStatus=200)=>{
  lastOperation=op;
  const response=await handler(new Request('https://internal-preview.test/api/game',{
   method:'POST',headers:{'Content-Type':'application/json',Origin:'https://public-preview.test'},
   body:JSON.stringify({op,id:gameId,view:'admin',...extra}),
  }));
  assert.equal(response.status,expectedStatus,`API operation ${op} should succeed`);
  return response.json();
 };
 signedInAs=null;
 await call('list',{},401);
 signedInAs=organizerId;
 const list=await call('list');
 for(const game of list.games){
  const state=await call('state',{id:game.id});
  assert.equal(state.game.id,game.id);
  assert.ok(Number.isFinite(state.serverNow));
 }
 console.log(`Database integration passed: list and transactional state loading (${list.games.length} competitions).`);
 if(process.argv.includes('--write'))try {
  const created=await call('create',{title:'Automatisk integrasjonstest',classes:['Testklasse']});
  gameId=created.id;
  assert.ok(gameId);
  signedInAs='different-integration-organizer';
  try {
   assert.ok(!(await call('list')).games.some(game=>game.id===gameId));
   await call('state',{},404);
   await call('delete',{},404);
  } finally {
   signedInAs=organizerId;
  }
  const state=await call('state');
  assert.equal(state.game.id,gameId);
  assert.equal(state.game.state.phase,'waiting');
  assert.ok(Number.isFinite(state.serverNow));
  await call('question',{question:{text:'Testoppgave',author:'arrangør',min:0,max:100,step:1,unit:'antall',correct:50}});
  const loaded=await call('state');
  assert.equal(loaded.game.questions.length,1);
  const questionId=loaded.game.questions[0].id;
  const player=await call('join',{name:'Testdeltaker',className:'Testklasse',view:'student'});
  await call('start');
  await call('answer',{...player,view:'student',questionId,value:50,sequence:1,locked:true});
  const student=await call('state',{...player,view:'student'});
  assert.equal(student.answer.value,50);
  assert.equal(student.answer.locked,true);
  assert.equal(student.game.questions[0].correct,null);
  const screen=await call('state',{view:'screen'});
  assert.equal(screen.game.questions[0].correct,null);
  assert.equal(screen.game.share,undefined);
  assert.equal(screen.players,undefined);
  assert.equal((await call('state')).game.questions[0].correct,50);
  await call('restart');
  await call('question',{question:{...loaded.game.questions[0],correct:''}});
  await call('start');
  await call('answer',{...player,view:'student',questionId,value:50,sequence:2,locked:true});
  await call('countdown');
  await new Promise(resolve=>setTimeout(resolve,5100));
  await call('reveal',{correct:60});
  const before=(await call('state',{...player,view:'student'})).answer.points;
  await call('reveal',{correct:50});
  const corrected=await call('state',{...player,view:'student'});
  assert.ok(before<100);
  assert.equal(corrected.answer.points,100);
  assert.equal(corrected.rankings.people[0].points,100);
  console.log('Database integration passed: organizer isolation, public redaction and score recalculation after answer correction.');
 }finally {
  if(gameId){await call('delete');console.log('Integration fixture removed.');}
 }
}catch {
 failed=true;
 // Avoid logging database errors, query parameters or participant credentials.
 console.error(`Database integration failed at ${lastOperation}. No database credentials or query parameters were logged.`);
}finally {
 globalThis.fetch=realFetch;
 delete globalThis.netlifyIdentityContext;
 await server.close();
}
process.exit(failed?1:0);
