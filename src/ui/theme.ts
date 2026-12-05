import { useColorScheme } from 'react-native';

// Paper, ink and one green. Amber only ever means "still waiting on money".
const light = {
  paper: '#F4F1EA',
  card: '#FBFAF6',
  ink: '#191916',
  muted: '#6E6A60',
  faint: '#A8A397',
  rule: '#DDD7CA',
  green: '#0B5D46',
  greenSoft: '#DCE8E1',
  amber: '#9A5A08',
  amberSoft: '#F3E4C8',
  red: '#B42318',
  onInk: '#F4F1EA',
};

const dark: typeof light = {
  paper: '#131311',
  card: '#1B1A17',
  ink: '#EDEAE2',
  muted: '#A29D91',
  faint: '#69655C',
  rule: '#2C2A25',
  green: '#62C39C',
  greenSoft: '#1C3128',
  amber: '#E2A653',
  amberSoft: '#382A15',
  red: '#F28B7E',
  onInk: '#131311',
};

export type Palette = typeof light;
export const usePalette = (): Palette => (useColorScheme() === 'dark' ? dark : light);

export const serif = 'InstrumentSerif_400Regular';
export const serifItalic = 'InstrumentSerif_400Regular_Italic';
