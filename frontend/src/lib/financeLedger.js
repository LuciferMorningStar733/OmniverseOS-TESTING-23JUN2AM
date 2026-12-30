// All totals are integer paise. The existing API returns at most 200 records.
export const MAX_PAISE = 100_000_000_000;
export const LEDGER_LIMIT = 200;
export function parsePaise(input) {
  if (typeof input !== "number" && typeof input !== "string") return null;
  const raw = String(input).trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(raw)) return null;
  const [whole, fraction = ""] = raw.split(".");
  const amount = Number(whole)*100 + Number(fraction.padEnd(2,"0"));
  return Number.isSafeInteger(amount) && amount > 0 && amount <= MAX_PAISE ? amount : null;
}
export function validDate(value) {
  if(typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const millis=Date.parse(value+"T00:00:00Z");
  return Number.isFinite(millis) && new Date(millis).toISOString().slice(0,10)===value && value>="1900-01-01";
}
export function utcDate(now=new Date()) { return now.toISOString().slice(0,10); }
export function formatPaise(value) {
  if (!Number.isSafeInteger(value)) return "—";
  const absolute=Math.abs(value);
  return (value<0?"−":"")+"₹"+Math.floor(absolute/100).toLocaleString("en-IN")+"."+String(absolute%100).padStart(2,"0");
}
export function validateEntry(form) {
  const amount=parsePaise(form.amount);
  const title=typeof form.title==="string"?form.title.trim():"";
  const category=typeof form.category==="string"?form.category.trim():"";
  if(amount===null||!title||title.length>200||!category||category.length>80||
    !["expense","income"].includes(form.type)||!validDate(form.date)) return null;
  return {title,amount:amount/100,category,type:form.type,date:form.date};
}
export function ledgerSummary(rows,today,categories) {
  if(!Array.isArray(rows)||!validDate(today)) return null;
  let invalid=0;
  const seen=new Set(), valid=[];
  for(const row of rows) {
    const data=row&&validateEntry(row);
    if(!data||typeof row.id!=="string"||!row.id||seen.has(row.id)) {invalid++;continue;}
    seen.add(row.id);
    valid.push({...data,id:row.id,paise:parsePaise(data.amount)});
  }
  const month=today.slice(0,7), monthRows=valid.filter(r=>r.date.startsWith(month)&&r.date<=today);
  const sum=(items,type)=>items.filter(r=>r.type===type).reduce((acc,r)=>acc+r.paise,0);
  // The 200-row endpoint can truncate the current period; never infer a complete result.
  const partial=rows.length>=LEDGER_LIMIT||invalid>0;
  const income=sum(monthRows,"income"),expense=sum(monthRows,"expense"),net=income-expense;
  const known=new Map(categories.map(c=>[c.value,c]));
  const breakdown=new Map();
  for(const row of monthRows.filter(r=>r.type==="expense")) {
    const cat=known.get(row.category)??{value:"other",label:"Other",color:"#94A3B8"};
    const prior=breakdown.get(cat.value);
    breakdown.set(cat.value,{name:cat.label,color:cat.color,paise:(prior?.paise??0)+row.paise});
  }
  const byCat=[...breakdown.values()].map(x=>({...x,amount:x.paise/100})).sort((a,b)=>b.paise-a.paise);
  const sparkline=Array.from({length:7},(_,i)=>{
    const date=new Date(today+"T00:00:00Z");date.setUTCDate(date.getUTCDate()+i-6);
    const key=utcDate(date);
    return {day:key.slice(5),value:sum(valid.filter(x=>x.date===key),"expense")/100};
  });
  return {partial,invalid,month,income,expense,net,byCat,sparkline,
    burnRate:Math.round(expense/Number(today.slice(8))),savingsRate:income>0?net/income*100:null,
    recent:[...valid].sort((a,b)=>b.date.localeCompare(a.date)||b.id.localeCompare(a.id)),
    monthCount:monthRows.length,futureCount:valid.filter(x=>x.date>today).length};
}
export function matchingReceipt(record,entry) {
  const verified=record&&validateEntry(record);
  return typeof record?.id==="string"&&record.id.length>0&&!!verified&&
    Object.keys(entry).every(key=>verified[key]===entry[key]);
}
