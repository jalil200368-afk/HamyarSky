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
