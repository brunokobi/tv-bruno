import { Box, Flex, Image, SimpleGrid, Text } from '@chakra-ui/react';
import { memo, useEffect, useRef, useState } from 'react';
import { tokens } from '../theme';
import { api } from '../types';
import { HudLabel } from './Hud';

interface Props {
  section: string;
  categories: { name: string; count: number }[];
  total: number;
  list?: string;
  onPick: (category: string) => void;
  onAll: () => void;
}

/** "FILMES | Ação" → { main: 'Ação', group: 'FILMES' }. */
function splitName(name: string) {
  const parts = name.split('|').map((s) => s.trim()).filter(Boolean);
  return parts.length > 1 ? { main: parts[parts.length - 1], group: parts.slice(0, -1).join(' · ') } : { main: name, group: '' };
}

/** Sub-menu shown before the Filmes / Séries grid: one tile per category, with a cover collage. */
export function CategoryHub({ section, categories, total, list, onPick, onAll }: Props) {
  return (
    <SimpleGrid
      data-nav-grid
      templateColumns={{ base: 'repeat(2, minmax(0, 1fr))', md: 'repeat(3, minmax(0, 1fr))', lg: 'repeat(4, minmax(0, 1fr))', '2xl': 'repeat(5, minmax(0, 1fr))' }}
      spacing={{ base: 3, md: 5 }}
      mt={4}
      role="list"
    >
      <Tile section={section} list={list} label="Todos" group="Ver tudo" count={total} onClick={onAll} accent />
      {categories.map((c) => {
        const { main, group } = splitName(c.name);
        return <Tile key={c.name} section={section} list={list} category={c.name} label={main} group={group} count={c.count} onClick={() => onPick(c.name)} />;
      })}
    </SimpleGrid>
  );
}

const Tile = memo(function Tile({
  section,
  list,
  category,
  label,
  group,
  count,
  onClick,
  accent,
}: {
  section: string;
  list?: string;
  category?: string;
  label: string;
  group: string;
  count: number;
  onClick: () => void;
  accent?: boolean;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const [covers, setCovers] = useState<string[]>([]);

  // Covers load only when the tile scrolls into view (some lists have dozens of categories).
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let alive = true;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries[0].isIntersecting) return;
        io.disconnect();
        api
          .channels({ section, cat: category, list, collapse: true, offline: true }, 0, 12)
          .then((page) => alive && setCovers(page.items.map((c) => c.logo).filter((l): l is string => !!l).slice(0, 3)))
          .catch(() => {});
      },
      { rootMargin: '300px' },
    );
    io.observe(el);
    return () => {
      alive = false;
      io.disconnect();
    };
  }, [section, category, list]);

  return (
    <Box
      ref={ref}
      as="button"
      data-nav
      onClick={onClick}
      position="relative"
      w="100%"
      textAlign="left"
      borderRadius="20px"
      overflow="hidden"
      border="1.5px solid"
      borderColor={accent ? tokens.brandBorderStrong : tokens.cardBorder}
      bg={tokens.card}
      sx={{ aspectRatio: '4 / 3' }}
      scrollMarginTop="96px"
      transition="border-color .18s, box-shadow .18s, transform .18s"
      _hover={{ borderColor: tokens.brand }}
      _focusVisible={{ borderColor: tokens.terminal, boxShadow: tokens.focusRing, transform: 'scale(1.035)', zIndex: 2, outline: 'none' }}
      aria-label={`${label}${group ? ` (${group})` : ''}, ${count} títulos`}
    >
      {/* Top: cover collage, centered (three posters fanned out) */}
      <Flex
        position="absolute"
        top="8%"
        left={0}
        right={0}
        h="56%"
        justify="center"
        align="center"
        sx={{ isolation: 'isolate' }}
      >
        {covers.map((src, i) => (
          <Image
            key={src}
            src={src}
            alt=""
            loading="lazy"
            h="100%"
            sx={{ aspectRatio: '2 / 3' }}
            objectFit="cover"
            borderRadius="10px"
            ml={i ? '-6%' : 0}
            transform={`rotate(${(i - 1) * 7}deg) translateY(${i === 1 ? -2 : 6}px) scale(${i === 1 ? 1.06 : 0.94})`}
            boxShadow="0 10px 24px rgba(0,0,0,0.6)"
            zIndex={i === 1 ? 2 : 1}
            onError={(e) => (e.currentTarget.style.display = 'none')}
          />
        ))}
      </Flex>
      {/* Bottom: text, centered, below the covers */}
      <Flex
        position="absolute"
        left={0}
        right={0}
        bottom={0}
        h="34%"
        direction="column"
        align="center"
        justify="center"
        textAlign="center"
        px={3}
        bg="linear-gradient(to top, rgba(8,13,10,0.98) 55%, rgba(8,13,10,0.6) 85%, transparent)"
      >
        {group && (
          <HudLabel fontSize="10px" noOfLines={1}>
            {group}
          </HudLabel>
        )}
        <Text color={accent ? tokens.terminal : 'white'} fontWeight={800} fontSize={{ base: '15px', md: '17px' }} lineHeight="1.15" noOfLines={1}>
          {label}
        </Text>
        <Text mt={0.5} fontFamily="mono" fontSize="11px" color={tokens.inkMuted}>
          {count.toLocaleString('pt-BR')} títulos
        </Text>
      </Flex>
    </Box>
  );
});
