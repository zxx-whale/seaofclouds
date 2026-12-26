import type { OutputLocale, PlanDto } from '../../shared/types'

export type DemandPhase = 'plan' | 'execute' | 'verify'
export type Phase = DemandPhase | 'doc'

export function buildDocPrompt(locale: OutputLocale, context: {
  requirement: string; title: string; stepTitle?: string; instruction?: string
  priorOutputs?: { title: string; output: string }[]; attempt: number
}) {
  const instruction = locale === 'zh-CN'
    ? '只读分析项目，禁止写入或运行命令。请用简体中文输出一份 Markdown 文档，不输出 JSON。'
    : 'Inspect the project read-only. Do not write files or run commands. Output one Markdown document in English. Do not output JSON.'
  return ['[OUTPUT_LOCALE=' + locale + ']', '[PHASE=doc]', instruction, JSON.stringify(context)].join('\n')
}
const instructions = {
  'zh-CN': {
    language: '标题、方案、验收标准及报告使用简体中文。保留用户原文、代码标识符、路径和命令，不要翻译。',
    plan: '只读分析项目，结合需求和反馈拟定简短标题、方案及可验证的标准。禁止写入或运行命令。',
    execute: '按已批准方案逐步执行并简述进度，不提交 Git。被拒绝的操作直接跳过，禁止换方式重试。',
    verify: '只读逐条验收，不改文件、不执行命令。每项引用原 id，给出证据，无法验证按 FAIL 处理。',
    images: '需求附有截图，图片文件的绝对路径位于 context.images 中。请按阶段要求参考这些截图。',
    format: '只输出符合以下结构的 JSON，不要解释。若附有上次无效输出，请修正格式。',
  },
  'en-US': {
    language: 'Use English for the title, plan, acceptance criteria and report. Do not translate original user text, code identifiers, paths or commands.',
    plan: 'Inspect the project read-only. Propose a concise title, plan and testable criteria using the requirement and feedback. No writes or commands.',
    execute: 'Follow the approved plan and describe progress. Do not commit. Skip denied operations without trying alternatives.',
    verify: 'Verify each criterion read-only. No writes or commands. Use the original IDs, cite evidence and mark unverifiable items FAIL.',
    images: 'Screenshots are attached to the demand. Their absolute file paths are listed in context.images. Refer to them as appropriate for this phase.',
    format: 'Output only JSON matching this structure. Correct the format if a previous invalid response is attached.',
  },
}
const formats = {
  plan: '{"title":"...","summary":"...","content_md":"...","steps":[{"title":"...","detail":"..."}],"acceptance":[{"id":"1","text":"..."}],"risks":[]}',
  verify: '{"overall":"PASS|FAIL","items":[{"criterionId":"1","result":"PASS|FAIL","evidence":"..."}],"raw_text":"..."}',
}
export interface PromptContext {
  requirement: string
  outputDir?: string
  plan?: PlanDto
  feedback?: string | null
  description?: string
  techStack?: string
  ignoreDirs?: string[]
  images?: string[]
  invalidOutput?: string
}

/** 指令与输入分开，语言由阶段开始时的快照决定。 */
export function buildPrompt(phase: DemandPhase, locale: OutputLocale, context: PromptContext) {
  const t = instructions[locale]
  const lines = ['[OUTPUT_LOCALE=' + locale + ']', '[PHASE=' + phase + ']', t.language, t[phase]]
  if (context.outputDir) lines.push(locale === 'zh-CN'
    ? '产物保存到 context.outputDir 指定的目录。项目工作目录、变更收集与回滚范围仍为项目根目录。'
    : 'Save artifacts in context.outputDir. The working directory, change collection and rollback scope remain the project root.')
  if (context.images?.length) lines.push(t.images)
  if (phase !== 'execute') lines.push(t.format, formats[phase])
  lines.push(JSON.stringify(context))
  return lines.join('\n')
}
