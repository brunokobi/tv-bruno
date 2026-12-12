import {
  Box,
  Button,
  Center,
  Flex,
  HStack,
  Heading,
  Icon,
  IconButton,
  Spinner,
  Text,
  Tooltip,
} from "@chakra-ui/react";
import { AnimatePresence, motion } from "framer-motion";
import Hls from "hls.js";
import mpegts from "mpegts.js";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  BsBoxArrowUpRight,
  BsFullscreen,
  BsSkipEndFill,
  BsSkipStartFill,
  BsStar,
  BsStarFill,
} from "react-icons/bs";
import {
  MdOutlineSignalWifiStatusbarConnectedNoInternet4,
  MdSwapHoriz,
} from "react-icons/md";
import { tokens } from "../theme";
import {
  api,
  STANDALONE,
  type Channel,
  type Programme,
  type Source,
} from "../types";
import { ChannelLogo } from "./ChannelLogo";
import { NowNext } from "./Epg";
import { Watch } from "./Watch";
import { usePlayback } from "./playback";
import { QualityBadge } from "./QualityBadge";
import { Badge, HudLabel, StatusDot } from "./Hud";

type PlayState = "loading" | "playing" | "error";

interface Props {
  channel: Channel;
  isFavorite: boolean;
  onToggleFavorite: () => void;
  onPrev: () => void;
  onNext: () => void;
  /** Full-screen watch mode: video fills the screen, info on top, glass control bar at the bottom. */
  immersive?: boolean;
  panelOpen?: boolean;
  onTogglePanel?: () => void;
  onClose?: () => void;
}

const YT_PARAMS = `autoplay=1&rel=0&modestbranding=1&playsinline=1&enablejsapi=1&origin=${encodeURIComponent(location.origin)}`;

const proxied = (url: string) => `/api/hls?u=${encodeURIComponent(url)}`;

/** Only in the Windows app (desktop/preload.cjs): plays a stream in the bundled mpv. */
interface DesktopBridge {
  play(opts: {
    url: string;
    title: string;
    volume: number;
  }): Promise<{ id: number }>;
  stop(): Promise<void>;
  onClosed(
    cb: (info: { id: number; code: number; error?: string }) => void,
  ): () => void;
}
const desktop = (window as unknown as { tvbkDesktop?: DesktopBridge })
  .tvbkDesktop;
