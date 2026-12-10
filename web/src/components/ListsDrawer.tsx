import {
  Box,
  Button,
  Drawer,
  DrawerBody,
  DrawerCloseButton,
  DrawerContent,
  DrawerHeader,
  DrawerOverlay,
  Flex,
  HStack,
  IconButton,
  Input,
  Spinner,
  Switch,
  Tab,
  TabList,
  TabPanel,
  TabPanels,
  Tabs,
  Text,
  Tooltip,
  VStack,
  useToast,
} from '@chakra-ui/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BsArrowDown, BsArrowUp, BsArrowRepeat, BsFileEarmarkArrowUp, BsLink45Deg, BsTrash, BsPlusCircle } from 'react-icons/bs';
import { tokens } from '../theme';
import { adminToken, api, epgApi, linksApi, listsApi, STANDALONE, type EpgSource, type LinkEntry, type Playlist } from '../types';
import { Badge, HudLabel } from './Hud';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  lists: Playlist[];
  adminRequired: boolean;
  onChanged: () => void;
}

const inputStyle = {
  borderRadius: 'full',
  bg: tokens.surfaceRaised,
  borderColor: tokens.brandBorder,
  color: 'white',
  _placeholder: { color: tokens.inkMuted },
  _hover: { borderColor: tokens.brandBorderStrong },
  _focusVisible: { borderColor: tokens.brand, boxShadow: tokens.glowBrand },
} as const;

const primaryBtn = {
  borderRadius: 'full',
  bg: tokens.brand,
  color: 'black',
  fontWeight: 700,
  _hover: { boxShadow: tokens.glowBrand },
  _active: { bg: tokens.brand },
} as const;

