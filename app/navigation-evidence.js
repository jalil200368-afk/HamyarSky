// UIA document identity and substantial changes in the set/position of
// visible page controls. Never equate moving the pointer with navigation.
function pageControls(items) {
  return items.filter(i => i.target?.control?.scope === "chrome-page");
}
function navigationEvidence(before,after) {
  const a=pageControls(before||[]), b=pageControls(after||[]);
  if(!a.length || !b.length || a[0].target.window!==b[0].target.window) return false;
  const oldDoc=a.find(i=>i.documentId)?.documentId,newDoc=b.find(i=>i.documentId)?.documentId;
  if(oldDoc && newDoc && oldDoc!==newDoc)return true;
  const first=new Map(a.map(i=>[i.target.control.id,i])),last=new Map(b.map(i=>[i.target.control.id,i]));
  let removed=0,added=0,moved=0;
  for(const [id,i] of first){
    const j=last.get(id);
    if(!j){removed++;continue;}
    if(Math.abs(i.y-j.y)>12 || Math.abs(i.x-j.x)>12)moved++;
  }
  for(const id of last.keys()) if(!first.has(id))added++;
  // One intermittent accessible item is observed in real scans. It is not
  // enough evidence of a navigation or scroll.
  return Math.max(removed,added)+moved >= 2;
}
module.exports={pageControls,navigationEvidence};
