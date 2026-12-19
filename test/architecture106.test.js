const test=require("node:test");
const assert=require("node:assert/strict");
const {plan}=require("../app/kasra-plan");
const {controlMap}=require("../app/controls/map");
const {targetIntent,resolveTarget}=require("../app/target-intent");
const {workflow}=require("../app/workflows");
const {navigationEvidence}=require("../app/navigation-evidence");
const bounds={x:0,y:0,width:1920,height:1080}, document={x:0,y:121,width:1920,height:927};
const rows=[
  {id:"history",name:"تاریخچه",role:"link",scope:"chrome-page",region:"list",x:1481,y:361,width:202,height:32},
  {id:"list-abacus",name:"چرتکه",role:"link",scope:"chrome-page",region:"list",x:1481,y:423,width:190,height:32},
  {id:"body-abacus",name:"چرتکه",role:"link",scope:"chrome-page",region:"other",x:1004,y:733,width:37,height:22},
  {id:"left",name:"ذخیره",role:"button",scope:"chrome-page",region:"table",x:200,y:600,width:100,height:32},
  {id:"right",name:"ذخیره",role:"button",scope:"chrome-page",region:"other",x:1500,y:700,width:100,height:32},
  {id:"address",name:"Address and search bar",role:"field",scope:"chrome-ui",region:"other",x:100,y:46,width:900,height:30}
];
const snapshot=(controls=rows,window="chrome-1",app="chrome",doc="article")=>controlMap({window,app,document,documentId:doc,frame:bounds,controls},bounds);
const select=(label,items=snapshot())=>resolveTarget(items,targetIntent(label));
test("real TUF fixture: identical labels disambiguated by region and page-relative side",()=>{
  assert.equal(select("چرتکه").count,2);
  assert.equal(select("چرتکه در فهرست سمت راست صفحه").item.target.control.id,"list-abacus");
  assert.equal(select("چرتکه پایین صفحه").item.target.control.id,"body-abacus");
  assert.equal(select("دکمه ذخیره داخل جدول سمت چپ").item.target.control.id,"left");
  assert.equal(select("ذخیره در فهرست").count,0);
  assert.equal(select("چرتکه سمت چپ").count,0);
  assert.equal(select("نوار آدرس کروم").item.target.control.id,"address");
  const extra={...rows[1],id:"second-list",x:1640,y:500,width:100};
  assert.equal(select("چرتکه سمت راست",snapshot([...rows,extra])).count,2);
  assert.equal(select("چرتکه سمت راست",snapshot(rows).map(({relative,...r})=>r)).count,0);
});
test("whole colloquial plan compiled before input and preserves original typing",()=>{
  const p=plan("لطفا توی کروم روی چرتکه در فهرست سمت راست صفحه کلیک کن، بعدش دو بار صفحه رو به پایین ببر");
  assert.equal(p.app,"chrome");
  assert.deepEqual(p.lines,["click چرتکه در فهرست سمت راست صفحه","press pagedown","wait","press pagedown"]);
  assert.deepEqual(plan("چرتکه رو بزن").lines,["click چرتکه"]);
  const q=plan("روی کادر جستجو کلیک کن بعد بنویس تست ۱۲ ی‌ک بعد اینتر بزن");
  assert.equal(q.inputs.value1,"تست ۱۲ ی‌ک");
  assert.throws(()=>plan("روی چرتکه بزن بعد یه کاری کن"));
});
function runCommand(command,{items=snapshot(),switchWindow=false,wrongApp=false,voice=false}={}){
  const events=[];
  let current=items;
  const guard={signal:new AbortController().signal,read:async()=>"frame",
    async observe(){this.observation={map:current}},
    access:{run:async()=>true},
    focused:async()=>({window:current[0].target.window,app:current[0].app,field:{id:"address"}})};
  const run=async(steps,resolve)=>{
    for(const step of steps){
      let verify;
      const s=await resolve(step,async()=>{},fn=>verify=fn);
      if(!s)continue;
      if(verify)await verify();
      events.push(s.action==="click" ? current.find(i=>i.x===s.x&&i.y===s.y)?.target.control.id:s.text);
      if(switchWindow)current=snapshot(rows,"chrome-2");
    }
  };
  return {events,start:()=>workflow(command,{plan:plan(command),guard,run,voice})};
}
test("a scoped duplicate clicks only once, then two ordered page keys",async()=>{
  const x=runCommand("توی کروم روی چرتکه در فهرست سمت راست صفحه کلیک کن بعد دو بار صفحه رو به پایین ببر");
  await x.start();
  assert.deepEqual(x.events,["list-abacus","pagedown","pagedown"]);
});
test("bare ambiguity, wrong app and window changes fail closed",async()=>{
  const a=runCommand("روی چرتکه کلیک کن");
  await assert.rejects(a.start,/هم‌نام/);assert.deepEqual(a.events,[]);
  const b=runCommand("توی کروم روی تاریخچه بزن",{items:snapshot(rows,"edge-1","msedge")});
  await assert.rejects(b.start,/کروم/);assert.deepEqual(b.events,[]);
  const c=runCommand("توی کروم روی چرتکه سمت راست کلیک کن بعد برو پایین",{switchWindow:true});
  await assert.rejects(c.start,/window changed|کروم/);assert.deepEqual(c.events,["list-abacus"]);
});
test("spoken Persian follows the same local plan",async()=>{
 const x=runCommand("توی کروم روی چرتکه سمت راست بزن",{voice:true});
 await x.start();assert.deepEqual(x.events,["list-abacus"]);
});
test("navigation evidence does not equate arrival, one noisy item or another window with success",()=>{
 const a=snapshot();
 assert.equal(navigationEvidence(a,a),false);
 assert.equal(navigationEvidence(a,snapshot(rows.slice(1))),false);
 assert.equal(navigationEvidence(a,snapshot(rows,"chrome-2")),false);
 assert.equal(navigationEvidence(a,snapshot(rows,"chrome-1","chrome","new-article")),true);
 const moved=rows.map((r,i)=>i<2?{...r,y:r.y+100}:r);
 assert.equal(navigationEvidence(a,snapshot(moved)),true);
});

test("resource thresholds stop only sustained pressure or critically low free memory",()=>{
 const {pressure,enoughMemory}=require("../app/resource-policy");
 const GiB=1024**3;
 assert.equal(enoughMemory(2.5*GiB,false),false);
 assert.equal(enoughMemory(2.5*GiB,true),true);
 assert.equal(pressure({free:9*GiB,cpu:.99}).stop,false);
 assert.equal(pressure({free:9*GiB,cpu:.90,previous:1}).stop,true);
 assert.equal(pressure({free:9*GiB,cpu:.1,previous:1}).high,0);
 assert.equal(pressure({free:1.9*GiB,cpu:.1}).stop,true);
});
