import { Box, Center, Flex, HStack, Text } from '@chakra-ui/react';
import { memo, useEffect, useState } from 'react';
import { tokens } from '../theme';
import { hhmm, type ChannelLite, type Programme } from '../types';
import { ChannelLogo } from './ChannelLogo';
import { HudLabel, StatusDot } from './Hud';

/** Re-renders every 30 s so progress bars and "agora" stay current. */
export function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(t);
  }, [intervalMs]);
  return now;
}

export function progressOf(p: Programme, now: number) {
  return Math.min(100, Math.max(0, ((now - p.start) / (p.stop - p.start)) * 100));
}

export function ProgressBar({ value, h = '3px' }: { value: number; h?: string }) {
  return (
    <Box h={h} bg={tokens.brandBorder} borderRadius="full" overflow="hidden">
      <Box h="100%" w={`${value}%`} bg={tokens.brand} boxShadow={tokens.glowBrand} transition="width 1s" />
    </Box>
  );
}

/** "Agora / A seguir" block under the player. */
export function NowNext({ programmes }: { programmes: Programme[] }) {
  const now = useNow();
  const current = programmes.find((p) => p.start <= now && p.stop > now);
  const next = programmes.find((p) => p.start >= (current?.stop ?? now));
  if (!current && !next) return null;
  return (
    <Flex mt={3} gap={4} direction={{ base: 'column', md: 'row' }}>
      {current && (
        <Box flex="2" p={3} borderRadius="lg" border={`1px solid ${tokens.brandBorder}`} bg={tokens.surfaceRaised}>
          <HStack justify="space-between">
            <HudLabel color={tokens.terminal}>Agora · {hhmm(current.start)}–{hhmm(current.stop)}</HudLabel>
            <HudLabel>{Math.max(0, Math.round((current.stop - now) / 60_000))} min restantes</HudLabel>
          </HStack>
          <Text color="white" fontWeight={600} mt={1} noOfLines={1}>
            {current.title}
            {current.sub && (
              <Text as="span" color={tokens.inkMuted} fontWeight={400}>
                {' '}
                · {current.sub}
              </Text>
            )}
          </Text>
          {current.desc && (
            <Text fontSize="13px" color={tokens.inkMuted} noOfLines={2} mt={1}>
              {current.desc}
            </Text>
          )}
          <Box mt={2}>
            <ProgressBar value={progressOf(current, now)} />
          </Box>
        </Box>
      )}
      {next && (
        <Box flex="1" p={3} borderRadius="lg" border={`1px solid ${tokens.brandBorder}`}>
          <HudLabel>A seguir · {hhmm(next.start)}</HudLabel>
          <Text color={tokens.ink} fontWeight={600} mt={1} noOfLines={2}>
            {next.title}
            {next.sub ? ` · ${next.sub}` : ''}
          </Text>
        </Box>
      )}
    </Flex>
  );
}

interface GuideRowProps {
  channel: ChannelLite;
  programmes: Programme[];
  active: boolean;
  onPlay: (id: string) => void;
}

/** One line of the guide view: channel + current and next programmes. */
export const GuideRow = memo(function GuideRow({ channel, programmes, active, onPlay }: GuideRowProps) {
  const now = useNow();
  return (
    <Flex
      as="button"
      data-nav
      onClick={() => onPlay(channel.id)}
      w="100%"
      textAlign="left"
      align="stretch"
      gap={3}
      p={2}
      borderRadius="lg"
      border="1px solid"
      borderColor={active ? tokens.brand : tokens.brandBorder}
      bg={active ? tokens.brandFill : tokens.surfaceRaised}
      opacity={channel.status === 'offline' ? 0.5 : 1}
      transition="border-color .2s, box-shadow .2s"
      _hover={{ borderColor: tokens.brand, boxShadow: tokens.glowBrand, opacity: 1 }}
      _focusVisible={{ borderColor: tokens.brand, boxShadow: tokens.glowBrand, opacity: 1 }}
    >
      <Flex w={{ base: '120px', md: '200px' }} flexShrink={0} align="center" gap={3}>
        <Center w="56px" h="40px" flexShrink={0}>
          <ChannelLogo name={channel.name} logo={channel.logo} size={36} />
        </Center>
        <Box minW={0}>
          <HStack spacing={2}>
            <HudLabel color={channel.chno ? tokens.terminal : undefined}>{channel.chno ?? String(channel.number).padStart(3, '0')}</HudLabel>
            <StatusDot status={channel.status} size="6px" />
          </HStack>
          <Text color="white" fontWeight={600} fontSize="13px" noOfLines={1}>
            {channel.name}
          </Text>
        </Box>
      </Flex>

      {programmes.length ? (
        <Flex flex="1" gap={2} minW={0}>
          {programmes.map((p, i) => {
            const live = p.start <= now && p.stop > now;
            return (
              <Box
                key={`${p.start}-${i}`}
                flex={live ? 1.4 : 1}
                minW={0}
                px={3}
                py={2}
                borderRadius="md"
                bg={live ? tokens.brandFill : 'transparent'}
                borderLeft={`2px solid ${live ? tokens.brand : tokens.brandBorder}`}
                display={{ base: i > 1 ? 'none' : 'block', md: i > 2 ? 'none' : 'block', xl: 'block' }}
              >
                <HudLabel color={live ? tokens.terminal : undefined}>{hhmm(p.start)}</HudLabel>
                <Text fontSize="13px" color={live ? 'white' : tokens.ink} fontWeight={live ? 600 : 400} noOfLines={2}>
                  {p.title}
                  {p.sub ? ` : ${p.sub}` : ''}
                </Text>
                {live && (
                  <Box mt={1}>
                    <ProgressBar value={progressOf(p, now)} h="2px" />
                  </Box>
                )}
              </Box>
            );
          })}
        </Flex>
      ) : (
        <Center flex="1">
          <HudLabel>sem programação no guia</HudLabel>
        </Center>
      )}
    </Flex>
  );
});