export function ListsDrawer({ isOpen, onClose, lists, adminRequired, onChanged }: Props) {
  const toast = useToast({ position: 'bottom-right', duration: 4000 });
  const [busy, setBusy] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [token, setToken] = useState(adminToken.get());
  const fileRef = useRef<HTMLInputElement>(null);
  const [guides, setGuides] = useState<EpgSource[]>([]);
  const [guideName, setGuideName] = useState('');
  const [guideUrl, setGuideUrl] = useState('');
  const [links, setLinks] = useState<LinkEntry[]>([]);
  const [link, setLink] = useState({ name: '', url: '', group: '' });

  const loadLinks = useCallback(() => linksApi.all().then((d) => setLinks(d.items)).catch(() => {}), []);
  useEffect(() => {
    if (isOpen) void loadLinks();
  }, [isOpen, loadLinks]);

  const addLink = async () => {
    const ok = await run('link', () => linksApi.add({ name: link.name.trim(), url: link.url.trim(), group: link.group.trim() }), 'Canal adicionado em "Meus links"');
    if (ok) setLink({ name: '', url: '', group: '' });
    void loadLinks();
  };

  const loadGuides = useCallback(() => api.epgSources().then(setGuides).catch(() => {}), []);
  useEffect(() => {
    if (isOpen) void loadGuides();
  }, [isOpen, loadGuides]);

  const run = async (key: string, fn: () => Promise<unknown>, ok?: string) => {
    setBusy(key);
    try {
      await fn();
      if (ok) toast({ status: 'success', title: ok });
      onChanged();
      return true;
    } catch (err) {
      toast({ status: 'error', title: 'Não deu certo', description: (err as Error).message });
      return false;
    } finally {
      setBusy(null);
    }
  };

  const addUrl = async () => {
    if (await run('add', () => listsApi.addUrl(name.trim(), url.trim()), 'Lista adicionada')) {
      setName('');
      setUrl('');
    }
  };

  const addFile = async () => {
    if (!file) return;
    const listName = name.trim() || file.name.replace(/\.m3u8?$/i, '');
    if (await run('add', () => listsApi.upload(listName, file), 'Lista enviada')) {
      setName('');
      setFile(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <Drawer isOpen={isOpen} onClose={onClose} placement="right" size="md">
      <DrawerOverlay bg="rgba(0,0,0,0.7)" backdropFilter="blur(4px)" />
      <DrawerContent bg={tokens.glassStrong} backdropFilter={tokens.glassBlur} borderLeft={`1px solid ${tokens.glassBorder}`} borderLeftRadius="24px" color={tokens.ink}>
        <DrawerCloseButton color={tokens.brand} />
        <DrawerHeader>
          <Text color={tokens.brand} textShadow={tokens.glowBrand} fontSize="24px" fontWeight={700}>
            Minhas listas
          </Text>
          <HudLabel>M3U / M3U8 · por URL ou arquivo</HudLabel>
          {STANDALONE && (
            <Text mt={2} fontSize="12px" color={tokens.inkMuted} fontWeight={400}>
              Versão web: as listas ficam salvas só neste navegador, neste aparelho. Nada é enviado para servidor.
            </Text>
          )}
        </DrawerHeader>

        <DrawerBody>
          <VStack align="stretch" spacing={6}>
            {adminRequired && (
              <Box>
                <HudLabel>Senha de administrador</HudLabel>
                <Input
                  {...inputStyle}
                  mt={2}
                  type="password"
                  value={token}
                  onChange={(e) => {
                    setToken(e.target.value);
                    adminToken.set(e.target.value);
                  }}
                  placeholder="ADMIN_TOKEN do servidor"
                />
              </Box>
            )}

            <Box border={`1px solid ${tokens.brandBorder}`} borderRadius="lg" p={4} bg={tokens.surfaceRaised}>
              <Tabs variant="soft-rounded" colorScheme="brand" size="sm">
                <TabList gap={2}>
                  <Tab data-nav _selected={{ bg: tokens.brandFill, color: tokens.brand }} color={tokens.ink}>
                    <BsLink45Deg style={{ marginRight: 6 }} /> Por URL
                  </Tab>
                  <Tab data-nav _selected={{ bg: tokens.brandFill, color: tokens.brand }} color={tokens.ink}>
                    <BsFileEarmarkArrowUp style={{ marginRight: 6 }} /> Arquivo
                  </Tab>
                  <Tab data-nav _selected={{ bg: tokens.brandFill, color: tokens.brand }} color={tokens.ink}>
                    <BsPlusCircle style={{ marginRight: 6 }} /> Link
                  </Tab>
                </TabList>
                <TabPanels>
                  <TabPanel px={0} pb={0}>
                    <VStack spacing={3} align="stretch">
                      <Input data-nav {...inputStyle} value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome da lista" />
                      <Input
                        data-nav
                        {...inputStyle}
                        value={url}
                        onChange={(e) => setUrl(e.target.value)}
                        placeholder="https://exemplo.com/lista.m3u"
                      />
                      <Button data-nav {...primaryBtn} isLoading={busy === 'add'} isDisabled={!name.trim() || !url.trim()} onClick={addUrl}>
                        Adicionar lista
                      </Button>
                    </VStack>
                  </TabPanel>
                  <TabPanel px={0} pb={0}>
                    <VStack spacing={3} align="stretch">
                      <Input data-nav {...inputStyle} value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome (opcional)" />
                      <input
                        ref={fileRef}
                        type="file"
                        accept=".m3u,.m3u8,audio/x-mpegurl,application/vnd.apple.mpegurl,text/plain"
                        style={{ display: 'none' }}
                        onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                      />
                      <Button
                        data-nav
                        variant="outline"
                        borderRadius="full"
                        borderStyle="dashed"
                        borderColor={tokens.brandBorderStrong}
                        color={file ? tokens.brand : tokens.ink}
                        onClick={() => fileRef.current?.click()}
                        _hover={{ borderColor: tokens.brand, color: tokens.brand }}
                      >
                        {file ? `${file.name} · ${(file.size / 1024 / 1024).toFixed(1)} MB` : 'Escolher arquivo .m3u / .m3u8'}
                      </Button>
                      <Button data-nav {...primaryBtn} isLoading={busy === 'add'} isDisabled={!file} onClick={addFile}>
                        Enviar lista
                      </Button>
                    </VStack>
                  </TabPanel>
                  <TabPanel px={0} pb={0}>
                    <VStack align="stretch" spacing={2}>
                      <Text fontSize="13px" color={tokens.inkMuted}>
                        Um canal só: link do YouTube (@canal, /live ou vídeo) ou link direto da transmissão (.m3u8, .mp4). Entra na lista "Meus links".
                      </Text>
                      <Input data-nav {...inputStyle} value={link.name} onChange={(e) => setLink({ ...link, name: e.target.value })} placeholder="Nome do canal" />
                      <Input
                        data-nav
                        {...inputStyle}
                        value={link.url}
                        onChange={(e) => setLink({ ...link, url: e.target.value })}
                        placeholder="https://www.youtube.com/@canal ou https://…/index.m3u8"
                      />
                      <Input
                        data-nav
                        {...inputStyle}
                        value={link.group}
                        onChange={(e) => setLink({ ...link, group: e.target.value })}
                        placeholder="Categoria (opcional, ex.: Notícias)"
                      />
                      <Button data-nav {...primaryBtn} isLoading={busy === 'link'} isDisabled={!link.name.trim() || !link.url.trim()} onClick={addLink}>
                        Adicionar canal
                      </Button>
                      {links.length > 0 && (
                        <VStack align="stretch" spacing={1} pt={2}>
                          <HudLabel>Meus links · {links.length}</HudLabel>
                          {links.map((l, i) => (
                            <Flex key={l.url} align="center" gap={2} py={1}>
                              <Box flex="1" minW={0}>
                                <Text color="white" fontSize="13px" fontWeight={600} noOfLines={1}>
                                  {l.name}
                                </Text>
                                <Text color={tokens.inkMuted} fontSize="11px" noOfLines={1}>
                                  {l.url}
                                </Text>
                              </Box>
                              <Act
                                label="Remover"
                                icon={<BsTrash />}
                                danger
                                onClick={() => {
                                  if (window.confirm(`Remover "${l.name}"?`)) void run(`link-${i}`, () => linksApi.remove(i), 'Removido').then(loadLinks);
                                }}
                              />
                            </Flex>
                          ))}
                        </VStack>
                      )}
                    </VStack>
                  </TabPanel>
                </TabPanels>
              </Tabs>
            </Box>

            <GuidesSection
              guides={guides}
              busy={busy}
              name={guideName}
              url={guideUrl}
              onName={setGuideName}
              onUrl={setGuideUrl}
              onAdd={async () => {
                if (await run('guide-add', () => epgApi.add(guideName.trim(), guideUrl.trim()), 'Guia adicionado')) {
                  setGuideName('');
                  setGuideUrl('');
                }
                void loadGuides();
              }}
              onToggle={(g, on) => run(g.id, () => epgApi.setEnabled(g.id, on)).then(loadGuides)}
              onRefresh={(g) => run(g.id, () => epgApi.refresh(g.id), 'Guia atualizado').then(loadGuides)}
              onRemove={(g) => {
                if (window.confirm(`Remover o guia "${g.name}"?`)) void run(g.id, () => epgApi.remove(g.id), 'Guia removido').then(loadGuides);
              }}
            />

            <VStack align="stretch" spacing={3}>
              <HudLabel>{lists.length} lista(s) · a ordem define a numeração dos canais</HudLabel>
              {lists.map((l, i) => (
                <Box
                  key={l.id}
                  p={3}
                  borderRadius="lg"
                  border="1px solid"
                  borderColor={l.error ? 'rgba(255,153,0,0.5)' : tokens.brandBorder}
                  bg={tokens.surfaceRaised}
                  opacity={l.enabled ? 1 : 0.55}
                >
                  <Flex align="center" gap={3}>
                    <Switch
                      data-nav
                      colorScheme="brand"
                      isChecked={l.enabled}
                      onChange={(e) => run(l.id, () => listsApi.update(l.id, { enabled: e.target.checked }))}
                    />
                    <Box flex="1" minW={0}>
                      <Text color="white" fontWeight={600} noOfLines={1}>
                        {l.name}
                      </Text>
                      <Text fontSize="12px" color={tokens.inkMuted} noOfLines={1} title={l.url ?? undefined}>
                        {l.type === 'file' ? 'arquivo enviado' : l.url}
                      </Text>
                    </Box>
                    {(l.loading || busy === l.id) && <Spinner size="sm" color={tokens.brand} />}
                  </Flex>
                  <Flex mt={2} align="center" gap={2} wrap="wrap">
                    <Badge>{l.count.toLocaleString('pt-BR')} itens</Badge>
                    {l.enabled && !l.probed && l.count > 0 && <HudLabel>sem teste de status (lista grande)</HudLabel>}
                    {l.error && (
                      <HudLabel color={tokens.flight} title={l.error}>
                        erro: {l.error}
                      </HudLabel>
                    )}
                    <HStack ml="auto" spacing={1}>
                      <Act label="Subir" icon={<BsArrowUp />} disabled={i === 0} onClick={() => run(l.id, () => listsApi.move(l.id, -1))} />
                      <Act
                        label="Descer"
                        icon={<BsArrowDown />}
                        disabled={i === lists.length - 1}
                        onClick={() => run(l.id, () => listsApi.move(l.id, 1))}
                      />
                      <Act label="Atualizar agora" icon={<BsArrowRepeat />} onClick={() => run(l.id, () => listsApi.refresh(l.id), 'Lista atualizada')} />
                      <Act
                        label="Remover"
                        icon={<BsTrash />}
                        danger
                        onClick={() => {
                          if (window.confirm(`Remover a lista "${l.name}"?`)) void run(l.id, () => listsApi.remove(l.id), 'Lista removida');
                        }}
                      />
                    </HStack>
                  </Flex>
                </Box>
              ))}
            </VStack>
          </VStack>
        </DrawerBody>
      </DrawerContent>
    </Drawer>
  );
}

function Act({
  label,
  icon,
  onClick,
  disabled,
  danger,
}: {
  label: string;
  icon: React.ReactElement;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <Tooltip label={label} hasArrow>
      <IconButton
        data-nav
        aria-label={label}
        icon={icon}
        size="sm"
        isRound
        variant="ghost"
        isDisabled={disabled}
        color={tokens.inkMuted}
        _hover={{ color: danger ? tokens.flight : tokens.brand, bg: tokens.brandFill }}
        _focusVisible={{ color: danger ? tokens.flight : tokens.brand, boxShadow: tokens.glowBrand }}
        onClick={onClick}
      />
    </Tooltip>
  );
}

interface GuidesProps {
  guides: EpgSource[];
  busy: string | null;
  name: string;
  url: string;
  onName: (v: string) => void;
  onUrl: (v: string) => void;
  onAdd: () => void;
  onToggle: (g: EpgSource, on: boolean) => void;
  onRefresh: (g: EpgSource) => void;
  onRemove: (g: EpgSource) => void;
}

/** Program guide sources (XMLTV, plain or .gz). */
function GuidesSection({ guides, busy, name, url, onName, onUrl, onAdd, onToggle, onRefresh, onRemove }: GuidesProps) {
  return (
    <Box border={`1px solid ${tokens.brandBorder}`} borderRadius="lg" p={4}>
      <Text color={tokens.brand} fontWeight={700}>
        Guia de programação
      </Text>
      <HudLabel>XMLTV (.xml ou .xml.gz) · casa com os canais pelo tvg-id ou pelo nome</HudLabel>
      <VStack align="stretch" spacing={2} mt={3}>
        {guides.map((g) => (
          <Flex key={g.id} align="center" gap={3} opacity={g.enabled ? 1 : 0.55}>
            <Switch data-nav colorScheme="brand" isChecked={g.enabled} onChange={(e) => onToggle(g, e.target.checked)} />
            <Box flex="1" minW={0}>
              <Text color="white" fontSize="14px" fontWeight={600} noOfLines={1}>
                {g.name}
              </Text>
              <HudLabel color={g.error ? tokens.flight : undefined}>
                {g.error ? `erro: ${g.error}` : `${g.channels} canais · ${g.programmes.toLocaleString('pt-BR')} programas`}
              </HudLabel>
            </Box>
            {(g.loading || busy === g.id) && <Spinner size="sm" color={tokens.brand} />}
            <Act label="Atualizar agora" icon={<BsArrowRepeat />} onClick={() => onRefresh(g)} />
            <Act label="Remover" icon={<BsTrash />} danger onClick={() => onRemove(g)} />
          </Flex>
        ))}
        <Input data-nav {...inputStyle} size="sm" value={name} onChange={(e) => onName(e.target.value)} placeholder="Nome do guia" />
        <Input
          data-nav
          {...inputStyle}
          size="sm"
          value={url}
          onChange={(e) => onUrl(e.target.value)}
          placeholder="https://…/guia.xml.gz"
        />
        <Button data-nav {...primaryBtn} size="sm" isLoading={busy === 'guide-add'} isDisabled={!name.trim() || !url.trim()} onClick={onAdd}>
          Adicionar guia
        </Button>
      </VStack>
    </Box>
  );
}
