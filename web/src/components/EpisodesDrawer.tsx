import {
  Box,
  Center,
  Drawer,
  DrawerBody,
  DrawerCloseButton,
  DrawerContent,
  DrawerHeader,
  DrawerOverlay,
  Flex,
  HStack,
  Spinner,
  Text,
  VStack,
} from '@chakra-ui/react';
import { useEffect, useMemo, useState } from 'react';
import { tokens } from '../theme';
import { api, type ChannelLite } from '../types';
import { HudLabel, StatusDot } from './Hud';

interface Props {
  seriesKey: string | null;
  currentId?: string;
  onClose: () => void;
  onPlay: (id: string) => void;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Submenu of a series: seasons as tabs, episodes in order. */
export function EpisodesDrawer({ seriesKey, currentId, onClose, onPlay }: Props) {
  const [data, setData] = useState<{ title: string; items: ChannelLite[] } | null>(null);
  const [season, setSeason] = useState(1);

  useEffect(() => {
    setData(null);
    if (!seriesKey) return;
    let alive = true;
    api
      .series(seriesKey)
      .then((d) => {
        if (!alive) return;
        setData(d);
        const cur = d.items.find((e) => e.id === currentId);
        setSeason(cur?.series?.season ?? d.items[0]?.series?.season ?? 1);
      })
      .catch(() => alive && setData({ title: 'Série', items: [] }));
    return () => {
      alive = false;
    };
  }, [seriesKey, currentId]);

  const seasons = useMemo(() => [...new Set((data?.items ?? []).map((e) => e.series?.season ?? 1))], [data]);
  const episodes = (data?.items ?? []).filter((e) => (e.series?.season ?? 1) === season);

  return (
    <Drawer isOpen={!!seriesKey} onClose={onClose} placement="right" size="md">
      <DrawerOverlay bg="rgba(0,0,0,0.7)" />
      <DrawerContent bg={tokens.glassStrong} backdropFilter={tokens.glassBlur} borderLeft={`1px solid ${tokens.glassBorder}`} borderLeftRadius="24px">
        <DrawerCloseButton color={tokens.brand} />
        <DrawerHeader>
          <HudLabel>Série · {data?.items.length ?? '…'} episódios</HudLabel>
          <Text color={tokens.brand} fontSize="22px" fontWeight={700} textShadow={tokens.glowBrand} noOfLines={2}>
            {data?.title ?? 'Carregando…'}
          </Text>
        </DrawerHeader>
        <DrawerBody>
          {!data ? (
            <Center py={10}>
              <Spinner color={tokens.brand} />
            </Center>
          ) : (
            <>
              {seasons.length > 1 && (
                <HStack spacing={2} mb={4} overflowX="auto" pb={1}>
                  {seasons.map((s) => (
                    <Box
                      as="button"
                      key={s}
                      data-nav
                      onClick={() => setSeason(s)}
                      px={4}
                      py={1.5}
                      flexShrink={0}
                      borderRadius="full"
                      border="1px solid"
                      borderColor={s === season ? tokens.brand : tokens.brandBorder}
                      bg={s === season ? tokens.brandFill : 'transparent'}
                      color={s === season ? tokens.brand : tokens.ink}
                      fontWeight={600}
                      fontSize="14px"
                      _focusVisible={{ boxShadow: tokens.glowBrand, outline: 'none' }}
                    >
                      Temporada {s}
                    </Box>
                  ))}
                </HStack>
              )}
              <VStack align="stretch" spacing={2}>
                {episodes.map((e) => {
                  const on = e.id === currentId;
                  return (
                    <Flex
                      as="button"
                      key={e.id}
                      data-nav
                      onClick={() => onPlay(e.id)}
                      align="center"
                      gap={3}
                      p={3}
                      textAlign="left"
                      borderRadius="lg"
                      border="1px solid"
                      borderColor={on ? tokens.brand : tokens.brandBorder}
                      bg={on ? tokens.brandFill : tokens.surfaceRaised}
                      opacity={e.status === 'offline' ? 0.5 : 1}
                      _hover={{ borderColor: tokens.brand, opacity: 1 }}
                      _focusVisible={{ borderColor: tokens.brand, boxShadow: tokens.glowBrand, outline: 'none', opacity: 1 }}
                    >
                      <HudLabel color={tokens.terminal} minW="64px">
                        T{pad(e.series?.season ?? 1)} E{pad(e.series?.episode ?? 0)}
                      </HudLabel>
                      <Text flex="1" color="white" fontSize="14px" noOfLines={1}>
                        {e.name}
                      </Text>
                      <StatusDot status={e.status} size="6px" />
                    </Flex>
                  );
                })}
              </VStack>
            </>
          )}
        </DrawerBody>
      </DrawerContent>
    </Drawer>
  );
}
