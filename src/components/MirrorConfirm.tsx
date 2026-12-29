import { t, backendText } from '../i18n';
import { Alert, Button, Modal, Space, Table, Typography } from 'antd';

import { NoteLine } from './NoteLine';

import type { JobView, PreviewView, ShortNote, TaskState } from '../types';

/** src 是本地目录 = 以本地为主（删云端多余的）；src 是 remote = 以云端为主（删本地多余的）。
 *  判据来自后台：`JobView.srcIsLocal` 是 Rust 的 `endpoint_of` 算好后带上线的字段，这里不许
 *  再拿正则认一遍端点（裁定 R69）——自己判的那份会把 UNC、盘符相对路径认成本地以外的东西，
 *  而前提是"云端是全集"的那句话配上的内核其实在删云端多余的对象。 */
function localWins(job: JobView): boolean {
  return job.srcIsLocal;
}

/** 显示预算：确认层里**每一页**列这么多名字（spec §4.1 第 2 步）。
 *  列不全是**显示**的限制，不是省略证据——所以这是分页的页数，不是截断的口子：
 *  剩下的名字翻页就在这一层里看得见，不必关掉这层去别处找。 */
const LIST_BUDGET = 20;

/**
 * 对齐的确认层（spec §4.1 第 2 步）。它只在该任务预览过之后有内容可显示。
 *
 * 两条批准的路：
 *  · 默认这一条**不带名单** —— 凭证出自 `confirm_mirror`，动手那一刻列出来的就是准，
 *    守这一趟的是"占比过半"与"这一侧空着"那两道拒绝；
 *  · 点过「生成删除清单」再批的那一条带着名单，凭证出自 `preview_mirror`，后台拿到锁之后
 *    会重列一次并**逐条比对**，对不上就不动手。
 *  上面那句"这里显示的清单可能已经过期"只适用于第二条，而它必须写在界面上 ——
 *  它是"你看到的就是被删的"那个担保的全部内容，也是它唯一的来源。
 */
