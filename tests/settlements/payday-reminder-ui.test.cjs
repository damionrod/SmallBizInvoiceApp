const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');const {chromium}=require('playwright');
test('reminder settings validate before saving, persist preferences and keep existing defaults',async()=>{
 const server=(await import(require.resolve('@sparticuz/chromium'))).default,browser=await chromium.launch({headless:true,executablePath:await server.executablePath(),args:server.args});
 try{const page=await browser.newPage(),root=path.join(__dirname,'../..'),src=fs.readFileSync(path.join(root,'public/payroll.js'),'utf8');
 const html=fs.readFileSync(path.join(root,'public/index.html'),'utf8').replace(/<script\b[\s\S]*?<\/script>/gi,'');await page.setContent(html);
 const save=src.slice(src.indexOf('  async function savePayrollSettings(){'),src.indexOf('  async function addPayItem(){'));
 await page.evaluate(save=>{
 const $=id=>document.getElementById(id),num=v=>Number(v||0),currency=()=> 'NZD',appSettings=()=>({email:window.email,currency:'NZD'}),state={businessId:'business',settings:{},payItems:[],leaveTypes:[],docTypes:[]};
 window.email='business@example.test';window.saved=[];window.err='';window.SAAS={state:{user:{id:'user'}}};
 const client=()=>({from:name=>({upsert:async row=>{saved.push({name,row});return {}}})}),load=async()=>{},toast=()=>{},payrollError=m=>{window.err=m};
 $('payrollSettingCountry').innerHTML='<option value="NZ">NZ</option>';$('payrollSettingFrequency').value='weekly';$('payrollSettingPayDay').value='4';$('payrollSettingPrefix').value='EMP';
 eval(save+';window.saveReminderSettings=savePayrollSettings;');
 },save);
 await page.locator('#payrollSettingReminderEnabled').evaluate(e=>e.checked=true);await page.evaluate(()=>saveReminderSettings());assert.equal(await page.evaluate(()=>saved.length),0);assert.match(await page.evaluate(()=>err),/next payday/);
 await page.locator('#payrollSettingReminderDate').fill('2026-12-10');await page.evaluate(()=>{email='';return saveReminderSettings()});assert.equal(await page.evaluate(()=>saved.length),0);assert.match(await page.evaluate(()=>err),/business email/);
 await page.evaluate(()=>{email='business@example.test';return saveReminderSettings()});const row=await page.evaluate(()=>saved[0].row);assert.equal(row.payday_reminder_enabled,true);assert.equal(row.payday_reminder_next_date,'2026-12-10');assert.equal(row.payday_reminder_timezone,'Pacific/Auckland');assert.equal(row.default_pay_day,4);assert.equal(row.default_pay_frequency,'weekly');assert.equal(await page.evaluate(()=>saved[0].name),'payroll_settings');
 await page.locator('#payrollSettingReminderEnabled').evaluate(e=>e.checked=false);await page.locator('#payrollSettingReminderDate').fill('');await page.evaluate(()=>saveReminderSettings());assert.equal(await page.evaluate(()=>saved[1].row.payday_reminder_enabled),false);
 }finally{await browser.close()}
});
