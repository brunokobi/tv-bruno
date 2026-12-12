import {
  Box,
  Center,
  Flex,
  HStack,
  IconButton,
  Slider,
  SliderFilledTrack,
  SliderThumb,
  SliderTrack,
  Text,
  Tooltip,
} from "@chakra-ui/react";
import type { ReactElement, ReactNode, RefObject } from "react";
import {
  BsArrowsFullscreen,
  BsBoxArrowUpRight,
  BsLayoutSidebarInset,
  BsSkipEndFill,
  BsSkipStartFill,
  BsStar,
  BsStarFill,
  BsVolumeMuteFill,
  BsVolumeUpFill,
  BsXLg,
} from "react-icons/bs";
import { MdForward10, MdReplay10, MdSwapHoriz } from "react-icons/md";
import { BsPauseFill, BsPlayFill } from "react-icons/bs";
import { QualityBadge } from "./QualityBadge";
import type { Playback } from "./playback";
import { tokens } from "../theme";
import { hhmm, type Channel, type Programme, type Source } from "../types";
import { ChannelLogo } from "./ChannelLogo";
import { useNow } from "./Epg";

interface Props {
  wrapRef: RefObject<HTMLDivElement>;
  media: ReactNode;
  channel: Channel;
  guide: Programme[];
  showInfo: boolean;
  source: Source | undefined;
  srcIdx: number;
  ytId: string | null;
  onSwitchSource: () => void;
  playback: Playback;
  showQuality: boolean;
  onSeek: (t: number) => void;
  onSeekBy: (d: number) => void;
  onTogglePause: () => void;
  /** Windows app: open the channel in mpv. */
  onExternal?: () => void;
  isFavorite: boolean;
  onToggleFavorite: () => void;
  onPrev: () => void;
  onNext: () => void;
  onToggleFullscreen: () => void;
  panelOpen: boolean;
  onTogglePanel?: () => void;
  onClose?: () => void;
  volume: number;
  muted: boolean;
  onVolume: (v: number) => void;
  onToggleMute: () => void;
}

/** Left offset of the bottom bar when the channel panel is open (panel width + gaps). */
export const PANEL_W = 452;

const duration = (ms: number) => {
  const min = Math.round(ms / 60_000);
  return min >= 60
    ? `${Math.floor(min / 60)}h${min % 60 ? String(min % 60).padStart(2, "0") : ""}`
    : `${min}min`;
};

