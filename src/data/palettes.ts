import type { DarkPaletteId, LightPaletteId } from '../types/flag';

export interface PaletteOption<T extends string> {
  id: T;
  name: string;
  subtitle: string;
  swatches: [string, string, string];
}

export const DEFAULT_LIGHT_PALETTE: LightPaletteId = 'oatmeal-pine';
export const DEFAULT_DARK_PALETTE: DarkPaletteId = 'espresso-lavender';

export const LIGHT_PALETTES: readonly PaletteOption<LightPaletteId>[] = [
  {
    id: 'oatmeal-pine',
    name: 'Oatmeal & Pine',
    subtitle: 'Oatmeal · Pine Green · Soft Lilac',
    swatches: ['#E8DCC6', '#1F3B2E', '#CBB3E8'],
  },
  {
    id: 'botanical-olive',
    name: 'Botanical Olive',
    subtitle: 'Soft White · Sage · Deep Olive',
    swatches: ['#E8E9DF', '#A9B887', '#2E3D28'],
  },
  {
    id: 'editorial-ivory',
    name: 'Editorial Ivory',
    subtitle: 'Warm Ivory · Editorial Blue · Coral',
    swatches: ['#EAE6DE', '#226192', '#EF8557'],
  },
  {
    id: 'ice-silver',
    name: 'Ice Silver',
    subtitle: 'Ice Silver · Aubergine · Marigold',
    swatches: ['#DDE3E8', '#3A0F34', '#EAAA00'],
  },
  {
    id: 'cream-burgundy',
    name: 'Cream & Burgundy',
    subtitle: 'Cream · Burgundy · Dusty Pink',
    swatches: ['#F8F4E7', '#722F37', '#D7A7B1'],
  },
] as const;

export const DARK_PALETTES: readonly PaletteOption<DarkPaletteId>[] = [
  {
    id: 'espresso-lavender',
    name: 'Espresso & Lavender',
    subtitle: 'Mocha · Platinum · Pale Lavender',
    swatches: ['#6F4E37', '#E5E4E2', '#E6E0F0'],
  },
  {
    id: 'charcoal-amber',
    name: 'Charcoal & Amber',
    subtitle: 'Charcoal · Earth Brown · Burnt Amber',
    swatches: ['#090907', '#6C5636', '#B99D73'],
  },
  {
    id: 'deep-olive',
    name: 'Deep Olive Night',
    subtitle: 'Deep Olive · Sage · Soft White',
    swatches: ['#2E3D28', '#A9B887', '#E8E9DF'],
  },
  {
    id: 'charcoal-silver',
    name: 'Charcoal & Silver',
    subtitle: 'Charcoal · Moonlit Silver · Signal Red',
    swatches: ['#2A2A2A', '#C0C0C0', '#E10600'],
  },
  {
    id: 'soft-black-ivory',
    name: 'Soft Black & Ivory',
    subtitle: 'Soft Black · Warm Ivory · Burnt Orange',
    swatches: ['#101010', '#E6D5BD', '#D5360C'],
  },
] as const;

const LIGHT_PALETTE_IDS = new Set<string>(LIGHT_PALETTES.map((p) => p.id));
const DARK_PALETTE_IDS = new Set<string>(DARK_PALETTES.map((p) => p.id));

/** Type guard for validated light palette identifiers. */
export function isLightPaletteId(v: unknown): v is LightPaletteId {
  return typeof v === 'string' && LIGHT_PALETTE_IDS.has(v);
}

/** Type guard for validated dark palette identifiers. */
export function isDarkPaletteId(v: unknown): v is DarkPaletteId {
  return typeof v === 'string' && DARK_PALETTE_IDS.has(v);
}
