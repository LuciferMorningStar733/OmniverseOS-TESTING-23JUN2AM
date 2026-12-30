import {parsePaise,formatPaise,ledgerSummary,validateEntry,matchingReceipt,validDate} from "../lib/financeLedger";
const today="2026-12-30";
const entry=(id,amount,date=today,type="expense",category="food")=>({id,title:id,amount,date,type,category});
const cats=[{value:"food",label:"Food",color:"red"},{value:"travel",label:"Travel",color:"blue"}];
test.each([0,-1,1.001,"1e2","1.2abc","Infinity","",false,null,1000000000.01])("rejects malformed or unsupported amount %s",value=>expect(parsePaise(value)).toBeNull());
test("paise arithmetic, exact negative output, no float accumulation",()=>{
 expect(parsePaise("123.05")).toBe(12305);expect(formatPaise(-102)).toBe("−₹1.02");
 const s=ledgerSummary([entry("a",.1),entry("b",.2),entry("c",.01,today,"income")],today,cats);
 expect(s).toMatchObject({income:1,expense:30,net:-29,partial:false,burnRate:1,savingsRate:-2900});
});
test("current month, prior month, future dates and seven actual day buckets",()=>{
 const s=ledgerSummary([entry("a",100,"2026-11-30"),entry("b",50,"2026-12-24"),entry("c",70,"2026-12-29"),entry("d",99,"2026-12-31")],today,cats);
 expect(s.expense).toBe(12000);expect(s.futureCount).toBe(1);
 expect(s.sparkline.map(x=>x.value)).toEqual([50,0,0,0,0,70,0]);expect(s.savingsRate).toBeNull();
 const crossing=ledgerSummary([entry("a",20,"2026-12-31")],"2027-01-02",cats);
 expect(crossing.expense).toBe(0);expect(crossing.sparkline.map(x=>x.value)).toEqual([0,0,0,0,20,0,0]);
});
test("category totals reconcile, including unknown category and distinct colour",()=>{
 const s=ledgerSummary([entry("a",2,today,"expense","travel"),entry("b",5,today,"expense","unlisted"),entry("c",1)],today,cats);
 expect(s.byCat).toEqual([{name:"Other",color:"#94A3B8",paise:500,amount:5},{name:"Travel",color:"blue",paise:200,amount:2},{name:"Food",color:"red",paise:100,amount:1}]);
 expect(s.byCat.reduce((x,y)=>x+y.paise,0)).toBe(s.expense);
});
test("capped, malformed, duplicate and unknown input distinguish empty known ledger",()=>{
 expect(ledgerSummary(null,today,cats)).toBeNull();
 expect(ledgerSummary([],today,cats)).toMatchObject({partial:false,income:0,expense:0,net:0,savingsRate:null});
 expect(ledgerSummary(Array.from({length:200},(_,i)=>entry(String(i),1)),today,cats).partial).toBe(true);
 expect(ledgerSummary([entry("a",1),entry("a",1),entry("b",NaN)],today,cats)).toMatchObject({partial:true,invalid:2});
});
test("valid ISO dates only and exact acknowledgement",()=>{
 expect(validDate("2024-02-29")).toBe(true);expect(validDate("2026-02-29")).toBe(false);expect(validDate("2026-13-01")).toBe(false);
 const input=validateEntry({title:"  Tea ",amount:"10.01",category:"food",date:today,type:"expense"});
 expect(input).toEqual({title:"Tea",amount:10.01,category:"food",date:today,type:"expense"});
 expect(matchingReceipt({...input,id:"a"},input)).toBe(true);expect(matchingReceipt({...input,id:"a",amount:10.02},input)).toBe(false);
 expect(validateEntry({...input,type:"other"})).toBeNull();
});
