type Panel = 'place' | 'weather' | 'key' | 'reading' | 'day';
interface InspectorOptions {
  pane(value: string): void;
  resize(): void;
  changed?: (panel: Panel | null) => void;
  get?: (id: string) => HTMLElement;
}

/** One in-memory inspector; visibility never changes the selected location. */
export function createCommandInspector({pane,resize,changed,get=id=>document.getElementById(id)!}: InspectorOptions){
  /** What was tapped, in its own words: the panel's title. */
  let name = '', mark: HTMLElement | null = null;
  let held = false;
  let selected: string | null = null, panel: Panel | null = null;
  let returnPanel: Exclude<Panel,'reading'> = 'place';
  function render(){
    get('evidence').hidden=panel===null;
    get('watch-view').classList.toggle('has-selection',panel!==null);
    for(const id of ['place','weather','key','reading','day'] as const)get(id==='key'?'map-key-inspector':id+'-inspector').hidden=panel!==id;
    for(const id of ['place','weather','key'] as const)get('inspector-'+id).setAttribute('aria-pressed',String(panel===id||id==='place'&&panel==='reading'));
    const title=get('inspector-title');
    title.textContent=panel==='weather'?'Weather details':panel==='key'?'Map key & layers':panel==='reading'?'Map reading':panel==='day'?'What to look for':name||'Nothing selected';
    if(panel==='place'&&mark)title.prepend(mark);
    get('inspector-navigation').hidden=panel==='day';
    get('inspector-root').toggleAttribute('selected',panel!=='reading');
    get('reading-flow-item').toggleAttribute('selected',panel==='reading');
    changed?.(panel);
    resize();
  }
  function show(value: Panel,focus=true){
    panel=value;render();
    if(focus){pane('details');get(value==='reading'?'reading-title':'inspector-title').focus({preventScroll:true});}
  }
  get('weather-details-open').onclick=()=>show('weather');
  get('map-key-open').onclick=()=>show('key');
  for(const id of ['place','weather','key'] as const)get('inspector-'+id).onclick=()=>show(id);
  const backLabel=()=>{get('reading-back').textContent=returnPanel==='weather'?'Back to weather':returnPanel==='key'?'Back to map key':returnPanel==='day'?'Back to the day':selected?`Back to ${name||'details'}`:'Back to the map';};
  get('inspector-map').onclick=()=>{pane('map');get('command-map').focus({preventScroll:true});};
  const close=()=>{panel=null;render();pane('map');get('command-map').focus({preventScroll:true});};
  get('evidence-close').onclick=close;
  get('reading-close').onclick=close;
  // A gauge tapped on the open map has nothing behind it, so back goes to the map, not to an empty panel.
  const back=()=>returnPanel==='place'&&!selected?close():show(returnPanel);
  get('reading-back').onclick=back;
  get('reading-flow-item').addEventListener('calciteFlowItemBack',event=>{event.preventDefault();back();});
  // Calcite picks the last panel itself if it finishes loading after the first render, which would split Details with an empty reading.
  if(typeof customElements!=='undefined')void customElements.whenDefined('calcite-flow').then(async()=>{
    await (get('inspector-root').parentElement as any)?.componentOnReady?.();
    render();
  });
  render();
  return {
    get panel(){return panel;},show,
    /** `hold` keeps Details shut: the focus view already says what is open. Once it no longer does, Details opens. */
    selection(id: string | null, hold = false){
      if(id&&hold){if(id!==selected){selected=id;held=true;if(panel==='place'||panel==='reading'){panel=null;render();}}return;}
      if(id!==selected||id&&held){held=false;selected=id;if(id)show('place',false);else if(panel==='place'||panel==='reading'){panel=null;render();}}
    },
    reading(value: {name?:string;readout:string}){
      if(panel!=='reading')returnPanel=panel||'place';
      backLabel();
      get('reading-title').textContent=value.name||'Map reading';
      get('reading-content').textContent=value.readout;
      show('reading');
    },
    clearReading(){
      get('reading-title').textContent='';get('reading-content').textContent='';
      if(panel==='reading'){panel=returnPanel==='day'?'day':selected?'place':'weather';render();}
    },
    /** A forecast day opened or closed. Its content belongs to day-cards.ts. */
    day(open: boolean){
      if(open){show('day');return;}
      if(returnPanel==='day'){returnPanel='place';backLabel();}
      if(panel==='day'){panel=null;render();pane('map');}
    },
    /** The name of what is open, and the NWS color beside it when it is an alert. */
    name(value: string,swatch: HTMLElement | null = null){
      if(value===name)return;
      name=value;mark=swatch;if(panel==='place'){get('inspector-title').textContent=name||'Nothing selected';if(mark)get('inspector-title').prepend(mark);}else if(panel==='reading')backLabel();
    },
    /** Details closes without moving the person: a new alert starts on its card. */
    hide(){if(panel!==null){panel=null;render();}},
    clear(){name='';mark=null;selected=null;panel=null;returnPanel='place';get('reading-title').textContent='';get('reading-content').textContent='';render();},
  };
}
