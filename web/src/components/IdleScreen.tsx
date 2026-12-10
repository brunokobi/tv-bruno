import { Box, Button, Center, Heading, HStack, Icon, Text, Wrap } from '@chakra-ui/react';
import { motion } from 'framer-motion';
import { RiAliensFill } from 'react-icons/ri';
import { tokens } from '../theme';
import type { ChannelLite } from '../types';
import { HudLabel } from './Hud';

const KEYS = [
  ['← ↑ → ↓', 'navegar'],
  ['Enter', 'assistir'],
  ['PgUp / PgDn', 'trocar canal'],
  ['0–9 · 4.1', 'ir pro número'],
  ['F', 'tela cheia'],
  ['/', 'buscar'],
];

export function IdleScreen({ resume, onPlay }: { resume: ChannelLite | null; onPlay: (id: string) => void }) {
  return (
    <Center
      w="100%"
      sx={{ aspectRatio: '16 / 9' }}
      maxH="52vh"
      minH="320px"
      borderRadius="lg"
      border={`1px solid ${tokens.brandBorder}`}
      bg={tokens.surfaceRaised}
      flexDir="column"
      gap={5}
      textAlign="center"
      px={6}
      overflow="hidden"
      position="relative"
    >
      <motion.div animate={{ y: [0, -10, 0] }} transition={{ duration: 4, repeat: Infinity, ease: 'easeInOut' }}>
        <Icon as={RiAliensFill} boxSize={{ base: 14, md: 20 }} color={tokens.brand} filter={`drop-shadow(0 0 14px ${tokens.brand})`} />
      </motion.div>
      <Box>
        <Heading fontSize={{ base: '24px', md: '36px' }} color="white">
          O que vamos assistir hoje?
        </Heading>
        <Text color={tokens.inkMuted} mt={2}>
          Suas listas, organizadas do meu jeito.
        </Text>
      </Box>
      {resume && (
        <Button
          data-nav
          onClick={() => onPlay(resume.id)}
          borderRadius="full"
          bg={tokens.brand}
          color="black"
          fontWeight={700}
          _hover={{ boxShadow: tokens.glowBrand }}
          _focusVisible={{ boxShadow: `0 0 0 3px #000, 0 0 0 5px ${tokens.brand}` }}
        >
          Continuar em {resume.name}
        </Button>
      )}
      <Wrap justify="center" spacing={4} display={{ base: 'none', md: 'flex' }}>
        {KEYS.map(([k, label]) => (
          <HStack key={k} spacing={2}>
            <HudLabel color={tokens.brand} border={`1px solid ${tokens.brandBorder}`} borderRadius="sm" px={2} py="2px">
              {k}
            </HudLabel>
            <HudLabel>{label}</HudLabel>
          </HStack>
        ))}
      </Wrap>
    </Center>
  );
}
