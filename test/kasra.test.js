const test=require("node:test"),assert=require("node:assert/strict");
const {plan}=require("../app/kasra-plan");
test("Persian and English navigation",()=>{
for(const [s,expected] of [
["روی Hardware کلیک کن بعد برو پایین",["click Hardware","press pagedown"]],
["روی Issues بزن بعدش صبر کن بعد برو بالا",["click Issues","wait","press pageup"]],
["Click History, then scroll down.",["click History","press pagedown"]],
["دو بار برو پایین",["press pagedown","wait","press pagedown"]],
["روی Search Wikipedia بزن بعد بنویس Computer بعد اینتر بزن",["click Search Wikipedia","type {{value1}}","press enter"]]
])assert.deepEqual(plan(s).lines,expected);
assert.throws(()=>plan("روی حذف نزن"));
assert.throws(()=>plan("روی Issues بزن بعد یه چیزی"));
assert.equal(plan("run workflow wiki-test"),null);
});
test("Github counted links require a unique match",()=>{
 const {findLabel}=require("../app/controls/map");
 const a={role:"link",name:"Issues (106)"},q={label:"Issues"};
 assert.equal(findLabel([a],q),a);
 assert.equal(findLabel([a,{...a,name:"Issues"}],q),null);
});

test("language links tolerate article counts, never arbitrary suffixes or ambiguous targets",()=>{
 const {findLabel,cleanName}=require("../app/controls/map");
 const q={label:"فارسی"};
 assert.deepEqual(plan("روی فارسی کلیک کن").lines,["click فارسی"]);
 for(const name of ["فارسی ۱٬۱۲۳٬۰۰۰+ مقاله","فارسي ۱,۱۲۳,۰۰۰+ مقاله","فارسی ۱۲ مقاله"]){
   const link={role:"link",name:cleanName(name)};
   assert.equal(findLabel([link],q),link);
   assert.equal(findLabel([link,{role:"link",name:"فارسی"}],q),null);
   assert.equal(findLabel([{...link,role:"button"}],q),null);
 }
 assert.equal(findLabel([{role:"link",name:"فارسی حذف"}],q),null);
 assert.equal(findLabel([{role:"link",name:"فارسی ۱۲"}],q),null);
});
