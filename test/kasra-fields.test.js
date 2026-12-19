const test = require("node:test");
const assert = require("node:assert/strict");
const { workflow } = require("../app/workflows");
const { plan } = require("../app/kasra-plan");
const { controlMap, cleanName } = require("../app/controls/map");
const { typeWindowsText } = require("../app/input-guard");

function scenario(names, change = Infinity, label = "جستجو") {
  const events = [];
  let count = 0;
  const items = controlMap({window:"chrome",controls:[
    ["button","جستجو"],["field","Address and search bar"],
    ...names.map(name=>["field",name]),
  ].map(([role,name],i)=>({name,role,id:String(i),x:100*i,y:10,width:60,height:40}))},
  {x:0,y:0,width:1000,height:1000});
  const guard = {
    signal:new AbortController().signal, read:async()=>"picture",
    async observe(){this.observation={map:items};},
    access:{run:async method=>method==="matches"},
    focused:async()=>({window:"chrome",field:{id:++count >= change ? "1":"2"}}),
  };
  const line = "روی "+label+" کلیک کن بعد بنویس کامپیوتر بعد اینتر بزن";
  const noop = async()=>{};
  const start = () => workflow(line, {guard,plan:plan(line), async run(steps,resolve){
    for(const step of steps){
      let verify;
      const s=await resolve(step,noop,v=>{verify=v;});
      if(s.action==="click") events.push(s.x);
      if(s.action==="type") await typeWindowsText(s.text,
        {active:()=>"chrome",type:c=>events.push(c)},noop,noop,"chrome",verify);
      if(s.action==="press"){await verify();events.push(s.text);}
    }
  }});
  return {start,events};
}

test("Persian search selects the field before typing and Enter",async()=>{
  for(const [name,label] of [["جست‌وجو در ویکی‌پدیا","جستجو"],["Search Wikipedia","جستجو در ویکی‌پدیا"],["جستجو","کادر جستجو"]]){
    const {start,events}=scenario([name],Infinity,label);
    await start();
    assert.deepEqual(events,[230,..."کامپیوتر","enter"]);
  }
  assert.equal(cleanName("abc\u202edef"),"");
});
test("no button or address fallback and no ambiguous click",async()=>{
  for(const names of [[],["جستجو","Search Wikipedia"]]){
    const {start,events}=scenario(names);
    await assert.rejects(start,/کادر متن/);
    assert.deepEqual(events,[]);
  }
});
test("stop before typing, mid-text or before Enter on focus loss",async()=>{
  for(const change of [1,3,Array.from("کامپیوتر").length+1]){
    const {start,events}=scenario(["جستجو"],change);
    await assert.rejects(start,/فعال نیست/);
    assert.deepEqual(events,[230,...Array.from("کامپیوتر").slice(0,change-1)]);
  }
});
