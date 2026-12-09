const {chromium}=require('playwright');
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1280,height:760}});
const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>m.type()==='error'&&errs.push(m.text()));
await p.goto('file:///'+process.argv[2]);await p.waitForTimeout(2500);
await p.screenshot({path:process.argv[3]});console.log(errs.join('\n')||'no errors');await b.close()})()