/** Protocols and containers Chromium can't open at all: they go straight to mpv in the Windows app. */
const MPV_ONLY =
  /^(rtmps?|rtsp|rtp|udp|mmsh?|srt):|\.(avi|wmv|flv|mpe?g|vob|divx|rmvb|3gp|asf|m2ts)(\?|#|$)/i;
type External = { phase: "open" | "failed"; auto: boolean; error?: string };

/** Remount with key={channel.id}: each channel starts on its best source, direct when possible. */
type Engine = "hls" | "ts" | "native";

/** Which player to try first for a source kind (unknown = try HLS, then MPEG-TS). */
function firstEngine(kind: Source["kind"]): Engine {
  if (kind === "other") return "ts";
  if (kind === "file") return "native";
  return "hls";
}

interface Attempt {
  srcIdx: number;
  viaProxy: boolean;
  engine: Engine;
}

const tsSupported = () =>
  mpegts.isSupported() && mpegts.getFeatureList().mseLivePlayback;

/** Remount with key={channel.id}: each channel starts on its best source, direct when possible. */
export function Player({
  channel,
  isFavorite,
  onToggleFavorite,
  onPrev,
  onNext,
  immersive,
  panelOpen,
  onTogglePanel,
  onClose,
}: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const startAt = (srcIdx: number): Attempt => ({
    srcIdx,
    viaProxy: false,
    engine: firstEngine(channel.sources[srcIdx]?.kind ?? "unknown"),
  });
  const [attempt, setAttempt] = useState<Attempt>(() => startAt(0));
  const [state, setState] = useState<PlayState>("loading");
  /** Set when a source failed because the browser can't decode its video (e.g. H.265/HEVC). */
  const [codecIssue, setCodecIssue] = useState<string | null>(null);
  /** Standalone: why the browser could not open the stream. */
  const [blocked, setBlocked] = useState<"http" | "cors" | null>(null);
  const [showInfo, setShowInfo] = useState(true);
  const [guide, setGuide] = useState<Programme[]>([]);
  /** Video id when the current source is YouTube (played in YouTube's embedded player). */
  const [ytId, setYtId] = useState<string | null>(null);
  const ytRef = useRef<HTMLIFrameElement>(null);
  const hideTimer = useRef<number>();
  const [volume, setVolume] = useState(() =>
    Number(localStorage.getItem("tvbk:volume") ?? "1"),
  );
  const [muted, setMuted] = useState(false);
  /** Windows app: the channel is (or was) handed to mpv. */
  const [external, setExternal] = useState<External | null>(null);
  const externalId = useRef<number | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  /** hls.js: true for a live playlist, false for a finished one (on demand); null = not HLS / unknown. */
  const hlsLive = useRef<boolean | null>(null);
  const triedExternal = useRef(false);

  const { srcIdx, viaProxy, engine } = attempt;
  const source = channel.sources[srcIdx];
  const playback = usePlayback(videoRef, hlsRef, hlsLive, attempt);

  const seekTo = useCallback((t: number) => {
    const v = videoRef.current;
    if (v && Number.isFinite(v.duration))
      v.currentTime = Math.min(Math.max(t, 0), Math.max(v.duration - 0.5, 0));
  }, []);
  const seekBy = useCallback(
    (d: number) => {
      const v = videoRef.current;
      if (v) seekTo(v.currentTime + d);
    },
    [seekTo],
  );
  const togglePause = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) void v.play().catch(() => {});
    else v.pause();
  }, []);

  const openExternal = useCallback(
    (auto: boolean) => {
      if (!desktop || !source || source.kind === "youtube") return;
      triedExternal.current = true;
      // Streams that need special headers keep going through the local server, which adds them.
      const url = source.needsProxy
        ? new URL(proxied(source.url), location.href).href
        : source.url;
      setExternal({ phase: "open", auto });
      desktop
        .play({ url, title: channel.name, volume: muted ? 0 : volume })
        .then(({ id }) => {
          externalId.current = id;
        })
        .catch((err: Error) => {
          setExternal({ phase: "failed", auto, error: err.message });
          setState("error");
        });
    },
    [source, channel.name, muted, volume],
  );
  const openExternalRef = useRef(openExternal);
  openExternalRef.current = openExternal;
  /** The built-in player gave up: try mpv once (Windows app only). */
  const canAutoExternal = () => !!desktop && !triedExternal.current;

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  // mpv closed: normal exit (Esc / end of video) goes back like Esc here; an error shows "sem sinal".
  useEffect(() => {
    if (!desktop) return;
    const off = desktop.onClosed(({ id, code, error }) => {
      if (id !== externalId.current) return;
      externalId.current = null;
      if (code === 0) {
        setExternal(null);
        onCloseRef.current?.();
      } else {
        setExternal((e) => ({ phase: "failed", auto: e?.auto ?? true, error }));
        setState("error");
      }
    });
    return () => {
      off();
      if (externalId.current !== null) void desktop.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (
      state === "error" &&
      !external &&
      canAutoExternal() &&
      channel.sources.some((s) => s.kind !== "youtube")
    )
      openExternal(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  const pokeInfo = useCallback(() => {
    setShowInfo(true);
    window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => setShowInfo(false), 4000);
  }, []);

  useEffect(() => {
    let alive = true;
    const load = () =>
      api
        .epgChannel(channel.id)
        .then((g) => alive && setGuide(g))
        .catch(() => {});
    void load();
    const t = window.setInterval(load, 5 * 60_000);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, [channel.id]);

  useEffect(() => {
    pokeInfo();
    return () => window.clearTimeout(hideTimer.current);
  }, [pokeInfo]);

  useEffect(() => setCodecIssue(null), [channel.id]);

  // YouTube sources: resolve the live video id, then show the official embed.
  useEffect(() => {
    setYtId(null);
    if (source?.kind !== "youtube") return;
    setState("loading");
    let alive = true;
    api
      .youtube(source.url)
      .then(({ id }) => {
        if (!alive) return;
        setYtId(id);
        setState("playing");
      })
      .catch(() => {
        if (!alive) return;
        setAttempt((a) => {
          if (a.srcIdx < channel.sources.length - 1)
            return startAt(a.srcIdx + 1);
          setState("error");
          return a;
        });
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source]);

  // YouTube player events: an error means the video/live is unavailable (e.g. the channel is not live now).
  useEffect(() => {
    if (!ytId || !source) return;
    const onMessage = (e: MessageEvent) => {
      if (e.source !== ytRef.current?.contentWindow) return;
      let data: { event?: string; info?: { playerState?: number } | number };
      try {
        data = typeof e.data === "string" ? JSON.parse(e.data) : e.data;
      } catch {
        return;
      }
      if (data.event === "onError") {
        setState("error");
        void api.report(source.url, "offline");
      } else if (
        data.event === "infoDelivery" &&
        typeof data.info === "object" &&
        data.info?.playerState === 1
      ) {
        void api.report(source.url, "online");
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [ytId, source]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !source || source.kind === "youtube" || external) return;
    setState("loading");
    if (MPV_ONLY.test(source.url) && canAutoExternal()) {
      openExternalRef.current(true);
      return;
    }

    const insecure =
      location.protocol === "https:" && source.url.startsWith("http:");
    // MPEG-TS (e.g. Tvheadend / antenna) always goes through the proxy: no CORS on those servers.
    // Standalone (no server): always direct; the browser decides (CORS, http on an https page).
    const mustProxy =
      !STANDALONE &&
      (viaProxy || source.needsProxy || insecure || engine === "ts");
    // Web version: an http:// stream is blocked inside the https site, so try the same address over https.
    const direct =
      STANDALONE && insecure
        ? source.url.replace(/^http:/i, "https:")
        : source.url;
    const url = mustProxy ? proxied(source.url) : direct;
    let failed = false;

    // Escalation: direct -> proxy -> (unknown kind) MPEG-TS -> next source -> "sem sinal".
    const fail = () => {
      if (failed) return;
      failed = true;
      if (STANDALONE) {
        setBlocked(insecure ? "http" : "cors");
        void api.report(source.url, "offline");
      }
      setAttempt((a) => {
        if (!mustProxy && !STANDALONE) return { ...a, viaProxy: true };
        if (a.engine === "hls" && source.kind === "unknown" && tsSupported())
          return { ...a, engine: "ts" };
        if (a.srcIdx < channel.sources.length - 1) return startAt(a.srcIdx + 1);
        setState("error");
        return a;
      });
    };

    const play = () => {
      video.play().catch(() => {
        video.muted = true;
        video.play().catch(() => {});
      });
    };

    let hls: Hls | null = null;
    let ts: mpegts.Player | null = null;
    if (engine === "hls" && Hls.isSupported()) {
      hls = new Hls({
        lowLatencyMode: true,
        backBufferLength: 30,
        manifestLoadingMaxRetry: 1,
        // The https try of an http:// stream usually has nothing listening: give up fast.
        ...(direct !== source.url
          ? { manifestLoadingTimeOut: 5000, manifestLoadingMaxRetry: 0 }
          : {}),
      });
      hlsRef.current = hls;
      hlsLive.current = null;
      hls.on(Hls.Events.LEVEL_LOADED, (_e, data) => {
        hlsLive.current = data.details.live;
      });
      hls.on(Hls.Events.MANIFEST_PARSED, (_e, data) => {
        // Every rendition in a codec the browser can't decode: no point retrying via proxy.
        const codecs = data.levels
          .map((l) => l.videoCodec ?? "")
          .filter(Boolean);
        const hevc =
          codecs.length > 0 && codecs.every((c) => /^(hvc1|hev1)/.test(c));
        if (
          hevc &&
          !codecs.some((c) =>
            MediaSource.isTypeSupported(`video/mp4; codecs="${c}"`),
          )
        ) {
          setCodecIssue("H.265 (HEVC)");
          setAttempt((a) => {
            if (a.srcIdx < channel.sources.length - 1)
              return startAt(a.srcIdx + 1);
            setState("error");
            return a;
          });
          return;
        }
        play();
      });
      hls.on(Hls.Events.ERROR, (_e, data) => {
        if (
          data.details ===
            Hls.ErrorDetails.MANIFEST_INCOMPATIBLE_CODECS_ERROR ||
          data.details === Hls.ErrorDetails.BUFFER_ADD_CODEC_ERROR
        ) {
          setCodecIssue("incompatível");
        }
        if (data.fatal) fail();
      });
      hls.loadSource(url);
      hls.attachMedia(video);
    } else if (engine === "ts" && tsSupported()) {
      ts = mpegts.createPlayer(
        { type: "mpegts", isLive: true, url: new URL(url, location.href).href },
        {
          enableWorker: true,
          liveBufferLatencyChasing: true,
          lazyLoad: false,
          autoCleanupSourceBuffer: true,
        },
      );
      ts.on(mpegts.Events.ERROR, fail);
      ts.attachMediaElement(video);
      ts.load();
      play();
    } else {
      video.src = url;
      video.addEventListener("loadedmetadata", play, { once: true });
      video.addEventListener("error", fail, { once: true });
    }

    let audioCheck: number | undefined;
    const onPlaying = () => {
      setState("playing");
      void api.report(source.url, "online");
      // Windows app: a movie playing without sound usually has AC3/DTS audio (not in Chromium): hand it to mpv.
      if (
        source.kind === "file" &&
        canAutoExternal() &&
        audioCheck === undefined
      ) {
        audioCheck = window.setTimeout(() => {
          const decoded = (
            video as HTMLVideoElement & { webkitAudioDecodedByteCount?: number }
          ).webkitAudioDecodedByteCount;
          if (decoded === 0 && video.currentTime > 2 && !failed)
            openExternalRef.current(true);
        }, 6000);
      }
    };
    const onWaiting = () => setState((s) => (s === "error" ? s : "loading"));
    video.addEventListener("playing", onPlaying);
    video.addEventListener("waiting", onWaiting);

    return () => {
      failed = true;
      window.clearTimeout(audioCheck);
      video.removeEventListener("playing", onPlaying);
      video.removeEventListener("waiting", onWaiting);
      video.removeEventListener("error", fail);
      hls?.destroy();
      hlsRef.current = null;
      hlsLive.current = null;
      if (ts) {
        ts.pause();
        ts.unload();
        ts.detachMediaElement();
        ts.destroy();
      }
      video.removeAttribute("src");
      video.load();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, viaProxy, engine, !!external]);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else
      void (
        immersive ? document.documentElement : wrapRef.current
      )?.requestFullscreen();
  }, [immersive]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.volume = volume;
    v.muted = muted;
    localStorage.setItem("tvbk:volume", String(volume));
  }, [volume, muted, state]);

  // Watch mode: any key or mouse movement brings the overlays back.
  useEffect(() => {
    if (!immersive) return;
    window.addEventListener("mousemove", pokeInfo);
    window.addEventListener("keydown", pokeInfo, true);
    return () => {
      window.removeEventListener("mousemove", pokeInfo);
      window.removeEventListener("keydown", pokeInfo, true);
    };
  }, [immersive, pokeInfo]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === "INPUT") return;
      if (e.key === "f" || e.key === "F") toggleFullscreen();
      if (e.key === "i" || e.key === "I" || e.key === "Info") pokeInfo();
      // On-demand video: remote media keys and J / K / L (back 10 s, pause, forward 10 s).
      if (playback.vod) {
        if (e.key === "MediaRewind" || e.key === "j" || e.key === "J")
          seekBy(-10);
        if (e.key === "MediaFastForward" || e.key === "l" || e.key === "L")
          seekBy(10);
        if (e.key === "MediaPlayPause" || e.key === "k" || e.key === "K")
          togglePause();
      }
      if (
        document.fullscreenElement &&
        (e.key === "ArrowUp" || e.key === "ArrowDown")
      ) {
        e.preventDefault();
        if (e.key === "ArrowUp") onPrev();
        else onNext();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    toggleFullscreen,
    pokeInfo,
    onPrev,
    onNext,
    playback.vod,
    seekBy,
    togglePause,
  ]);

  const media = (
    <>
      <video
        ref={videoRef}
        playsInline
        controls={!immersive}
        style={{
          width: "100%",
          height: "100%",
          objectFit: "contain",
          background: "black",
          display: ytId ? "none" : undefined,
        }}
      />
      {ytId && state !== "error" && (
        <iframe
          ref={ytRef}
          key={ytId}
          onLoad={() =>
            // Subscribes to the player's events (needs enablejsapi=1): errors arrive as "onError".
            ytRef.current?.contentWindow?.postMessage(
              JSON.stringify({ event: "listening", id: 1, channel: "widget" }),
              "*",
            )
          }
          title={channel.name}
          src={
            ytId.startsWith("live:")
              ? `https://www.youtube-nocookie.com/embed/live_stream?channel=${ytId.slice(5)}&${YT_PARAMS}`
              : `https://www.youtube-nocookie.com/embed/${ytId}?${YT_PARAMS}`
          }
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            border: 0,
          }}
        />
      )}

      {external?.phase === "open" && (
        <Center
          position="absolute"
          inset={0}
          flexDir="column"
          gap={4}
          bg="rgba(0,0,0,0.88)"
          textAlign="center"
          px={6}
          pl={immersive && panelOpen ? "470px" : 6}
        >
          <Icon as={BsBoxArrowUpRight} boxSize={10} color={tokens.brand} />
          <Heading size="md" color="white">
            {channel.name} está no player avançado
          </Heading>
          <Text color={tokens.inkMuted} fontSize="sm" maxW="520px">
            {external.auto
              ? "Este vídeo usa um formato que o player interno não abre, então ele foi aberto no mpv. "
              : ""}
            Aperte Esc na janela do mpv para voltar.
          </Text>
          <Button
            data-nav
            variant="outline"
            borderRadius="full"
            borderColor={tokens.brand}
            color={tokens.brand}
            onClick={() => {
              externalId.current = null;
              void desktop?.stop();
              setExternal(null);
            }}
          >
            Fechar player avançado
          </Button>
        </Center>
      )}

      {state === "loading" && !external && (
        <Center
          position="absolute"
          inset={0}
          pointerEvents="none"
          flexDir="column"
          gap={3}
        >
          <Spinner
            size="xl"
            thickness="3px"
            color={tokens.brand}
            speed="0.8s"
          />
          <HudLabel color={tokens.terminal}>Sintonizando…</HudLabel>
        </Center>
      )}

      {state === "error" && external?.phase !== "open" && (
        <Center
          position="absolute"
          inset={0}
          flexDir="column"
          gap={4}
          bg="rgba(0,0,0,0.85)"
          textAlign="center"
          px={6}
          pl={immersive && panelOpen ? "470px" : 6}
        >
          <Icon
            as={MdOutlineSignalWifiStatusbarConnectedNoInternet4}
            boxSize={12}
            color={tokens.flight}
          />
          <Heading size="md" color="white">
            Sem sinal em {channel.name}
          </Heading>
          <Text color={tokens.inkMuted} fontSize="sm">
            {external?.phase === "failed"
              ? `Nem o player avançado (mpv) conseguiu abrir este canal${external.error ? ` (${external.error})` : ""}. Ele pode estar fora do ar ou bloqueado por região.`
              : codecIssue
                ? `O vídeo deste canal é ${codecIssue === "incompatível" ? "num formato" : codecIssue} que este navegador não decodifica. Tente no Edge ou Safari, ou em uma TV/celular com suporte a HEVC.`
                : STANDALONE && blocked
                  ? blocked === "http"
                    ? "Este canal usa um endereço http:// sem segurança, que o navegador bloqueia dentro de um site https. Tentamos também a versão segura (https) do mesmo endereço, sem sucesso. Ele funciona no app de TV ou na versão do PC."
                    : "O servidor deste canal não permite tocar dentro de sites (bloqueio CORS) ou está fora do ar. Ele pode funcionar no app de TV ou na versão do PC."
                  : channel.sources.every((s) => s.kind === "youtube")
                    ? "Este canal do YouTube não está transmitindo ao vivo agora (ou o YouTube não liberou o vídeo para outros sites). Tente mais tarde."
                    : `Nenhuma das ${channel.sources.length} fonte(s) respondeu. Pode estar fora do ar ou bloqueada por região.`}
          </Text>
          <Button
            data-nav
            onClick={onNext}
            variant="outline"
            borderRadius="full"
            borderColor={tokens.brand}
            color={tokens.brand}
          >
            Próximo canal
          </Button>
        </Center>
      )}
    </>
  );

  if (immersive)
    return (
      <Watch
        wrapRef={wrapRef}
        media={media}
        channel={channel}
        guide={guide}
        showInfo={showInfo || state !== "playing"}
        source={source}
        srcIdx={srcIdx}
        ytId={ytId}
        onSwitchSource={() =>
          setAttempt(startAt((srcIdx + 1) % channel.sources.length))
        }
        playback={playback}
        showQuality={state === "playing" && !external}
        onSeek={seekTo}
        onSeekBy={seekBy}
        onTogglePause={togglePause}
        onExternal={
          desktop && source?.kind !== "youtube"
            ? () => openExternal(false)
            : undefined
        }
        isFavorite={isFavorite}
        onToggleFavorite={onToggleFavorite}
        onPrev={onPrev}
        onNext={onNext}
        onToggleFullscreen={toggleFullscreen}
        panelOpen={!!panelOpen}
        onTogglePanel={onTogglePanel}
        onClose={onClose}
        volume={volume}
        muted={muted}
        onVolume={(v) => {
          setVolume(v);
          setMuted(v === 0);
        }}
        onToggleMute={() => setMuted((m) => !m)}
      />
    );

  return (
    <Box>
      <Box
        ref={wrapRef}
        position="relative"
        w="100%"
        sx={{ aspectRatio: "16 / 9" }}
        bg="black"
        borderRadius="lg"
        overflow="hidden"
        border={`1px solid ${state === "playing" ? tokens.brandBorderStrong : tokens.brandBorder}`}
        boxShadow={
          state === "playing" ? "0 0 40px rgba(66,201,32,0.18)" : "none"
        }
        transition="box-shadow .4s, border-color .4s"
        onMouseMove={pokeInfo}
      >
        {media}
        <AnimatePresence>
          {showInfo && state !== "error" && (
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 16 }}
              transition={{ duration: 0.25 }}
              style={{
                position: "absolute",
                left: 0,
                right: 0,
                top: 0,
                padding: "20px 24px 48px",
                background:
                  "linear-gradient(to bottom, rgba(0,0,0,0.85), transparent)",
                pointerEvents: "none",
              }}
            >
              <HStack spacing={4} align="center">
                <Center minW="72px" h="56px">
                  <ChannelLogo
                    name={channel.name}
                    logo={channel.logo}
                    size={48}
                  />
                </Center>
                <Box minW={0}>
                  <HudLabel
                    color={tokens.terminal}
                    textShadow={tokens.glowTerminal}
                  >
                    CH {channel.chno ?? String(channel.number).padStart(3, "0")}{" "}
                    · {source?.kind === "file" ? "vídeo" : "ao vivo"}
                  </HudLabel>
                  <Heading size="lg" color="white" noOfLines={1}>
                    {channel.name}
                  </Heading>
                  {(() => {
                    const t = Date.now();
                    const cur = guide.find((p) => p.start <= t && p.stop > t);
                    return cur ? (
                      <Text color={tokens.ink} fontSize="14px" noOfLines={1}>
                        ▶ {cur.title}
                      </Text>
                    ) : null;
                  })()}
                </Box>
              </HStack>
            </motion.div>
          )}
        </AnimatePresence>
      </Box>

      <Flex mt={3} align="center" gap={3} wrap="wrap">
        <HStack spacing={2} minW={0} flex="1">
          <StatusDot status={channel.status} />
          <Text color="white" fontWeight={600} noOfLines={1}>
            {channel.name}
          </Text>
          {source?.quality && <Badge>{source.quality}p</Badge>}
          {channel.categories.slice(0, 2).map((c) => (
            <Badge key={c}>{c}</Badge>
          ))}
          {state === "playing" && !external && (
            <QualityBadge quality={playback.quality} youtube={!!ytId} />
          )}
          {ytId && <HudLabel>youtube · ao vivo</HudLabel>}
          {!ytId && (viaProxy || source?.needsProxy || engine === "ts") && (
            <HudLabel>
              {engine === "ts" ? "mpeg-ts · proxy" : "via proxy"}
            </HudLabel>
          )}
        </HStack>

        <HStack spacing={2}>
          <Ctrl
            label="Canal anterior (PgUp)"
            icon={<BsSkipStartFill />}
            onClick={onPrev}
          />
          <Ctrl
            label="Próximo canal (PgDn)"
            icon={<BsSkipEndFill />}
            onClick={onNext}
          />
          <Ctrl
            label={isFavorite ? "Remover dos favoritos" : "Favoritar"}
            icon={isFavorite ? <BsStarFill /> : <BsStar />}
            onClick={onToggleFavorite}
            active={isFavorite}
          />
          {channel.sources.length > 1 && (
            <Tooltip label="Trocar fonte" hasArrow>
              <Button
                data-nav
                size="sm"
                h="40px"
                leftIcon={<MdSwapHoriz />}
                borderRadius="full"
                variant="outline"
                borderColor={tokens.brandBorder}
                color={tokens.ink}
                fontFamily="mono"
                fontSize="11px"
                _hover={{ borderColor: tokens.brand, color: tokens.brand }}
                _focusVisible={{
                  borderColor: tokens.brand,
                  color: tokens.brand,
                  boxShadow: tokens.glowBrand,
                }}
                onClick={() =>
                  setAttempt(startAt((srcIdx + 1) % channel.sources.length))
                }
              >
                FONTE {srcIdx + 1}/{channel.sources.length}
              </Button>
            </Tooltip>
          )}
          {desktop && source?.kind !== "youtube" && (
            <Ctrl
              label="Abrir no player avançado (mpv)"
              icon={<BsBoxArrowUpRight />}
              onClick={() => openExternal(false)}
            />
          )}
          <Ctrl
            label="Tela cheia (F)"
            icon={<BsFullscreen />}
            onClick={toggleFullscreen}
          />
        </HStack>
      </Flex>
      <NowNext programmes={guide} />
    </Box>
  );
}

function Ctrl({
  label,
  icon,
  onClick,
  active,
}: {
  label: string;
  icon: React.ReactElement;
  onClick: () => void;
  active?: boolean;
}) {
  return (
    <Tooltip label={label} hasArrow>
      <IconButton
        data-nav
        aria-label={label}
        icon={icon}
        onClick={onClick}
        isRound
        variant="outline"
        borderColor={active ? tokens.brandBorderStrong : tokens.brandBorder}
        bg={active ? tokens.brandFill : "transparent"}
        color={active ? tokens.brand : tokens.ink}
        _hover={{
          borderColor: tokens.brand,
          color: tokens.brand,
          boxShadow: tokens.glowBrand,
        }}
        _focusVisible={{
          borderColor: tokens.brand,
          color: tokens.brand,
          boxShadow: tokens.glowBrand,
        }}
      />
    </Tooltip>
  );
}
