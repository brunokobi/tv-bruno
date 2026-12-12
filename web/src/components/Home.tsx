import { Box, Button, Center, Flex, HStack, Icon, Image, Spinner, Text } from '@chakra-ui/react';
import { AnimatePresence, motion } from 'framer-motion';
import { memo, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { BsBroadcast, BsCameraReels, BsCollectionPlay, BsGear, BsHeart, BsHouseDoor, BsPlayFill, BsSearch, BsTv, BsYoutube } from 'react-icons/bs';
import { RiAliensFill } from 'react-icons/ri';
import { tokens } from '../theme';
import { api, hhmm, STANDALONE, type ChannelLite, type Filter, type Programme } from '../types';
import { ChannelCard } from './ChannelCard';
import { useNow } from './Epg';
import { HudLabel } from './Hud';
import { NAV_FAVS } from './Sidebar';

interface RowDef {
  key: string;
  title: string;
  filter: Filter;
  /** Section to open with "Ver tudo". */
  nav?: string;
  poster?: boolean;
}

interface Props {
  version: string;
  recents: string[];
  favorites: string[];
  favSet: Set<string>;
  currentId?: string;
  online: number;
  total: number;
  onPlay: (id: string) => void;
  onOpenSeries: (key: string) => void;
  /** Opens the full grid of a section ('' = all channels). */
  onBrowse: (nav: string) => void;
  onSearch: () => void;
  onSettings: () => void;
  /** Adds the ready-made list (VITE_DEFAULT_LIST_URL). */
  onQuickList?: () => Promise<void>;
}

/** Rows in the same "most watched first" order as the menu. */
const SECTION_ROWS: RowDef[] = [
  { key: 'aberta', title: 'Ao vivo agora · TV Aberta', filter: { section: 'aberta' }, nav: 'aberta' },
  { key: 'filmes', title: 'Filmes', filter: { section: 'filmes', sort: 'release' }, nav: 'filmes', poster: true },
  { key: 'series', title: 'Séries', filter: { section: 'series', sort: 'release' }, nav: 'series', poster: true },
  { key: 'esportes', title: 'Esportes', filter: { section: 'esportes' }, nav: 'esportes' },
  { key: 'noticias', title: 'Notícias', filter: { section: 'noticias' }, nav: 'noticias' },
  { key: 'youtube', title: 'No YouTube agora', filter: { section: 'youtube' }, nav: 'youtube' },
  { key: 'infantil', title: 'Infantil', filter: { section: 'infantil' }, nav: 'infantil' },
  { key: 'canais-filmes', title: 'Canais de filmes', filter: { section: 'canais-filmes' }, nav: 'canais-filmes' },
  { key: 'canais-series', title: 'Canais de séries', filter: { section: 'canais-series' }, nav: 'canais-series' },
  { key: 'variedades', title: 'Variedades', filter: { section: 'variedades' }, nav: 'variedades' },
  { key: 'documentarios', title: 'Documentários', filter: { section: 'documentarios' }, nav: 'documentarios' },
];

/** Start screen: floating menu, a featured live programme and horizontal rows per section. */
export function Home(p: Props) {
  const [rows, setRows] = useState<Record<string, ChannelLite[]>>({});
  const [guide, setGuide] = useState<Record<string, Programme[]>>({});
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const now = useNow(30_000);

  const defs = useMemo<RowDef[]>(
    () => [
      ...(p.recents.length ? [{ key: 'recent', title: 'Continue assistindo', filter: { ids: p.recents.slice(0, 20) } }] : []),
      ...(p.favorites.length ? [{ key: 'favs', title: 'Favoritos', filter: { ids: p.favorites }, nav: NAV_FAVS }] : []),
      ...SECTION_ROWS.map((r) => ({ ...r, filter: { ...r.filter, collapse: true, offline: false } })),
    ],
    [p.recents, p.favorites],
  );

  useEffect(() => {
    let alive = true;
    (async () => {
      const found: Record<string, ChannelLite[]> = {};
      await Promise.all(
        defs.map(async (d) => {
          const page = await api.channels(d.filter, 0, 24).catch(() => ({ items: [] as ChannelLite[] }));
          // The YouTube menu also lists channels that are off the air: the home row shows only live ones.
          found[d.key] = d.key === 'youtube' ? page.items.filter((c) => c.status === 'online') : page.items;
        }),
      );
      if (!alive) return;
      setRows(found);
      setLoading(false);
      const ids = [...new Set(Object.values(found).flat().map((c) => c.id))];
      const g: Record<string, Programme[]> = {};
      for (let i = 0; i < ids.length; i += 150) Object.assign(g, await api.epgNow(ids.slice(i, i + 150), 2).catch(() => ({})));
      if (alive) setGuide(g);
    })();
    return () => {
      alive = false;
    };
  }, [defs, p.version]);

  const nowOf = (id: string) => guide[id]?.find((g) => g.start <= now && g.stop > now);

  // Featured: live channels with a programme on air right now (TV Aberta and news first).
  const featured = useMemo(() => {
    const pool = [...(rows.aberta ?? []), ...(rows.noticias ?? []), ...(rows.esportes ?? [])].filter(
      // Web version: streams are not checked in advance, so 'unknown' counts as available.
      (c) => (STANDALONE ? c.status !== 'offline' : c.status === 'online') && guide[c.id]?.some((g) => g.start <= now && g.stop > now),
    );
    return pool.slice(0, 6);
  }, [rows, guide, now]);
  const [heroIdx, setHeroIdx] = useState(0);
  useEffect(() => {
    if (featured.length < 2) return;
    const t = window.setInterval(() => setHeroIdx((i) => (i + 1) % featured.length), 12_000);
    return () => window.clearInterval(t);
  }, [featured.length]);
  const hero = featured[heroIdx % Math.max(1, featured.length)];

  return (
    <Box minH="100vh" pb={16}>
      <TopNav {...p} />
      <Hero channel={hero} programme={hero ? nowOf(hero.id) : undefined} next={hero ? guide[hero.id]?.find((g) => g.start >= (nowOf(hero.id)?.stop ?? now)) : undefined} onPlay={p.onPlay} onBrowse={p.onBrowse} />

      <Box mt={{ base: -6, md: -16 }} position="relative" zIndex={1}>
        {loading ? (
          <Center py={16}>
            <Spinner color={tokens.brand} />
          </Center>
        ) : p.total === 0 ? (
          <Center flexDir="column" gap={4} py={12} px={6} textAlign="center">
            <Text color="white" fontWeight={800} fontSize="24px">
              Comece adicionando uma lista
            </Text>
            <Text color={tokens.inkMuted} maxW="560px">
              Coloque o link ou o arquivo de uma lista M3U, ou um canal do YouTube. Tudo fica salvo só neste navegador.
            </Text>
            {p.onQuickList && (
              <Button
                data-nav
                data-nav-start
                isLoading={adding}
                onClick={() => {
                  setAdding(true);
                  void p.onQuickList!().finally(() => setAdding(false));
                }}
                h="48px"
                px={7}
                borderRadius="full"
                bg={tokens.terminal}
                color="#000"
                fontWeight={800}
                _focusVisible={{ boxShadow: tokens.focusRing }}
              >
                Usar a lista pronta do TV BK
              </Button>
            )}
            <Button
              data-nav
              data-nav-start={p.onQuickList ? undefined : true}
              variant={p.onQuickList ? 'outline' : undefined}
              onClick={p.onSettings}
              h="48px"
              px={7}
              borderRadius="full"
              bg={p.onQuickList ? 'transparent' : tokens.terminal}
              borderColor={tokens.brandBorderStrong}
              color={p.onQuickList ? tokens.terminal : '#000'}
              fontWeight={800}
              _focusVisible={{ boxShadow: tokens.focusRing }}
            >
              {p.onQuickList ? 'Adicionar minha lista' : 'Adicionar lista'}
            </Button>
          </Center>
        ) : (
          defs.map((d) =>
            rows[d.key]?.length ? (
              <Row
                key={d.key}
                def={d}
                items={rows[d.key]}
                nowOf={nowOf}
                favSet={p.favSet}
                currentId={p.currentId}
                onPlay={p.onPlay}
                onOpenSeries={p.onOpenSeries}
                onMore={d.nav !== undefined ? () => p.onBrowse(d.nav!) : undefined}
              />
            ) : null,
          )
        )}
      </Box>
    </Box>
  );
}

function TopNav({ online, total, onBrowse, onSearch, onSettings }: Props) {
  const now = useNow(15_000);
  const items: { label: string; icon: ReactElement; onClick: () => void; on?: boolean }[] = [
    { label: 'Buscar', icon: <BsSearch />, onClick: onSearch },
    { label: 'Início', icon: <BsHouseDoor />, onClick: () => window.scrollTo({ top: 0, behavior: 'smooth' }), on: true },
    { label: 'Ao vivo', icon: <BsTv />, onClick: () => onBrowse('') },
    { label: 'TV Aberta', icon: <BsBroadcast />, onClick: () => onBrowse('aberta') },
    { label: 'YouTube', icon: <BsYoutube />, onClick: () => onBrowse('youtube') },
    { label: 'Filmes', icon: <BsCameraReels />, onClick: () => onBrowse('filmes') },
    { label: 'Séries', icon: <BsCollectionPlay />, onClick: () => onBrowse('series') },
    { label: 'Favoritos', icon: <BsHeart />, onClick: () => onBrowse(NAV_FAVS) },
  ];
  return (
    <Flex
      as="nav"
      aria-label="Menu principal"
      position="fixed"
      top={3}
      left="50%"
      transform="translateX(-50%)"
      zIndex={20}
      align="center"
      gap={1}
      px={3}
      h="54px"
      maxW="calc(100vw - 24px)"
      borderRadius="full"
      bg={tokens.glassStrong}
      backdropFilter={tokens.glassBlur}
      border={`1px solid ${tokens.glassBorder}`}
      boxShadow="0 10px 40px rgba(0,0,0,0.5)"
      overflowX="auto"
      sx={{ scrollbarWidth: 'none' }}
    >
      <HStack spacing={2} px={2} flexShrink={0}>
        <Icon as={RiAliensFill} boxSize={7} color={tokens.brand} filter={`drop-shadow(0 0 6px ${tokens.brand})`} />
        <Text fontWeight={800} color="white" whiteSpace="nowrap" display={{ base: 'none', md: 'block' }}>
          Bruno Kobi{' '}
          <Box as="span" color={tokens.terminal}>
            TV
          </Box>
        </Text>
      </HStack>
      {items.map((it) => (
        <Flex
          key={it.label}
          as="button"
          data-nav
          onClick={it.onClick}
          align="center"
          gap={2}
          px={3}
          h="38px"
          flexShrink={0}
          borderRadius="full"
          fontSize="14px"
          fontWeight={600}
          color={it.on ? '#000' : tokens.ink}
          bg={it.on ? tokens.terminal : 'transparent'}
          boxShadow={it.on ? '0 0 14px rgba(0,255,65,0.45)' : 'none'}
          _hover={{ bg: it.on ? tokens.terminal : 'rgba(255,255,255,0.08)', color: it.on ? '#000' : tokens.terminal }}
          _focusVisible={{ boxShadow: tokens.focusRing, outline: 'none' }}
        >
          {it.icon}
          <Box as="span" display={{ base: 'none', lg: 'inline' }}>
            {it.label}
          </Box>
        </Flex>
      ))}
      <HStack spacing={3} pl={2} pr={1} flexShrink={0}>
        <HudLabel display={{ base: 'none', '2xl': 'block' }}>
          <Box as="span" color={tokens.terminal}>
            {online}
          </Box>{' '}
          no ar / {total}
        </HudLabel>
        <Center
          as="button"
          data-nav
          aria-label="Listas e ajustes"
          onClick={onSettings}
          w="36px"
          h="36px"
          borderRadius="full"
          color={tokens.ink}
          _hover={{ color: tokens.terminal, bg: 'rgba(255,255,255,0.08)' }}
          _focusVisible={{ boxShadow: tokens.focusRing, outline: 'none' }}
        >
          <BsGear />
        </Center>
        <Text fontFamily="mono" fontWeight={700} color={tokens.terminal} fontSize="14px">
          {hhmm(now)}
        </Text>
      </HStack>
    </Flex>
  );
}

function Hero({
  channel,
  programme,
  next,
  onPlay,
  onBrowse,
}: {
  channel?: ChannelLite;
  programme?: Programme;
  next?: Programme;
  onPlay: (id: string) => void;
  onBrowse: (nav: string) => void;
}) {
  const now = useNow(30_000);
  const progress = programme ? ((now - programme.start) / (programme.stop - programme.start)) * 100 : 0;
  return (
    <Box position="relative" h={{ base: '62vh', md: '72vh' }} minH="420px" overflow="hidden">
      <AnimatePresence mode="wait">
        <motion.div
          key={channel?.id ?? 'empty'}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.6 }}
          style={{ position: 'absolute', inset: 0 }}
        >
          {channel?.logo && (
            <>
              <Image src={channel.logo} alt="" position="absolute" inset={0} w="100%" h="100%" objectFit="cover" transform="scale(1.4)" filter="blur(60px) saturate(1.6)" opacity={0.55} />
              <Image
                src={channel.logo}
                alt=""
                position="absolute"
                right={{ base: '6%', md: '9%' }}
                top="50%"
                transform="translateY(-50%)"
                maxW={{ base: '38%', md: '30%' }}
                maxH="46%"
                objectFit="contain"
                filter="drop-shadow(0 20px 50px rgba(0,0,0,0.7))"
                display={{ base: 'none', md: 'block' }}
              />
            </>
          )}
        </motion.div>
      </AnimatePresence>
      <Box position="absolute" inset={0} bg={`linear-gradient(90deg, rgba(5,9,7,0.95) 0%, rgba(5,9,7,0.75) 38%, rgba(5,9,7,0.15) 70%, transparent 100%)`} />
      <Box position="absolute" inset={0} bg="linear-gradient(to top, #050907 0%, rgba(5,9,7,0.6) 22%, transparent 50%)" />

      <Flex position="absolute" left={{ base: 5, md: 12 }} right={{ base: 5, md: '45%' }} bottom={{ base: 16, md: 28 }} direction="column" gap={3}>
        {channel ? (
          <>
            <HStack spacing={2} wrap="wrap">
              <Tag accent>● AO VIVO</Tag>
              {channel.chno && <Tag>CH {channel.chno}</Tag>}
              <Tag>{channel.name}</Tag>
              {programme && (
                <Tag>
                  {hhmm(programme.start)} – {hhmm(programme.stop)}
                </Tag>
              )}
            </HStack>
            <Text as="h1" color="white" fontWeight={800} fontSize={{ base: '30px', md: '52px' }} lineHeight="1.05" noOfLines={2}>
              {programme?.title ?? channel.name}
            </Text>
            {programme?.desc && (
              <Text color={tokens.ink} fontSize={{ base: '14px', md: '16px' }} noOfLines={3} maxW="640px">
                {programme.desc}
              </Text>
            )}
            {programme && (
              <Box h="4px" w="260px" borderRadius="full" bg="rgba(255,255,255,0.15)">
                <Box h="100%" w={`${Math.min(100, progress)}%`} borderRadius="full" bg={tokens.terminal} boxShadow={tokens.glowTerminal} />
              </Box>
            )}
            <HStack spacing={3} mt={2}>
              <Button
                data-nav
                data-nav-start
                leftIcon={<BsPlayFill size={20} />}
                onClick={() => onPlay(channel.id)}
                h="48px"
                px={7}
                borderRadius="full"
                bg={tokens.terminal}
                color="#000"
                fontWeight={800}
                _hover={{ bg: '#33ff66' }}
                _focusVisible={{ boxShadow: tokens.focusRing }}
              >
                Assistir
              </Button>
              <Button
                data-nav
                onClick={() => onBrowse('aberta')}
                h="48px"
                px={6}
                borderRadius="full"
                bg={tokens.glass}
                backdropFilter={tokens.glassBlur}
                border={`1px solid ${tokens.glassBorder}`}
                color="white"
                _hover={{ borderColor: tokens.brand }}
                _focusVisible={{ boxShadow: tokens.focusRing }}
              >
                Ver canais
              </Button>
              {next && (
                <Text fontSize="13px" color={tokens.inkMuted} display={{ base: 'none', md: 'block' }}>
                  A seguir · {hhmm(next.start)} {next.title}
                </Text>
              )}
            </HStack>
          </>
        ) : (
          <>
            <Text as="h1" color="white" fontWeight={800} fontSize={{ base: '30px', md: '52px' }}>
              O que vamos assistir hoje?
            </Text>
            <Text color={tokens.inkMuted}>Escolha um canal nas fileiras abaixo.</Text>
          </>
        )}
      </Flex>
    </Box>
  );
}

