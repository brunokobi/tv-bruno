import {
  Box,
  Center,
  CloseButton,
  Flex,
  Image,
  Input,
  InputGroup,
  InputLeftElement,
  Text,
  Tooltip,
} from "@chakra-ui/react";
import { memo, useEffect, useRef, useState } from "react";
import { FiSearch } from "react-icons/fi";
import { tokens } from "../theme";
import type { ChannelLite, Programme } from "../types";
import { useNow } from "./Epg";
import type { Section } from "./SectionMenu";
import { ICONS, NAV_FAVS, NAV_RECENT } from "./Sidebar";
import { PANEL_W } from "./Watch";

interface Props {
  items: ChannelLite[];
  total: number;
  guide: Record<string, Programme[]>;
  currentId?: string;
  sections: Section[];
  active: string;
  onNav: (id: string) => void;
  query: string;
  onQuery: (q: string) => void;
  onPlay: (id: string) => void;
  onOpenSeries: (key: string) => void;
  onClose: () => void;
  /** Shown when the current item is an episode. */
  episodesLabel?: string;
  onEpisodes?: () => void;
}

/** Floating glass list of channels over the video (watch mode). */
export const ChannelPanel = memo(function ChannelPanel(p: Props) {
  const listRef = useRef<HTMLDivElement>(null);
  const now = useNow(30_000);
  const chips = [
    { id: "", label: "Todos" },
    { id: NAV_FAVS, label: "Favoritos" },
    { id: NAV_RECENT, label: "Recentes" },
    ...p.sections.filter((s) => s.count > 0 || s.id === p.active),
  ];

  // Opens scrolled to the channel being watched.
  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>("[data-current]")
      ?.scrollIntoView({ block: "center" });
  }, [p.currentId]);

  return (
    <Flex
      direction="column"
      position="absolute"
      left={4}
      top="112px"
      bottom={4}
      w={`${PANEL_W - 16}px`}
      maxW="calc(100vw - 32px)"
      borderRadius="24px"
      bg={tokens.glassStrong}
      backdropFilter={tokens.glassBlur}
      border={`1px solid ${tokens.glassBorder}`}
      boxShadow="0 20px 60px rgba(0,0,0,0.6)"
      overflow="hidden"
      zIndex={2}
    >
      <Flex flex="1" minH={0}>
        {/* Menu beside the list: one icon per section */}
        <Flex
          direction="column"
          gap={1.5}
          py={4}
          px={2}
          w="68px"
          flexShrink={0}
          borderRight={`1px solid ${tokens.glassBorder}`}
          overflowY="auto"
          sx={{ scrollbarWidth: "none" }}
          role="tablist"
          aria-label="Seções"
        >
          {chips.map((c) => {
            const on = c.id === p.active;
            return (
              <Tooltip
                key={c.id || "all"}
                label={c.label}
                placement="right"
                hasArrow
                openDelay={250}
              >
                <Center
                  as="button"
                  data-nav
                  role="tab"
                  aria-selected={on}
                  aria-label={c.label}
                  onClick={() => p.onNav(c.id)}
                  flexShrink={0}
                  w="52px"
                  h="48px"
                  borderRadius="14px"
                  fontSize="20px"
                  bg={on ? tokens.terminal : "transparent"}
                  color={on ? "#000" : tokens.brand}
                  boxShadow={on ? "0 0 14px rgba(0,255,65,0.5)" : "none"}
                  _hover={{
                    bg: on ? tokens.terminal : "rgba(255,255,255,0.08)",
                  }}
                  _focusVisible={{
                    boxShadow: tokens.focusRing,
                    outline: "none",
                  }}
                >
                  {ICONS[c.id] ?? ICONS[""]}
                </Center>
              </Tooltip>
            );
          })}
        </Flex>
        <Flex direction="column" flex="1" minW={0}>
          <Flex align="center" px={5} pt={4} pb={3} gap={3}>
            <Box minW={0}>
              <Text
                color="white"
                fontWeight={800}
                fontSize="22px"
                lineHeight="1.1"
              >
                Canais
              </Text>
              <Text fontSize="12px" color={tokens.terminal} noOfLines={1}>
                {chips.find((c) => c.id === p.active)?.label ?? "Todos"}
              </Text>
            </Box>
            <Text
              ml="auto"
              fontFamily="mono"
              fontSize="14px"
              color={tokens.inkMuted}
            >
              <Box as="span" color={tokens.terminal}>
                {p.items.length.toLocaleString("pt-BR")}
              </Box>{" "}
              / {p.total.toLocaleString("pt-BR")}
            </Text>
            <CloseButton
              data-nav
              size="sm"
              borderRadius="full"
              bg="rgba(255,255,255,0.08)"
              onClick={p.onClose}
              aria-label="Esconder canais"
            />
          </Flex>

          <Box px={4}>
            <InputGroup size="sm">
              <InputLeftElement pointerEvents="none" color={tokens.inkMuted}>
                <FiSearch />
              </InputLeftElement>
              <Input
                data-nav
                value={p.query}
                onChange={(e) => p.onQuery(e.target.value)}
                placeholder="Buscar canal"
                borderRadius="full"
                bg="rgba(255,255,255,0.06)"
                borderColor={tokens.glassBorder}
                color="white"
                _placeholder={{ color: tokens.inkMuted }}
                _focusVisible={{
                  borderColor: tokens.terminal,
                  boxShadow: tokens.focusRing,
                }}
              />
            </InputGroup>
            <Box h={3} />
            {p.onEpisodes && (
              <Box
                as="button"
                data-nav
                onClick={p.onEpisodes}
                w="100%"
                mb={2}
                py={2}
                borderRadius="12px"
                border={`1px solid ${tokens.brandBorderStrong}`}
                color={tokens.terminal}
                fontSize="13px"
                fontWeight={600}
                _focusVisible={{ boxShadow: tokens.focusRing, outline: "none" }}
              >
                ▤ {p.episodesLabel}
              </Box>
            )}
          </Box>

          <Box ref={listRef} flex="1" minH={0} overflowY="auto" px={2} pb={3}>
            {p.items.map((c, i) => {
              const series = !!c.episodes && !!c.series;
              const prog = p.guide[c.id]?.find(
                (g) => g.start <= now && g.stop > now,
              );
              return (
                <Row
                  key={c.id}
                  index={c.chno ?? String(i + 1)}
                  channel={c}
                  current={c.id === p.currentId}
                  subtitle={
                    series
                      ? `▤ ${c.episodes} episódios`
                      : (prog?.title ?? c.categories.slice(0, 2).join(" · "))
                  }
                  progress={
                    prog
                      ? ((now - prog.start) / (prog.stop - prog.start)) * 100
                      : null
                  }
                  onClick={() =>
                    series ? p.onOpenSeries(c.series!.key) : p.onPlay(c.id)
                  }
                />
              );
            })}
            {!p.items.length && (
              <Center py={10}>
                <Text color={tokens.inkMuted} fontSize="13px">
                  Nada por aqui.
                </Text>
              </Center>
            )}
          </Box>
        </Flex>
      </Flex>
      <Text
        px={5}
        py={2}
        fontSize="11px"
        color={tokens.inkMuted}
        borderTop={`1px solid ${tokens.glassBorder}`}
      >
        OK assiste · ← → muda de área · Voltar fecha o player
      </Text>
    </Flex>
  );
});

