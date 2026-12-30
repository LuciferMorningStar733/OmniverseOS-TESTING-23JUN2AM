const fs=require('node:fs');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const source=fs.readFileSync('frontend/src/lib/cortexActions.js','utf8')
  .replace('import { crud } from "./api";','')
  .replace(/^export /gm,'');
let writes=[], events=[], mode='ok';
const sandbox={URL,Date,JSON,CustomEvent:class {constructor(type){this.type=type}},
 window:{dispatchEvent(e){events.push(e.type)}},
 crud(resource){return {async create(data){assert.equal(resource,'tasks');writes.push(data);if(mode==='error')throw Error('offline');if(mode==='missing')return {};if(mode==='wrong')return {id:'x',...data,title:'different'};return {id:'record-1',...data}}}}};
vm.createContext(sandbox);
vm.runInContext(source+'\nthis.fns={parseActions,executeActions,buildActionSummary};',sandbox);
const {parseActions,executeActions,buildActionSummary}=sandbox.fns;
const vals=(x)=>JSON.parse(JSON.stringify(x));
function task(s,title,desc=''){
 const a=vals(parseActions(s));const tasks=a.filter(x=>x.type==='add_task');
 assert.equal(tasks.length,1,s);assert.deepEqual(tasks[0],{type:'add_task',title,description:desc,label:'Task: '+title});return a;
}
(async()=>{
const fixtures=[
 ['Please open Tasks and create exactly one harmless task titled "QA-CORTEX-02" with description "Verify one task, not two."','QA-CORTEX-02','Verify one task, not two.'],
 ['Create task "Fix UI and animations!" with description "Preserve V2.0 and motion."','Fix UI and animations!','Preserve V2.0 and motion.'],
 ['create a new task "Build Next.js"','Build Next.js'],
 ['create task Review Hyderabad leads','Review Hyderabad leads'],
 ['add "QA: Review and verify" to my todo list','QA: Review and verify'],
 ['add Draft V2.0 report to roadmap','Draft V2.0 report'],
 ['Create task “Last-Minute QA” with description “Keep the original UI.”','Last-Minute QA','Keep the original UI.'],
 ['Cortex, create task "Case-sensitive API"','Case-sensitive API'],
 ['open task board then create a task named "Release Notes"','Release Notes'],
 ["create task 'Send quote' description: 'Do it tomorrow.'",'Send quote','Do it tomorrow.'],
 ['create task Verify task data with description Check status','Verify task data','Check status']
];
for(const [s,t,d] of fixtures)task(s,t,d);
const opening=task(fixtures[0][0],fixtures[0][1],fixtures[0][2]);assert.equal(opening[0].appId,'tasks');assert.equal(opening.length,2);
for(const x of ['Tell me how to create task "Not actual"','do not create task "Not requested"','create task "Ambiguous" and then delete tasks','create task "A','create task A then create task B'])assert.equal(vals(parseActions(x)).filter(a=>a.type==='add_task').length,0,x);
assert.equal(vals(parseActions('open Notes'))[0].appId,'notes');
assert.equal(vals(parseActions('open Tasks and open Notes')).filter(x=>x.type==='open_app').length,2);
const toRun=opening.filter(a=>a.type==='add_task');
const ok=await executeActions(toRun);assert.equal(writes.length,1);assert.equal(ok[0].success,true);assert.equal(ok[0].recordId,'record-1');assert.deepEqual(events,['cortex:tasks-changed']);assert.match(buildActionSummary(ok),/QA-CORTEX-02/);
for(const failure of ['missing','wrong','error']){mode=failure;const prior=events.length;const r=await executeActions(toRun);assert.equal(r[0].success,false);assert.equal(buildActionSummary(r),null);assert.equal(events.length,prior);}
console.log('PASS 11 task grammar fixtures, opening order/one create, 5 no-write controls, 2 existing app commands, verified receipt and 3 failure cases.');
})().catch(e=>{console.error(e);process.exit(1)});
