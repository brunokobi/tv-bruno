import { Center, Image } from '@chakra-ui/react';
import { useState } from 'react';
import { tokens } from '../theme';

export function ChannelLogo({ name, logo, size = 64 }: { name: string; logo: string | null; size?: number }) {
  const [failed, setFailed] = useState(false);
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();

  if (!logo || failed) {
    return (
      <Center
        w={`${size}px`}
        h={`${size}px`}
        borderRadius="full"
        bg={tokens.brandFill}
        border={`1px solid ${tokens.brandBorder}`}
        color={tokens.brand}
        fontWeight={700}
        fontSize={`${Math.round(size / 3)}px`}
      >
        {initials}
      </Center>
    );
  }
  return (
    <Image
      src={logo}
      alt={name}
      loading="lazy"
      maxW={`${size * 1.6}px`}
      maxH={`${size}px`}
      objectFit="contain"
      onError={() => setFailed(true)}
      draggable={false}
    />
  );
}
