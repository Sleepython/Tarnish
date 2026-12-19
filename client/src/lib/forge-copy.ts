import type { ForgeStage } from '../../../server/src/stores/types'

// All user-facing forge status copy lives here; SSE still controls the steps.
export const forgeCopy = {
  labels: { search: '查找词语依据', 'select-back': '选定译词', analysis: '比较两面的意义', magic: '刻入魔法' },
  running: {
    search: '正在查找词语依据',
    'select-back': '正在选择最贴切的译词',
    analysis: '正在比较两面的意义',
    magic: '正在把遗失的意思刻成魔法',
  },
  dictionarySearch: '正在翻词典，寻找词义线索',
  queuePrefix: '刻银师手速有限，前面还有',
  queueSuffix: '位',
  retry: '正在换一位刻银师重试',
  complete: '锵锵，银条刻好了',
  idle: '刻银师在等一个词',
  progressLabel: '刻银进度',
  duration: '通常需要 15–25 秒',
  elapsedPrefix: '已等待',
  elapsedSuffix: '秒',
  searchResult: (count: number) => `找到 ${count} 条参考语料`,
  analysisResult: (count: number) => `${count} 层丢失的意义`,
  magicResult: '魔法已刻好',
  view: '↓查看',
  viewAnalysis: '查看丢失的意义',
  viewMagic: '查看魔法效果',
} as const

export function forgeStepCopy(step: ForgeStage, current: ForgeStage, completed: readonly ForgeStage[], queued: boolean, dictionary = false) {
  if (queued || step !== current || completed.includes(step)) return forgeCopy.labels[step]
  return step === 'search' && dictionary ? forgeCopy.dictionarySearch : forgeCopy.running[step]
}