/** Full-screen watch view: the video fills the screen, overlays fade out after a few seconds. */
export function Watch(p: Props) {
  const now = useNow(30_000);
  const cur = p.guide.find((g) => g.start <= now && g.stop > now);
  const next = p.guide.find((g) => g.start >= (cur?.stop ?? now));
  const isFile = p.source?.kind === "file";
  const fade = { opacity: p.showInfo ? 1 : 0, transition: "opacity .35s ease" };

  return (
    <Box
      ref={p.wrapRef}
      position="fixed"
      inset={0}
      bg="black"
      sx={{ cursor: p.showInfo ? "auto" : "none" }}
    >
      <Box position="absolute" inset={0}>
        {p.media}
      </Box>

      {/* Top: what is on now / next */}
      <Flex
        position="absolute"
        top={0}
        left={0}
        right={0}
        px={6}
        pt={4}
        pb={14}
        gap={6}
        align="flex-start"
        bg="linear-gradient(to bottom, rgba(0,0,0,0.85), rgba(0,0,0,0.4) 60%, transparent)"
        pointerEvents="none"
        style={fade}
      >
        <Box minW={0} flex="1">
          <HStack spacing={3} align="center">
            <Box
              px={2}
              py={0.5}
              borderRadius="6px"
              bg={cur ? "#e5243b" : tokens.terminal}
              color={cur ? "white" : "#000"}
              fontSize="11px"
              fontWeight={800}
              letterSpacing="0.08em"
            >
              {cur ? "● AGORA" : isFile || (p.playback.vod && !p.ytId) ? "VÍDEO" : "● AO VIVO"}
            </Box>
            <Text color="white" fontWeight={700} fontSize="20px" noOfLines={1}>
              {cur ? cur.title : p.channel.name}
            </Text>
          </HStack>
          <HStack spacing={2} mt={1.5} color={tokens.inkMuted} fontSize="13px">
            {cur ? (
              <>
                <Text>
                  {hhmm(cur.start)} – {hhmm(cur.stop)}
                </Text>
                <Chip>{duration(cur.stop - cur.start)}</Chip>
                {cur.sub && <Chip accent>{cur.sub}</Chip>}
              </>
            ) : (
              <Text>{p.channel.categories.slice(0, 3).join(" · ")}</Text>
            )}
          </HStack>
          {cur?.desc && (
            <Text
              mt={1.5}
              color={tokens.ink}
              fontSize="13px"
              maxW="760px"
              noOfLines={2}
            >
              {cur.desc}
            </Text>
          )}
        </Box>
        <HStack spacing={3} flexShrink={0}>
          {next && (
            <Box
              px={4}
              py={2.5}
              borderRadius="16px"
              bg={tokens.glass}
              backdropFilter={tokens.glassBlur}
              border={`1px solid ${tokens.glassBorder}`}
              maxW="260px"
            >
              <Text
                fontSize="10px"
                fontWeight={800}
                letterSpacing="0.1em"
                color={tokens.terminal}
              >
                A SEGUIR · {hhmm(next.start)}
              </Text>
              <Text
                color="white"
                fontWeight={600}
                fontSize="14px"
                noOfLines={1}
              >
                {next.title}
              </Text>
            </Box>
          )}
          <HStack
            spacing={3}
            px={3}
            py={2}
            borderRadius="16px"
            bg={tokens.glass}
            backdropFilter={tokens.glassBlur}
            border={`1px solid ${tokens.glassBorder}`}
          >
            <Center w="56px" h="40px">
              <ChannelLogo
                name={p.channel.name}
                logo={p.channel.logo}
                size={36}
              />
            </Center>
            <Box maxW="200px">
              <Text fontFamily="mono" fontSize="11px" color={tokens.terminal}>
                CH {p.channel.chno ?? String(p.channel.number).padStart(3, "0")}
              </Text>
              <Text
                color="white"
                fontWeight={600}
                fontSize="14px"
                noOfLines={1}
              >
                {p.channel.name}
              </Text>
            </Box>
          </HStack>
        </HStack>
      </Flex>

      {/* On-demand video: seek bar above the controls */}
      {p.playback.vod && !p.ytId && (
        <HStack
          position="absolute"
          bottom="88px"
          right={4}
          left={p.panelOpen ? `${PANEL_W + 16}px` : 4}
          px={5}
          h="44px"
          spacing={4}
          borderRadius="16px"
          bg={tokens.glassStrong}
          backdropFilter={tokens.glassBlur}
          border={`1px solid ${tokens.glassBorder}`}
          transition="left .25s ease, opacity .35s ease"
          opacity={p.showInfo ? 1 : 0}
          sx={{ "&:focus-within": { opacity: 1 } }}
        >
          <Text fontFamily="mono" fontSize="12px" color="white" minW="64px">
            {clock(p.playback.time)}
          </Text>
          <Slider
            aria-label="Posição do vídeo"
            min={0}
            max={Math.max(p.playback.duration, 1)}
            step={1}
            value={p.playback.time}
            onChange={p.onSeek}
            focusThumbOnChange={false}
          >
            <SliderTrack
              bg="rgba(255,255,255,0.15)"
              h="5px"
              borderRadius="full"
            >
              <SliderFilledTrack bg={tokens.terminal} />
            </SliderTrack>
            <SliderThumb
              data-nav
              boxSize={4}
              _focusVisible={{ boxShadow: tokens.glowBrand }}
            />
          </Slider>
          <Text
            fontFamily="mono"
            fontSize="12px"
            color={tokens.inkMuted}
            minW="64px"
            textAlign="right"
          >
            {clock(p.playback.duration)}
          </Text>
        </HStack>
      )}

      {/* Controls hidden: the quality badge stays in the corner */}
      {p.showQuality && !p.showInfo && (
        <Box
          position="absolute"
          top={4}
          right={4}
          opacity={0.85}
          pointerEvents="none"
        >
          <QualityBadge
            quality={p.playback.quality}
            youtube={!!p.ytId}
            compact
          />
        </Box>
      )}

      {/* Bottom: glass control bar */}
      <Flex
        position="absolute"
        bottom={4}
        right={4}
        left={p.panelOpen ? `${PANEL_W + 16}px` : 4}
        h="60px"
        px={3}
        gap={2}
        align="center"
        borderRadius="20px"
        bg={tokens.glassStrong}
        backdropFilter={tokens.glassBlur}
        border={`1px solid ${tokens.glassBorder}`}
        transition="left .25s ease, opacity .35s ease"
        opacity={p.showInfo ? 1 : 0}
        sx={{ "&:focus-within": { opacity: 1 } }}
      >
        {p.onTogglePanel && (
          <Ctrl
            label={p.panelOpen ? "Esconder canais" : "Mostrar canais"}
            icon={<BsLayoutSidebarInset />}
            onClick={p.onTogglePanel}
            active={p.panelOpen}
          />
        )}
        <Ctrl
          label="Canal anterior (PgUp)"
          icon={<BsSkipStartFill />}
          onClick={p.onPrev}
        />
        <Ctrl
          label="Próximo canal (PgDn)"
          icon={<BsSkipEndFill />}
          onClick={p.onNext}
        />
        {p.channel.sources.length > 1 && (
          <Pill onClick={p.onSwitchSource} title="Trocar fonte">
            <MdSwapHoriz /> Fonte {p.srcIdx + 1}/{p.channel.sources.length}
          </Pill>
        )}
        {p.playback.vod && !p.ytId && (
          <>
            <Ctrl
              label="Voltar 10 s (J)"
              icon={<MdReplay10 />}
              onClick={() => p.onSeekBy(-10)}
            />
            <Ctrl
              label={p.playback.paused ? "Continuar (K)" : "Pausar (K)"}
              icon={p.playback.paused ? <BsPlayFill /> : <BsPauseFill />}
              onClick={p.onTogglePause}
            />
            <Ctrl
              label="Adiantar 10 s (L)"
              icon={<MdForward10 />}
              onClick={() => p.onSeekBy(10)}
            />
          </>
        )}
        {!(p.playback.vod && !p.ytId) && (
          <Pill color={tokens.terminal}>
            <Box
              as="span"
              w="6px"
              h="6px"
              borderRadius="full"
              bg={tokens.terminal}
              boxShadow={tokens.glowTerminal}
            />
            <Text as="span">
              {p.ytId ? "YOUTUBE · AO VIVO" : isFile ? "VÍDEO" : "AO VIVO"}
            </Text>
          </Pill>
        )}
        {p.showQuality && (
          <QualityBadge quality={p.playback.quality} youtube={!!p.ytId} />
        )}
        {!p.ytId && (
          <HStack spacing={2} ml={1} w="160px">
            <Ctrl
              label={p.muted ? "Ativar som" : "Silenciar"}
              icon={
                p.muted || p.volume === 0 ? (
                  <BsVolumeMuteFill />
                ) : (
                  <BsVolumeUpFill />
                )
              }
              onClick={p.onToggleMute}
            />
            <Slider
              aria-label="Volume"
              value={p.muted ? 0 : Math.round(p.volume * 100)}
              onChange={(v) => p.onVolume(v / 100)}
              focusThumbOnChange={false}
            >
              <SliderTrack bg="rgba(255,255,255,0.15)">
                <SliderFilledTrack bg={tokens.terminal} />
              </SliderTrack>
              <SliderThumb boxSize={3} />
            </Slider>
          </HStack>
        )}
        <Box flex="1" />
        <Ctrl
          label={p.isFavorite ? "Remover dos favoritos" : "Favoritar"}
          icon={p.isFavorite ? <BsStarFill /> : <BsStar />}
          onClick={p.onToggleFavorite}
          active={p.isFavorite}
        />
        {p.onExternal && (
          <Ctrl
            label="Abrir no player avançado (mpv)"
            icon={<BsBoxArrowUpRight />}
            onClick={p.onExternal}
          />
        )}
        <Ctrl
          label="Tela cheia (F)"
          icon={<BsArrowsFullscreen />}
          onClick={p.onToggleFullscreen}
        />
        {p.onClose && (
          <Ctrl label="Voltar (Esc)" icon={<BsXLg />} onClick={p.onClose} />
        )}
      </Flex>
    </Box>
  );
}

