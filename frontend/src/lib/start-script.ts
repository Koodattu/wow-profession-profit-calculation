import { FOREVER, GAME_KEY, HOUSE_KEY, REALM_KEY } from "./game";

/**
 * Runs before the page is drawn. The front page opens the saved game, unless the visitor came
 * from a page of this site, and stays hidden on a first visit until the choice has replaced it.
 */
export const START_SCRIPT = `try{(function(s,l,d){
if(l.pathname.replace(/\\/$/,"")!=="${FOREVER ? "/forever" : ""}")return;
if(${JSON.stringify([GAME_KEY, REALM_KEY, HOUSE_KEY])}.every(function(k){return s.getItem(k)===null}))d.documentElement.setAttribute("data-first-visit","");
${FOREVER ? "" : `else if(s.getItem("${GAME_KEY}")==="forever"&&d.referrer.indexOf(l.origin+"/")!==0)l.replace("/forever");`}
})(localStorage,location,document)}catch(e){}`;