function Row({
  index,
  channel,
  current,
  subtitle,
  progress,
  onClick,
}: {
  index: string;
  channel: ChannelLite;
  current: boolean;
  subtitle: string;
  progress: number | null;
  onClick: () => void;
}) {
  const [broken, setBroken] = useState(false);
  return (
    <Flex
      as="button"
      data-nav
      data-current={current || undefined}
      onClick={onClick}
      w="100%"
      align="center"
      gap={3}
      px={2}
      py={2}
      my={0.5}
      textAlign="left"
      borderRadius="14px"
      border="1.5px solid"
      borderColor={current ? tokens.terminal : "transparent"}
      bg={current ? "rgba(0,255,65,0.08)" : "transparent"}
      opacity={channel.status === "offline" ? 0.5 : 1}
      _hover={{ bg: "rgba(255,255,255,0.06)" }}
      _focusVisible={{
        bg: "rgba(255,255,255,0.08)",
        boxShadow: tokens.focusRing,
        outline: "none",
        opacity: 1,
      }}
    >
      <Text
        w="34px"
        flexShrink={0}
        textAlign="right"
        fontFamily="mono"
        fontSize="12px"
        color={current ? tokens.terminal : tokens.inkMuted}
      >
        {index}
      </Text>
      <Center
        w="46px"
        h="46px"
        flexShrink={0}
        borderRadius="12px"
        bg="rgba(255,255,255,0.06)"
        overflow="hidden"
      >
        {channel.logo && !broken ? (
          <Image
            src={channel.logo}
            alt=""
            loading="lazy"
            maxW="40px"
            maxH="40px"
            objectFit="contain"
            onError={() => setBroken(true)}
          />
        ) : (
          <Text fontWeight={800} fontSize="14px" color={tokens.brand}>
            {channel.name
              .split(/\s+/)
              .slice(0, 2)
              .map((w) => w[0])
              .join("")
              .toUpperCase()}
          </Text>
        )}
      </Center>
      <Box minW={0} flex="1">
        <Text color="white" fontWeight={700} fontSize="14px" noOfLines={1}>
          {channel.name}
        </Text>
        <Text color={tokens.inkMuted} fontSize="12px" noOfLines={1}>
          {subtitle}
        </Text>
        {progress !== null && (
          <Box
            mt={1}
            h="2px"
            w="85%"
            borderRadius="full"
            bg="rgba(255,255,255,0.12)"
          >
            <Box
              h="100%"
              w={`${Math.min(100, Math.max(0, progress))}%`}
              bg={tokens.terminal}
            />
          </Box>
        )}
      </Box>
    </Flex>
  );
}
