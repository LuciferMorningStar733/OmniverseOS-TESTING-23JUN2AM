import {validContent,normalizeClipboard,normalizeLegacyClipboard,saveReceipt,formatAge} from "../lib/clipboardEvidence";
const item={id:"one",content:"  line 1\n\tline 2  \n",label:"  Notes ",created_at:"2026-12-30T10:00:00Z"};
const board=(items,has_more=false,invalid_count=0)=>({schema:1,items,limit:200,has_more,invalid_count});
test("clipboard preserves exact whitespace, Unicode and line endings",()=>{
 expect(normalizeClipboard(board([item])).items[0]).toEqual(item);
 expect(validContent("   ")).toBe(true);expect(validContent("")).toBe(false);
 expect(validContent("😀".repeat(20000))).toBe(true);expect(validContent("x".repeat(20001))).toBe(false);
 expect(saveReceipt(item,item)).toBe(true);expect(saveReceipt({...item,content:item.content.trim()},item)).toBe(false);
});
test("invalid snapshot cannot become empty and legacy cap/duplicates are explicit",()=>{
 expect(normalizeClipboard([])).toBeNull();expect(normalizeClipboard(board([item,item]))).toBeNull();
 expect(normalizeClipboard(board([{...item,content:""}]))).toBeNull();
 const old=normalizeLegacyClipboard([item,{...item,id:"two",created_at:"not date"},item]);
 expect(old.invalid).toBe(2);expect(old.items).toEqual([{...item,id:"two",created_at:null}]);
 expect(normalizeLegacyClipboard(Array.from({length:200},(_,i)=>({...item,id:String(i)}))).hasMore).toBe(true);
});
test("time unknown when absent, invalid or future; real ages shown",()=>{
 const now=Date.parse("2026-12-30T10:01:00Z");
 expect(formatAge(null,now)).toBe("Time unknown");expect(formatAge("bad",now)).toBe("Time unknown");
 expect(formatAge("2026-12-30T10:02:00Z",now)).toBe("Time unknown");
 expect(formatAge(item.created_at,now)).toBe("1m ago");
});
