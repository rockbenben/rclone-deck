import { t, backendText } from '../i18n';
import { Alert, App as AntdApp, Button, Input, Modal, Space, Typography } from 'antd';
import type { InputRef } from 'antd';
import { useCallback, useEffect, useRef, useState } from 'react';

import * as api from '../api';
import { errNote, plainNote, noteDescription } from '../errors';
import { baseName } from '../format';
import { isRecord, useStoredJson } from '../prefs';
import { BrowserPane } from './BrowserPane';
import { LayerConfirm } from './LayerConfirm';
import { HIT_OFF, LockHint } from './LockHint';
import { NoteLine, noteTip } from './NoteLine';
import type { BrowserEntry, BrowserListing, BrowserPreview, RemoteRef, RunReport, ShortNote } from '../types';

type Side = 'local' | 'remote';

const other = (side: Side): Side => (side === 'local' ? 'remote' : 'local');
const SIDE_TITLE: Record<Side, string> = { get local() { return t('本地目录'); }, get remote() { return t('远端'); } };

/** 一栏站的位置：发进后台的那个 `fs`（后台给什么就传回什么，见 `RemoteRef.id`）+ 相对根的前缀。 */
interface BrowserLocation { fs: string | null; prefix: string }
interface PaneState extends BrowserLocation { listing: BrowserListing | null }

const EMPTY_PANE: PaneState = { fs: null, prefix: '', listing: null };

function decodeBrowserLocations(value: unknown): Record<Side, BrowserLocation> {
  function location(side: Side): BrowserLocation {
    const entry = isRecord(value) ? value[side] : null;
    return isRecord(entry) && typeof entry.fs === 'string' && typeof entry.prefix === 'string'
      ? { fs: entry.fs, prefix: entry.prefix }
      : { fs: null, prefix: '' };
  }
  return { local: location('local'), remote: location('remote') };
}

/** 相对名的唯一一处拼接。两个输入都是后台交出的形状：`dir` 是这一栏的导航状态（它的每个片段
 *  都来自清单行的 `name`），`name` 是行上那个完整相对名或操作员敲进去的一段。
 *  这里只做"落在谁下面"这一件事——不补冒号、不改斜杠、不认端点，那些判据都在后台那一处。 */
function under(dir: string, name: string): string { return dir === '' ? name : `${dir}/${name}`; }

/** 一次动作的结果，记着**是谁发起的**：它要落回那一栏脚下（上一版它是页面级一条 Alert，
 *  掉在视口外，于是有一格真缺陷混过了两轮评审）。 */
type Result = { side: Side; report: RunReport } | { side: Side; refusal: ShortNote };

/** 确认层开着的那一份。`make` 就是"再看一次"要调的那一句：第一次打开与「重新预览」走同一条路，
 *  所以清单与拒绝一定出自同一个入口、同一句话。 */
interface Layer {
  side: Side;
  make: () => Promise<BrowserPreview>;
  preview: BrowserPreview | null;
  /** 这一份是在删东西（页脚那颗按钮要说对动词），还是在搬东西。 */
  deletion: boolean;
  wholeTree: boolean;
  /** 非空 = 这一次是改名来的，撞名之后要能就地换一个名字再来一遍。 */
  renaming: { side: Side; src: string; typed: string } | null;
  /** token 已经被吃掉一次（动手前被拒也算）：这一份不能再按第二次。
   *  后台先消费凭证再拿锁，所以按第二次换来的不是同一个拒绝，是一句新的「不作数」。 */
  spent: boolean;
}

interface Naming { side: Side; kind: 'mkdir' | 'rename'; src: string; value: string }

/** 后台那两段的"没有那一句"。界面不许替它编一句备用文案（那是从"能不能"反推"为什么"）。 */
const EMPTY_NOTE: ShortNote = { short: '', detail: '' };

/**
 * 编排层：两栏的状态、跨栏的源（`picked`）、确认层与命名框都归这里。
 * 一栏长什么样在 `BrowserPane`，确认层长什么样在 `LayerConfirm` —— 这一面只决定"谁把什么交给谁"。
 */
