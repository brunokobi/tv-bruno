import { extendTheme, type ThemeConfig } from '@chakra-ui/react';

/** Tokens from projeto-portifolio/DESIGN_SYSTEM.md ("terminal hacker em órbita"). */
export const tokens = {
  surface: '#080c09',
  /** Translucent "glass" surfaces over the gradient background. */
  card: 'rgba(18,30,22,0.55)',
  cardBorder: 'rgba(140,255,170,0.10)',
  glass: 'rgba(12,22,16,0.58)',
  glassStrong: 'rgba(10,18,13,0.82)',
  glassBorder: 'rgba(140,255,170,0.14)',
  glassBlur: 'blur(18px) saturate(150%)',
  bgGradient:
    'radial-gradient(1100px 700px at 8% -12%, rgba(0,255,65,0.20), transparent 62%), radial-gradient(900px 700px at 100% 110%, rgba(16,160,100,0.30), transparent 62%), radial-gradient(700px 500px at 75% 10%, rgba(0,200,140,0.12), transparent 60%), linear-gradient(160deg, #07120b 0%, #050907 55%, #08110d 100%)',
  graphite: '#111612',
  surfaceRaised: 'rgba(0,20,5,0.4)',
  surfaceCode: 'rgba(0,20,5,0.6)',
  ink: 'rgb(196,196,196)',
  inkMuted: 'rgba(255,255,255,0.64)',
  brand: '#42c920',
  brandFill: 'rgba(66,201,32,0.12)',
  brandBorder: 'rgba(66,201,32,0.25)',
  brandBorderStrong: 'rgba(66,201,32,0.4)',
  terminal: '#00ff41',
  flight: '#ff9900',
  visitor: '#ffdc00',
  glowBrand: '0 0 10px #42c920',
  glowTerminal: '0 0 7px #00ff41',
  focusRing: '0 0 0 2px #00ff41, 0 0 18px rgba(0,255,65,0.45)',
};

const config: ThemeConfig = { initialColorMode: 'dark', useSystemColorMode: false };

export const theme = extendTheme({
  config,
  fonts: {
    heading: `'Poppins', sans-serif`,
    body: `'Poppins', sans-serif`,
    mono: `ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`,
  },
  colors: {
    brand: {
      50: '#ecfbe7',
      100: '#c9f3bd',
      200: '#a3ea90',
      300: '#7ce063',
      400: '#5ed63f',
      500: '#42c920',
      600: '#34a118',
      700: '#277912',
      800: '#1a510c',
      900: '#0d2806',
    },
  },
  styles: {
    global: {
      'html, body': { color: tokens.ink },
      html: { background: tokens.surface },
      body: { background: tokens.bgGradient, backgroundAttachment: 'fixed', minHeight: '100vh' },
      '::-webkit-scrollbar': { width: '6px', height: '6px' },
      '::-webkit-scrollbar-track': { bg: 'transparent' },
      '::-webkit-scrollbar-thumb': { bg: tokens.brand, borderRadius: 'full' },
      '*': { scrollbarColor: `${tokens.brand} transparent`, scrollbarWidth: 'thin' },
      '::selection': { bg: tokens.brandFill, color: tokens.brand },
      '*:focus-visible': { outline: 'none' },
    },
  },
});
