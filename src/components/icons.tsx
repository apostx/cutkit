const paths = {
  split: <><path d="M12 3v18" /><path d="M8 7H4v10h4M16 7h4v10h-4" /></>,
  trimStart: <><path d="M9 4v16" /><path d="M13 7h7v10h-7" /><path d="m5 8-3 4 3 4" /></>,
  trimEnd: <><path d="M15 4v16" /><path d="M11 7H4v10h7" /><path d="m19 8 3 4-3 4" /></>,
  trash: <path d="M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13" />,
  bookend: <><path d="M4 5v14M20 5v14" /><path d="M8 8h8v8H8z" /></>,
  silence: <><path d="M3 10v4M7 5v14M17 5v14M21 10v4" /><path d="M10.5 12h3" strokeDasharray="0.5 2.5" /></>,
  clap: <path d="m13.5 8.5-3.7-3.7a1.4 1.4 0 0 0-2 2l5 5M11 9 7.3 5.3M9.5 10.5 6 7a1.4 1.4 0 0 0-2 2l6.5 6.5M8 13l-2-2a1.4 1.4 0 0 0-2 2l5 5a6 6 0 0 0 8.5 0 6 6 0 0 0 1.5-6l-1.2-4a1.4 1.4 0 0 0-2.7.8l.4 2.7M16 2.5v2M19.5 4l-1.3 1.5M21.5 7.5l-2 .5" />,
  text: <path d="M4 6h16M4 11h16M4 16h9m4-2 4 4m0-4-4 4" />,
  idea: <><path d="M9 18h6M10 21h4" /><path d="M12 3a6 6 0 0 0-3.500 10.900c.6.5 1 1.200 1 2.100h5c0-.9.4-1.600 1-2.100A6 6 0 0 0 12 3z" /></>,
  face: <><path d="M4 8V5a1 1 0 0 1 1-1h3m8 0h3a1 1 0 0 1 1 1v3m0 8v3a1 1 0 0 1-1 1h-3m-8 0H5a1 1 0 0 1-1-1v-3" /><path d="M9 9.500v.5m6-.5v.5m-6 4.500c1.800 1.600 4.200 1.600 6 0" /></>,
  captions: <><path d="M3 5h18v14H3z" /><path d="M7 11h4M13 11h4M7 15h7" /></>,
  cover: <><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" /><path d="M8.5 9.5h2M13.5 9.5h2M8.5 14.5h7" /></>,
  dissolve: <><circle cx="9" cy="12" r="6" /><circle cx="15" cy="12" r="6" /></>,
  logo: <><path d="M3 5h18v14H3z" /><path d="m17.5 8 .8 1.6 1.7.2-1.2 1.2.3 1.7-1.6-.8-1.5.8.3-1.7L15 9.8l1.7-.2z" fill="currentColor" /></>,
  style: <><path d="M12 3a9 9 0 1 0 0 18c1.5 0 2-1 1.5-2.2-.6-1.5.3-2.8 2-2.8H18a3 3 0 0 0 3-3c0-5.500-4-10-9-10z" /><circle cx="8" cy="10" r="1" fill="currentColor" /><circle cx="12" cy="7.500" r="1" fill="currentColor" /><circle cx="16" cy="10" r="1" fill="currentColor" /></>,
  mic: <><path d="M9 11V6a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0z" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" /></>,
  effect: <path d="M13 3 5 14h6l-1 7 8-11h-6z" />,
  sync: <><path d="M3 9h3l2-4 3 9 2-5h8" /><path d="M3 18h5l2-3 2 5 2-4h7" /></>,
  insert: <><path d="M3 5h18v14H3z" /><path d="M12 11h6v5h-6z" fill="currentColor" /></>,
  title: <path d="M5 8V5h14v3M12 5v14M9 19h6" />,
  music: <><path d="M9 18V6l11-2v12" /><circle cx="6.5" cy="18" r="2.5" /><circle cx="17.5" cy="16" r="2.5" /></>,
  speed: <path d="M4 6v12l8-6zM12.5 6v12l8-6z" />,
  mute: <><path d="M4 9.5h4L13 5v14l-5-4.5H4z" /><path d="m17 9.5 5 5m0-5-5 5" /></>,
  sound: <><path d="M4 9.5h4L13 5v14l-5-4.5H4z" /><path d="M16.5 9a4.5 4.5 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11" /></>,
  left: <path d="M19 12H5m6-6-6 6 6 6" />,
  right: <path d="M5 12h14m-6-6 6 6-6 6" />,
  undo: <><path d="M8 5 4 9l4 4" /><path d="M4 9h10a5.5 5.5 0 0 1 0 11h-3" /></>,
  redo: <><path d="m16 5 4 4-4 4" /><path d="M20 9H10a5.5 5.5 0 0 0 0 11h3" /></>,
  wand: <><path d="m4 20 11-11m-2-2 2 2" /><path d="M17 3v4m-2-2h4M20 11v3m-1.500-1.500h3M9 3v3M7.500 4.500h3" /></>,
  freeze: <path d="M12 3v18M4.200 7.500l15.600 9M19.800 7.500l-15.600 9M12 6l-2.500-2M12 6l2.500-2M12 18l-2.500 2M12 18l2.500 2" />,
  volume: <><path d="M4 9.500h4L13 5v14l-5-4.500H4z" /><path d="M17 12h5M19.500 9.500v5" /></>,
  turn: <><path d="M19 12a7 7 0 1 1-2.300-5.200" /><path d="M19.500 3.500V8H15" /></>,
  reverse: <><path d="M11 6 4 12l7 6z" /><path d="M20 6l-7 6 7 6z" /></>,
  level: <><path d="M3 17 21 11" /><path d="M5 5h14v14H5z" /></>,
  look: <><circle cx="9" cy="10" r="5.500" /><circle cx="15" cy="10" r="5.500" /><circle cx="12" cy="15" r="5.500" /></>,
  scenes: <><path d="M3 6h6v12H3zM15 6h6v12h-6z" /><path d="M12 4v16" strokeDasharray="2.500 2.500" /></>,
  beat: <path d="M3 12h3l2-6 4 13 3-10 2 3h4" />,
  sort: <><path d="m4 7 2.500 2.500L11 5" /><path d="m5 14 5 5m0-5-5 5" /><path d="M14 8h6M14 17h6" /></>,
  arrow: <path d="M5 19 18 6m0 0h-8m8 0v8" />,
  circle: <circle cx="12" cy="12" r="8" />,
  box: <path d="M4 6h16v12H4z" />,
  target: <><circle cx="12" cy="12" r="6" /><path d="M12 2v5m0 10v5M2 12h5m10 0h5" /></>,
  steady: <><path d="M4 8V5h3M17 5h3v3M20 16v3h-3M7 19H4v-3" /><path d="M7 12c1.500-3 3-3 4.500 0s3.500 3 5.500 0" /></>,
  green: <><path d="M4 5h16v14H4z" /><circle cx="12" cy="11" r="2.500" /><path d="M7.500 19c.5-3 2-4.500 4.500-4.500s4 1.500 4.500 4.500" /></>,
  cameras: <><path d="M3 5h11v8H3zM10 11h11v8H10z" /></>,
  screen: <><path d="M3 5h18v11H3zM9 20h6M12 16v4" /><circle cx="12" cy="10.500" r="2" /></>,
  drawer: <><path d="M4 5h16v14H4zM4 12h16" /><path d="M10 15.500h4" /></>,
  cards: <path d="M4 5h7v6H4zM13 5h7v6h-7zM4 13h7v6H4zM13 13h7v6h-7z" />,
  note: <><path d="M5 4h14v10l-5 6H5z" /><path d="M14 20v-6h5M8.500 9h7" /></>,
  checkup: <><path d="M5 4h14v16H5z" /><path d="m8 9 1.500 1.500L12 8M8 15l1.500 1.500L12 14M14.500 9.500h2M14.500 15.500h2" /></>,
  dark: <path d="M20 14.500A8.500 8.500 0 0 1 9.500 4 8.500 8.500 0 1 0 20 14.500z" />,
  endcard: <><path d="M3 5h18v14H3z" /><path d="M6 9h5v4H6zM13 9h5v4h-5z" /><circle cx="12" cy="16" r="1" /></>,
  pin: <><path d="M9 3h6l-1 6 3.500 3.500v1.500h-11v-1.500L10 9z" /><path d="M12 14v7" /></>,
  more: <><circle cx="6" cy="6" r="1.800" fill="currentColor" /><circle cx="12" cy="6" r="1.800" fill="currentColor" /><circle cx="18" cy="6" r="1.800" fill="currentColor" /><circle cx="6" cy="12" r="1.800" fill="currentColor" /><circle cx="12" cy="12" r="1.800" fill="currentColor" /><circle cx="18" cy="12" r="1.800" fill="currentColor" /><circle cx="6" cy="18" r="1.800" fill="currentColor" /><circle cx="12" cy="18" r="1.800" fill="currentColor" /><circle cx="18" cy="18" r="1.800" fill="currentColor" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  download: <><path d="M12 3v10m-4-4 4 4 4-4" /><path d="M4 15v5h16v-5" /></>,
  save: <path d="M12 4v11m-5-5 5 5 5-5M5 20h14" />,
  share: <path d="M12 15V4m-4.5 4L12 3.5 16.5 8M6 12H5v8.5h14V12h-1" />,
  play: <path d="M7 4.5v15l12.5-7.5z" fill="currentColor" />,
  stop: <path d="M7 7h10v10H7z" fill="currentColor" />,
  pause: <path d="M8 5v14M16 5v14" strokeWidth={3.5} />,
  stepBack: <path d="m15 6-6 6 6 6" />,
  stepForward: <path d="m9 6 6 6-6 6" />,
  grip: <path d="M9 6v12M15 6v12" />,
  zoomIn: <><circle cx="11" cy="11" r="6.5" /><path d="m16 16 5 5M11 8.5v5M8.5 11h5" /></>,
  zoomOut: <><circle cx="11" cy="11" r="6.5" /><path d="m16 16 5 5M8.5 11h5" /></>,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  copy: <><path d="M9 9h11v11H9z" /><path d="M15 9V4H4v11h5" /></>,
  close: <path d="M6 6l12 12M18 6 6 18" />,
};

export type IconName = keyof typeof paths;

export function Icon({ name, size = 22 }: { name: IconName; size?: number }) {
  return (
    <svg className="icon" aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      {paths[name]}
    </svg>
  );
}

export function Logo() {
  return <span className="logo">Cut<span className="logo-cut" aria-hidden="true" />Kit</span>;
}
