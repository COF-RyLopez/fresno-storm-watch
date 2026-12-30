/** The how-to page's Print button, and #print, which Command's "Print the how-to guide" opens. */
const print=()=>window.print();
document.getElementById('print').addEventListener('click',print);
if(location.hash==='#print'){
 // Once only: a reload or Back should not open the print window again.
 history.replaceState(null,'',location.pathname);
 if(document.readyState==='complete')print();else addEventListener('load',print,{once:true});
}
