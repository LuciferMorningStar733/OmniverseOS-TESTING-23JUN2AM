import React from "react";
import {act,fireEvent,render,screen} from "@testing-library/react";
import CodeEditor from "../apps/CodeEditor";
import {getAuthToken,codeStudioApi} from "../lib/api";
jest.mock("../lib/api",()=>({getAuthToken:jest.fn(),codeStudioApi:{propose:jest.fn(),saveSnapshot:jest.fn()}}));
test("Code Studio language and theme selectors announce purpose and actual selected value",async()=>{
 const saved=[];
 const ensure=(object,key,value)=>{
  if(key!=="matchMedia"&&typeof object[key]!=="undefined")return;
  const descriptor=Object.getOwnPropertyDescriptor(object,key);saved.push([object,key,descriptor]);
  if(descriptor&&!descriptor.configurable)object[key]=value;else Object.defineProperty(object,key,{configurable:true,writable:true,value});
 };
 ensure(window,"PointerEvent",window.MouseEvent);
 ensure(window,"ResizeObserver",class{observe(){}unobserve(){}disconnect(){}});
 ensure(window,"matchMedia",()=>({matches:false,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}}));
 ensure(Element.prototype,"scrollIntoView",()=>{});
 ensure(Element.prototype,"hasPointerCapture",()=>false);
 ensure(Element.prototype,"setPointerCapture",()=>{});
 ensure(Element.prototype,"releasePointerCapture",()=>{});
 getAuthToken.mockReturnValue("fixture");
 let view;
 try{
  view=render(<CodeEditor/>);
  const language=screen.getByRole("combobox",{name:"Language: JavaScript"}),theme=screen.getByRole("combobox",{name:"Theme: Cyber Dark"});
  expect(language).toHaveTextContent("JavaScript");expect(theme).toHaveTextContent("Cyber Dark");
  const source=screen.getByLabelText("Source code").value;
  act(()=>theme.focus());await act(async()=>fireEvent.keyDown(theme,{key:"Enter"}));
  fireEvent.click(await screen.findByRole("option",{name:"Solarized"}));
  expect(await screen.findByRole("combobox",{name:"Theme: Solarized"})).toBe(theme);
  expect(theme).toHaveTextContent("Solarized");expect(language).toHaveAccessibleName("Language: JavaScript");
  expect(screen.getByLabelText("Source code").value).toBe(source);
  expect(codeStudioApi.propose).not.toHaveBeenCalled();expect(codeStudioApi.saveSnapshot).not.toHaveBeenCalled();
 }finally{
  view?.unmount();for(const [object,key,descriptor] of saved.reverse()){if(descriptor)Object.defineProperty(object,key,descriptor);else delete object[key];}
 }
});