function Chip({ children, accent }: { children: ReactNode; accent?: boolean }) {
  return (
    <Box
      px={1.5}
      borderRadius="4px"
      fontSize="11px"
      bg={accent ? "rgba(0,255,65,0.14)" : "rgba(255,255,255,0.1)"}
      color={accent ? tokens.terminal : tokens.ink}
    >
      {children}
    </Box>
  );
}

function Pill({
  children,
  color,
  onClick,
  title,
}: {
  children: ReactNode;
  color?: string;
  onClick?: () => void;
  title?: string;
}) {
  return (
    <Flex
      as={onClick ? "button" : "div"}
      data-nav={onClick ? true : undefined}
      onClick={onClick}
      title={title}
      align="center"
      gap={1.5}
      px={3}
      h="32px"
      borderRadius="full"
      border={`1px solid ${tokens.glassBorder}`}
      bg="rgba(255,255,255,0.05)"
      color={color ?? tokens.ink}
      fontSize="11px"
      fontWeight={700}
      letterSpacing="0.05em"
      whiteSpace="nowrap"
      flexShrink={0}
      _focusVisible={{ boxShadow: tokens.focusRing, outline: "none" }}
      _hover={onClick ? { borderColor: tokens.brand } : undefined}
    >
      {children}
    </Flex>
  );
}

function Ctrl({
  label,
  icon,
  onClick,
  active,
}: {
  label: string;
  icon: ReactElement;
  onClick: () => void;
  active?: boolean;
}) {
  return (
    <Tooltip label={label} hasArrow openDelay={400}>
      <IconButton
        data-nav
        aria-label={label}
        icon={icon}
        onClick={onClick}
        variant="ghost"
        borderRadius="12px"
        size="md"
        flexShrink={0}
        bg={active ? "rgba(0,255,65,0.14)" : "transparent"}
        color={active ? tokens.terminal : tokens.ink}
        _hover={{ bg: "rgba(255,255,255,0.08)", color: tokens.terminal }}
        _focusVisible={{ boxShadow: tokens.focusRing, color: tokens.terminal }}
      />
    </Tooltip>
  );
}

/** 83.4 -> "1:23", 3725 -> "1:02:05". */
function clock(sec: number) {
  const t = Math.max(0, Math.floor(sec));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const ss = String(t % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}
