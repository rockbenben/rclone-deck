import { t, backendText } from '../i18n';
import { Alert, Button, Space, Table, Typography } from 'antd';

import { HIT_OFF, LockHint } from './LockHint';
import { NoteLine } from './NoteLine';

import { formatCount } from '../format';
import { KIND_LABEL } from '../types';
import type { GateReport, JobKind } from '../types';

export function GatePanel({
  report, running, off, lockHint, onRun, jobKind,
}: {
  report: GateReport | null;
  running: boolean;
  /** 这一对目录正被别的任务占着（后台交的数据）。以前这一段不认它：那颗按钮亮着，
   *  点下去必然吃一条拒绝，而卡上同一颗是灰的、还写着「正在写这棵目录树：谁」。 */
  off: boolean;
  lockHint: string | null;
  onRun: () => void;
  /** 右列这一格现在说的是哪条任务。对账任务与复制/对齐任务是**分开的两类**：
   *  `run_gate` 只认 `kind = gate`，在一条复制任务上摆「检查目标缺少的文件名」等于摆一颗必然被拒的按钮。 */
  jobKind: JobKind;
}) {
  // **这一格不是对账任务时不摆那颗按钮**（2026-10-24 用户实测：按下去只说「这是复制任务」）。
  // 对账任务在左列下面单独一行；要新建一条到设置里「新加一条」。这段话说的是去处，不是拒绝。
  if (jobKind !== 'gate') {
    return (
      <NoteLine note={{
        local: true, short: t('这一条是{0}任务，不是对账任务。', KIND_LABEL[jobKind]),
        detail: t('对账要用单独建的「对账」任务：在左列下面选那一条，或到「设置」里的「任务」新加一条。')
          + t('这一页现在没有可以按的对账动作。'),
      }} />
    );
  }
  // **结论**只从 Rust 给的 verdict 读，不从 `missing.length` 反推 —— 空集是第三种状态，
  // 「一个都没缺」和「没得比」必须长得不一样（裁定 R29）。
  // 同样不许在这里补一个 `report.expectedCount === 0` 的判断（裁定 R56 item 1）：
  // 「桶里也有东西没扫到」这一档的判归 Rust 所有，判定必须作为数据走出去，不是让界面再算一遍。
  const passed = report?.verdict === 'pass';
  const noBasis = report?.verdict === 'empty_basis';

  return (
    <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
      <Space wrap>
        <LockHint title={lockHint}>
          <Button type="primary" loading={running} disabled={off}
            style={off ? HIT_OFF : undefined} onClick={onRun}>{t('检查目标缺少的文件名')}</Button>
        </LockHint>
        {report && (
          <Typography.Text type="secondary">{t('应有') + ' '}{formatCount(report.expectedCount)}{' ' + t('个，实际') + ' '}{formatCount(report.actualCount)}{' ' + t('个 ·') + ' '}{backendText(report.measuredAt)}{' ' + t('查的')}</Typography.Text>
        )}
      </Space>

      {!report && !running && (
        <NoteLine note={{
          local: true, short: t('暂无对账结果。'),
          detail: t('点「检查目标缺少的文件名」可重新核对。'),
        }} />
      )}

      {report && (
        <Alert
          type={passed ? 'success' : noBasis ? 'warning' : 'error'}
          showIcon
          title={passed
            ? t('应有对象齐全')
            : noBasis
              ? t('没得比')
              : t('目标缺少 {0} 个对象', formatCount(report.missing.length))}
          description={noBasis
            ? t('源目录没有可用于对账的条目。请检查源目录和忽略规则。')
            : undefined}
        />
      )}

      {report && report.missing.length > 0 && (
        <Table
          size="small"
          pagination={{ pageSize: 20, showSizeChanger: false, hideOnSinglePage: true }}
          dataSource={report.missing.map((k) => ({ key: k }))}
          columns={[{ title: t('缺这个对象'), dataIndex: 'key' }]}
        />
      )}

      {report && report.caseConflicts.length > 0 && (
        <Alert
          type="warning"
          showIcon
          title={t('有几组文件名只差大小写')}
          description={
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {report.caseConflicts.map((g) => (
                <li key={g.join('|')}>{g.join('  ↔  ')}</li>
              ))}
            </ul>
          }
        />
      )}
    </Space>
  );
}
