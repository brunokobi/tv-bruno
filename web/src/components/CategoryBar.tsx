import { Box, Flex, HStack, Select } from '@chakra-ui/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FiChevronLeft, FiChevronRight } from 'react-icons/fi';
import { tokens } from '../theme';
import { HudLabel } from './Hud';

export interface CategoryItem {
  key: string;
  label: string;
  count?: number;
}

interface Props {
  items: CategoryItem[];
  active: string;
  onChange: (key: string) => void;
  showOffline: boolean;
  onToggleOffline: () => void;
  lists: { id: string; name: string }[];
  list: string;
  onListChange: (id: string) => void;
}

export function CategoryBar({ items, active, onChange, showOffline, onToggleOffline, lists, list, onListChange }: Props) {
  const rowRef = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });

  const measure = useCallback(() => {
    const el = rowRef.current;
    if (!el) return;
    setEdges({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
  }, []);

  useEffect(() => {
    measure();
    const el = rowRef.current;
    if (!el) return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    // Mouse wheel scrolls the chips sideways.
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || el.scrollWidth <= el.clientWidth) return;
      e.preventDefault();
      el.scrollBy({ left: e.deltaY, behavior: 'auto' });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      ro.disconnect();
      el.removeEventListener('wheel', onWheel);
    };
  }, [measure, items.length]);

  // Keeps the selected chip visible.
  useEffect(() => {
    rowRef.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  }, [active]);

  const page = (dir: 1 | -1) => {
    const el = rowRef.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: 'smooth' });
  };

  return (
    <Box mb={1}>
      <Flex align="center" gap={3} mb={2}>
        {lists.length > 1 && (
          <Select
            data-nav
            value={list}
            onChange={(e) => onListChange(e.target.value)}
            maxW="240px"
            size="sm"
            borderRadius="full"
            bg={tokens.card}
            borderColor={tokens.cardBorder}
            color={tokens.brand}
            fontSize="13px"
            _hover={{ borderColor: tokens.brand }}
            _focusVisible={{ borderColor: tokens.terminal, boxShadow: tokens.focusRing }}
            sx={{ '> option': { background: '#0b100c', color: tokens.ink } }}
          >
            <option value="">Todas as listas</option>
            {lists.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </Select>
        )}
        <HudLabel display={{ base: 'none', md: 'block' }}>{items.length - 1} subcategorias</HudLabel>
        <Box
          as="button"
          data-nav
          onClick={onToggleOffline}
          ml="auto"
          flexShrink={0}
          px={3}
          py={1.5}
          borderRadius="full"
          border="1px solid"
          borderColor={showOffline ? tokens.brandBorderStrong : tokens.cardBorder}
          _hover={{ color: tokens.brand }}
          _focusVisible={{ boxShadow: tokens.focusRing }}
        >
          <HudLabel color={showOffline ? tokens.brand : undefined}>Offline: {showOffline ? 'visíveis' : 'ocultos'}</HudLabel>
        </Box>
      </Flex>

      <Flex align="center" gap={2} position="relative">
        <ArrowBtn dir={-1} show={edges.left} onClick={() => page(-1)} />
        <Box position="relative" flex="1" minW={0}>
          <HStack
            ref={rowRef}
            onScroll={measure}
            spacing={2}
            overflowX="auto"
            py={2}
            px={1}
            role="toolbar"
            aria-label="Subcategorias"
            sx={{
              scrollbarWidth: 'thin',
              scrollBehavior: 'smooth',
              '&::-webkit-scrollbar': { height: '4px' },
              maskImage: `linear-gradient(90deg, ${edges.left ? 'transparent 0, #000 48px' : '#000 0'}, ${edges.right ? '#000 calc(100% - 48px), transparent 100%' : '#000 100%'})`,
            }}
          >
            {items.map((item) => {
              const isActive = item.key === active;
              return (
                <Box
                  key={item.key}
                  as="button"
                  data-nav
                  aria-pressed={isActive}
                  onClick={() => onChange(item.key)}
                  position="relative"
                  flexShrink={0}
                  display="flex"
                  alignItems="center"
                  gap={2}
                  px={4}
                  h="38px"
                  borderRadius="full"
                  border="1px solid"
                  borderColor={isActive ? tokens.terminal : tokens.cardBorder}
                  bg={isActive ? tokens.terminal : tokens.card}
                  color={isActive ? '#000' : tokens.ink}
                  fontSize="14px"
                  fontWeight={isActive ? 700 : 500}
                  transition="color .15s, border-color .15s, box-shadow .15s, background .15s"
                  _hover={{ borderColor: tokens.brand, color: isActive ? '#000' : tokens.brand }}
                  _focusVisible={{ boxShadow: tokens.focusRing, outline: 'none' }}
                >
                  {item.label}
                  {item.count !== undefined && (
                    <Box
                      as="span"
                      fontFamily="mono"
                      fontSize="11px"
                      px={1.5}
                      borderRadius="full"
                      bg={isActive ? 'rgba(0,0,0,0.18)' : 'rgba(255,255,255,0.06)'}
                      color={isActive ? '#000' : tokens.inkMuted}
                    >
                      {item.count.toLocaleString('pt-BR')}
                    </Box>
                  )}
                </Box>
              );
            })}
          </HStack>
        </Box>
        <ArrowBtn dir={1} show={edges.right} onClick={() => page(1)} />
      </Flex>
    </Box>
  );
}

/** Mouse helper to page through the chips (the remote scrolls by moving the focus). */
function ArrowBtn({ dir, show, onClick }: { dir: 1 | -1; show: boolean; onClick: () => void }) {
  return (
    <Box
      as="button"
      tabIndex={-1}
      aria-hidden
      onClick={onClick}
      flexShrink={0}
      w="34px"
      h="34px"
      borderRadius="full"
      display="grid"
      placeItems="center"
      border="1px solid"
      borderColor={tokens.cardBorder}
      bg={tokens.card}
      color={tokens.brand}
      fontSize="18px"
      visibility={show ? 'visible' : 'hidden'}
      _hover={{ borderColor: tokens.brand }}
    >
      {dir < 0 ? <FiChevronLeft /> : <FiChevronRight />}
    </Box>
  );
}
