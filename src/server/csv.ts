import { activityLabel } from '../shared/domain.ts';
import type { StatsGroup, StatsResponse } from '../shared/types.ts';

function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  // 防止表格软件把用户填写的名称当作公式执行。
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) {
    return `"${text.replaceAll('"', '""')}"`;
  }
  return text;
}

function groupContext(group: StatsGroup): {
  scene: string;
  mode: string;
  floorStart: string;
  floorEnd: string;
  loadout: string;
  panelValue: number | '';
  dropRate: number | '';
} {
  const base =
    group.activity === 'hunt'
      ? {
        scene: group.sceneName ?? '',
        mode: group.modeName ?? '',
        floorStart: '',
        floorEnd: '',
      }
      : {
        scene: '',
        mode: '',
        floorStart: group.floorStart?.toString() ?? '',
        floorEnd: group.floorEnd?.toString() ?? '',
      };
  return {
    ...base,
    loadout: group.loadout?.name ?? '',
    panelValue: group.loadout?.panelValue ?? '',
    dropRate:
      group.loadout?.dropRateBp === null ||
      group.loadout?.dropRateBp === undefined
        ? ''
        : group.loadout.dropRateBp / 100,
  };
}

export function statsToCsv(stats: StatsResponse): string {
  if (stats.timeGrouping !== 'none') {
    const groupingLabel =
      stats.timeGrouping === 'day' && stats.timeGranularity === 'hour'
        ? '按天·按小时'
        : stats.timeGrouping === 'day' && stats.timeGranularity === 'count'
          ? `按次数·每${stats.countBucketSize}次`
          : stats.timeGrouping === 'day'
            ? '按天'
            : stats.timeGrouping === 'week'
              ? '按周'
              : '按月';
    const timeHeader = [
      '时间分组',
      '时间段',
      '物品',
      '数量',
      '已记录局数',
      '统计局数',
      '记录有效秒数',
      '每分钟均产',
      '均产小数位',
      '击杀总数',
      '击杀已记录局数',
      '每分钟击杀',
    ];
    const timeRows: (string | number | null)[][] = [timeHeader];
    for (const group of stats.timeGroups) {
      for (const resource of group.resources) {
        timeRows.push([
          groupingLabel,
          group.label,
          resource.name,
          resource.quantity,
          resource.recordedCount,
          resource.runCount,
          resource.usedEffectiveSeconds,
          resource.rate,
          stats.precision,
          group.killsTotal,
          group.killsRecordedCount,
          group.killsRate,
        ]);
      }
    }
    return `\uFEFF${timeRows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
  }

  const header = [
    '活动',
    '场景',
    '模式',
    '起始层',
    '结束层',
    '装备方案',
    '面板(M)',
    '掉率(%)',
    '物品',
    '数量',
    '已记录局数',
    '统计局数',
    '记录有效秒数',
    '每分钟均产',
    '均产小数位',
    '击杀总数',
    '击杀已记录局数',
    '每分钟击杀',
  ];
  const rows: (string | number | null)[][] = [header];

  for (const group of stats.groups) {
    const context = groupContext(group);
    for (const resource of group.resources) {
      rows.push([
        activityLabel(group.activity),
        context.scene,
        context.mode,
        context.floorStart,
        context.floorEnd,
        context.loadout,
        context.panelValue,
        context.dropRate,
        resource.name,
        resource.quantity,
        resource.recordedCount,
        resource.runCount,
        resource.usedEffectiveSeconds,
        resource.rate,
        stats.precision,
        group.killsTotal,
        group.killsRecordedCount,
        group.killsRate,
      ]);
    }
  }

  return `\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}
