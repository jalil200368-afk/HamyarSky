// Parse only a target phrase, never the text to be entered. Keep exact labels
// unless the user supplies an explicit role, region or spatial qualifier.
const { matchingLabels } = require("./controls/map");
const norm = s => s.normalize("NFC").replace(/ي/g,"ی").replace(/ك/g,"ک").replace(/[\s\u200c]+/gu," ").trim();
function targetIntent(text) {
  let label = norm(text), role, scope, region, horizontal, vertical;
  const prefix = /^(لینک|پیوند|دکمه|کلید|کادر|فیلد|گزینه)\s+/u.exec(label);
  if(prefix){
    role = ({لینک:"link",پیوند:"link",دکمه:"button",کلید:"button",کادر:"field",فیلد:"field"})[prefix[1]];
    label = label.slice(prefix[0].length);
  }
  // An explicit browser address field is not a website search field.
  if (/^(?:نوار آدرس(?: کروم)?|آدرس بار|address bar|Address and search bar)$/iu.test(label)) {
    return { label:"Address and search bar", role:"field", scope:"chrome-ui" };
  }
  for(let i=0;i<5;i++){
    const old=label;
    let m=/(?:\s+(?:در|داخل|توی|تو))?\s+(?:سمت\s+)?(راست|چپ)(?:\s+(?:صفحه|پنجره))?$/u.exec(label);
    if(m){ if(horizontal && horizontal!==m[1]) throw Error("موقعیت راست و چپ متناقض است."); horizontal=m[1]; label=label.slice(0,m.index).trim(); continue; }
    m=/(?:\s+(?:در|داخل|توی|تو))?\s+(بالای|بالا|پایین|پایینِ|وسط)(?:\s+(?:صفحه|پنجره))?$/u.exec(label);
    if(m){const v=m[1].startsWith("بالا")?"بالا":m[1].startsWith("پایین")?"پایین":"وسط";if(vertical && vertical!==v)throw Error("موقعیت عمودی متناقض است.");vertical=v;label=label.slice(0,m.index).trim();continue;}
    m=/(?:\s+(?:در|داخل|توی|تو))?\s+(جدول|فهرست|لیست)(?:\s+(?:صفحه|پنجره))?$/u.exec(label);
    if(m){const r=m[1]==="جدول"?"table":"list";if(region && region!==r)throw Error("ناحیه هدف متناقض است.");region=r;label=label.slice(0,m.index).trim();continue;}
    m=/\s+(?:در|داخل|توی|تو)\s+(نوار ابزار(?: کروم)?|صفحه(?: کروم)?)$/u.exec(label);
    if(m){scope=m[1].startsWith("نوار")?"chrome-ui":"chrome-page";label=label.slice(0,m.index).trim();continue;}
    if(label===old)break;
  }
  if(!label)throw Error("نام کنترل مشخص نیست.");
  return {label,role,scope,region,horizontal,vertical};
}

function within(items, intent) {
  return items.filter(item => {
    if(intent.role && item.role!==intent.role) return false;
    if(intent.scope && item.target.control.scope!==intent.scope) return false;
    if(intent.region && item.region!==intent.region) return false;
    if(intent.horizontal || intent.vertical){
      // Fractions of the actual window/document from UIA. Missing geometry
      // is unknown, not the entire display. Mid-zone is deliberately separate.
      const p=item.relative;
      if(!p || ![p.x,p.y].every(n=>Number.isFinite(n)&&n>=0&&n<=1))return false;
      if(intent.horizontal==="راست" && p.x<0.60) return false;
      if(intent.horizontal==="چپ" && p.x>0.40) return false;
      if(intent.vertical==="بالا" && p.y>0.40) return false;
      if(intent.vertical==="پایین" && p.y<0.60) return false;
      if(intent.vertical==="وسط" && (p.y<0.40 || p.y>0.60))return false;
    }
    return true;
  });
}
function resolveTarget(items,intent) {
  const matches=matchingLabels(within(items,intent),{label:intent.label});
  return { item:matches.length===1 ? matches[0]:null,count:matches.length };
}
module.exports={targetIntent,within,resolveTarget};
