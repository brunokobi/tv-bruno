import { Box, Center, Flex, Icon, Image, Text } from '@chakra-ui/react';
import { memo, useState } from 'react';
import { BsStarFill } from 'react-icons/bs';
import { tokens } from '../theme';
import type { ChannelLite, Programme } from '../types';
import { ChannelLogo } from './ChannelLogo';
import { HudLabel, StatusDot } from './Hud';

interface Props {
  channel: ChannelLite;
  active: boolean;
  favorite: boolean;
  onPlay: (id: string) => void;
  now?: Programme;
  /** Series card: opens the episode list instead of playing. */
  onOpenSeries?: (key: string) => void;
  /** Grid made only of posters (Filmes/Séries): no row spanning. */
  posterGrid?: boolean;
}

export const ChannelCard = memo(function ChannelCard({ channel, active, favorite, onPlay, now, onOpenSeries, posterGrid }: Props) {
  const [logoBroken, setLogoBroken] = useState(false);
  const offline = channel.status === 'offline';
  const isSeries = !!channel.episodes && !!channel.series && !!onOpenSeries;
  if (isSeries)
    return <Poster channel={channel} active={active} span={!posterGrid} onOpen={() => onOpenSeries!(channel.series!.key)} />;
  if (channel.vod) return <Poster channel={channel} active={active} span={!posterGrid} onOpen={() => onPlay(channel.id)} />;

  const logo = channel.logo && !logoBroken ? channel.logo : null;
  const youtubeOff = offline && channel.categories.includes('YouTube');
  const progress = now ? Math.min(100, Math.max(0, ((Date.now() - now.start) / (now.stop - now.start)) * 100)) : 0;
  const code = channel.chno ? `CH ${channel.chno}` : `CH ${String(channel.number).padStart(3, '0')}`;
  const subtitle = now ? channel.name : channel.categories.filter((c) => c !== 'YouTube' || channel.categories.length === 1).slice(0, 2).join(' · ');

  return (
    <Box
      as="button"
      data-nav
      onClick={() => onPlay(channel.id)}
      textAlign="left"
      position="relative"
      w="100%"
      display="flex"
      flexDirection="column"
      borderRadius="20px"
      overflow="hidden"
      bg={tokens.card}
      border="1.5px solid"
      borderColor={active ? tokens.terminal : tokens.cardBorder}
      boxShadow={active ? tokens.focusRing : 'none'}
      opacity={offline ? 0.5 : 1}
      scrollMarginTop="96px"
      transition="border-color .18s, box-shadow .18s, transform .18s, opacity .18s"
      _hover={{ borderColor: tokens.brand, opacity: 1 }}
      _focusVisible={{ borderColor: tokens.terminal, boxShadow: tokens.focusRing, transform: 'scale(1.035)', opacity: 1, zIndex: 2, outline: 'none' }}
      sx={{ '&:focus-visible .tvbk-live, &[data-active] .tvbk-live': { opacity: 1 } }}
      data-active={active || undefined}
      aria-label={`${code}: ${channel.name}${now ? `, agora: ${now.title}` : ''}`}
    >
      {/* The whole card is the artwork: blurred logo as backdrop, the logo itself as large as it fits. */}
      <Box position="relative" w="100%" sx={{ aspectRatio: '16 / 11' }} overflow="hidden" bg="rgba(6,12,8,0.35)">
        {logo && (
          <Image
            src={logo}
            alt=""
            aria-hidden
            position="absolute"
            inset={0}
            w="100%"
            h="100%"
            objectFit="cover"
            transform="scale(1.5)"
            filter="blur(28px) saturate(1.5)"
            opacity={0.55}
            loading="lazy"
          />
        )}
        <Center position="absolute" top="6%" left="8%" right="8%" bottom={now ? '47%' : '45%'}>
          {logo ? (
            <Image
              src={logo}
              alt=""
              w="100%"
              h="100%"
              objectFit="contain"
              loading="lazy"
              draggable={false}
              filter="drop-shadow(0 6px 18px rgba(0,0,0,0.75))"
              onError={() => setLogoBroken(true)}
            />
          ) : (
            <ChannelLogo name={channel.name} logo={null} size={84} />
          )}
        </Center>
        <Box position="absolute" inset={0} bg="linear-gradient(180deg, transparent 50%, rgba(10,14,11,0.92) 70%, rgba(10,14,11,0.98) 100%)" />
        {favorite && <Icon as={BsStarFill} position="absolute" top={3} left={3} boxSize="14px" color={tokens.visitor} />}
        {channel.status === 'online' && (
          <Box
            className="tvbk-live"
            position="absolute"
            top={2.5}
            right={2.5}
            px={2}
            py={0.5}
            borderRadius="6px"
            bg={tokens.terminal}
            color="#000"
            fontSize="11px"
            fontWeight={800}
            letterSpacing="0.06em"
            opacity={0}
            transition="opacity .18s"
          >
            AO VIVO
          </Box>
        )}
        <Box position="absolute" left={0} right={0} bottom={0} px={4} pb={3}>
          <Text color={tokens.inkMuted} fontSize="12px" noOfLines={1}>
            <Box as="span" color={channel.chno ? tokens.terminal : undefined} fontFamily="mono">
              {code}
            </Box>
            {subtitle && ` · ${subtitle}`}
          </Text>
          <Text color="white" fontWeight={700} fontSize="16px" noOfLines={1} mt={0.5} title={now?.title ?? channel.name}>
            {now ? now.title : channel.name}
          </Text>
          {now ? (
            <Box mt={2} h="3px" borderRadius="full" bg="rgba(255,255,255,0.12)" overflow="hidden">
              <Box h="100%" w={`${progress}%`} bg={tokens.terminal} boxShadow={tokens.glowTerminal} />
            </Box>
          ) : (
            <Flex align="center" gap={1.5} mt={1}>
              <StatusDot status={channel.status} size="7px" />
              <HudLabel fontSize="11px">{youtubeOff ? 'fora do ar agora' : STATUS_TEXT[channel.status]}</HudLabel>
            </Flex>
          )}
        </Box>
      </Box>
    </Box>
  );
});

