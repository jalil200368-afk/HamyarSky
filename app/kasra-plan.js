// Typed commands only. Compile the whole sequence before any input is sent.
function plan(raw) {
  const s = raw.trim().replace(/[.؟!]+$/u,"").replace(/^لطفاً?\s+/u,"");
  if (!/^(?:روی |رو |برو |اسکرول |بزن |کلیک |اینتر|صبر |کروم |صفحه |تایپ |بنویس |دو بار |یه |یک |اول |click |scroll )/iu.test(s)) return null;
  const parts=s.replace(/^اول /,"").split(/\s*(?:،?\s+(?:و\s+)?بعد(?:ش)?\s+|,\s*then\s+|\s+then\s+|،\s*بعد\s*|؛)\s*/iu);
  const lines=[], inputs={};
  if(parts.length>8) throw Error("حداکثر ۸ مرحله وارد کن.");
  for(const part of parts){
    const t=part.trim();
    const m=/^(?:روی |رو |بزن روی |کلیک کن روی |click )(.+?)(?: رو)?(?: کلیک کن| بزن)?$/iu.exec(t);
    if (/^(?:اسکرول کن پایین|برو پایین|صفحه رو ببر پایین|scroll down|یه صفحه برو پایین|یک صفحه برو پایین|پایین برو|اسکرول پایین)$/i.test(t)) lines.push("press pagedown");
    else if (/^(?:اسکرول کن بالا|برو بالا|صفحه رو ببر بالا|scroll up|بالا برو)$/i.test(t)) lines.push("press pageup");
    else if(t==="دو بار برو پایین") lines.push("press pagedown","wait","press pagedown");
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
  return {lines,inputs};
}
module.exports={plan};
