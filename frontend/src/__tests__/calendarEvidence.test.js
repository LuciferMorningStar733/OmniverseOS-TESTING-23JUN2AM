import {civilDate,civilDistance,localDateKey,navigate,normalizeCalendar,normalizeLegacyCalendar,ordinal,upcomingEvents,weekStart,createReceipt} from "../lib/calendarEvidence";
const item=(id,date,time)=>({id,title:id,date,time,color:"#00F0FF",description:""});
const board=(items,has_more=false,invalid_count=0)=>({schema:1,items,has_more,invalid_count,limit:200});
test("local civil date round trips without UTC date shift",()=>{
 const d=new Date(2026,11,30,0,0);expect(localDateKey(d)).toBe("2026-12-30");
 expect(localDateKey(civilDate("2026-12-30"))).toBe("2026-12-30");expect(civilDate("2026-02-30")).toBeNull();
 expect(ordinal("2024-02-29")).not.toBeNull();expect(ordinal("2025-02-29")).toBeNull();
});
test("today future timed events and unknown time remain visible, earlier events excluded and sorted",()=>{
 const items=[item("late","2026-12-30","19:00"),item("old","2026-12-30","07:00"),item("unknown","2026-12-30",null),item("next","2026-12-31","10:00"),item("soon","2026-12-30","10:30"),item("previous","2026-12-29","23:55")];
 expect(upcomingEvents(items,new Date(2026,11,30,10,0)).map(x=>x.id)).toEqual(["soon","late","unknown","next"]);
});
test("calendar-day countdown works over month and DST",()=>{
 expect(civilDistance("2027-01-01",new Date(2026,11,31,23,59))).toBe(1);
 expect(civilDistance("2026-03-09",new Date(2026,2,8,0))).toBe(1);
 expect(civilDistance("2026-11-02",new Date(2026,10,1,23))).toBe(1);
 expect(civilDistance("2026-12-30",new Date(2026,11,30,23,59))).toBe(0);
});
test("week navigation goes seven civil days and resets Monday",()=>{
 const d=new Date(2026,11,30,15,30),mon=weekStart(d);
 expect(localDateKey(mon)).toBe("2026-12-28");expect(mon.getHours()).toBe(0);
 expect(localDateKey(navigate(d,"week",1))).toBe("2027-01-06");
 expect(localDateKey(navigate(d,"month",-1))).toBe("2026-11-01");
 expect(localDateKey(weekStart(new Date(2026,10,1,18)))).toBe("2026-10-26");
});
test("invalid or duplicate list not mistaken for empty and unknown time retained",()=>{
 expect(normalizeCalendar([])).toBeNull();expect(normalizeCalendar(board([item("a","2026-12-30","25:00")]))).toBeNull();
 const a=item("a","2026-12-30",null);expect(normalizeCalendar(board([a,a]))).toBeNull();
 expect(normalizeCalendar(board([a],true,2))).toEqual({items:[a],hasMore:true,invalid:2});
 expect(createReceipt({...a,time:"09:00"},{...a,time:"10:00"})).toBe(false);
});

test("legacy list cap is conservatively treated as incomplete and malformed rows counted",()=>{
 const rows=Array.from({length:200},(_,i)=>item("x"+i,"2026-12-30","09:00"));rows[2]={...rows[2],date:"2026-02-31"};
 expect(normalizeLegacyCalendar(rows)).toMatchObject({hasMore:true,invalid:1,legacy:true});
 expect(normalizeLegacyCalendar([item("x","2026-12-30","wrong")]).items[0].time).toBeNull();
});
