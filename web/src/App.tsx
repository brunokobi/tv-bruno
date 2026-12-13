import {
  Box,
  Button,
  ButtonGroup,
  Center,
  Flex,
  Heading,
  Input,
  InputGroup,
  InputLeftElement,
  SimpleGrid,
  Spinner,
  Text,
  VStack,
  useDisclosure,
} from "@chakra-ui/react";
import { AnimatePresence, motion } from "framer-motion";
import { BsArrowLeft } from "react-icons/bs";
import { FiSearch } from "react-icons/fi";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CategoryBar, type CategoryItem } from "./components/CategoryBar";
import { ChannelCard } from "./components/ChannelCard";
import { GuideRow } from "./components/Epg";
import { type Section } from "./components/SectionMenu";
import { NAV_FAVS, NAV_RECENT, Sidebar } from "./components/Sidebar";
import { EpisodesDrawer } from "./components/EpisodesDrawer";
import { CategoryHub } from "./components/CategoryHub";
import { ChannelPanel } from "./components/ChannelPanel";
import { Home } from "./components/Home";
import { HudLabel } from "./components/Hud";
import { ListsDrawer } from "./components/ListsDrawer";
import { Player } from "./components/Player";
import { TopBar } from "./components/TopBar";
import { useSpatialNav } from "./hooks/useSpatialNav";
import { useStoredState } from "./hooks/useStoredState";
import { tokens } from "./theme";
import {
  api,
  listsApi,
  type Channel,
  type ChannelLite,
  type Filter,
  type Programme,
  type Summary,
} from "./types";

const DEFAULT_LIST_URL = import.meta.env.VITE_DEFAULT_LIST_URL ?? "";
const ALL = "__all";
const FAVS = "__favs";
const RECENT = "__recent";
/** "Todos" picked inside the Filmes/Séries sub-menu (ALL there shows the sub-menu). */
const EVERY = "__every";
/** Sections that open on a category sub-menu before the grid. */
const HUB_SECTIONS = ["filmes", "series"];
const PAGE = 120;

const lite = ({
  id,
  number,
  chno,
  name,
  logo,
  categories,
  lists,
  status,
}: Channel): ChannelLite => ({
  id,
  number,
  chno,
  name,
  logo,
  categories,
  lists,
  status,
});

