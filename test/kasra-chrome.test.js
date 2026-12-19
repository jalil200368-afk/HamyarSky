const test = require("node:test");
const assert = require("node:assert/strict");
const {plan} = require("../app/kasra-plan");
const {workflow} = require("../app/workflows");
const {controlMap} = require("../app/controls/map");
const command = "توی کروم روی لینک تاریخچه کلیک کن، بعد دو بار صفحه رو به پایین ببر";
test("bounded colloquial page commands",()=>{
  assert.deepEqual(plan(command).lines,["click لینک تاریخچه","press pagedown","wait","press pagedown"]);
  assert.deepEqual(plan("۳ بار صفحه را به بالا ببر").lines,["press pageup","wait","press pageup","wait","press pageup"]);
  assert.throws(()=>plan("چهار بار برو پایین بعد دو بار برو بالا"));
  assert.deepEqual(plan("روی تاریخچه کلیک کن").lines,["click تاریخچه"]);
});
function scenario(mode) {
  let round=0;
  const events=[];
  const guard={
    signal:new AbortController().signal,read:async()=>"screen",
    async observe(){
      round++;
      const controls=["chrome-ui","chrome-page"].map((scope,i)=>({
        id:mode==="replace" && round>1 ? "new"+i:String(i),
        name:"تاریخچه",role:"link",scope,x:i?round*100:0,y:20,width:40,height:20
      }));
      if(mode==="other") controls.forEach(c=>delete c.scope);
      this.observation={map:controlMap({window:"a",controls},{x:0,y:0,width:1000,height:1000})};
    },
    access:{run:async()=>round>1},
    focused:async()=>({window:mode==="switch"?"b":"a"})
  };
  const start=()=>workflow(command,{plan:plan(command),guard,async run(steps,resolve){
    for(const step of steps){
      let verify;
      const s=await resolve(step,async()=>{},fn=>{verify=fn});
      if(!s)continue;
      if(verify)await verify();
      events.push(s.x??s.text);
    }
  }});
  return {start,events};
}
test("a moved link is re-read once and clicked once, ignoring browser UI",async()=>{
  const {start,events}=scenario();
  await start();
  assert.deepEqual(events,[220,"pagedown","pagedown"]);
});
test("no clicks in other apps or on replacement links, no scroll in another window",async()=>{
  for(const mode of ["other","replace","switch"]){
    const {start,events}=scenario(mode);
    await assert.rejects(start,/کروم|شناسه/);
    assert.deepEqual(events,mode==="switch"?[220]:[]);
  }
});
