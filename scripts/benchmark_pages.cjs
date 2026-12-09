/* Real Chromium page timing against two Nginx builds sharing the same API.
 * NODE_PATH must expose playwright; --browser supplies an installed Chromium executable.
 * No user credentials, cookies or API payloads are written to the report.
 */
const {chromium}=require('playwright');
const fs=require('node:fs/promises');
const path=require('node:path');
const assert=require('node:assert/strict');
const options=Object.fromEntries(process.argv.slice(2).reduce((pairs,value,index,all)=>index%2?pairs:[...pairs,[value.replace(/^--/,''),all[index+1]]],[]));
const root=path.resolve(__dirname,'..');
const samples=Number(options.samples||5);
const median=values=>{const s=[...values].sort((a,b)=>a-b);return s.length%2?s[(s.length-1)/2]:(s[s.length/2-1]+s[s.length/2])/2;};
async function main(){
 const credentials=JSON.parse(await fs.readFile(options.credentials,'utf8'));
 const browser=await chromium.launch({headless:true,executablePath:options.browser});
 const report={browser:await browser.version(),network:{latency_ms:40,download_bytes_per_second:500000,upload_bytes_per_second:250000,cpu_slowdown:4},
  metric:'navigation start until login usable, or authenticated overview counts and five layer rows rendered; two animation frames before timestamp',samples:[]};
 const output=options.output||path.join(root,'local/performance/pages-comparison.json');
 try{
  for(let index=0;index<samples;index++)for(const scenario of ['anonymous','guest','authenticated'])for(const variant of ['before','after']){
   const base=options[variant];
   const context=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:1440,height:1000}});
   try{
    if(scenario!=='anonymous'){
     const response=await context.request.post(base+'/api/auth/'+(scenario==='guest'?'guest':'login'),{
      headers:{Origin:base},data:scenario==='guest'?{}:{username:credentials.admin_username,password:credentials.admin_password}});
     assert.equal(response.status(),200,scenario+' login failed');
    }
    const page=await context.newPage();
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    const cdp=await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:40,downloadThroughput:500000,uploadThroughput:250000});
    await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
    for(const cache of ['cold','repeat']){
     if(cache==='cold')await page.goto(base+'/#overview',{waitUntil:'commit'});
     else await page.reload({waitUntil:'commit'});
     await page.waitForFunction(scenario=>scenario==='anonymous'?
      !!document.querySelector('.login-guest')&&!document.querySelector('.login-guest').disabled:
      document.querySelectorAll('.layer-row').length===5&&[...document.querySelectorAll('.stat-card strong')].every(node=>/^\d+$/.test(node.textContent)),scenario,{timeout:30000});
     const timing=await page.evaluate(async()=>{
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      const entries=performance.getEntriesByType('resource');
      return {ready_ms:Math.round(performance.now()),transferred_bytes:entries.reduce((sum,entry)=>sum+entry.transferSize,0),
       js_encoded_bytes:entries.filter(entry=>new URL(entry.name).pathname.endsWith('.js')).reduce((sum,entry)=>sum+entry.encodedBodySize,0),
       script_count:entries.filter(entry=>new URL(entry.name).pathname.endsWith('.js')).length};
     });
     assert.deepEqual(errors,[],'browser errors');
     const sample={index:index+1,scenario,variant,cache,...timing};report.samples.push(sample);console.log(JSON.stringify(sample));
     await fs.writeFile(output,JSON.stringify(report,null,2));
    }
    if(scenario!=='anonymous'){
     const me=await context.request.get(base+'/api/auth/me');const session=await me.json();
     await context.request.post(base+'/api/auth/logout',{headers:{Origin:base,'X-CSRF-Token':session.csrf},data:{}});
    }
   }finally{await context.close();}
  }
  report.summary=[];
  for(const scenario of ['anonymous','guest','authenticated'])for(const cache of ['cold','repeat']){
   const row={scenario,cache};for(const variant of ['before','after']){
    const values=report.samples.filter(x=>x.scenario===scenario&&x.cache===cache&&x.variant===variant).map(x=>x.ready_ms).sort((a,b)=>a-b);
    row[variant]={median_ms:median(values),p95_ms:values[Math.ceil(values.length*.95)-1]};
   }
   row.reduction_percent=Math.round((1-row.after.median_ms/row.before.median_ms)*10000)/100;
   report.summary.push(row);
  }
  await fs.writeFile(output,JSON.stringify(report,null,2));console.log(JSON.stringify(report.summary,null,2));
 }finally{await browser.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