export default function App() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [category, setCategory] = useStoredState<string>("tvbk:category", ALL);
  const [list, setList] = useStoredState<string>("tvbk:list", "");
  const [favorites, setFavorites] = useStoredState<string[]>(
    "tvbk:favorites",
    [],
  );
  const [recents, setRecents] = useStoredState<string[]>("tvbk:recents", []);
  const [, setLast] = useStoredState<ChannelLite | null>("tvbk:last", null);
  const [showOffline, setShowOffline] = useStoredState<boolean>(
    "tvbk:showOffline",
    false,
  );
  const [view, setView] = useStoredState<"grid" | "guide">("tvbk:view", "grid");
  const [section, setSectionRaw] = useStoredState<string>("tvbk:section", "");
  const [sections, setSections] = useState<Section[]>([]);
  const hubSection = HUB_SECTIONS.includes(section);
  /** Order and search inside a Filmes/Séries category. */
  const [vodSort, setVodSort] = useStoredState<"release" | "az">(
    "tvbk:vodSort",
    "release",
  );
  const [catQuery, setCatQuery] = useState("");
  const [debouncedCatQ, setDebouncedCatQ] = useState("");

  const [guide, setGuide] = useState<Record<string, Programme[]>>({});
  const [items, setItems] = useState<ChannelLite[]>([]);
  const [total, setTotal] = useState(0);
  const [fetching, setFetching] = useState(false);
  const [categories, setCategories] = useState<
    { name: string; count: number }[]
  >([]);
  const [current, setCurrent] = useState<Channel | null>(null);
  const [digits, setDigits] = useState("");
  const [playerOpen, setPlayerOpen] = useState(false);
  /** Start screen (featured + rows); the grid opens from its menu. */
  const [home, setHome] = useState(true);
  const [panelOpen, setPanelOpen] = useStoredState<boolean>("tvbk:panel", true);
  const returnFocus = useRef<HTMLElement | null>(null);
  const lists = useDisclosure();
  const searchRef = useRef<HTMLInputElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const requestId = useRef(0);

  useSpatialNav();

  // ---------- summary polling ----------
  const loadSummary = useCallback(async () => {
    try {
      setSummary(await api.summary());
      setServerError(null);
    } catch (err) {
      setServerError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const busy =
    !summary ||
    summary.loading ||
    summary.checking ||
    summary.lists.some((l) => l.loading);
  useEffect(() => {
    const t = window.setTimeout(
      loadSummary,
      busy || serverError ? 5_000 : 60_000,
    );
    return () => window.clearTimeout(t);
  }, [summary, busy, serverError, loadSummary]);

  // Refetch grid when the catalog is rebuilt or a health check finishes (not on every poll).
  const version = `${summary?.updatedAt}|${summary?.checking}|${summary?.liveChangedAt}`;

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQ(query.trim()), 250);
    return () => window.clearTimeout(t);
  }, [query]);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedCatQ(catQuery.trim()), 250);
    return () => window.clearTimeout(t);
  }, [catQuery]);

  // A new category (or section) starts without the previous search.
  useEffect(() => {
    setCatQuery("");
    setDebouncedCatQ("");
  }, [category, section]);

  // A list filter pointing to a removed list falls back to "all".
  useEffect(() => {
    if (
      list &&
      summary &&
      !summary.lists.some((l) => l.id === list && l.enabled)
    )
      setList("");
  }, [list, summary, setList]);

  // A saved category that no longer exists (list removed/changed) falls back to "Todos".
  useEffect(() => {
    if ([ALL, FAVS, RECENT, EVERY].includes(category) || !categories.length)
      return;
    if (!categories.some((c) => c.name === category)) setCategory(ALL);
  }, [category, categories, setCategory]);

  const inCategory = hubSection && category !== ALL;
  const filter: Filter = useMemo(() => {
    if (category === FAVS) return { ids: favorites };
    if (category === RECENT) return { ids: recents };
    return {
      collapse: true,
      section: section || undefined,
      cat: category === ALL || category === EVERY ? undefined : category,
      q: (inCategory && debouncedCatQ) || debouncedQ || undefined,
      sort: inCategory ? vodSort : undefined,
      list: list || undefined,
      offline: showOffline,
    };
  }, [
    section,
    category,
    favorites,
    recents,
    debouncedQ,
    list,
    showOffline,
    inCategory,
    debouncedCatQ,
    vodSort,
  ]);

  // ---------- grid paging ----------
  const loadPage = useCallback(
    async (offset: number) => {
      const id = ++requestId.current;
      setFetching(true);
      try {
        const page = await api.channels(filter, offset, PAGE);
        if (id !== requestId.current) return;
        setTotal(page.total);
        setItems((prev) =>
          offset === 0 ? page.items : [...prev, ...page.items],
        );
      } catch {
        /* summary polling surfaces server errors */
      } finally {
        if (id === requestId.current) setFetching(false);
      }
    },
    [filter],
  );

  useEffect(() => {
    if (summary && !summary.loading) void loadPage(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadPage, version]);

  useEffect(() => {
    if (!summary || summary.loading) return;
    api
      .categories({
        list: list || undefined,
        offline: showOffline,
        section: section || undefined,
      })
      .then(setCategories)
      .catch(() => {});
    api
      .sections({ list: list || undefined, offline: showOffline })
      .then(setSections)
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list, showOffline, section, version]);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && !fetching && items.length < total)
          void loadPage(items.length);
      },
      { rootMargin: "600px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [fetching, items.length, total, loadPage]);

  // Program guide for the channels on screen (refreshed every 5 min).
  useEffect(() => {
    const ids = items.map((c) => c.id).filter((id) => !(id in guide));
    if (!ids.length) return;
    let alive = true;
    (async () => {
      const found: Record<string, Programme[]> = {};
      for (let i = 0; i < ids.length; i += 150) {
        Object.assign(
          found,
          await api.epgNow(ids.slice(i, i + 150), 4).catch(() => ({})),
        );
      }
      if (!alive) return;
      for (const id of ids) found[id] ??= [];
      setGuide((g) => ({ ...g, ...found }));
    })();
    return () => {
      alive = false;
    };
  }, [items, guide]);

  useEffect(() => {
    const t = window.setInterval(() => setGuide({}), 5 * 60_000);
    return () => window.clearInterval(t);
  }, []);

  const categoryItems: CategoryItem[] = useMemo(
    () => [
      {
        key: ALL,
        label: "Todos",
        count: category === ALL && !debouncedQ ? total : undefined,
      },
      ...categories.map((c) => ({
        key: c.name,
        label: c.name,
        count: c.count,
      })),
    ],
    [categories, category, total, debouncedQ],
  );

  // ---------- playback ----------
  const show = useCallback(
    (ch: Channel) => {
      setCurrent(ch);
      setLast(lite(ch));
      setRecents((r) => [ch.id, ...r.filter((x) => x !== ch.id)].slice(0, 30));
      setPlayerOpen((open) => {
        if (!open) {
          returnFocus.current = document.activeElement as HTMLElement | null;
          // Android "Back" (history) closes the player instead of leaving the app.
          window.history.pushState({ tvbkPlayer: true }, "");
        }
        return true;
      });
    },
    [setLast, setRecents],
  );

  const play = useCallback(
    (id: string) =>
      void api
        .channel(id)
        .then(show)
        .catch(() => {}),
    [show],
  );
  const [openSeries, setOpenSeries] = useState<string | null>(null);

  const closePlayer = useCallback(() => {
    if (window.history.state?.tvbkPlayer) window.history.back();
    else setPlayerOpen(false);
  }, []);

  useEffect(() => {
    const onPop = () => setPlayerOpen(false);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // Back on the grid: focus returns to the card that opened the player.
  useEffect(() => {
    if (playerOpen) return;
    const el = returnFocus.current;
    returnFocus.current = null;
    if (el?.isConnected) el.focus({ preventScroll: false });
  }, [playerOpen]);

  const navActive =
    category === FAVS ? NAV_FAVS : category === RECENT ? NAV_RECENT : section;
  const onNav = useCallback(
    (id: string) => {
      if (id === NAV_FAVS || id === NAV_RECENT) {
        setSectionRaw("");
        setCategory(id === NAV_FAVS ? FAVS : RECENT);
      } else {
        setSectionRaw(id);
        setCategory(ALL);
      }
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    [setSectionRaw, setCategory],
  );

  const zap = useCallback(
    (step: 1 | -1) => {
      if (!current) {
        if (items[0]) play(items[0].id);
        return;
      }
      void api
        .neighbor(current.id, step, filter)
        .then(show)
        .catch(() => {});
    },
    [current, items, filter, play, show],
  );

  const toggleFavorite = useCallback(
    (id: string) =>
      setFavorites((f) =>
        f.includes(id) ? f.filter((x) => x !== id) : [...f, id],
      ),
    [setFavorites],
  );

  // ---------- remote-control keys ----------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === "INPUT" || tag === "SELECT" || lists.isOpen) return;
      if (["Escape", "Backspace", "GoBack", "BrowserBack"].includes(e.key)) {
        if (document.querySelector(".chakra-modal__content")) return;
        e.preventDefault();
        if (playerOpen) closePlayer();
        else if (home) return;
        else if (
          hubSection &&
          category !== ALL &&
          !(document.activeElement as HTMLElement | null)?.hasAttribute(
            "data-nav-rail",
          )
        ) {
          setCategory(ALL);
          window.scrollTo({ top: 0 });
        } else if (
          (document.activeElement as HTMLElement | null)?.hasAttribute(
            "data-nav-rail",
          )
        ) {
          setHome(true);
          window.scrollTo({ top: 0 });
        } else
          document
            .querySelector<HTMLElement>("[data-nav-rail][aria-current]")
            ?.focus();
        return;
      }
      if (e.key === "PageUp" || e.key === "ChannelUp") {
        e.preventDefault();
        zap(-1);
      } else if (e.key === "PageDown" || e.key === "ChannelDown") {
        e.preventDefault();
        zap(1);
      } else if (e.key === "/") {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (/^\d$/.test(e.key)) {
        setDigits((d) => (d + e.key).slice(-6));
      } else if ([".", "-", ",", "Decimal", "Subtract"].includes(e.key)) {
        // Remote "-"/"." key: sub-channel separator (4.1, 36.2 ...)
        setDigits((d) => (d && !d.includes(".") ? `${d}.` : d));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    zap,
    lists.isOpen,
    playerOpen,
    closePlayer,
    home,
    hubSection,
    category,
    setCategory,
  ]);

  const [digitsName, setDigitsName] = useState<string | null>(null);
  useEffect(() => {
    if (!digits) return;
    setDigitsName(null);
    let target: Channel | null = null;
    const lookup = window.setTimeout(() => {
      api
        .byNumber(digits.replace(/\.$/, ""))
        .then((ch) => {
          target = ch;
          setDigitsName(ch.name);
        })
        .catch(() => setDigitsName("—"));
    }, 300);
    const go = window.setTimeout(() => {
      if (target) show(target);
      setDigits("");
    }, 1600);
    return () => {
      window.clearTimeout(lookup);
      window.clearTimeout(go);
    };
  }, [digits, show]);

  const favSet = useMemo(() => new Set(favorites), [favorites]);
  const activeLists = (summary?.lists ?? []).filter((l) => l.enabled);
  const noLists = summary && !summary.loading && summary.total === 0 && !busy;

  const posterGrid = section === "filmes" || section === "series";
  const showHub =
    hubSection && category === ALL && !debouncedQ && categories.length > 1;
  const sectionLabel =
    navActive === NAV_FAVS
      ? "Favoritos"
      : navActive === NAV_RECENT
        ? "Recentes"
        : (sections.find((s) => s.id === section)?.label ?? "Todos os canais");

  const playerLayer = playerOpen && current && (
    <Box data-nav-scope position="fixed" inset={0} zIndex={30} bg="black">
      <Player
        key={current.id}
        immersive
        channel={current}
        isFavorite={favSet.has(current.id)}
        onToggleFavorite={() => toggleFavorite(current.id)}
        onPrev={() => zap(-1)}
        onNext={() => zap(1)}
        panelOpen={panelOpen}
        onTogglePanel={() => setPanelOpen((v) => !v)}
        onClose={closePlayer}
      />
      {panelOpen && (
        <ChannelPanel
          items={items}
          total={total}
          guide={guide}
          currentId={current.id}
          sections={sections}
          active={navActive}
          onNav={onNav}
          query={query}
          onQuery={(q) => {
            setQuery(q);
            if (q && category !== ALL) setCategory(ALL);
          }}
          onPlay={play}
          onOpenSeries={setOpenSeries}
          onClose={() => setPanelOpen(false)}
          episodesLabel={
            current.series && current.episodes
              ? `Episódios de ${current.series.title} · T${String(current.series.season).padStart(2, "0")} E${String(current.series.episode).padStart(2, "0")}`
              : undefined
          }
          onEpisodes={
            current.series && current.episodes
              ? () => setOpenSeries(current.series!.key)
              : undefined
          }
        />
      )}
    </Box>
  );

  const goBrowse = (nav: string) => {
    setHome(false);
    onNav(nav);
  };

  if (home && !noLists)
    return (
      <>
        <Home
          version={version}
          recents={recents}
          favorites={favorites}
          favSet={favSet}
          currentId={current?.id}
          online={summary?.online ?? 0}
          total={summary?.total ?? 0}
          onPlay={play}
          onOpenSeries={setOpenSeries}
          onBrowse={goBrowse}
          onSearch={() => {
            goBrowse("");
            window.setTimeout(() => searchRef.current?.focus(), 50);
          }}
          onSettings={lists.onOpen}
          onQuickList={
            DEFAULT_LIST_URL
              ? async () => {
                  await listsApi
                    .addUrl("TV BK", DEFAULT_LIST_URL)
                    .catch(() => {});
                  await loadSummary();
                }
              : undefined
          }
        />
        {playerLayer}
        <EpisodesDrawer
          seriesKey={openSeries}
          currentId={current?.id}
          onClose={() => setOpenSeries(null)}
          onPlay={(id) => {
            setOpenSeries(null);
            play(id);
          }}
        />
        <ListsDrawer
          isOpen={lists.isOpen}
          onClose={lists.onClose}
          lists={summary?.lists ?? []}
          adminRequired={!!summary?.adminRequired}
          onChanged={loadSummary}
        />
      </>
    );

  return (
    <Box minH="100vh">
      <TopBar
        ref={searchRef}
        query={query}
        onQuery={(q) => {
          setQuery(q);
          if (q && category !== ALL) setCategory(ALL);
        }}
        online={summary?.online ?? 0}
        total={summary?.total ?? 0}
        checking={!!summary?.checking}
        onOpenLists={lists.onOpen}
        onHome={() => {
          setHome(true);
          window.scrollTo({ top: 0 });
        }}
      />

      <Flex ref={topRef} align="flex-start">
        <Sidebar
          sections={sections}
          active={navActive}
          onChange={onNav}
          onSettings={lists.onOpen}
          onHome={() => {
            setHome(true);
            window.scrollTo({ top: 0 });
          }}
        />

        <Box flex="1" minW={0} px={{ base: 4, md: 8 }} pt={5} pb={16}>
          {!summary || summary.loading ? (
            <Center flexDir="column" gap={3} py={24}>
              <Spinner color={tokens.brand} thickness="3px" size="lg" />
              <HudLabel>
                {serverError
                  ? `Servidor indisponível (${serverError}) · tentando de novo…`
                  : "Carregando listas…"}
              </HudLabel>
            </Center>
          ) : noLists ? (
            <Center flexDir="column" gap={4} py={24} textAlign="center">
              <Heading size="md" color="white">
                Nenhuma lista ativa
              </Heading>
              <Text color={tokens.inkMuted}>
                Adicione uma lista M3U por URL ou arquivo pra começar.
              </Text>
              <Button
                data-nav
                onClick={lists.onOpen}
                borderRadius="full"
                bg={tokens.brand}
                color="black"
                fontWeight={700}
              >
                Adicionar lista
              </Button>
            </Center>
          ) : (
            <>
              <Flex align="center" justify="space-between" mb={3} gap={4}>
                <Heading fontSize="22px" color="white" fontWeight={700}>
                  {sectionLabel}
                  <HudLabel ml={3} fontSize="12px">
                    {total.toLocaleString("pt-BR")} itens
                  </HudLabel>
                </Heading>
                <ButtonGroup size="sm" isAttached variant="outline">
                  {(["grid", "guide"] as const).map((v) => (
                    <Button
                      key={v}
                      data-nav
                      onClick={() => setView(v)}
                      borderRadius="full"
                      borderColor={tokens.cardBorder}
                      bg={view === v ? tokens.brandFill : "transparent"}
                      color={view === v ? tokens.terminal : tokens.ink}
                      _hover={{ color: tokens.brand }}
                      _focusVisible={{
                        boxShadow: tokens.focusRing,
                        color: tokens.terminal,
                      }}
                    >
                      {v === "grid" ? "Grade" : "Guia"}
                    </Button>
                  ))}
                </ButtonGroup>
              </Flex>
              {hubSection && category !== ALL && (
                <Button
                  data-nav
                  size="sm"
                  mb={3}
                  leftIcon={<BsArrowLeft />}
                  borderRadius="full"
                  variant="outline"
                  borderColor={tokens.brandBorderStrong}
                  color={tokens.terminal}
                  onClick={() => {
                    setCategory(ALL);
                    window.scrollTo({ top: 0 });
                  }}
                  _focusVisible={{ boxShadow: tokens.focusRing }}
                >
                  Categorias de {sectionLabel.toLowerCase()}
                  {category !== EVERY && ` · ${category}`}
                </Button>
              )}
              {inCategory && (
                <Flex gap={3} mb={3} align="center" wrap="wrap">
                  <ButtonGroup size="sm" isAttached variant="outline">
                    {(
                      [
                        ["release", "Lançamentos"],
                        ["az", "A–Z"],
                      ] as const
                    ).map(([v, label]) => (
                      <Button
                        key={v}
                        data-nav
                        onClick={() => setVodSort(v)}
                        borderRadius="full"
                        borderColor={tokens.cardBorder}
                        bg={vodSort === v ? tokens.terminal : "transparent"}
                        color={vodSort === v ? "#000" : tokens.ink}
                        fontWeight={vodSort === v ? 800 : 500}
                        _hover={{
                          color: vodSort === v ? "#000" : tokens.brand,
                        }}
                        _focusVisible={{ boxShadow: tokens.focusRing }}
                      >
                        {label}
                      </Button>
                    ))}
                  </ButtonGroup>
                  <InputGroup size="sm" maxW="360px">
                    <InputLeftElement
                      pointerEvents="none"
                      color={tokens.inkMuted}
                    >
                      <FiSearch />
                    </InputLeftElement>
                    <Input
                      data-nav
                      value={catQuery}
                      onChange={(e) => setCatQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") {
                          setCatQuery("");
                          e.currentTarget.blur();
                        }
                      }}
                      placeholder={`Buscar em ${category === EVERY ? sectionLabel.toLowerCase() : category}`}
                      borderRadius="full"
                      bg={tokens.card}
                      borderColor={tokens.cardBorder}
                      color="white"
                      _placeholder={{ color: tokens.inkMuted }}
                      _focusVisible={{
                        borderColor: tokens.terminal,
                        boxShadow: tokens.focusRing,
                      }}
                    />
                  </InputGroup>
                </Flex>
              )}
              {showHub ? (
                <CategoryHub
                  section={section}
                  categories={categories}
                  total={total}
                  list={list || undefined}
                  onPick={(c) => {
                    setCategory(c);
                    window.scrollTo({ top: 0 });
                  }}
                  onAll={() => {
                    setCategory(EVERY);
                    window.scrollTo({ top: 0 });
                  }}
                />
              ) : (
                <>
                  {navActive !== NAV_FAVS && navActive !== NAV_RECENT && (
                    <CategoryBar
                      items={categoryItems}
                      active={category}
                      onChange={setCategory}
                      showOffline={showOffline}
                      onToggleOffline={() => setShowOffline((v) => !v)}
                      lists={activeLists}
                      list={list}
                      onListChange={setList}
                    />
                  )}

                  <AnimatePresence mode="wait">
                    <motion.div
                      key={JSON.stringify(filter)}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.15 }}
                    >
                      {items.length && view === "guide" ? (
                        <VStack
                          spacing={2}
                          mt={4}
                          align="stretch"
                          role="list"
                          data-nav-grid
                        >
                          {items.map((c) => (
                            <GuideRow
                              key={c.id}
                              channel={c}
                              programmes={guide[c.id] ?? []}
                              active={c.id === current?.id}
                              onPlay={play}
                            />
                          ))}
                        </VStack>
                      ) : items.length ? (
                        <SimpleGrid
                          data-nav-grid
                          templateColumns={
                            posterGrid
                              ? {
                                  base: "repeat(3, minmax(0, 1fr))",
                                  md: "repeat(4, minmax(0, 1fr))",
                                  lg: "repeat(6, minmax(0, 1fr))",
                                  "2xl": "repeat(7, minmax(0, 1fr))",
                                }
                              : {
                                  base: "repeat(2, minmax(0, 1fr))",
                                  md: "repeat(3, minmax(0, 1fr))",
                                  lg: "repeat(4, minmax(0, 1fr))",
                                  "2xl": "repeat(5, minmax(0, 1fr))",
                                }
                          }
                          spacing={{ base: 3, md: 5 }}
                          mt={4}
                          role="list"
                        >
                          {items.map((c) => (
                            <ChannelCard
                              key={c.id}
                              channel={c}
                              active={c.id === current?.id}
                              favorite={favSet.has(c.id)}
                              onPlay={play}
                              onOpenSeries={setOpenSeries}
                              posterGrid={posterGrid}
                              now={guide[c.id]?.find(
                                (p) =>
                                  p.start <= Date.now() && p.stop > Date.now(),
                              )}
                            />
                          ))}
                        </SimpleGrid>
                      ) : (
                        !fetching && (
                          <Center py={16}>
                            <Text color={tokens.inkMuted}>
                              {category === FAVS
                                ? "Nenhum favorito ainda. Use ★ no player."
                                : category === RECENT
                                  ? "Nada assistido ainda."
                                  : "Nada encontrado por aqui."}
                            </Text>
                          </Center>
                        )
                      )}
                    </motion.div>
                  </AnimatePresence>

                  <Box ref={sentinelRef} h="1px" />
                  {fetching && (
                    <Center py={6}>
                      <Spinner color={tokens.brand} />
                    </Center>
                  )}
                </>
              )}
            </>
          )}
        </Box>
      </Flex>

      {playerLayer}

      <EpisodesDrawer
        seriesKey={openSeries}
        currentId={current?.id}
        onClose={() => setOpenSeries(null)}
        onPlay={(id) => {
          setOpenSeries(null);
          play(id);
        }}
      />
      <ListsDrawer
        isOpen={lists.isOpen}
        onClose={lists.onClose}
        lists={summary?.lists ?? []}
        adminRequired={!!summary?.adminRequired}
        onChanged={loadSummary}
      />

      <AnimatePresence>
        {digits && (
          <motion.div
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            style={{ position: "fixed", top: 90, right: 32, zIndex: 50 }}
          >
            <Box
              px={6}
              py={3}
              borderRadius="lg"
              bg="rgba(0,0,0,0.9)"
              border={`1px solid ${tokens.brand}`}
              boxShadow={tokens.glowBrand}
            >
              <HudLabel
                fontSize="40px"
                color={tokens.terminal}
                textShadow={tokens.glowTerminal}
              >
                {digits.includes(".") ? digits : digits.padStart(3, "-")}
              </HudLabel>
              <Text fontSize="12px" color={tokens.inkMuted} textAlign="center">
                {digitsName ?? "…"}
              </Text>
            </Box>
          </motion.div>
        )}
      </AnimatePresence>
    </Box>
  );
}
