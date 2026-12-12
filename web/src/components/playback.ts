import type Hls from "hls.js";
import { useEffect, useRef, useState, type RefObject } from "react";

export type QualityLevel = "good" | "fair" | "poor" | "unknown";

/** What the quality badge shows, measured once per second while a video plays. */
export interface Quality {
  /** Picture height in pixels (0 = not known yet). */
  height: number;
  /** Bitrate of the rendition being played (HLS), in bits/s. */
  bitrate?: number;
  /** Measured download speed (HLS), in bits/s. */
  bandwidth?: number;
  /** Seconds already downloaded ahead of the playhead. */
  buffer: number;
  /** Share of dropped frames, 0..1. */
  dropped: number;
  /** Times playback stalled ("carregando") in the last minute. */
  stalls: number;
  level: QualityLevel;
}

export interface Playback {
  /** On-demand video (movie, episode, recording): seek bar and ±10 s. */
  vod: boolean;
  time: number;
  duration: number;
  paused: boolean;
  quality: Quality;
}

const EMPTY: Quality = {
  height: 0,
  buffer: 0,
  dropped: 0,
  stalls: 0,
  level: "unknown",
};

/** Stalls and buffer say how the transmission is doing; dropped frames (the PC struggling) only make it "Instável". */
export function rateQuality(
  q: Omit<Quality, "level">,
  vod: boolean,
): QualityLevel {
  if (!q.height) return "unknown";
  if (q.stalls >= 3 || (!vod && q.buffer < 1 && q.stalls > 0)) return "poor";
  if (
    q.stalls >= 1 ||
    q.dropped > 0.05 ||
    (!vod && q.buffer < 3) ||
    q.height < 480
  )
    return "fair";
  return "good";
}

export const resolutionLabel = (h: number) =>
  h >= 2000
    ? "4K"
    : h >= 1400
      ? "1440p"
      : h >= 1000
        ? "1080p"
        : h >= 700
          ? "720p"
          : h >= 460
            ? "480p"
            : h > 0
              ? `${h}p`
              : "—";

export const mbps = (bits?: number) =>
  bits
    ? `${(bits / 1e6).toFixed(bits >= 1e7 ? 0 : 1).replace(".", ",")} Mb/s`
    : "";

/**
 * Follows the <video> element: whether it is on demand (finite duration, HLS without "live"),
 * position, and a per-second quality reading. `hlsRef`/`hlsLive` come from the player's hls.js instance.
 */
export function usePlayback(
  videoRef: RefObject<HTMLVideoElement>,
  hlsRef: RefObject<Hls | null>,
  hlsLive: RefObject<boolean | null>,
  key: unknown,
): Playback {
  const [pb, setPb] = useState<Playback>({
    vod: false,
    time: 0,
    duration: 0,
    paused: false,
    quality: EMPTY,
  });
  const stallTimes = useRef<number[]>([]);
  /** Frame counters, one sample per second: dropped frames are judged over the last 10 s, not since the start. */
  const frames = useRef<{ dropped: number; total: number }[]>([]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    stallTimes.current = [];
    frames.current = [];
    setPb({ vod: false, time: 0, duration: 0, paused: false, quality: EMPTY });

    const isVod = () =>
      Number.isFinite(video.duration) &&
      video.duration > 0 &&
      hlsLive.current !== true &&
      video.duration < 24 * 3600;

    const position = () =>
      setPb((p) => {
        const vod = isVod();
        const time = video.currentTime;
        const duration = vod ? video.duration : 0;
        return p.vod === vod &&
          Math.abs(p.time - time) < 0.25 &&
          p.duration === duration &&
          p.paused === video.paused
          ? p
          : { ...p, vod, time, duration, paused: video.paused };
      });

    const onWaiting = () => {
      if (video.currentTime > 0.5) stallTimes.current.push(Date.now());
    };

    const measure = () => {
      if (!video.videoHeight) return;
      const now = Date.now();
      stallTimes.current = stallTimes.current.filter((t) => now - t < 60_000);
      let buffer = 0;
      for (let i = 0; i < video.buffered.length; i++) {
        if (
          video.buffered.start(i) <= video.currentTime + 0.3 &&
          video.buffered.end(i) >= video.currentTime
        ) {
          buffer = video.buffered.end(i) - video.currentTime;
        }
      }
      const vq = video.getVideoPlaybackQuality?.();
      if (vq)
        frames.current = [
          ...frames.current.slice(-10),
          { dropped: vq.droppedVideoFrames, total: vq.totalVideoFrames },
        ];
      const first = frames.current[0];
      const last = frames.current[frames.current.length - 1];
      const shown = first && last ? last.total - first.total : 0;
      const hls = hlsRef.current;
      const level =
        hls && hls.currentLevel >= 0 ? hls.levels[hls.currentLevel] : undefined;
      const raw = {
        height: video.videoHeight,
        bitrate: level?.bitrate || undefined,
        bandwidth: hls?.bandwidthEstimate || undefined,
        buffer,
        dropped: shown > 100 ? (last.dropped - first.dropped) / shown : 0,
        stalls: stallTimes.current.length,
      };
      setPb((p) => ({
        ...p,
        quality: { ...raw, level: rateQuality(raw, isVod()) },
      }));
    };

    const events = [
      "timeupdate",
      "durationchange",
      "loadedmetadata",
      "play",
      "pause",
      "seeked",
    ] as const;
    events.forEach((e) => video.addEventListener(e, position));
    video.addEventListener("waiting", onWaiting);
    const timer = window.setInterval(measure, 1000);
    return () => {
      events.forEach((e) => video.removeEventListener(e, position));
      video.removeEventListener("waiting", onWaiting);
      window.clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return pb;
}
