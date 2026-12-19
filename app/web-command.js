// Exact typed web navigation; no model, mouse or clipboard required.
function webCommand(raw) {
 if(typeof raw!=="string") return null;
 const s=raw.trim().replace(/[\u200c\u200f\u200e]/g," ").replace(/\s+/g," ").replace(/[؟!]+$/u,"").trim();
 const m=/^open\s+(?:the\s+)?(?:website\s+)?(.+?)\s+in\s+(?:google\s+)?chrome$/iu.exec(s) ||
 /^open\s+(https?:\/\/\S+)$/iu.exec(s) ||
 /^(?:لطفا[ً]?\s+)?(?:سایت\s+)?(.+?)\s+(?:رو|را)\s+(?:توی|تو|داخل|در)\s+(?:گوگل\s+)?کروم\s+باز\s+کن$/u.exec(s) ||
 /^(?:لطفا[ً]?\s+)?(?:سایت\s+)?(.+?)\s+(?:رو|را)\s+باز\s+کن$/u.exec(s);
 if(!m) return null;
 const name=m[1].trim();
 const aliases=new Map([["ویکی پدیا","https://www.wikipedia.org/"],["ویکیپدیا","https://www.wikipedia.org/"],["wikipedia","https://www.wikipedia.org/"],["اینستاگرام","https://www.instagram.com/"],["instagram","https://www.instagram.com/"]]);
 if(aliases.has(name.toLowerCase()))return aliases.get(name.toLowerCase());
 if(!/^https?:\/\/[^\/?#@\s\\]+(?:[\/?#][^\s\\]*)?$/iu.test(name)||/[\u0000-\u001f\u007f]/u.test(name)) return null;
 return name;
}
module.exports = { webCommand };
