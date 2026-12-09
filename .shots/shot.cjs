const {chromium}=require('playwright');
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1});
await p.goto('http://127.0.0.1:8195/#/resources');await p.waitForSelector('text=Items tracked');
await p.locator('.ant-segmented-item',{hasText:'Short'}).click();
await p.getByRole('button',{name:'Add item'}).click();await p.getByLabel('Need amount').fill('99999');await p.waitForTimeout(1200);
await p.screenshot({path:process.argv[2]});await b.close()})()
