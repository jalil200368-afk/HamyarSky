// Apply the Windows distribution identity in the disposable build checkout.
const fs=require("node:fs"),path=require("node:path");
const p=require("../package.json");
p.name="hamyar-kasra";p.productName="Hamyar-kasra";p.version="0.10.0";
p.build.appId="app.hamyar.kasra";
p.build.nsis.artifactName=p.build.nsis.artifactName.replace("HamyarSky",p.productName);
p.build.artifactName=p.build.artifactName.replace("HamyarSky",p.productName);
p.build.win.executableName=p.productName;
fs.writeFileSync("package.json",JSON.stringify(p,null,2));
for(const file of fs.readdirSync("app",{recursive:true})){
 if(!/\.(js|html|json|css)$/.test(file))continue;
 const f=path.join("app",file);
 const src=fs.readFileSync(f,"utf8");
 const dest=src.replace(/\b(?:Opensky|OpenSky|HamyarSky)\b/g,"Hamyar-kasra");
 if(dest!==src)fs.writeFileSync(f,dest);
}
fs.writeFileSync("assets/icon.svg",'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><rect width="256" height="256" rx="50" fill="#103156"/><path d="M47 58v140m72-140v140M47 128h72" stroke="#fff" stroke-width="22"/><path d="M203 58l-69 70 69 70" fill="none" stroke="#54e5c4" stroke-width="22"/></svg>');
