let csrf='';
export function setCsrf(value){csrf=value||'';}
export async function api(path,method='GET',body,options={}){
  const response=await fetch('/api'+path,{method,credentials:'same-origin',...options,headers:{'Content-Type':'application/json',...(csrf?{'X-CSRF-Token':csrf}:{}),...(options.headers||{})},body:body===undefined?undefined:JSON.stringify(body)});
  if(options.rawResponse&&response.ok)return response;
  const data=await response.json();
  if(!response.ok){const d=data.error||data.detail;const error=new Error(typeof d==='string'?d:Array.isArray(d)?d.map(x=>x.msg).join('；'):d?.message||'请求失败');error.status=response.status;error.code=d?.code;error.payload=data;throw error;}
  return data;
}