export function MirrorConfirm(props: {
  job: JobView;
  preview: PreviewView | null;
  loading: boolean;
  executing: boolean;
  phase?: Extract<TaskState, { state: 'running' }>['phase'];
  error: ShortNote | null;
  /** 这一份凭证是否已经交出去过（后台取走即消费，而且排在复核之前）。
   *  与浏览器那一层同一档：层不关、清单留着让人对着看，但那颗红的不亮着。 */
  spent: boolean;
  onCancel: () => void;
  onPreview: (id: string) => void;
  /** `token` 为 `null` 说的是「没看过逐条名单，批的是这一趟」——那种凭证要现登记，
   *  所以这一步交给外面去拿（发起点只有一处，话术也就只有一处）。 */
  onConfirm: (id: string, token: string | null) => void;
}) {
  const { job, preview, loading, executing, phase, error, spent } = props;
  // 前提按方向分叉（R60）：哪一侧是全集，被删掉的就是另一侧多出来的东西。
  // 这两句各钉一条证人（src-tauri/tests/frontend_copy.rs），改文案就红——合成一句就有一个方向在骗人。
  const premise = localWins(job)
    ? t('本地是全集：云端那些本地没有的对象会被删掉。如果你直接往云上传过图，先跑一次下载把本地补全，再对齐。')
    : t('云端是全集：本地那些云端没有的文件会被删掉。这批如果还没上传，先跑一次上传，再对齐。');
  // 这一层以前只说"拿走"，没说这一趟**同时**会把缺的那一批补上/拿下 —— 于是它读起来像"这一档只能删东西"。
  // 操作员照着这个读就不按红色的那颗：`r2-mirror-local-wins` 两遍试跑、零次真跑（日志全是 `dry_run=true`），
  // 该上传的 17 个一直没上去。这句里一个数字都不写：它是"还没清单"那一档也说得出的话。
  // 红色的那颗现在带两个数（`doomedCount` 与 `pending` 都读后台交出来的，界面不自己减），
  // 因为按下去之前那一刻，人要看的就是"这一趟两头各动多少"。
  const alsoMoves = localWins(job)
    ? t('这一趟按对齐跑：不只拿走云端多余的那些，也会把本地有、云端没有的那批补上去；两边都有但内容不一样的，会用本地那份换掉云端原有的。')
    : t('这一趟按对齐跑：不只拿走本地多余的那些，也会把云端有、本地没有的那批拿下来；两边都有但内容不一样的，会用云端那份换掉本地原有的。');
  const doomed = preview?.doomed ?? [];

  return (
    <Modal open width={720}
      title={preview ? t('会删掉 {0} 个（目标端共 {1} 个）', preview.doomedCount, preview.dstCount) : t('确认单向同步')}
      onCancel={props.onCancel}
      footer={[
        <Button key="again" onClick={() => props.onPreview(job.id)} loading={loading && !executing} disabled={executing}>{t('生成删除清单')}</Button>,
        <Button key="cancel" onClick={props.onCancel}>{executing ? t('返回运行结果') : t('取消')}</Button>,
        <Button key="go" danger type="primary"
          disabled={loading || spent}
          onClick={() => props.onConfirm(job.id, preview?.token ?? null)}>
          {/* 三档话各说各的（默认那一档是"没有名单"）：
              · 没看过名单 —— 批的是**这一趟**，数还没列，所以这里**不编一个数**；
              · 看过名单 —— 说得出删多少、补多少，那颗红的亮着就是在说"这些名字我看过"；
              · 名单是空的 —— 照它跑一次，它同样要先过动手前那两道拒绝。
              两种授权消费后都需要新的预览才能重试。
              两趟等待（列清单 / 按下去之后后台重列比对）都在这颗上说话：以前列举途中它写着
              「还没清单，先生成删除清单」，等于人家正在算的时候叫他再去按一颗。 */}
          {loading ? phase === 'deleting' ? t('正在处理删除清单…')
            : phase === 'transferring' ? t('正在复制文件…') : t('正在核对清单…')
            : spent ? t('清单已经交出去了，请重新生成删除清单')
            : !preview ? t('核对后开始同步')
            : preview.doomedCount === 0 ? t('开始同步（删除 0 个文件）')
            // 那个数读后台交出来的 `doomedCount`，不读数组长度：确认层显示上是按页截的，
            // 而"删这 N 个"说的是后台动手时要核对的那一整份（数行数归界面就是第二份口径）。
            : t('删这 {0} 个', preview.doomedCount)
              + (preview.pending > 0 ? t('，补上那 {0} 个', preview.pending) : '')}
        </Button>,
      ]}
    >
      <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
        {/* 那两条完整位置必须由这一层**自己**说出来：左列现在一张卡是一对位置、方向是卡上的一格选择，
            旧形状里"这一行脚下那一句 `src → dst`"没有了 —— 而按红色那颗之前，这是最后一处
            能看见"动的到底是哪两棵树、修剪的是哪一侧"的地方（换成选择框之后更要看得见）。
            顺序读的是后台那条不变量（对齐的 src 是全集、dst 是被修剪的那一侧），不在这里再判一次方向：
            那一判就是第二份口径，而它漂开的那一次正好删掉没人看过的那一侧。 */}
        <Alert type="warning" showIcon title={t('这一步不可撤销')}
          description={<Space orientation="vertical" size={2} style={{ width: '100%' }}>
            <Typography.Text>
              {/* 这一句只报**动的哪两棵树**。它原来尾巴上还挂着「多出来的删掉，缺的补上」，
                  而那正是下面两句各说一遍的事 —— 同一层里同一件话说三遍，
                  读者只会怀疑这三遍说的是三件不同的事（DESIGN 文案第 1 条）。 */}
              {t('这一趟把 {0} 修剪成 {1} 那样。', job.dst, job.src)}
            </Typography.Text>
            <Typography.Text>{premise}</Typography.Text>
            <Typography.Text>{alsoMoves}</Typography.Text>
          </Space>} />
        <Alert type="info" showIcon
          title={preview
            // 占比原样带着后台给的那一串（"3/4"）：这里一除，判据就变成界面解释的了（R29 同一条口径）。
            // 「那条线是假设值（偏保守）」这一句整段撤了：DESIGN 的 Do's/Don'ts 点名的就是这一类
            // ——它说的是"我们还没量"，操作员对它做不了任何事。留下来的那半句是可行动的：
            // 挡不挡由那一趟自己说，而不是让人去猜那条线画得准不准。
            // 同一族的另一层（`LayerConfirm`）早就只说"照实报，它不是放行或挡住的依据"。
            ? t('这次要删的占比 {0}。达到一半就会被挡下，后台会说原因。', preview.doomedRatio)
            : t('达到一半就会被挡下，后台会说原因。')} />
        {error && <Alert type="error" showIcon title={t('同步未完成')} description={<NoteLine note={error} />} />}
        {!preview && (
          // 这一档必须自己把"你批的是什么"说完：没有名单不等于没有担保 ——
          // 动手前那两道拒绝（占比过半 / 这一侧空着）照旧在，而想看逐条名字有一条现成的路。
          // 「会传 / 会删 / 其中会被换掉」这几个数都读后台摘要那一份（界面不自己减）。
          // 但措辞是**后果口径**而不是统计口径 —— 这一层是全app最要紧的一刻（"按下去就要删东西"），
          // 而「云端多余」在这个位置上恰恰是**要删掉的那些**，用中性词说它等于把最重的那件事说轻了。
          // 卡面上那一格（`JobListView` 的 `summaryLine`）已经是这个口径，两处说同一件事用同一个词。
          <Alert type="info" showIcon title={t('这一趟还没列逐条名单')}
            description={<Space orientation="vertical" size={2} style={{ width: '100%' }}>
              <Typography.Text>{t('确认后先复核这两个位置。复制成功后才会逐个删除清单里的文件。空目录会保留。')}</Typography.Text>
              <Typography.Text type="secondary">
                {job.lastSummary
                  ? t('上次核对：会传 {0} 个 · 会删\n                    {1} 个', job.lastSummary.willUpload, job.lastSummary.dstIsLocal ? job.lastSummary.pendingUpload : job.lastSummary.orphans)
                    + t(' · {0} 算的', backendText(job.lastSummary.measuredAt))
                  : t('要先看逐条名字，点「生成删除清单」。')}
              </Typography.Text>
              {job.lastSummary !== null && job.lastSummary.replaces > 0 && (
                <Typography.Text type="secondary">{t('其中') + ' '}{job.lastSummary.replaces}{' ' + t('个两边都有，目标端那份会被这一趟换掉。')}</Typography.Text>
              )}
            </Space>} />
        )}
        {preview && preview.doomedCount === 0 && (
          <Alert type="success" showIcon title={t('这份清单没有要删除的文件。')} />
        )}
        {preview && doomed.length > 0 && (
          // 分页列全，而不是"截断 + 其余去日志"：每一个名字都要在这层里**够得着**。
          // 旧写法只列前 20 行，剩下的人被指去右列「日志」那一段——而此刻模态正盖在上面，
          // 要看就得先关掉这层、先放弃眼前这份清单；那一面以前还不说日志文件叫什么。
          // 浏览器那一层（`LayerConfirm`）头上写的就是同一仓的口径：那是 spec §9 点名不要的
          // 半截操作。这里一直是那个反面，现在两边同一形状（antd 的标准 `Table` + 分页）。
          <Table size="small" rowKey={(k) => k}
            dataSource={doomed}
            pagination={{ pageSize: LIST_BUDGET, hideOnSinglePage: true }}
            columns={[{
              title: t('这些名字就是要删的那些（共 {0} 个，每页列 {1} 个）', preview.doomedCount, LIST_BUDGET),
              dataIndex: undefined, key: 'name',
              render: (_: unknown, k: string) => <Typography.Text code className="fs-code">{k}</Typography.Text>,
            }]}
          />
        )}
        {/* 「动手前会再核对一次」这一句两个分支都要说，但**各说一次**：
            有名单那一支说的是"跟眼前这份逐条比对，对不上就不动"（这一层之外没人知道那份清单长什么样）；
            没名单那一支说的"按下去之后先各列一遍 + 那两道拒绝"已经在上那条 alert 里逐字说过了，
            这里再复述一遍就是同一层里说两遍（DESIGN 文案第 1 条）。所以这一支不再摆第二句。 */}
        {preview && (
          <Typography.Text type="secondary">{t('确认之后后台会重新列一遍并逐条比对，跟这份对不上就不会动手。复制成功后才删这份清单里的文件，空目录会保留。')}</Typography.Text>
        )}
      </Space>
    </Modal>
  );
}