export function BrowserPanel({ active, rootsRevision }: { active: boolean; rootsRevision: number }) {
  const { notification } = AntdApp.useApp();
  /** 与 `Panel.tsx` 那个同形状：标题是人话，正文才是原文（后台交出来的两段，见 `errNote`）。
   *  仍然走 `useApp()`，R57 那个 provider 形状没动。 */
  const say = useCallback((label: string, note: ShortNote) => {
    notification.error({
      message: label,
      description: noteDescription(note),
      duration: 10,
    });
  }, [notification]);
  const [refs, setRefs] = useState<RemoteRef[]>([]);
  // 取不到位置时那句要**留在屏幕上**并且给一条重试的路：这一面挂着之后只在挂载时问过一次的形状，
  // 冷启动那一下 rcd 还没起来，两个下拉框就会永远空着 —— 而"这台机器上没有位置"与"刚才没问到"
  // 在一条已经消失的 toast 之后长得一模一样（与 `listErrors` 同一族理由）。
  const [refsError, setRefsError] = useState<ShortNote | null>(null);
  // 那颗「重新取一次」在请求回来之前要按住：连点会攒出一把并发请求，而先发的失败可能
  // 后到 —— 已经问成功的结果又被旧错误盖回屏幕上。
  const [refsLoading, setRefsLoading] = useState(false);
  const [panes, setPanes] = useState<Record<Side, PaneState>>({ local: EMPTY_PANE, remote: EMPTY_PANE });
  /** 跨栏动作（上传到这里 / 移到这里）的源：操作员在某一栏点中的那一个文件。 */
  const [picked, setPicked] = useState<{ side: Side; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [layer, setLayer] = useState<Layer | null>(null);
  const [layerError, setLayerError] = useState<ShortNote | null>(null);
  const [naming, setNaming] = useState<Naming | null>(null);
  const [namingError, setNamingError] = useState<ShortNote | null>(null);
  const namingInput = useRef<InputRef>(null);
  // 一次列不出来、一次被拒，那句原因要**留在屏幕上**：那条 toast 十几秒就自己没了（`duration: 10`），
  // 而那时界面剩下的
  // 是一栏空的表 —— "这一层是空的"与"这一层列不出来"在只有一条 toast 的界面里长得一模一样。
  const [listErrors, setListErrors] = useState<Record<Side, ShortNote | null>>({ local: null, remote: null });
  // 动作跑完之后刷新两栏，用的是**当下**站的位置；回调里那份 `panes` 是这次点击开始时的旧副本。
  const [locations, setLocations] = useStoredJson('deck.browser', decodeBrowserLocations);
  const initialLocations = useRef<typeof locations | null>(locations);
  const panesRef = useRef(panes);
  const listRequests = useRef<Record<Side, number>>({ local: 0, remote: 0 });
  const refsRequest = useRef(0);

  const setPane = useCallback((side: Side, pane: PaneState) => {
    const next = { ...panesRef.current, [side]: pane };
    panesRef.current = next;
    setPanes(next);
  }, []);

  /** 动成了一次 = 上一次那句「没改成」就作废。少这一步，屏幕会在刚删完东西之后说什么都没改成。 */
  const commit = useCallback((side: Side, r: RunReport) => {
    setResult({ side, report: r });
  }, []);

  const refused = useCallback((side: Side, reason: ShortNote) => setResult({ side, refusal: reason }), []);

  /** 换位置 = 重新问一次那一层。列不出来要把原因留在原地，不许读成"这一层是空的"。 */
  const go = useCallback(async (side: Side, next: PaneState) => {
    const request = ++listRequests.current[side];
    const previous = panesRef.current[side];
    if (previous.fs !== next.fs || previous.prefix !== next.prefix) {
      setPicked((p) => p?.side === side ? null : p);
      setLocations((current) => ({ ...current, [side]: { fs: next.fs, prefix: next.prefix } }));
    }
    setPane(side, { ...next, listing: null });
    setListErrors((p) => ({ ...p, [side]: null }));
    if (next.fs === null || next.fs === '') return;
    try {
      const listing = await api.browserList(next.fs, next.prefix);
      if (request !== listRequests.current[side]) return;
      // 复制别的文件不会使当前选择失效。搬走、改名或删除后，以这次列出的文件为准。
      setPicked((p) => p?.side === side && !listing.entries.some((row) => !row.isDir && row.name === p.name) ? null : p);
      setPane(side, { ...next, listing });
    } catch (e) {
      if (request !== listRequests.current[side]) return;
      const note = errNote(e);
      setListErrors((p) => ({ ...p, [side]: note }));
      say(t('{0}那一栏列不出来', SIDE_TITLE[side]), note);
    }
  }, [say, setPane, setLocations]);

  const loadRefs = useCallback(async () => {
    const request = ++refsRequest.current;
    setRefsLoading(true);
    try {
      const roots = await api.browserRemotes();
      if (request !== refsRequest.current) return;
      setRefs(roots);
      setRefsError(null);
      const restored = initialLocations.current;
      initialLocations.current = null;
      for (const side of ['local', 'remote'] as const) {
        const previous = panesRef.current[side];
        const wanted = restored?.[side] ?? previous;
        const available = roots.filter((root) => root.isLocal === (side === 'local'));
        const next = available.some((root) => root.id === wanted.fs)
          ? wanted
          : { fs: side === 'local' ? available[0]?.id ?? null : null, prefix: '' };
        if (previous.fs !== next.fs || previous.prefix !== next.prefix) {
          void go(side, { ...next, listing: null });
        }
      }
    } catch (e) {
      if (request === refsRequest.current) setRefsError(errNote(e));
    } finally {
      if (request === refsRequest.current) setRefsLoading(false);
    }
  }, [go]);

  useEffect(() => { if (active) void loadRefs(); }, [active, loadRefs, rootsRevision]);

  /** 动过东西之后两栏都重新问一次：作废是后台的事，这里的清单只是它的一份副本。 */
  const reloadBoth = useCallback(async () => {
    const now = panesRef.current;
    await Promise.all([go('local', now.local), go('remote', now.remote)]);
  }, [go]);

  /** 不发凭证的动作（建目录、下载、上传）：跑完刷新两栏，结果落在那句报告里。 */
  const plain = useCallback(async (side: Side, label: string, fn: () => Promise<RunReport>) => {
    setBusy(true);
    try {
      commit(side, await fn());
      await reloadBoth();
    } catch (e) {
      // 后台那两段照原样交出去（短的那句给人看，原文挂在「为什么？」后面），并且留在那一栏脚下。
      const note = errNote(e);
      refused(side, note);
      say(t('{0}失败', t(label)), note);
    } finally {
      setBusy(false);
    }
  }, [commit, say, refused, reloadBoth]);

  /** 打开确认层。**拒绝也要开层**：层没打开时，那句拒绝落进一个没挂载的地方，等于没有拒绝。 */
  const openLayer = useCallback(async (side: Side, make: () => Promise<BrowserPreview>, deletion: boolean,
                                       renaming: { side: Side; src: string; typed: string } | null,
                                       wholeTree = false) => {
    setBusy(true);
    setLayerError(null);
    const base: Layer = { side, make, preview: null, deletion, wholeTree, renaming, spent: false };
    setLayer(base);
    try {
      const preview = await make();
      setLayer((current) => current === base ? { ...base, preview } : current);
    } catch (e) {
      setLayerError(errNote(e));
    } finally {
      setBusy(false);
    }
  }, []);

  const closeLayer = useCallback(() => {
    setLayer(null);
    setLayerError(null);
  }, []);

  /** 唯一的动手入口：交出去的是这一份预览的一次性 token（R78）。界面上没有第二条"直接删"的路。 */
  const confirmLayer = useCallback(async () => {
    const l = layer;
    if (l === null || l.preview === null) return;
    const p = l.preview;
    const side = l.side;
    setBusy(true);
    setLayerError(null);
    try {
      commit(side, await api.browserRun(p.token));
      closeLayer();
      await reloadBoth();
    } catch (e) {
      // **不关层**：那句拒绝要说在操作员正对着的这份清单上；撞名那一次还要能改名字再来一遍。
      // 但这份凭证确实已经交出去了（后台先消费再拿锁），所以那颗红按钮不再亮着。
      setLayer((l) => (l === null ? l : { ...l, spent: true }));
      const note = errNote(e);
      setLayerError(note);
      refused(side, note);
      await reloadBoth();
    } finally {
      setBusy(false);
    }
  }, [closeLayer, commit, layer, refused, reloadBoth]);

  const submitNaming = useCallback(async () => {
    const n = naming;
    if (n === null || busy) return;
    const pane = panes[n.side];
    const here = pane.fs;
    const value = n.value.trim();
    if (here === null) return;
    if (value === '') {
      // 空名字与"带 /"是同一类输入问题，走同一个出口（那只框下面已经有的错误槽）。
      // 以前这一支是**静默 return**：那颗「就这么定」灰着、一个字都不说，而带 / 那一档会说——
      // 同一个输入框两种待遇。`DESIGN.md` 那条"每个'点不动'都要读得出为什么"在这里的
      // 合法形状就是这个错误槽（判据在界面手里，所以句子也在界面手里，见 `plainNote` 那段）。
      setNamingError(plainNote('名字还是空的。'));
      return;
    }
    if (n.kind === 'mkdir' && value.includes('/')) {
      // 框里要的是一个目录名，不是一条路径：带 / 的写法会把东西建到别的那一层去，
      // 而下面那句回显说的是「建在这里」。明面那一格只留这七个字，条件走「为什么？」。
      setNamingError(plainNote('目录名里不要带 /', '要建在别的那一层，请先回到那一层再建。'));
      return;
    }
    setBusy(true);
    setNamingError(null);
    try {
      if (n.kind === 'mkdir') {
        commit(n.side, await api.browserMkdir(here, under(pane.prefix, value)));
        setNaming(null);
        await reloadBoth();
      } else {
        // 改名就是"换一个名字的**移动**"，所以它走凭证，不开第二条写路径（R78）。
        // 框里就是那个对象在这一侧根内的**完整相对名**：动最后一段就是就地改名，动前面几段
        // 就是搬去别的层（那也是一种移动，一样走凭证与撞名预检）。只填最后一段的话，
        // 清单里出现 `sub/c.webp` 时提交会算回同一个名字 —— 一次什么都不动的"成功"。
        const dst = value;
        if (dst === n.src) { setNamingError(plainNote('名字一个字都没变', '这一趟没有要动的东西。')); return; }
        setNaming(null);
        await openLayer(n.side, () => api.browserPreviewMove(here, n.src, here, dst), false,
          { side: n.side, src: n.src, typed: value });
      }
    } catch (e) {
      // 名字留在框里，改一改就能再来一次——那句拒绝要说在这儿，不能只飘一条 toast。
      setNamingError(errNote(e));
    } finally {
      setBusy(false);
    }
  }, [busy, commit, naming, openLayer, panes, reloadBoth]);

  /** 结果只回给发起它的那一栏。`hasList` 那一档不出现那两个数（把没核对过演成核对通过，
   *  是这一面最贵的一种说错话）；底色只读后台的 `agrees`，这里不比那两个数。 */
  const resultFor = (side: Side) => {
    if (result === null || result.side !== side) return null;
    if ('refusal' in result) {
      return { tone: 'refused' as const, title: t('操作未完成'), detail: <NoteLine note={result.refusal} />, logPath: '' };
    }
    const report = result.report;
    return {
      tone: report.agrees ? ('ok' as const) : ('pending' as const),
      // 口径表第一档：「做完了 · <动作>：<完整位置>」（设置面那条早照做了；`frontend_settings.rs`
      // 钉的是设置面，这一面以前漏了那一顶 —— 三档词表在 ResultDock 头上）。两个数没对上那一档
      // 不抢"做完了"这句：它由下面那半句去说，标题不替后台做判定。
      title: report.agrees
        ? t('做完了 · {0}：{1}', backendText(report.action), report.target)
        : `${backendText(report.action)}: ${report.target}`,
      detail: (
        <>
          {report.hasList && (
            <Typography.Text className="fs-note">{t('清单上') + ' '}{report.confirmed}{' ' + t('个，后台报做完') + ' '}{report.done}{' ' + t('个，')}{report.agrees ? t('两个数一致。') : t('两个数不一致——这一次以日志为准。')}
            </Typography.Text>
          )}
          {report.note !== '' && <div><Typography.Text className="fs-note">{backendText(report.note)}</Typography.Text></div>}
        </>
      ),
      logPath: report.logPath,
    };
  };

  // 刷新中或列举失败时保留选择，但等源文件所在的栏重新列出后才允许拿它执行操作。
  const selected = picked !== null && panes[picked.side].listing !== null ? picked : null;

  /** 一栏摆什么、点不动的那句原因、结果那一格——都在这里算好交下去：`BrowserPane` 不参与判定。 */
  const viewFor = (side: Side) => {
    const pane = panes[side];
    const far = panes[other(side)];
    const listing = pane.listing;
    const here = pane.fs;
    const ready = listing !== null && here !== null;
    // 每一颗按钮的"点不动"都要有一句原因（R54），而那些原因全是**这一面自己**的状态；
    // 清空那一颗例外：判定与句子都在后台一次算完（`clear_gates` 交出的两个字段）。
    // 灰读布尔、Tooltip 读句子，**两者互不推断** —— 从"能不能"反推"为什么"等于假设
    // "不能只可能是因为规则"，而根那一档同样是不能。
    // 落点那一侧必须**列得出来**：一栏标着「这一栏列不出来」的位置，不是一个能说清落点的位置。
    const farReady = far.listing !== null && far.fs !== null;
    const incoming = selected !== null && selected.side !== side ? selected : null;
    // 四句都是 `ShortNote`：明面那一格只放"去哪儿"，条件（列不列得出来）走 Tooltip 的第二个字。
    const hints = {
      download: ready && farReady ? EMPTY_NOTE
        : plainNote(t('先在「{0}」那一栏选个位置', SIDE_TITLE[other(side)]), t('那一栏要列得出东西，落点才说得清。')),
      push: incoming === null || !ready ? plainNote('先在对面那一栏点中一个文件') : EMPTY_NOTE,
      move: selected === null || !ready ? plainNote('先在任意一栏点中一个文件') : EMPTY_NOTE,
      visible: ready ? EMPTY_NOTE : plainNote('先选一个位置，等这一层列出东西'),
    };
    return {
      title: SIDE_TITLE[side],
      isRemote: side === 'remote',
      rootLabel: refs.find((r) => r.id === here)?.label ?? '',
      choices: refs.filter((r) => (side === 'local' ? r.isLocal : !r.isLocal))
        .map((r) => ({ label: r.label, value: r.id })),
      fs: pane.fs,
      prefix: pane.prefix,
      listing,
      listError: listErrors[side],
      busy,
      pickedName: selected !== null && selected.side === side ? selected.name : null,
      hints,
      // 点不动那两句原样交下去（两段都在后台拼好）；没选位置时它自己会空，界面上就不挂 Tooltip。
      clearNote: listing !== null && here !== null ? listing.clearNote : EMPTY_NOTE,
      clearBlocked: !ready || !listing.canClearPrefix,
      result: resultFor(side),
    };
  };

  /** 这一栏上的动作：全部在这里绑好 `side` 与落点，`BrowserPane` 只管叫谁。
   *  每个处理器里都**再判一次位置**：判据写在处理器里，不靠按钮今天恰好 `disabled` ——
   *  前者是结构上不给第二种答案的写法，后者只是这一面此刻给的保护。 */
  const actionsFor = (side: Side) => {
    const pane = panes[side];
    const far = panes[other(side)];
    const here = pane.fs;
    const srcPane = selected === null ? null : panes[selected.side].fs;
    const incoming = selected !== null && selected.side !== side ? selected : null;
    return {
      onSelectPosition: (fs: string) => {
        setPicked(null);
        void go(side, { fs, prefix: '', listing: null });
        // **联动**（2026-10-11）：在本地那一栏挑一个位置，云端**自动站到配对的那一头**。
        //
        // 为什么不是"两边各挑各的"：这一面开着是为了**比两边差在哪**，而"差在哪"只在
        // 「同一个位置的本地 ↔ 同一个位置的云端」这一对上才成立。两边各挑各的位置时屏幕
        // 并排着，可它们根本不在同一处 —— 看着是对比，其实摆在一起比的是两堆无关的东西。
        //
        // 配对关系读后台的 `RemoteRef.pairedWith`（由 `jobs.toml` 那两条算出来的），
        // 界面不自己猜"哪个本地像是配哪个远端"。没有配对（临时卡、单独加进来的远端）
        // 就**不动对面** —— 硬配一个比空着更坏。
        //
        // **只从本地那一侧联动**：反过来（先挑云端再挪本地）这时没有理由动本地 ——
        // 本地那栏往往已经站在操作员要看的那一处了。
        const mate = pairedRemote(fs);
        if (side === 'local' && mate != null && panesRef.current.remote.fs !== mate) {
          void go('remote', { ...EMPTY_PANE, fs: mate });
        }
      },
      onJump: (prefix: string) => {
        void go(side, { ...pane, prefix });
        const mate = pairedRemote(pane.fs);
        const paired = side === 'local' && mate != null
          && panesRef.current.remote.fs === mate;
        if (paired) { void go('remote', { ...panesRef.current.remote, prefix }); }
      },
      onEnter: (name: string) => {
        void go(side, { ...pane, prefix: name });
        // **导航也联动**：两边配着的时候，往里走一层要**两边一起走**。
        // 只动一边的话，走两层之后就站在不同的深度上了 —— 而"同一层的本地 vs 同一层的
        // 云端"才是能比的那一档。配着（对面那栏有位置且这一面是本地）才跟。
        const mate = pairedRemote(pane.fs);
        const paired = side === 'local' && mate != null
          && panesRef.current.remote.fs === mate;
        if (paired) { void go('remote', { ...panesRef.current.remote, prefix: name }); }
      },
      onPick: (name: string | null) => setPicked(name === null ? null : { side, name }),
      onMkdir: () => { setNamingError(null); setNaming({ side, kind: 'mkdir', src: '', value: '' }); },
      onRename: (row: BrowserEntry) => {
        setNamingError(null);
        setNaming({ side, kind: 'rename', src: row.name, value: row.name });
      },
      onPush: () => {
        if (here === null || incoming === null || srcPane === null) return;
        const drop = under(pane.prefix, baseName(incoming.name));
        void plain(side, '上传到这里', () => api.browserCopy(srcPane, incoming.name, here, drop));
      },
      onMoveHere: () => {
        if (here === null || selected === null || srcPane === null) return;
        const drop = under(pane.prefix, baseName(selected.name));
        void openLayer(side, () => api.browserPreviewMove(srcPane, selected.name, here, drop), false, null);
      },
      onDownload: (row: BrowserEntry) => {
        const there = far.fs;
        if (here === null || there === null || far.listing === null) return;
        const drop = under(far.prefix, baseName(row.name));
        void plain(side, '下载', () => api.browserCopy(here, row.name, there, drop));
      },
      onDeleteOne: (row: BrowserEntry) => {
        if (here === null) return;
        void openLayer(side, () => api.browserPreviewDelete(here, pane.prefix, [row.name]), true, null);
      },
      onDeleteVisible: () => {
        if (here === null || pane.listing === null) return;
        void openLayer(side, () => api.browserPreviewDelete(here, pane.prefix, []), true, null);
      },
      onPurge: () => {
        if (here === null || pane.listing === null || !pane.listing.canClearPrefix) return;
        void openLayer(side, () => api.browserPreviewPurge(here, pane.prefix), true, null, true);
      },
      onRmdir: (row: BrowserEntry) => {
        if (here === null) return;
        // 也走确认层：删空目录以前是"点一下就删"，那是这一面上唯一一条不经过清单与凭证的
        // 删除路径（R78 那句话在它身上是假的）。空不空由后台在发凭证之前判，非空根本发不出来。
        void openLayer(side, () => api.browserPreviewRmdir(here, row.name), true, null);
      },
    };
  };

  const p = layer?.preview ?? null;
  // 「和云端比一比」那枚按钮的落点：第一个远端。后台已经把"列桶根对某些钥匙不存在"
  // 那一档挡在候选之外了（`browser_remotes` 的注释里记着那次实测），所以这里挑第一个即可。
  const firstRemote = refs.find((r) => !r.isLocal);
  function pairedRemote(localId: string | null): string | undefined {
    const mate = refs.find((r) => r.isLocal && r.id === localId)?.pairedWith;
    return refs.find((r) => !r.isLocal && r.id === mate)?.id;
  }

  /**
   * **单边 = 翻图，比对 = 并排**（2026-10-11 定下的形状）。
   *
   * 这一面开着多数时候是为了**翻本地那堆图片**，不是为了搬东西。所以没进比对时
   * 本地那一栏是 `compact`：只留导航与看图，那一排「新建目录 / 上传到这里 / 移到这里 /
   * 删掉这一层看到的 N 个 / 清空这一层」收进一个折叠 —— 翻图时一个都用不上，
   * 却占了半屏。进了比对才放出来（那是搬东西的场合，那些动作正是那时才有用）。
   *
   * 判据只问"进没进比对"这一件事，不问别的 —— 免得"翻图"与"没有可操作对象"
   * 两种情形长出两套不同的收法。
   */
  const comparing = panes.remote.fs !== null;
  // 零任务家：左列只剩远端候选（或什么都没有），本地那一栏没有可站的位置。
  // 这一面不能只显示一张空下拉 —— 用户需要知道**去哪儿建**一个本地位置。
  const noLocal = !refsLoading && refsError === null && !refs.some((r) => r.isLocal);

  return (
    <Space orientation="vertical" size={12} style={{ width: '100%' }}>
      <div className="workspace-heading">
        <h1 className="workspace-title">{comparing ? t('本地与远端对照') : t('浏览本地文件')}</h1>
        {!comparing ? (
          // 点不动也要说得出为什么：没有远端位置时那颗是灰的，而屏上刚说过"看本地"，
          // 两句之间缺的就是"那为什么比不了"。句子是这一面自己判的（候选名单在手里），
          // 所以走 `plainNote`，不是替后台编备用文案。
          <LockHint title={noteTip(firstRemote === undefined
            ? plainNote('这台机器上还没有远端位置')
            : (busy ? plainNote('上一件事还没跑完') : EMPTY_NOTE))}>
            <Button style={firstRemote === undefined || busy ? HIT_OFF : undefined}
              disabled={firstRemote === undefined || busy}
              onClick={() => {
                // 进比对时**云端站到本地这一栏配对的那一头**（不是随便挑一个远端）——
                // 这一面存在的意义就是比同一个位置的两面，随便挑一个远端等于把要比的两堆
                // 放到一起，让人以为那就是结果。
                // **前缀也要带上**：本地已经进到 `photos/` 而云端回根，两栏就不是同一层了；
                // 屏上那句「左右是同一个位置的两面」会变成一句假话。没有配对时也一样带前缀：
                // 至少两边说的是同一个深度，"那一层有没有这个子目录"才是能看的读法。
                const mate = pairedRemote(panes.local.fs);
                void go('remote', {
                  ...EMPTY_PANE,
                  fs: mate ?? firstRemote?.id ?? '',
                  prefix: panes.local.prefix,
                });
              }}>{t('和云端比一比')}</Button>
          </LockHint>
        ) : (
          <Button onClick={() => void go('remote', { ...EMPTY_PANE, fs: null })}>{t('不比了，回去看本地')}</Button>
        )}
      </div>
      {refsError !== null && (
        <Alert showIcon type="error" title={t('取不到可以打开的位置')} description={
          <Space orientation="vertical" size={4}>
            <NoteLine note={refsError} />
            <Button size="small" disabled={refsLoading} onClick={loadRefs}>{t('重新取一次')}</Button>
          </Space>
        } />
      )}
      {noLocal && (
        <Alert showIcon type="info" title={t('还没有本地位置')} description={t('先到「文件任务」点「添加位置配对」指一个本地目录，或到「设置」里「任务 → 新加一条」；之后这里才能翻本地文件。')} />
      )}
      {/* **单边占满整宽，进比对才并排**（2026-10-11）。
           这一面开着多数时候不是为了比，是为了翻本地那堆图。半宽的网格每行只放得下
           三四张，看下去要横着拖好几回；满宽能多看一倍的图，而"多看几张"正是翻文件夹的目的。
           比对是**按了上面那颗按钮**才进来的可选动作，不是打开就摆在眼前的两栏。

           `compact` 也只在单边时给：翻图时那族"动文件"的动作一个都用不上，占着半屏；
           进了比对才是搬东西的场合，那些动作正是那时才有用。 */}
      <div className="browser-panes">
        <div className="surface browser-pane">
          <BrowserPane {...viewFor('local')} {...actionsFor('local')}
            wide={!comparing} compact={!comparing} />
        </div>
        {comparing && (
          <div className="surface browser-pane">
            <BrowserPane {...viewFor('remote')} {...actionsFor('remote')} />
          </div>
        )}
      </div>

      <LayerConfirm
        open={layer !== null}
        busy={busy}
        preview={p}
        deletion={layer?.deletion ?? true}
        wholeTree={layer?.wholeTree ?? false}
        canRenameAgain={(layer?.renaming ?? null) !== null}
        spent={layer?.spent ?? false}
        error={layerError}
        onRepreview={() => { if (layer) void openLayer(layer.side, layer.make, layer.deletion, layer.renaming, layer.wholeTree); }}
        onCancel={closeLayer}
        onConfirm={() => void confirmLayer()}
        onRenameAgain={() => {
          const r = layer?.renaming ?? null;
          if (r === null) return;
          // 那句拒绝带进下一个框里：换了名字也要看得见上一句为什么没过。
          // 位置信息原样带回去，名字留着让人改。
          setNaming({ side: r.side, kind: 'rename', src: r.src, value: r.typed });
          setNamingError(layerError);
          closeLayer();
        }}
      />

      <Modal open={naming !== null} width={480} title={naming?.kind === 'mkdir' ? t('新建目录') : t('改名')}
        afterOpenChange={(open) => { if (open) namingInput.current?.focus(); }}
        onCancel={() => setNaming(null)} onOk={() => void submitNaming()}
        okText={t('就这么定')} cancelText={t('取消')}
        okButtonProps={{ disabled: busy || (naming?.value.trim() ?? '') === '' }}>
        <Space orientation="vertical" size={8} style={{ width: '100%' }}>
          <Input ref={namingInput} dir="auto" value={naming?.value ?? ''} aria-label={naming?.kind === 'mkdir' ? t('新目录的名字') : t('新名字')}
            placeholder={naming?.kind === 'mkdir' ? t('新目录的名字') : t('新名字')}
            onChange={(e) => setNaming((n) => (n ? { ...n, value: e.target.value } : n))}
            onPressEnter={(event) => {
              if (!event.nativeEvent.isComposing) void submitNaming();
            }} />
          {/* 回显分两条：建目录那句说的就是**落点**，名字空着它也成立；改名那句是
              `旧名字 → 新名字`，新名字还没填就摆出一个空尾巴（`a.webp → `）是在骗人，
              所以那一整句等到有值才出现。 */}
          {naming && naming.kind === 'mkdir' && (
            <Typography.Text type="secondary" className="fs-note">{t('新目录落在：')}{panes[naming.side].listing?.path ?? t('（还没选位置）')}
            </Typography.Text>
          )}
          {naming && naming.kind === 'rename' && naming.value.trim() !== '' && (
            <Typography.Text type="secondary" className="fs-note">{t('名字就是它在这一侧里的位置：')}{naming.src} → {naming.value}
            </Typography.Text>
          )}
          {namingError && <Alert type="error" showIcon title={t('没改成')} description={<NoteLine note={namingError} />} />}
        </Space>
      </Modal>
    </Space>
  );
}