const Row = memo(function Row({
  def,
  items,
  nowOf,
  favSet,
  currentId,
  onPlay,
  onOpenSeries,
  onMore,
}: {
  def: RowDef;
  items: ChannelLite[];
  nowOf: (id: string) => Programme | undefined;
  favSet: Set<string>;
  currentId?: string;
  onPlay: (id: string) => void;
  onOpenSeries: (key: string) => void;
  onMore?: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const poster = def.poster || items.every((c) => c.vod);
  return (
    <Box mb={8}>
      <Flex align="baseline" justify="space-between" px={{ base: 5, md: 12 }} mb={3}>
        <Text as="h2" color="white" fontWeight={700} fontSize="20px">
          {def.title}
        </Text>
        {onMore && (
          <Box
            as="button"
            data-nav
            onClick={onMore}
            color={tokens.terminal}
            fontSize="13px"
            fontWeight={600}
            borderRadius="full"
            px={2}
            _hover={{ textDecoration: 'underline' }}
            _focusVisible={{ boxShadow: tokens.focusRing, outline: 'none' }}
          >
            Ver tudo ›
          </Box>
        )}
      </Flex>
      <Flex ref={ref} gap={4} overflowX="auto" px={{ base: 5, md: 12 }} py={2} sx={{ scrollbarWidth: 'none', scrollPaddingInline: '48px' }}>
        {items.map((c) => (
          <Box key={c.id} flexShrink={0} w={poster ? { base: '140px', md: '170px' } : { base: '220px', md: '270px' }}>
            <ChannelCard
              channel={c}
              active={c.id === currentId}
              favorite={favSet.has(c.id)}
              onPlay={onPlay}
              onOpenSeries={onOpenSeries}
              posterGrid
              now={nowOf(c.id)}
            />
          </Box>
        ))}
      </Flex>
    </Box>
  );
});

function Tag({ children, accent }: { children: React.ReactNode; accent?: boolean }) {
  return (
    <Box
      px={2.5}
      py={1}
      borderRadius="full"
      fontSize="12px"
      fontWeight={700}
      bg={accent ? tokens.terminal : 'rgba(255,255,255,0.10)'}
      color={accent ? '#000' : 'white'}
      border={accent ? 'none' : `1px solid ${tokens.glassBorder}`}
      backdropFilter="blur(8px)"
    >
      {children}
    </Box>
  );
}
