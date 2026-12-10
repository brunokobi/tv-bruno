import { Box, Text, type TextProps } from '@chakra-ui/react';
import { tokens } from '../theme';
import type { StreamStatus } from '../types';

/** Monospace uppercase label (design system: hud-label). */
export function HudLabel(props: TextProps) {
  return (
    <Text
      as="span"
      fontFamily="mono"
      fontSize="11px"
      textTransform="uppercase"
      letterSpacing="0.06em"
      color={tokens.inkMuted}
      {...props}
    />
  );
}

export function Badge({ children }: { children: React.ReactNode }) {
  return (
    <Box
      as="span"
      display="inline-flex"
      alignItems="center"
      px={2}
      py="2px"
      borderRadius="full"
      bg={tokens.brandFill}
      border={`1px solid ${tokens.brandBorderStrong}`}
      color={tokens.brand}
      fontFamily="mono"
      fontSize="11px"
      textTransform="uppercase"
      letterSpacing="0.06em"
      whiteSpace="nowrap"
    >
      {children}
    </Box>
  );
}

const STATUS_COLOR: Record<StreamStatus, string> = {
  online: tokens.terminal,
  unknown: tokens.visitor,
  offline: 'rgba(255,255,255,0.25)',
};

export function StatusDot({ status, size = '8px' }: { status: StreamStatus; size?: string }) {
  return (
    <Box
      as="span"
      display="inline-block"
      w={size}
      h={size}
      borderRadius="full"
      bg={STATUS_COLOR[status]}
      boxShadow={status === 'online' ? tokens.glowTerminal : 'none'}
      flexShrink={0}
      title={status === 'online' ? 'No ar' : status === 'offline' ? 'Fora do ar' : 'Não verificado'}
    />
  );
}
