import { Box, HStack, Text, Tooltip } from "@chakra-ui/react";
import { tokens } from "../theme";
import { mbps, resolutionLabel, type Quality } from "./playback";

const LOOK = {
  good: { color: tokens.terminal, word: "Ótimo" },
  fair: { color: "#f5c542", word: "Instável" },
  poor: { color: "#ff5252", word: "Fraco" },
  unknown: { color: "rgba(255,255,255,0.45)", word: "Medindo" },
} as const;

/** Always-visible transmission quality: resolution, bitrate and a coloured health word. */
export function QualityBadge({
  quality,
  youtube,
  compact,
}: {
  quality: Quality;
  youtube?: boolean;
  compact?: boolean;
}) {
  if (youtube)
    return (
      <Badge
        color="rgba(255,255,255,0.7)"
        tip="A qualidade do YouTube é ajustada pelo próprio player do YouTube (engrenagem dentro do vídeo)."
      >
        YOUTUBE · AUTO
      </Badge>
    );
  const look = LOOK[quality.level];
  const tip =
    quality.level === "unknown"
      ? "Medindo a transmissão…"
      : [
          `Resolução: ${resolutionLabel(quality.height)}`,
          quality.bitrate ? `Taxa do vídeo: ${mbps(quality.bitrate)}` : null,
          quality.bandwidth
            ? `Velocidade medida: ${mbps(quality.bandwidth)}`
            : null,
          `Carregado à frente: ${Math.round(quality.buffer)} s`,
          `Quadros perdidos: ${(quality.dropped * 100).toFixed(1).replace(".", ",")}%`,
          `Travadas no último minuto: ${quality.stalls}`,
        ]
          .filter(Boolean)
          .join(" · ");
  return (
    <Badge color={look.color} tip={tip}>
      {quality.level === "unknown"
        ? "MEDINDO…"
        : resolutionLabel(quality.height)}
      {!compact && quality.bitrate ? ` · ${mbps(quality.bitrate)}` : ""}
      {quality.level !== "unknown" && ` · ${look.word.toUpperCase()}`}
    </Badge>
  );
}

function Badge({
  color,
  tip,
  children,
}: {
  color: string;
  tip: string;
  children: React.ReactNode;
}) {
  return (
    <Tooltip label={tip} hasArrow openDelay={300}>
      <HStack
        as="span"
        spacing={2}
        px={3}
        h="32px"
        borderRadius="full"
        bg="rgba(0,0,0,0.45)"
        border={`1px solid ${color}55`}
        flexShrink={0}
        aria-label={`Qualidade da transmissão: ${tip}`}
      >
        <Box
          w="8px"
          h="8px"
          borderRadius="full"
          bg={color}
          boxShadow={`0 0 8px ${color}`}
        />
        <Text
          as="span"
          fontFamily="mono"
          fontSize="11px"
          fontWeight={700}
          color={color}
          whiteSpace="nowrap"
        >
          {children}
        </Text>
      </HStack>
    </Tooltip>
  );
}
