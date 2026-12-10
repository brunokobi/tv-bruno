import { Box, Center, Flex, SimpleGrid, Text } from '@chakra-ui/react';
import { memo } from 'react';
import { tokens } from '../theme';
import type { ChannelLite, Programme } from '../types';
import { ChannelLogo } from './ChannelLogo';
import { HudLabel, StatusDot } from './Hud';

interface Props {
  title: string;
  items: ChannelLite[];
  guide: Record<string, Programme[]>;
  currentId?: string;
  onPlay: (id: string) => void;
  onOpenSeries: (key: string) => void;
}

/** Side panel next to the player (wide screens): quick zapping inside the current menu. */
export const QuickPanel = memo(function QuickPanel({ title, items, guide, currentId, onPlay, onOpenSeries }: Props) {
  const now = Date.now();
  return (
    <Flex direction="column" h="100%" minH={0} border={`1px solid ${tokens.glassBorder}`} borderRadius="20px" bg={tokens.glass} backdropFilter={tokens.glassBlur}>
      <Flex px={3} py={2} align="center" justify="space-between" borderBottom={`1px solid ${tokens.brandBorder}`}>
        <Text color={tokens.brand} fontWeight={700} fontSize="15px" noOfLines={1}>
          {title}
        </Text>
        <HudLabel>{items.length} no menu</HudLabel>
      </Flex>
      <Box flex="1" minH={0} overflowY="auto" p={2}>
        <SimpleGrid templateColumns="repeat(auto-fill, minmax(150px, 1fr))" spacing={2}>
          {items.map((c) => {
            const on = c.id === currentId;
            const series = !!c.episodes && !!c.series;
            const live = guide[c.id]?.find((p) => p.start <= now && p.stop > now);
            return (
              <Box
                as="button"
                key={c.id}
                data-nav
                onClick={() => (series ? onOpenSeries(c.series!.key) : onPlay(c.id))}
                textAlign="left"
                borderRadius="md"
                overflow="hidden"
                border="1px solid"
                borderColor={on ? tokens.brand : tokens.brandBorder}
                bg={on ? tokens.brandFill : tokens.surfaceRaised}
                opacity={c.status === 'offline' ? 0.45 : 1}
                transition="border-color .15s, box-shadow .15s"
                _hover={{ borderColor: tokens.brand, boxShadow: tokens.glowBrand, opacity: 1 }}
                _focusVisible={{ borderColor: tokens.brand, boxShadow: tokens.glowBrand, opacity: 1, outline: 'none' }}
              >
                <Center position="relative" h="64px" bg="linear-gradient(180deg, rgba(66,201,32,0.10), transparent)">
                  <ChannelLogo name={series ? c.series!.title : c.name} logo={c.logo} size={48} />
                  <Box position="absolute" top={1.5} right={1.5}>
                    <StatusDot status={c.status} size="6px" />
                  </Box>
                </Center>
                <Box px={2} py={1.5}>
                  <Text color="white" fontSize="12px" fontWeight={600} noOfLines={1}>
                    {series ? c.series!.title : c.name}
                  </Text>
                  <Text color={live ? tokens.brand : tokens.inkMuted} fontSize="11px" noOfLines={1}>
                    {series ? `▤ ${c.episodes} episódios` : live ? `▶ ${live.title}` : (c.chno ?? c.categories[0] ?? '')}
                  </Text>
                </Box>
              </Box>
            );
          })}
        </SimpleGrid>
      </Box>
    </Flex>
  );
});
