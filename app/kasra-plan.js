// Typed commands only. Compile the whole sequence before any input is sent.
function plan(raw) {
  let s = raw.trim().replace(/[.؟!]+$/u,"").replace(/^لطفاً?\s+/u,"");
  const prefix = /^(?:توی|تو|داخل|در)\s+(?:برنامه\s+|مرورگر\s+)?(گوگل کروم|کروم|chrome|مایکروسافت اج|اج|edge|notepad|نوت پد|دفترچه یادداشت|فایل اکسپلورر|file explorer|ماشین حساب|calculator)[،,]?\s+/iu.exec(s);
  const names = {"گوگل کروم":"chrome","کروم":"chrome","chrome":"chrome","مایکروسافت اج":"msedge","اج":"msedge","edge":"msedge","notepad":"notepad","نوت پد":"notepad","دفترچه یادداشت":"notepad","فایل اکسپلورر":"explorer","file explorer":"explorer","ماشین حساب":"calculator","calculator":"calculator"};
  const app = prefix ? names[prefix[1].toLowerCase()] : null;
  const scoped = app === "chrome";
  if(prefix) s = s.slice(prefix[0].length);
  if (!/^(?:بالا |پایین |سه بار |چهار بار |[1-4۱-۴] ?بار |روی |رو |برو |اسکرول |بزن |کلیک |اینتر|صبر |کروم |صفحه |تایپ |بنویس |دو بار |یه |یک |اول |click |scroll )/iu.test(s) && !/(?: رو| را) (?:کلیک کن|بزن|انتخاب کن)(?:$|[،؛]|\s+بعد)/u.test(s)) {
    if(app)throw Error("فرمان این برنامه را مشخص‌تر بگو.");
    return null;
  }
  const parts=s.replace(/^اول /,"").split(/\s*(?:،?\s+(?:و\s+)?بعد(?:ش)?\s+|,\s*then\s+|\s+then\s+|،\s*بعد\s*|؛)\s*/iu);
  const lines=[], inputs={};
  if(parts.length>8) throw Error("حداکثر ۸ مرحله وارد کن.");
  for(const part of parts){
    const t=part.trim().replace(/^(?:لطفا[ً]?|اول)\s+/u,"");
    const m=/^(?:روی |رو |بزن روی |کلیک کن روی |click )(.+?)(?: رو| را)?(?: کلیک کن| بزن| انتخاب کن)?$/iu.exec(t) || /^(.+?) (?:رو|را) (?:کلیک کن|بزن|انتخاب کن)$/u.exec(t);
    const scroll = /^(?:(یک|یه|دو|سه|چهار|[1-4۱-۴])\s*بار\s+)?(?:صفحه (?:رو |را )?)?(?:(?:برو |ببر |اسکرول کن |اسکرول )?(?:به )?(بالا|پایین)(?: ببر| برو| اسکرول کن)?)$/u.exec(t);
    if (scroll) {
      const n = ({"یه":1,"یک":1,"دو":2,"سه":3,"چهار":4,"۱":1,"۲":2,"۳":3,"۴":4})[scroll[1]] || Number(scroll[1] || 1);
      for (let i=0;i<n;i++) {
        if (i) lines.push("wait");
        lines.push(scroll[2]==="بالا" ? "press pageup" : "press pagedown");
      }
    }
    else if (/^(?:اسکرول کن پایین|برو پایین|صفحه رو ببر پایین|scroll down|یه صفحه برو پایین|یک صفحه برو پایین|پایین برو|اسکرول پایین)$/i.test(t)) lines.push("press pagedown");
    else if (/^(?:اسکرول کن بالا|برو بالا|صفحه رو ببر بالا|scroll up|بالا برو)$/i.test(t)) lines.push("press pageup");
    else if(/^(?:اینتر(?: رو)? بزن|بزن اینتر|press enter)$/i.test(t)) lines.push("press enter");
    else if(t==="صبر کن") lines.push("wait");
    else if(/^کروم (?:رو )?باز کن$/.test(t)) lines.push("open chrome");
    else if(/^(?:بنویس |تایپ کن )/.test(t)){
      const key="value"+lines.length;
      inputs[key]=t.replace(/^(?:بنویس |تایپ کن )/,"");
      lines.push("type {{"+key+"}}");
    } else if(m && !/[{}]|نزن|نکن| و |،|,| and /iu.test(m[1]) && m[1].length<=96){
      lines.push("click "+m[1]);
    } else {
      if(parts.length===1 && !/[\u0600-\u06ff]/u.test(s)) return null;
      throw Error("مرحله نامشخص است. نمونه: روی Hardware کلیک کن بعد برو پایین");
    }
  }
  if (lines.length > 8) throw Error("حداکثر ۸ مرحله وارد کن.");
  return app ? { lines, inputs, app, ...(scoped ? {chrome:true} : {}) } : {lines,inputs};
}
module.exports={plan};