const STATUS_TEXT = { online: 'ao vivo', offline: 'fora do ar', unknown: 'não verificado' } as const;

/** Movie / series card: the artwork fills the whole card (poster), title on top of it. */
function Poster({ channel, active, span, onOpen }: { channel: ChannelLite; active: boolean; span: boolean; onOpen: () => void }) {
  const [broken, setBroken] = useState(false);
  const isSeries = !!channel.episodes && !!channel.series;
  const title = isSeries ? channel.series!.title : channel.name;
  const img = channel.logo && !broken ? channel.logo : null;
  return (
    <Box
      as="button"
      data-nav
      onClick={onOpen}
      position="relative"
      textAlign="left"
      gridRow={span ? "span 2" : undefined}
      w="100%"
      sx={{ aspectRatio: '2 / 3' }}
      borderRadius="20px"
      overflow="hidden"
      border="1.5px solid"
      borderColor={active ? tokens.terminal : tokens.cardBorder}
      bg={tokens.card}
      boxShadow={active ? tokens.glowBrand : 'none'}
      transition="border-color .2s, box-shadow .2s, transform .2s"
      _hover={{ borderColor: tokens.brand, boxShadow: tokens.glowBrand }}
      _focusVisible={{ borderColor: tokens.terminal, boxShadow: tokens.focusRing, transform: 'scale(1.035)', zIndex: 2, outline: 'none' }}
      scrollMarginTop="96px"
      aria-label={isSeries ? `Série ${title}, ${channel.episodes} episódios` : `Filme ${title}`}
    >
      {img ? (
        <Image
          src={img}
          alt=""
          loading="lazy"
          onError={() => setBroken(true)}
          position="absolute"
          inset={0}
          w="100%"
          h="100%"
          objectFit="cover"
        />
      ) : (
        <Center position="absolute" inset={0} bg={`radial-gradient(circle at 30% 20%, ${tokens.brandFill}, transparent 70%)`}>
          <Text fontSize="56px" fontWeight={800} color={tokens.brand} textShadow={tokens.glowBrand}>
            {title
              .split(/\s+/)
              .slice(0, 2)
              .map((w) => w[0])
              .join('')
              .toUpperCase()}
          </Text>
        </Center>
      )}
      <Box position="absolute" inset={0} bg="linear-gradient(to top, rgba(0,0,0,0.95) 0%, rgba(0,0,0,0.55) 35%, transparent 65%)" />
      <Box position="absolute" top={2} left={2} px={2} py={0.5} borderRadius="full" bg="rgba(0,0,0,0.7)" border={`1px solid ${tokens.brandBorderStrong}`}>
        <HudLabel color={tokens.terminal}>{isSeries ? 'Série' : channel.series ? 'Episódio' : 'Filme'}</HudLabel>
      </Box>
      <Box position="absolute" left={0} right={0} bottom={0} p={3}>
        <Text color="white" fontWeight={700} fontSize="15px" lineHeight="1.2" noOfLines={2}>
          {title}
        </Text>
        {isSeries ? (
          <Text color={tokens.brand} fontSize="12px" mt={1}>
            ▤ {channel.episodes} episódios
          </Text>
        ) : (
          channel.year && (
            <Text color={tokens.inkMuted} fontFamily="mono" fontSize="12px" mt={1}>
              {channel.year}
            </Text>
          )
        )}
      </Box>
    </Box>
  );
}
