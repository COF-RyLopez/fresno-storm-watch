/** Compact presentation only; counts and Warning classification come from NWS.
 * Classic counts alerts across five counties ("regional"); Command counts Fresno County only (scope ''). */
export function phoneAlertSummary(count,{warnings=0,error=null,stale=false,scope='regional'}={}){
 const s=scope?' '+scope:'';
 if(error)return {text:'NWS · unavailable',tone:'gap'};
 if(stale)return {text:'NWS · outdated',tone:'gap'};
 if(count===null)return {text:'NWS · checking',tone:'neutral'};
 if(warnings>0)return {text:'NWS · '+warnings+s+' '+(warnings===1?'warning':'warnings'),tone:'warning'};
 return scope?{text:'NWS · '+count+s,tone:'neutral'}:{text:'NWS · '+(count||'no')+' '+(count===1?'alert':'alerts'),tone:'neutral'};
}
