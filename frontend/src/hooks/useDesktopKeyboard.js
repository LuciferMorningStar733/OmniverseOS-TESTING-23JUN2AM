import {useEffect} from "react";

export function isCompositionKey(event){
 return !!(event.isComposing||event.nativeEvent?.isComposing||event.keyCode===229||
   event.nativeEvent?.keyCode===229||event.key==="Process");
}
export function isTypingTarget(target){
 if(!target)return false;
 if(target.isContentEditable)return true;
 if(typeof target.closest!=="function")return false;
 if(target.closest("input,textarea,select,[role='textbox'],[role='combobox']"))return true;
 const editable=target.closest("[contenteditable]");
 return !!editable&&editable.getAttribute("contenteditable")?.toLowerCase()!=="false";
}
export function useDesktopKeyboard({isDesktop,paletteOpen,spotlightOpen=false,missionOpen,showWelcome,windows,openApp,setPaletteOpen,setSpotlightOpen,setMissionOpen,setShowWelcome,toggleBrightness,setFocusActive}){
 useEffect(()=>{
  // One global listener. Respect the originating application's consumed event,
  // IME composition and auto-repeat before applying shell shortcuts.
  const handler=e=>{
   if(e.defaultPrevented||isCompositionKey(e)||e.repeat)return;
   const mod=e.metaKey||e.ctrlKey,k=typeof e.key==="string"?e.key.toLowerCase():"";
   if(e.key==="Escape"){
    if(spotlightOpen){e.preventDefault();setSpotlightOpen(false);}
    else if(paletteOpen){e.preventDefault();setPaletteOpen(false);}
    else if(missionOpen){e.preventDefault();setMissionOpen(false);}
    else if(showWelcome&&!windows.some(w=>!w.minimized)){e.preventDefault();setShowWelcome(false);}
    return;
   }
   if(spotlightOpen){
    if(mod&&!e.shiftKey&&!e.altKey&&k==="k"){e.preventDefault();setSpotlightOpen(false);}
    return;
   }
   if(paletteOpen){
    // Already open: retain focus rather than invoking the browser's Ctrl+K.
    if(mod&&!e.shiftKey&&!e.altKey&&k==="k")e.preventDefault();
    return;
   }
   if(isTypingTarget(e.target)||e.altKey)return;
   if(missionOpen&&!(isDesktop&&e.ctrlKey&&k==="tab"))return;
   if(mod&&!e.shiftKey&&k==="k"){e.preventDefault();setPaletteOpen(true);return;}
   if(mod&&!e.shiftKey&&k===","){e.preventDefault();setShowWelcome(false);openApp("settings");return;}
   // Preserve the existing explicit Ctrl+Shift+B brightness priority.
   if(e.ctrlKey&&e.shiftKey&&k==="b"){e.preventDefault();toggleBrightness();return;}
   if(e.ctrlKey&&e.shiftKey&&k==="f"){e.preventDefault();setFocusActive(v=>!v);return;}
   if(mod&&e.shiftKey){
    const target=k==="a"?"chat":k==="b"?"browser":k==="t"?"tasks":null;
    if(target){e.preventDefault();setShowWelcome(false);openApp(target);return;}
   }
   if(isDesktop&&e.ctrlKey&&k==="tab"){e.preventDefault();setMissionOpen(v=>!v);}
  };
  const onOpenMission=()=>setMissionOpen(true),onOpenFocus=()=>setFocusActive(true);
  window.addEventListener("keydown",handler);
  window.addEventListener("om:open-mission",onOpenMission);
  window.addEventListener("om:open-focus",onOpenFocus);
  return()=>{
   window.removeEventListener("keydown",handler);
   window.removeEventListener("om:open-mission",onOpenMission);
   window.removeEventListener("om:open-focus",onOpenFocus);
  };
 },[isDesktop,paletteOpen,spotlightOpen,missionOpen,showWelcome,windows,openApp,setPaletteOpen,setSpotlightOpen,setMissionOpen,setShowWelcome,toggleBrightness,setFocusActive]);
}
