// Read-only soak test against the local daemon. No device commands or log contents.
import {setTimeout as delay} from 'node:timers/promises';
const [duration=86400,interval=30]=process.argv.slice(2).map(Number);
if(![duration,interval].every(n=>Number.isSafeInteger(n)&&n>=1&&n<=86400)){
  throw Error('Expected duration and interval in seconds (1 to 86400).');
}
const started=performance.now(),end=started+duration*1000;
let baseline,last,checks=0,problems=0,slowest=0;
do{
  checks++;
  let issue='';
  try{
    const response=await fetch('http://localhost:14564/api/diagnostics',{
      signal:AbortSignal.timeout(5000),redirect:'error'
    });
    if(!response.ok)throw Error('HTTP '+response.status);
    const d=await response.json();
    if(!d.log_available||!d.session_start||!d.latency)throw Error('Missing session log or USB timing data');
    const {session_start,disconnects,usb_errors,latency:{failed,p95_ms,max_ms}}=d;
    slowest=Math.max(slowest,max_ms);
    const now={session_start,disconnects,usb_errors,failed};
    baseline??=now;
    if(!d.mini_connected)issue='Mini disconnected';
    else if(session_start!==baseline.session_start)issue='Session changed';
    else if(disconnects!==baseline.disconnects||usb_errors!==baseline.usb_errors||failed!==baseline.failed)issue='USB counters changed';
    if(checks===1||checks%120===0||last!==issue){
      console.log(JSON.stringify({checks,issue,p95_ms,max_ms,disconnects,usb_errors,failed}));
    }
    baseline=now;
  }catch(error){
    issue=error.message;
    if(issue!==last)console.error(issue);
  }
  if(issue)problems++;
  last=issue;
  const remaining=end-performance.now();
  if(remaining<=0)break;
  await delay(Math.min(interval*1000,Math.ceil(remaining)));
}while(true);
console.log(JSON.stringify({seconds:Math.round((performance.now()-started)/1000),checks,problems,slowestObservedMs:slowest}));
if(problems)process.exitCode=1;
