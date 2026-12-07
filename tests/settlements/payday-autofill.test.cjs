const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const src=fs.readFileSync(path.join(__dirname,'../../public/payroll.js'),'utf8');
const helper=src.slice(src.indexOf('  function reminderPaydayOnOrAfter('),src.indexOf('  function nextConfiguredPayDate('));
function fixture(){const nodes={};for(const id of ['payrollSettingReminderTimezone','payrollSettingReminderDate','payrollSettingFrequency','payrollSettingPayDay'])nodes[id]={value:'',dataset:{},listeners:{},addEventListener(k,fn){this.listeners[k]=fn}};
 nodes.payrollSettingReminderTimezone.value='Pacific/Auckland';nodes.payrollSettingFrequency.value='fortnightly';nodes.payrollSettingPayDay.value='1';
 const context={state:{settings:{},runs:[]},$:id=>nodes[id],today:()=> '2026-12-08',Date:class extends Date{constructor(...args){super(...(args.length?args:['2026-12-07T22:00:00Z']))}},Intl,nextPaydayOnOrAfter:(on,day)=>{const d=new Date(on+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+(day-d.getUTCDay()+7)%7);return d.toISOString().slice(0,10)}};
 vm.createContext(context);vm.runInContext(helper,context);return {context,nodes};}
test('autofill uses saved schedules, upcoming payroll, past cycle or configured weekday without a run',()=>{
 const {context:c}=fixture();assert.equal(c.defaultPaydayReminderDate('fortnightly',1),'2026-12-14');
 c.state.runs=[{status:'finalised',pay_frequency:'fortnightly',pay_date:'2026-11-30'}];assert.equal(c.defaultPaydayReminderDate('fortnightly',1),'2026-12-14');
 c.state.runs.push({status:'draft',pay_frequency:'fortnightly',pay_date:'2026-12-15'});assert.equal(c.defaultPaydayReminderDate('fortnightly',1),'2026-12-15','saved manual run payday wins');
 c.state.runs.push({status:'cancelled',pay_frequency:'fortnightly',pay_date:'2026-12-09'});assert.equal(c.defaultPaydayReminderDate('fortnightly',1),'2026-12-15');
 assert.equal(c.defaultPaydayReminderDate('fortnightly',1,'2026-12-21'),'2026-12-21');
 assert.equal(c.defaultPaydayReminderDate('weekly',4,'2026-11-26'),'2026-12-10');
 assert.equal(c.reminderPaydayOnOrAfter('2026-01-31','monthly','2026-02-01'),'2026-02-28');assert.equal(c.reminderPaydayOnOrAfter('2026-01-31','monthly','2026-03-01'),'2026-03-31');
});
test('schedule changes update automatic dates but preserve user-entered dates',()=>{
 const {context:c,nodes}=fixture();c.bindPaydayReminderDate();nodes.payrollSettingReminderDate.value='2026-12-14';nodes.payrollSettingPayDay.value='4';nodes.payrollSettingPayDay.listeners.change();assert.equal(nodes.payrollSettingReminderDate.value,'2026-12-10');
 nodes.payrollSettingReminderDate.value='2026-12-18';nodes.payrollSettingReminderDate.listeners.input();nodes.payrollSettingPayDay.value='1';nodes.payrollSettingPayDay.listeners.change();assert.equal(nodes.payrollSettingReminderDate.value,'2026-12-18');
});
