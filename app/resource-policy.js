// Resource thresholds apply only to our local inference server, never to
// another process. A sustained CPU reading avoids reacting to a short burst.
const GiB=1024**3;
function pressure({free,cpu,previous=0}) {
  const high=Number.isFinite(cpu)&&cpu>=0.85?previous+1:0;
  return {high,stop:free<2*GiB||high>=2};
}
function enoughMemory(free,running){return free >= (running?2:3)*GiB;}
module.exports={pressure,enoughMemory};
