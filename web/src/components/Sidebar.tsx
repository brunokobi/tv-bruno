import { Box, Flex, Text } from '@chakra-ui/react';
import type { ReactElement } from 'react';
import {
  BsBroadcast,
  BsCameraReels,
  BsClockHistory,
  BsCollectionPlay,
  BsCompass,
  BsFilm,
  BsTv,
  BsGear,
  BsGlobe2,
  BsGrid,
  BsHeart,
  BsHouseDoor,
  BsMusicNoteBeamed,
  BsNewspaper,
  BsTrophy,
  BsYoutube,
} from 'react-icons/bs';
import { tokens } from '../theme';
import type { Section } from './SectionMenu';

export const NAV_FAVS = '__favs';
export const NAV_RECENT = '__recent';

export const ICONS: Record<string, ReactElement> = {
  '': <BsGrid />,
  [NAV_FAVS]: <BsHeart />,
  [NAV_RECENT]: <BsClockHistory />,
  aberta: <BsBroadcast />,
  youtube: <BsYoutube />,
  noticias: <BsNewspaper />,
  esportes: <BsTrophy />,
  documentarios: <BsGlobe2 />,
  'canais-filmes': <BsFilm />,
  filmes: <BsCameraReels />,
  'canais-series': <BsTv />,
  series: <BsCollectionPlay />,
  variedades: <BsMusicNoteBeamed />,
  infantil: <BsCompass />,
};

interface Props {
  sections: Section[];
  /** Section id, NAV_FAVS or NAV_RECENT. */
  active: string;
  onChange: (id: string) => void;
  onSettings: () => void;
  onHome?: () => void;
}

/** Narrow icon-only rail; the labels slide out while it has focus (remote) or the mouse. */
export function Sidebar({ sections, active, onChange, onSettings, onHome }: Props) {
  const items = [
    { id: '', label: 'Todos' },
    { id: NAV_FAVS, label: 'Favoritos' },
    { id: NAV_RECENT, label: 'Recentes' },
    ...sections.filter((s) => s.count > 0 || s.id === active),
  ];
  return (
    <Box as="nav" aria-label="Menu" position="sticky" top="84px" h="calc(100vh - 96px)" w="84px" ml={3} mt={3} flexShrink={0} zIndex={15}>
      <Flex
        className="tvbk-rail"
        direction="column"
        h="100%"
        w="84px"
        py={4}
        px={3}
        gap={2}
        bg={tokens.glass}
        backdropFilter={tokens.glassBlur}
        border={`1px solid ${tokens.glassBorder}`}
        borderRadius="24px"
        overflowY="auto"
        overflowX="hidden"
        transition="width .2s ease, box-shadow .2s"
        sx={{
          scrollbarWidth: 'none',
          '&:focus-within, &:hover': { width: '230px', bg: tokens.glassStrong, boxShadow: '12px 0 40px rgba(0,0,0,0.55)' },
          '&:focus-within .tvbk-label, &:hover .tvbk-label': { opacity: 1, visibility: 'visible' },
        }}
      >
        {onHome && <RailItem icon={<BsHouseDoor />} label="Início" on={false} onClick={onHome} />}
        {items.map((s) => (
          <RailItem key={s.id || 'all'} icon={ICONS[s.id] ?? <BsGrid />} label={s.label} on={s.id === active} onClick={() => onChange(s.id)} />
        ))}
        <Box flex="1" />
        <Box borderTop={`1px solid ${tokens.cardBorder}`} pt={3}>
          <RailItem icon={<BsGear />} label="Listas e ajustes" on={false} onClick={onSettings} />
        </Box>
      </Flex>
    </Box>
  );
}

function RailItem({ icon, label, on, onClick }: { icon: ReactElement; label: string; on: boolean; onClick: () => void }) {
  return (
    <Flex
      as="button"
      data-nav
      data-nav-rail
      aria-label={label}
      aria-current={on ? 'page' : undefined}
      onClick={onClick}
      align="center"
      gap={4}
      flexShrink={0}
      h="52px"
      px="16px"
      borderRadius="14px"
      color={on ? '#000' : tokens.brand}
      bg={on ? tokens.terminal : 'transparent'}
      boxShadow={on ? '0 0 16px rgba(0,255,65,0.55)' : 'none'}
      transition="background .15s, color .15s, box-shadow .15s"
      _hover={{ bg: on ? tokens.terminal : tokens.brandFill }}
      _focusVisible={{ boxShadow: tokens.focusRing, bg: on ? tokens.terminal : tokens.brandFill, outline: 'none' }}
    >
      <Box fontSize="22px" flexShrink={0}>
        {icon}
      </Box>
      <Text className="tvbk-label" opacity={0} visibility="hidden" transition="opacity .15s" fontWeight={600} fontSize="15px" whiteSpace="nowrap">
        {label}
      </Text>
    </Flex>
  );
}
