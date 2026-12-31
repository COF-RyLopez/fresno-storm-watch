interface LayoutInput {
  width: number; height: number; pane: string;
  inspectorOpen: boolean; attentionCollapsed: boolean;
  /** One alert fills the map: the list steps aside unless it was asked for. */
  focused?: boolean;
}

/** Presentation only: resizing never changes the selected place, time or drafts. */
export function layoutPresentation(input: LayoutInput) {
  const {width,height,pane,inspectorOpen,attentionCollapsed,focused=false}=input;
  const compact=width<=700||height<=520;
  if(compact)return {compact,attention:pane==='attention',evidence:pane==='details'&&inspectorOpen,map:pane==='map'||pane==='details'&&!inspectorOpen};
  // One side panel at a time: opening a place or a day folds the list away, and closing it brings the list back.
  const evidence=inspectorOpen&&pane!=='attention';
  return {compact,attention:!attentionCollapsed&&!evidence&&(!focused||pane==='attention'),evidence,map:true};
}

interface LayoutOptions {
  get?: (id: string)=>HTMLElement;
  viewport?: ()=>{width:number;height:number};
  resize(): void;
  onPane?: (pane:string)=>void;
}

export function createCommandLayout({get=id=>document.getElementById(id)!,viewport=()=>({width:innerWidth,height:innerHeight}),resize,onPane}: LayoutOptions){
  // The list is one tap away (map tools or the alert count); the map opens clear.
  let pane='map',inspectorOpen=false,attentionCollapsed=true,focused=false;
  function refresh(){
    const size=viewport(),p=layoutPresentation({...size,pane,inspectorOpen,attentionCollapsed,focused});
    get('attention-shell').hidden=!p.attention;
    get('evidence').hidden=!p.evidence;
    get('map-panel').hidden=!p.map;
    get('watch-view').toggleAttribute('data-compact',p.compact);
    get('attention-toggle').toggleAttribute('active',p.attention);
    get('attention-toggle').setAttribute('aria-pressed',String(p.attention));
    // A phone browser's own bars leave about 660 px: a column of tools would fill the map and cover its scale.
    get('map-action-bar').setAttribute('layout',p.compact&&size.height<=720?'horizontal':'vertical');
    resize();
  }
  function choosePane(value:string){pane=value;onPane?.(value);refresh();}
  return {
    refresh,
    pane(value:string){pane=value;if(value==='attention')attentionCollapsed=false;refresh();},
    inspector(open:boolean){
      const wasOpen=inspectorOpen;inspectorOpen=open;
      if(open&&!wasOpen)choosePane('details');
      else if(!open&&wasOpen&&pane==='details')choosePane('map');
      else refresh();
    },
    focus(on:boolean){if(on!==focused){focused=on;refresh();}},
    toggleAttention(){
      const p=layoutPresentation({...viewport(),pane,inspectorOpen,attentionCollapsed,focused});
      attentionCollapsed=p.attention;
      choosePane(p.attention?(inspectorOpen?'details':'map'):'attention');
    },
  };
}
