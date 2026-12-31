import React from "react";
import {fireEvent,render,screen} from "@testing-library/react";
import NotificationCenter from "../components/NotificationCenter";
let mockOS;
let mockMobile=false;
jest.mock("../context/OSContext",()=>({useOS:()=>mockOS}));
jest.mock("../hooks/useBreakpoint",()=>({useBreakpoint:()=>({isMobile:mockMobile})}));
jest.mock("../lib/browserSession",()=>({requestBrowserDestination:jest.fn()}));
const rows=[
 {id:"one",title:"Build finished",message:"Local fixture",type:"success",time:1700000000000},
 {id:"two",title:"Review ready",message:"Local fixture",type:"info",time:1700000000000},
];
beforeEach(()=>{
 mockMobile=false;
 window.matchMedia=()=>({matches:false,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}});
 mockOS={notifOpen:true,setNotifOpen:jest.fn(),notifications:rows,clearNotifications:jest.fn(),dismissNotification:jest.fn(),openApp:jest.fn()};
});
test.each([false,true])("panel close has a distinct name and keeps its existing action (mobile=%s)",mobile=>{
 mockMobile=mobile;
 render(<NotificationCenter/>);
 const close=screen.getByRole("button",{name:"Close notifications"});
 close.focus();expect(document.activeElement).toBe(close);
 fireEvent.click(close);
 expect(mockOS.setNotifOpen).toHaveBeenCalledTimes(1);
 expect(mockOS.setNotifOpen).toHaveBeenCalledWith(false);
 expect(mockOS.dismissNotification).not.toHaveBeenCalled();
 expect(mockOS.clearNotifications).not.toHaveBeenCalled();
});
test("card dismiss names identify the visible notification and retain the correct target",()=>{
 render(<NotificationCenter/>);
 expect(screen.getByText("Build finished")).toBeInTheDocument();
 expect(screen.getByText("Review ready")).toBeInTheDocument();
 const first=screen.getByRole("button",{name:"Dismiss notification: Build finished"});
 const second=screen.getByRole("button",{name:"Dismiss notification: Review ready"});
 expect(first).not.toBe(second);
 expect(first).toHaveAttribute("title","Dismiss");
 second.focus();expect(document.activeElement).toBe(second);
 fireEvent.click(second);
 expect(mockOS.dismissNotification).toHaveBeenCalledTimes(1);
 expect(mockOS.dismissNotification).toHaveBeenCalledWith("two");
 expect(mockOS.setNotifOpen).not.toHaveBeenCalled();
 expect(mockOS.clearNotifications).not.toHaveBeenCalled();
 expect(mockOS.openApp).not.toHaveBeenCalled();
});
test("clear non-reminders still has its original visible name and callback",()=>{
 render(<NotificationCenter/>);
 fireEvent.click(screen.getByRole("button",{name:"Clear non-reminders"}));
 expect(mockOS.clearNotifications).toHaveBeenCalledTimes(1);
 expect(mockOS.dismissNotification).not.toHaveBeenCalled();
});
test("untitled notice retains a generic dismiss name without exposing its id",()=>{
 mockOS.notifications=[{...rows[0],title:""}];
 render(<NotificationCenter/>);
 const button=screen.getByRole("button",{name:"Dismiss notification"});
 expect(button).toHaveAttribute("title","Dismiss");
 expect(button).not.toHaveAccessibleName(/one/);
});
