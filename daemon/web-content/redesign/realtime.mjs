// Only absolute changes to known mixer controls can bypass a full refresh.
// Validate the whole patch first so an unsupported operation leaves no partial edit.
export function patchMixer(status,patch){
  if(!Array.isArray(patch)||!patch.length||!status?.mixers)return false;
  const changes=[];
  for(const item of patch){
    if(item?.op!=='replace'||typeof item.path!=='string')return false;
    const parts=item.path.split('/');
    if(parts.length!==6||parts[0]!==''||parts[1]!=='mixers')return false;
    const [,,serial,section,name,key]=parts;
    if(!Object.hasOwn(status.mixers,serial))return false;
    const mixer=status.mixers[serial],value=item.value;
    if(section==='levels'&&name==='volumes'&&Number.isInteger(value)&&value>=0&&value<=255){
      const volumes=mixer?.levels?.volumes;
      if(!volumes||!Object.hasOwn(volumes,key)||typeof volumes[key]!=='number')return false;
      changes.push([volumes,key,value]);
    }else if(section==='fader_status'&&/^[ABCD]$/.test(name)&&key==='mute_state'&&['Unmuted','MutedToX','MutedToAll'].includes(value)){
      const fader=mixer?.fader_status?.[name];
      if(!fader||!Object.hasOwn(fader,key))return false;
      changes.push([fader,key,value]);
    }else return false;
  }
  for(const [object,key,value] of changes)object[key]=value;
  return true;
}

export function watchStatus(url,onChange,onConnection,Socket=globalThis.WebSocket){
 let socket,retry,closed=false,connected=false;
 const state=value=>{if(connected!==value){connected=value;onConnection(value);}};
 function connect(){
  if(closed||!Socket)return;
  let current;
  try{current=new Socket(url);}catch{retry=setTimeout(connect,1500);return;}
  socket=current;
  current.onopen=()=>{if(!closed&&current===socket)current.send(JSON.stringify({id:1,data:'GetStatus'}));};
  current.onmessage=event=>{
    if(closed||current!==socket)return;
    let data;
    try{data=JSON.parse(event.data).data;}catch{current.close();return;}
    if(data?.Status){state(true);onChange();}
    else if(connected&&Array.isArray(data?.Patch))onChange(data.Patch);
  };
  current.onerror=()=>current.close();
  current.onclose=()=>{
    if(current!==socket)return;
    socket=null;
    state(false);
    if(!closed)retry=setTimeout(connect,1500);
  };
 }
 connect();
 return {get connected(){return connected;},stop(){closed=true;clearTimeout(retry);if(socket){socket.onclose=null;socket.close();}state(false);}};
}

// WebSocket notifications drive state changes. Keep polling while Windows app
// discovery is visible, on read failures, and when notifications are unavailable.
export function refreshInterval(live, ui) {
  return live && ui.connected && !ui.actionsError && !ui.appsError && ui.page !== 'apps'
    ? 30000 : 1500;
}
