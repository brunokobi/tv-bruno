import { Box, Button, Divider, Flex, HStack, Heading, Icon, Input, InputGroup, InputLeftElement } from '@chakra-ui/react';
import { BsArrowLeft, BsCollectionPlay } from 'react-icons/bs';
import { forwardRef, useEffect, useState } from 'react';
import { FiSearch } from 'react-icons/fi';
import { RiAliensFill } from 'react-icons/ri';
import { tokens } from '../theme';
import { HudLabel, StatusDot } from './Hud';

interface Props {
  query: string;
  onQuery: (q: string) => void;
  online: number;
  total: number;
  checking: boolean;
  onOpenLists: () => void;
  /** Back to the start screen. */
  onHome?: () => void;
}

function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 15_000);
    return () => window.clearInterval(t);
  }, []);
  return (
    <HudLabel color={tokens.terminal} textShadow={tokens.glowTerminal} fontSize="13px">
      {now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
    </HudLabel>
  );
}

export const TopBar = forwardRef<HTMLInputElement, Props>(function TopBar({ query, onQuery, online, total, checking, onOpenLists, onHome }, ref) {
  return (
    <Flex
      as="header"
      position="sticky"
      top={0}
      zIndex={20}
      align="center"
      gap={{ base: 3, md: 6 }}
      px={{ base: 3, md: 6, '2xl': 10 }}
      h="72px"
      bg={tokens.glassStrong}
      backdropFilter={tokens.glassBlur}
      borderBottom={`1px solid ${tokens.cardBorder}`}
    >
      {onHome && (
        <Button
          data-nav
          onClick={onHome}
          leftIcon={<BsArrowLeft />}
          flexShrink={0}
          borderRadius="full"
          bg={tokens.terminal}
          color="#000"
          fontWeight={800}
          boxShadow="0 0 14px rgba(0,255,65,0.45)"
          _hover={{ bg: '#33ff66' }}
          _focusVisible={{ boxShadow: tokens.focusRing }}
          aria-label="Voltar para o Início"
        >
          <Box as="span" display={{ base: 'none', md: 'inline' }}>
            Início
          </Box>
        </Button>
      )}
      <HStack spacing={3} flexShrink={0} as={onHome ? 'button' : 'div'} onClick={onHome} aria-label={onHome ? 'Início' : undefined} tabIndex={-1}>
        <Icon as={RiAliensFill} boxSize={9} color={tokens.brand} filter={`drop-shadow(0 0 8px ${tokens.brand})`} />
        <Box lineHeight={1.1}>
          <Heading fontSize={{ base: '18px', md: '22px' }} color={tokens.brand} textShadow={tokens.glowBrand}>
            Bruno Kobi
          </Heading>
          <HudLabel>TV · ao vivo</HudLabel>
        </Box>
      </HStack>

      <InputGroup flex="1" maxW="640px" mx={{ base: 0, md: 6 }}>
        <InputLeftElement pointerEvents="none" color={tokens.brand}>
          <FiSearch />
        </InputLeftElement>
        <Input
          ref={ref}
          data-nav
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              onQuery('');
              e.currentTarget.blur();
            }
          }}
          placeholder="Buscar canal…  ( / )"
          borderRadius="full"
          bg={tokens.surfaceRaised}
          borderColor={tokens.brandBorder}
          color="white"
          _placeholder={{ color: tokens.inkMuted }}
          _hover={{ borderColor: tokens.brandBorderStrong }}
          _focusVisible={{ borderColor: tokens.brand, boxShadow: tokens.glowBrand }}
        />
      </InputGroup>

      <Button
        data-nav
        onClick={onOpenLists}
        leftIcon={<BsCollectionPlay />}
        flexShrink={0}
        borderRadius="full"
        variant="outline"
        borderColor={tokens.brandBorder}
        color={tokens.brand}
        _hover={{ borderColor: tokens.brand, boxShadow: tokens.glowBrand }}
        _focusVisible={{ borderColor: tokens.brand, boxShadow: tokens.glowBrand }}
      >
        <Box as="span" display={{ base: 'none', md: 'inline' }}>
          Listas
        </Box>
      </Button>

      <HStack spacing={3} display={{ base: 'none', lg: 'flex' }} flexShrink={0}>
        <StatusDot status={checking ? 'unknown' : 'online'} />
        <HudLabel>
          <Box as="span" color={tokens.terminal}>
            {online}
          </Box>{' '}
          no ar / {total}
          {checking && ' · verificando'}
        </HudLabel>
        <Divider orientation="vertical" h="16px" borderColor={tokens.brandBorder} />
        <Clock />
      </HStack>
    </Flex>
  );
});
