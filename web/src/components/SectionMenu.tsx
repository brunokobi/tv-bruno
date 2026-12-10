import { Box, HStack, Text } from '@chakra-ui/react';
import { motion } from 'framer-motion';
import type { ReactElement } from 'react';
import { BsYoutube, BsBroadcast, BsCameraReels, BsCompass, BsGlobe2, BsGrid3X3Gap, BsMusicNoteBeamed, BsNewspaper, BsTrophy } from 'react-icons/bs';
import { tokens } from '../theme';

export interface Section {
  id: string;
  label: string;
  count: number;
}

const ICONS: Record<string, ReactElement> = {
  '': <BsGrid3X3Gap />,
  aberta: <BsBroadcast />,
  youtube: <BsYoutube />,
  noticias: <BsNewspaper />,
  esportes: <BsTrophy />,
  documentarios: <BsGlobe2 />,
  filmes: <BsCameraReels />,
  variedades: <BsMusicNoteBeamed />,
  infantil: <BsCompass />,
};

interface Props {
  sections: Section[];
  active: string;
  total: number;
  onChange: (id: string) => void;
}

/** Top-level menu: TV Aberta, Notícias, Esportes… (sections with no channels are hidden). */
export function SectionMenu({ sections, active, total, onChange }: Props) {
  const items = [{ id: '', label: 'Tudo', count: total }, ...sections.filter((s) => s.count > 0 || s.id === active)];
  return (
    <HStack spacing={2} overflowX="auto" pb={1} mb={2} role="tablist" sx={{ scrollbarWidth: 'none' }}>
      {items.map((s) => {
        const on = s.id === active;
        return (
          <Box
            as="button"
            key={s.id || 'all'}
            role="tab"
            aria-selected={on}
            data-nav
            onClick={() => onChange(s.id)}
            position="relative"
            flexShrink={0}
            px={5}
            py={2.5}
            borderRadius="xl"
            border="1px solid"
            borderColor={on ? tokens.brand : tokens.brandBorder}
            color={on ? tokens.brand : tokens.ink}
            transition="color .2s, border-color .2s, box-shadow .2s"
            _hover={{ color: tokens.brand, borderColor: tokens.brandBorderStrong }}
            _focusVisible={{ color: tokens.brand, borderColor: tokens.brand, boxShadow: tokens.glowBrand, outline: 'none' }}
          >
            {on && (
              <motion.div
                layoutId="section-pill"
                style={{ position: 'absolute', inset: 0, borderRadius: 12, background: tokens.brandFill, boxShadow: tokens.glowBrand }}
                transition={{ type: 'spring', stiffness: 400, damping: 34 }}
              />
            )}
            <HStack position="relative" spacing={2}>
              <Box fontSize="18px">{ICONS[s.id] ?? <BsGrid3X3Gap />}</Box>
              <Text fontWeight={700} fontSize="15px" whiteSpace="nowrap">
                {s.label}
              </Text>
              <Text fontFamily="mono" fontSize="11px" color={tokens.inkMuted}>
                {s.count.toLocaleString('pt-BR')}
              </Text>
            </HStack>
          </Box>
        );
      })}
    </HStack>
  );
}
