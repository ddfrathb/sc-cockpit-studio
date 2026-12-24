export interface KeyDef {
  id: string;
  label: string;
  w?: number; // grid width units (1 = 1u)
  ghub?: boolean;
  spacer?: boolean;
}

export const G915X_ROWS: KeyDef[][] = [
  // Top G-Key Row (G6–G9 aligned directly above F1–F4 on Logitech G915 X LIGHTSPEED)
  [
    { id: 'sp_gtop_l', label: '', w: 2.5, spacer: true, ghub: true },
    { id: 'ghub_g6', label: 'G6', ghub: true },
    { id: 'ghub_g7', label: 'G7', ghub: true },
    { id: 'ghub_g8', label: 'G8', ghub: true },
    { id: 'ghub_g9', label: 'G9', ghub: true },
    { id: 'sp_gtop_r', label: '', w: 9, spacer: true, ghub: true },
  ],
  // Row 0: Function Row
  [
    { id: 'ghub_g1', label: 'G1', ghub: true },
    { id: 'escape', label: 'Esc' },
    { id: 'sp1', label: '', w: 0.5, spacer: true },
    { id: 'f1', label: 'F1' },
    { id: 'f2', label: 'F2' },
    { id: 'f3', label: 'F3' },
    { id: 'f4', label: 'F4' },
    { id: 'sp2', label: '', w: 0.5, spacer: true },
    { id: 'f5', label: 'F5' },
    { id: 'f6', label: 'F6' },
    { id: 'f7', label: 'F7' },
    { id: 'f8', label: 'F8' },
    { id: 'sp3', label: '', w: 0.5, spacer: true },
    { id: 'f9', label: 'F9' },
    { id: 'f10', label: 'F10' },
    { id: 'f11', label: 'F11' },
    { id: 'f12', label: 'F12' },
  ],
  // Row 1: Number Row
  [
    { id: 'ghub_g2', label: 'G2', ghub: true },
    { id: 'grave', label: '`' },
    { id: '1', label: '1' },
    { id: '2', label: '2' },
    { id: '3', label: '3' },
    { id: '4', label: '4' },
    { id: '5', label: '5' },
    { id: '6', label: '6' },
    { id: '7', label: '7' },
    { id: '8', label: '8' },
    { id: '9', label: '9' },
    { id: '0', label: '0' },
    { id: 'minus', label: '-' },
    { id: 'equals', label: '=' },
    { id: 'backspace', label: 'Bksp', w: 2 },
  ],
  // Row 2: QWERTY
  [
    { id: 'ghub_g3', label: 'G3', ghub: true },
    { id: 'tab', label: 'Tab', w: 1.5 },
    { id: 'q', label: 'Q' },
    { id: 'w', label: 'W' },
    { id: 'e', label: 'E' },
    { id: 'r', label: 'R' },
    { id: 't', label: 'T' },
    { id: 'y', label: 'Y' },
    { id: 'u', label: 'U' },
    { id: 'i', label: 'I' },
    { id: 'o', label: 'O' },
    { id: 'p', label: 'P' },
    { id: 'lbracket', label: '[' },
    { id: 'rbracket', label: ']' },
    { id: 'backslash', label: '\\', w: 1.5 },
  ],
  // Row 3: ASDF
  [
    { id: 'ghub_g4', label: 'G4', ghub: true },
    { id: 'capslock', label: 'Caps', w: 1.75 },
    { id: 'a', label: 'A' },
    { id: 's', label: 'S' },
    { id: 'd', label: 'D' },
    { id: 'f', label: 'F' },
    { id: 'g', label: 'G' },
    { id: 'h', label: 'H' },
    { id: 'j', label: 'J' },
    { id: 'k', label: 'K' },
    { id: 'l', label: 'L' },
    { id: 'semicolon', label: ';' },
    { id: 'apostrophe', label: "'" },
    { id: 'enter', label: 'Enter', w: 2.25 },
  ],
  // Row 4: ZXCV
  [
    { id: 'ghub_g5', label: 'G5', ghub: true },
    { id: 'lshift', label: 'L-Shift', w: 2.25 },
    { id: 'z', label: 'Z' },
    { id: 'x', label: 'X' },
    { id: 'c', label: 'C' },
    { id: 'v', label: 'V' },
    { id: 'b', label: 'B' },
    { id: 'n', label: 'N' },
    { id: 'm', label: 'M' },
    { id: 'comma', label: ',' },
    { id: 'period', label: '.' },
    { id: 'slash', label: '/' },
    { id: 'rshift', label: 'R-Shift', w: 2.75 },
  ],
  // Row 5: Bottom Row
  [
    { id: 'sp4', label: '', w: 1, spacer: true },
    { id: 'lctrl', label: 'L-Ctrl', w: 1.5 },
    { id: 'lalt', label: 'L-Alt', w: 1.5 },
    { id: 'space', label: 'Space', w: 6.5 },
    { id: 'ralt', label: 'R-Alt', w: 1.5 },
    { id: 'rctrl', label: 'R-Ctrl', w: 1.5 },
    { id: 'np_plus', label: 'Num+', w: 1.5 },
    { id: 'insert', label: 'Ins', w: 1 },
  ],
];

export const KB_MODIFIERS = [
  { id: 'all', label: 'All Modifiers', color: '#38bdf8' },
  { id: 'base', label: 'Base', color: '#38bdf8' },
  { id: 'lalt', label: 'L-Alt', color: '#fbbf24' },
  { id: 'ralt', label: 'R-Alt', color: '#c084fc' },
  { id: 'lshift', label: 'L-Shift', color: '#4ade80' },
  { id: 'lctrl', label: 'L-Ctrl', color: '#f87171' },
] as const;

export const KB_MODES = [
  { id: 'all', label: 'All Modes' },
  { id: 'flight', label: 'Flight' },
  { id: 'fps', label: 'FPS / EVA' },
  { id: 'turret', label: 'Turret' },
  { id: 'ground', label: 'Ground' },
] as const;

export function matchesInputMode(
  b: { mode: string; category: string; actionMap: string },
  modeFilter: string
): boolean {
  if (modeFilter === 'all') return true;
  const hay = `${b.mode} ${b.category} ${b.actionMap}`.toLowerCase();
  if (modeFilter === 'flight') return hay.includes('flight') || hay.includes('spaceship') || hay.includes('scm') || hay.includes('nav');
  if (modeFilter === 'fps') return hay.includes('fps') || hay.includes('player') || hay.includes('eva');
  if (modeFilter === 'turret') return hay.includes('turret');
  if (modeFilter === 'ground') return hay.includes('ground') || hay.includes('vehicle');
  return true;
}
