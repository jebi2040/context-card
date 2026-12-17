import { expect, mock, test } from 'claude-code/testing'

// 컨텍스트 카드 검수용 테스트: /context와 같은 값을 보여 주는지, 창 크기·압축 기준이 바뀌어도
// 따라가는지, 오류가 나도 화면을 망가뜨리지 않는지 확인한다.

const BAND = {
  plugin: 'context-card',
  component: 'AbovePrompt',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 6,
    bodyColumns: 100,
    scroll: { offset: 0, bodyRows: 6 },
    view: {},
  },
} as const

const SURFACES = ['terminal', 'desktop', 'vscode', 'mobile'] as const

type Fixed = { system_prompt: number; system_tools: number; mcp_tools: number; mcp_instructions: number; memory_files: number; skills: number }
const FIXED: Fixed = { system_prompt: 10000, system_tools: 18200, mcp_tools: 23900, mcp_instructions: 3000, memory_files: 2000, skills: 6800 }
const NAME: Record<string, string> = {
  system_prompt: 'System prompt', system_tools: 'System tools', mcp_tools: 'MCP tools',
  mcp_instructions: 'MCP server instructions', memory_files: 'Memory files', skills: 'Skills',
  messages: 'Messages', free_space: 'Free space', autocompact_buffer: 'Autocompact buffer',
}

// /context가 내는 모양 그대로의 breakdown을 만든다
function breakdown(window: number, total: number, fixed: Fixed = FIXED) {
  const fixedSum = Object.values(fixed).reduce((s, n) => s + n, 0)
  const buffer = 33000
  const cats = [
    ...Object.entries(fixed).map(([id, tokens]) => ({ id, name: NAME[id], tokens, isDeferred: false, kind: 'used' })),
    { id: 'messages', name: 'Messages', tokens: total - fixedSum, isDeferred: false, kind: 'used' },
    { id: 'mcp_tools_deferred', name: 'MCP tools (deferred)', tokens: 148700, isDeferred: true, kind: 'deferred' },
    { id: 'free_space', name: 'Free space', tokens: Math.max(0, window - total - buffer), isDeferred: false, kind: 'free' },
    { id: 'autocompact_buffer', name: 'Autocompact buffer', tokens: buffer, isDeferred: false, kind: 'buffer' },
  ]
  return {
    categories: cats,
    totalTokens: total,
    maxTokens: window,
    rawMaxTokens: window,
    percentage: Math.round((total / window) * 100),
    autoCompactThreshold: window - buffer,
    isAutoCompactEnabled: true,
  }
}

// 앱에서 모델을 바꿨을 때 엔진이 울리는 훅
const switched = ($: any, from: string, to: string) =>
  $.classic.PostModelSwitch({
    from_model: from, to_model: to, requested_model: to, source: 'sdk', context_tokens: 0,
    prompt_cache_warm: false, cache_ttl: '1h', estimated_cache_write_usd: 0, pricing: 'catalog',
  })

// 비동기로 도는 갱신(void refresh)이 끝나기를 기다린다
async function settle() {
  for (let i = 0; i < 300; i++) await Promise.resolve()
}

// 정밀 계산에 걸린 시간을 재는 시계
let now = 1000
const stopwatch = (on: any) => on('clock.now', () => ({ value: now }))

// 엔진 대신 응답하는 기본 훅들
function engine(on: any, usage: (e: any) => any, onOpen: (e: any) => void = () => {}) {
  on('command.register', () => ({ value: { command: 'context-card' } }))
  on('ui.open', (_: any, e: any) => {
    onOpen(e)
    return { value: { isPlaced: true } }
  })
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('command.run', () => ({ text: '' }))
  on('tool.call', () => ({ result: {} }))
  on('classic.PostModelSwitch', () => ({}))
  on('session.usage', async (_: any, e: any) => ({ value: await usage(e) }))
  // 모드가 그리지 않을 때 엔진이 그리는 것
  on('ui.render', ($: any, e: any) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
}

async function start($: any) {
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await settle()
}

test('auto 400K 창: /context와 같은 사용률·토큰·압축 기준', async ($, on) => {
  stopwatch(on)
  engine(on, () => ({ context: { tokens: 235200, window: 1000000, percent: 24, breakdown: breakdown(400000, 235200) } }))
  await start($)

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /컨텍스트 59%/ }))?.text).toContain('59%')
  expect((await ui.find({ type: 'Text', text: /235\.2k/ }))?.text).toContain('400.0k')

  await $.ui.press({ plugin: 'context-card', key: 'toggle' })
  expect((await ui.find({ type: 'Text', text: /압축 기준/ }))?.text).toContain('367.0k')
  await ui.unmount()
})

test('/autocompact 1M 뒤 창 크기와 압축 기준을 따라간다', async ($, on) => {
  stopwatch(on)
  let window = 400000
  engine(on, () => ({ context: { tokens: 275300, window: 1000000, percent: 28, breakdown: breakdown(window, 275300) } }))
  await start($)

  window = 1000000
  await ($.command.run as any)({ command: 'autocompact', args: '1M' })
  await settle()

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /컨텍스트 28%/ }))?.text).toContain('28%')
  expect((await ui.find({ type: 'Text', text: /275\.3k/ }))?.text).toContain('1000.0k')
  await $.ui.press({ plugin: 'context-card', key: 'toggle' })
  expect((await ui.find({ type: 'Text', text: /압축 기준/ }))?.text).toContain('967.0k')
  await ui.unmount()
})

test('범례: deferred와 남은 공간은 빼고 나머지 항목은 모두, 값은 /context와 같게', async ($, on) => {
  stopwatch(on)
  engine(on, () => ({ context: { tokens: 330800, window: 1000000, percent: 33, breakdown: breakdown(1000000, 330800) } }))
  await start($)

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await $.ui.press({ plugin: 'context-card', key: 'toggle' })
  const texts = (await ui.findAll({ type: 'Text' })).map(t => t.text).join(' | ')
  for (const want of ['대화 266.9k', 'MCP 23.9k', '도구 18.2k', '프롬프트 10.0k', '스킬 6.8k', 'MCP안내 3.0k', '메모리 2.0k', '여유분 33.0k']) {
    expect(texts).toContain(want)
  }
  expect(texts).not.toContain('deferred')
  expect(texts).not.toContain('남은')
  await ui.unmount()
})

test('도구 실행 중(summary) 갱신에도 고정 항목은 정확한 값 유지, 대화는 전체에서 계산', async ($, on) => {
  stopwatch(on)
  let total = 300000
  engine(on, (e: any) => {
    // summary는 고정 항목을 조금 다르게 추정하지만 전체 합은 같다
    const fixed = e.breakdown === 'summary' ? { ...FIXED, mcp_tools: 24800, system_prompt: 10600 } : FIXED
    return { context: { tokens: total, window: 1000000, percent: 30, breakdown: breakdown(1000000, total, fixed) } }
  })
  await start($)

  total = 310000
  await $.tool.call({ tool: 'Bash', command: 'ls' })
  await settle()

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await $.ui.press({ plugin: 'context-card', key: 'toggle' })
  const texts = (await ui.findAll({ type: 'Text' })).map(t => t.text).join(' | ')
  expect(texts).toContain('MCP 23.9k')
  expect(texts).toContain('프롬프트 10.0k')
  expect(texts).toContain('대화 246.1k') // 310000 - 63900
  expect(texts).toContain('310.0k')
  await ui.unmount()
})

test('정확 계산(full)이 막힌 환경이면 추정(summary)으로 대신 보여 준다', async ($, on) => {
  stopwatch(on)
  engine(on, (e: any) => {
    if (e.breakdown === 'full') throw new Error('count_tokens unavailable')
    return { context: { tokens: 200000, window: 1000000, percent: 20, breakdown: breakdown(1000000, 200000) } }
  })
  await start($)

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /컨텍스트 20%/ }))?.text).toContain('20%')
  await ui.unmount()
})

test('사용량을 전혀 못 읽으면 줄을 그리지 않고 엔진에 맡긴다 (오류 없음)', async ($, on) => {
  stopwatch(on)
  engine(on, () => {
    throw new Error('no session')
  })
  await start($)

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /engine/ }))?.text).toBe('engine')
  await ui.unmount()
})

test('창을 넘친 경우(100% 초과)에도 막대가 거절되지 않는다', async ($, on) => {
  stopwatch(on)
  engine(on, () => ({ context: { tokens: 420000, window: 1000000, percent: 42, breakdown: breakdown(400000, 420000) } }))
  await start($)

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await $.ui.press({ plugin: 'context-card', key: 'toggle' })
  expect((await ui.find({ type: 'Text', text: /컨텍스트 105%/ }))?.text).toContain('105%')
  await ui.unmount()
})

test('/context-card 로 줄을 끄고 다시 켠다', async ($, on) => {
  stopwatch(on)
  engine(on, () => ({ context: { tokens: 100000, window: 400000, percent: 25, breakdown: breakdown(400000, 100000) } }))
  await start($)

  await ($.command.run as any)({ command: 'context-card', args: '' })
  let ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /컨텍스트/ })).toBeUndefined()
  await ui.unmount()

  await ($.command.run as any)({ command: 'context-card', args: '' })
  await settle()
  ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /컨텍스트 25%/ }))?.text).toContain('25%')
  await ui.unmount()
})

test('모든 화면(터미널·데스크톱·VS Code·모바일)에서 접힘·펼침 모두 그려진다', async ($, on) => {
  stopwatch(on)
  engine(on, () => ({ context: { tokens: 363800, window: 1000000, percent: 36, breakdown: breakdown(1000000, 363800) } }))
  await start($)

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...BAND, surface })
    expect((await ui.find({ type: 'Text', text: /컨텍스트 36%/ }))?.text).toContain('36%')
    await ui.unmount()
  }
  const d = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await $.ui.press({ plugin: 'context-card', key: 'toggle' })
  await d.unmount()
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...BAND, surface })
    expect((await ui.find({ type: 'Text', text: /압축 기준/ }))?.text).toContain('967.0k')
    await ui.unmount()
  }
})

test('창 크기가 0이거나 breakdown이 없어도 오류 없이 그린다', async ($, on) => {
  stopwatch(on)
  engine(on, () => ({ context: { tokens: 0, window: 0, percent: 0, breakdown: undefined } }))
  await start($)

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /컨텍스트 0%/ }))?.text).toContain('0%')
  await ui.unmount()
})

test('앱 모델 메뉴처럼 명령 없이 모델이 바뀌어도 바로 새 모델의 창·압축 기준으로 바뀐다', async ($, on) => {
  const clock = mock.clock(on)
  let model = 'claude-fable-5-2'
  engine(on, () =>
    model === 'claude-fable-5-2'
      ? { context: { tokens: 204000, window: 1000000, percent: 20, breakdown: breakdown(400000, 204000) } }
      : { context: { tokens: 204000, window: 1000000, percent: 20, breakdown: breakdown(1000000, 204000) } },
  )
  await start($)
  await clock.settle()

  let ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /204\.0k/ }))?.text).toContain('400.0k')
  await ui.unmount()

  model = 'claude-opus-5-5' // 명령 이벤트 없이 바뀜
  await switched($, 'claude-fable-5-2', model)
  await settle()

  ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /204\.0k/ }))?.text).toContain('1000.0k')
  await $.ui.press({ plugin: 'context-card', key: 'toggle' })
  expect((await ui.find({ type: 'Text', text: /압축 기준/ }))?.text).toContain('967.0k')
  await ui.unmount()
})

// 실제 Fable 5.2 대화방의 /context 값 (400K 창)
const FABLE: Fixed = { system_prompt: 10100, system_tools: 18300, mcp_tools: 19400, mcp_instructions: 2860, memory_files: 1960, skills: 6800 }

test('Opus 1M에서 /model로 Fable 400K로 바꾸면 창·압축 기준·항목 값이 모두 Fable 기준으로 바뀐다', async ($, on) => {
  stopwatch(on)
  let model = 'opus'
  engine(on, () =>
    model === 'opus'
      ? { context: { tokens: 157400, window: 1000000, percent: 16, breakdown: breakdown(1000000, 157400) } }
      : { context: { tokens: 172540, window: 1000000, percent: 17, breakdown: breakdown(400000, 172540, FABLE) } },
  )
  await start($)
  model = 'fable'
  await ($.command.run as any)({ command: 'model', args: 'claude-fable-5-2' })
  await settle()

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await $.ui.press({ plugin: 'context-card', key: 'toggle' })
  const texts = (await ui.findAll({ type: 'Text' })).map(t => t.text).join(' | ')
  for (const want of ['컨텍스트 43%', '172.5k / 400.0k', '대화 113.1k', 'MCP 19.4k', '도구 18.3k', '프롬프트 10.1k', '스킬 6.8k', 'MCP안내 2.9k', '메모리 2.0k', '여유분 33.0k', '압축 기준 367.0k']) {
    expect(texts).toContain(want)
  }
  await ui.unmount()
})
test('정밀 계산(full)이 오래 걸려도 모델 변경 직후 창·압축 기준이 먼저 바뀐다', async ($, on) => {
  const clock = mock.clock(on)
  let model = 'claude-opus-5-5'
  const b = () =>
    model === 'claude-fable-5-2' ? breakdown(400000, 234000, FABLE) : breakdown(1000000, 234000)
  engine(on, async (e: any) => {
    // 도구가 수백 개인 실제 환경처럼 full은 30초 뒤에야 답한다
    if (e.breakdown === 'full') await clock.sleep(30000)
    return { context: { tokens: 234000, window: 1000000, percent: 23, breakdown: b() } }
  })
  await start($)
  await clock.settle()

  // 첫 정밀 계산이 끝나기 전이라도 줄은 바로 보인다
  let ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /234\.0k/ }))?.text).toContain('1000.0k')
  await ui.unmount()

  await clock.advance(31000)
  model = 'claude-fable-5-2'
  await switched($, 'claude-opus-5-5', model)
  await clock.settle()
  await settle()
  ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /234\.0k/ }))?.text).toContain('400.0k')
  await $.ui.press({ plugin: 'context-card', key: 'toggle' })
  expect((await ui.find({ type: 'Text', text: /압축 기준/ }))?.text).toContain('367.0k')
  await ui.unmount()

  // 정밀 계산이 끝나면 항목 값도 새 모델 기준이 된다
  await clock.advance(31000)
  await settle()
  ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const texts = (await ui.findAll({ type: 'Text' })).map(t => t.text).join(' | ')
  expect(texts).toContain('MCP 19.4k')
  await ui.unmount()
})

test('막대 색은 /context처럼 큰 항목부터 파랑·주황·청록·노랑 순서다', async ($, on) => {
  stopwatch(on)
  // 압축 직후 실제 값: MCP 21.1k > 대화 20.1k > 도구 19.7k > 프롬프트 10.1k
  const small: Fixed = { system_prompt: 10100, system_tools: 19700, mcp_tools: 21100, mcp_instructions: 2900, memory_files: 2000, skills: 6800 }
  engine(on, () => ({ context: { tokens: 82700, window: 1000000, percent: 8, breakdown: breakdown(1000000, 82700, small) } }))
  await start($)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await $.ui.press({ plugin: 'context-card', key: 'toggle' })
  const dots = (await ui.findAll({ type: 'Text' })).filter(t => t.text === '●').map(t => (t as any).props?.color)
  expect(dots.slice(0, 5)).toEqual(['#2B7DE9', '#F07B3F', '#1DB38A', '#F2A900', '#8C8C8C'])
  const legend = (await ui.findAll({ type: 'Text' })).map(t => t.text).filter(t => t.startsWith('● '))
  expect(legend[0]).toContain('MCP 21.1k')
  expect(legend[1]).toContain('대화 20.1k')
  await ui.unmount()
})

test('도구 여러 개가 동시에 끝나도 세는 횟수는 묶이고, 마지막 값이 보인다', async ($, on) => {
  const clock = mock.clock(on)
  let total = 100000
  let counts = 0
  engine(on, async () => {
    counts++
    const now = total
    await clock.sleep(20)
    return { context: { tokens: now, window: 400000, percent: 25, breakdown: breakdown(400000, now) } }
  })
  await start($)
  await clock.advance(100)
  await clock.settle()
  counts = 0
  const run = () => ($.tool.call as any)({ tool: 'Read', input: { file_path: '/a' } })
  await Promise.all(Array.from({ length: 10 }, run))
  total = 200000 // 세는 도중에 바뀐 값도 놓치지 않는다
  await run()
  await clock.advance(100)
  await clock.settle()
  expect(counts <= 3).toBe(true)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /200\.0k/ }))?.text).toContain('400.0k')
  await ui.unmount()
})

test('압축 직후 엔진이 압축 전 값을 주더라도 1초 뒤 맞는 값으로 바뀐다', async ($, on) => {
  const clock = mock.clock(on)
  let total = 345000
  engine(on, () => ({ context: { tokens: total, window: 400000, percent: 86, breakdown: breakdown(400000, total) } }))
  on('session.compact', (_: any, e: any) => ({ messages: e.messages }))
  await start($)
  await ($ as any).session.compact({ trigger: 'auto', messages: [{ role: 'user', text: '대화', toolUses: [] }] })
  await settle()
  total = 108000 // 압축 훅이 다 읽은 뒤에야 엔진 값이 바뀌는 경우
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /컨텍스트 \d+%/ }))?.text).toContain('86%')
  await clock.advance(1100)
  await clock.settle()
  expect((await ui.find({ type: 'Text', text: /컨텍스트 \d+%/ }))?.text).toContain('27%')
  await ui.unmount()
})

test('줄을 꺼 둔 동안에는 세지 않고, 켜면 바로 새 값이 보인다', async ($, on) => {
  stopwatch(on)
  let total = 100000
  let counts = 0
  engine(on, () => {
    counts++
    return { context: { tokens: total, window: 400000, percent: 25, breakdown: breakdown(400000, total) } }
  })
  await start($)
  await ($.command.run as any)({ command: 'context-card', args: '' })
  await settle()
  counts = 0
  total = 200000
  await ($.tool.call as any)({ tool: 'Read', input: { file_path: '/a' } })
  await ($.command.run as any)({ command: 'autocompact', args: '1M' })
  await settle()
  expect(counts).toBe(0)
  await ($.command.run as any)({ command: 'context-card', args: '' })
  await settle()
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /컨텍스트 50%/ }))?.text).toContain('50%')
  await ui.unmount()
})

test('하위 에이전트의 도구·턴·압축에는 세지 않는다 (이 대화방 컨텍스트와 무관)', async ($, on) => {
  stopwatch(on)
  let counts = 0
  engine(on, () => {
    counts++
    return { context: { tokens: 100000, window: 400000, percent: 25, breakdown: breakdown(400000, 100000) } }
  })
  await start($)
  counts = 0
  await ($.tool.call as any)({ tool: 'Read', input: { file_path: '/a' }, agentId: 'a1' })
  await settle()
  expect(counts).toBe(0)
  await ($.tool.call as any)({ tool: 'Read', input: { file_path: '/a' } })
  await settle()
  expect(counts).toBe(1)
})

test('펼침 상태를 저장하고, 다음에 열 때 펼친 채로 시작한다', async ($, on) => {
  stopwatch(on)
  const saved: Record<string, unknown> = { expanded: true }
  on('store.get', (_: any, e: any) => ({ value: saved[e.key] }))
  on('store.set', (_: any, e: any) => {
    saved[e.key] = e.value
    return { value: undefined }
  })
  engine(on, () => ({ context: { tokens: 100000, window: 400000, percent: 25, breakdown: breakdown(400000, 100000) } }))
  await start($)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /압축 기준/ }))?.text).toContain('367.0k')
  await $.ui.press({ plugin: 'context-card', key: 'toggle' })
  await settle()
  expect(saved.expanded).toBe(false)
  expect(await ui.find({ type: 'Text', text: /압축 기준/ })).toBe(undefined)
  await ui.unmount()
})

test('압축 준비 단계(precompute)에는 세지 않고, 실제 압축에는 센다', async ($, on) => {
  const clock = mock.clock(on)
  let counts = 0
  engine(on, () => {
    counts++
    return { context: { tokens: 100000, window: 400000, percent: 25, breakdown: breakdown(400000, 100000) } }
  })
  on('session.compact', (_: any, e: any) => ({ messages: e.messages }))
  await start($)
  const compact = async (trigger: string) => {
    counts = 0
    await ($ as any).session.compact({ trigger, messages: [{ role: 'user', text: '대화', toolUses: [] }] })
    await settle()
    await clock.advance(1100)
    await clock.settle()
    return counts
  }
  expect(await compact('precompute')).toBe(0)
  expect((await compact('auto')) > 0).toBe(true)
})

// 빠른 값은 실제 엔진처럼 정밀 값과 조금 다르게(+900) 준다
const rough = (f: Fixed): Fixed => ({ ...f, mcp_tools: f.mcp_tools + 900 })
async function legend($: any) {
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  if (!(await ui.findAll({ type: 'Text', text: /대화/ })).length) await $.ui.press({ plugin: 'context-card', key: 'toggle' })
  const texts = (await ui.findAll({ type: 'Text' })).map((t: any) => t.text).join(' | ')
  await ui.unmount()
  return texts
}

test('고정 항목이 그대로면 무엇을 해도 정밀 계산을 다시 하지 않는다', async ($, on) => {
  const clock = mock.clock(on)
  let full = 0
  engine(on, (e: any) => {
    if (e.breakdown === 'full') full++
    const f = e.breakdown === 'full' ? FIXED : rough(FIXED)
    return { context: { tokens: 200000, window: 400000, percent: 50, breakdown: breakdown(400000, 200000, f) } }
  })
  on('session.compact', (_: any, e: any) => ({ messages: e.messages }))
  await start($)
  await legend($)
  await settle()
  expect(full).toBe(1)
  await clock.advance(60 * 60 * 1000) // 한 시간을 그냥 둬도
  for (let i = 0; i < 5; i++) await $.tool.call({ tool: 'Bash', command: 'ls' })
  await ($ as any).command.run({ command: 'context', args: '' })
  await ($ as any).session.compact({ trigger: 'auto', messages: [{ role: 'user', text: '대화', toolUses: [] }] })
  await settle()
  await clock.advance(1100)
  await settle()
  expect(full).toBe(1)
})

test('작업 중 도구를 새로 불러오면 늘어난 몫이 대화가 아니라 그 항목에 바로 보인다', async ($, on) => {
  stopwatch(on)
  let total = 200000
  let fixed = FIXED
  engine(on, (e: any) => {
    const f = e.breakdown === 'full' ? fixed : rough(fixed)
    return { context: { tokens: total, window: 400000, percent: 50, breakdown: breakdown(400000, total, f) } }
  })
  await start($)
  expect(await legend($)).toContain('대화 136.1k') // 200000 - 63900
  fixed = { ...FIXED, mcp_tools: 33000 }
  total += 9100
  await $.tool.call({ tool: 'Bash', command: 'ls' })
  await settle()
  const texts = await legend($)
  expect(texts).toContain('MCP 33.0k')
  expect(texts).toContain('대화 136.1k')
})

test('정밀 계산 중에 항목이 또 달라져도 마지막 값으로 맞춰진다', async ($, on) => {
  stopwatch(on)
  let fixed = FIXED
  let release: () => void = () => {}
  let hold = false
  engine(on, async (e: any) => {
    const f = e.breakdown === 'full' ? fixed : rough(fixed)
    if (e.breakdown === 'full' && hold) await new Promise<void>(r => (release = r))
    return { context: { tokens: 200000, window: 400000, percent: 50, breakdown: breakdown(400000, 200000, f) } }
  })
  await start($)
  hold = true
  fixed = { ...FIXED, mcp_tools: 33000 }
  await $.tool.call({ tool: 'Bash', command: 'ls' })
  await settle()
  fixed = { ...FIXED, mcp_tools: 40000 }
  await $.tool.call({ tool: 'Bash', command: 'ls' })
  await settle()
  hold = false
  release()
  await settle()
  expect(await legend($)).toContain('MCP 40.0k')
})

test('자동 압축을 끄면 압축 기준이 빠지고 여유분은 엔진이 준 값(3.0k)으로 나온다', async ($, on) => {
  stopwatch(on)
  engine(on, () => {
    const b: any = breakdown(400000, 200000)
    b.categories = b.categories.map((c: any) =>
      c.id === 'autocompact_buffer' ? { id: 'compact_buffer', name: 'Compact buffer', tokens: 3000, isDeferred: false, kind: 'buffer' } : c)
    b.isAutoCompactEnabled = false
    delete b.autoCompactThreshold
    return { context: { tokens: 200000, window: 400000, percent: 50, breakdown: b } }
  })
  await start($)
  const texts = await legend($)
  expect(texts).toContain('컨텍스트 50%')
  expect(texts).toContain('대화 136.1k')
  expect(texts.includes('압축 기준')).toBe(false)
  expect(texts).toContain('여유분 3.0k')
})

// 정밀 계산 횟수를 세는 엔진
function counted(on: any, fullAnswer: () => any = () => FIXED) {
  const n = { full: 0, summary: 0 }
  engine(on, async (e: any) => {
    const isFull = e.breakdown === 'full'
    n[isFull ? 'full' : 'summary']++
    const f = isFull ? await fullAnswer() : rough(FIXED)
    return { context: { tokens: 200000, window: 400000, percent: 50, breakdown: breakdown(400000, 200000, f) } }
  })
  return n
}
const bash = ($: any) => $.tool.call({ tool: 'Bash', command: 'ls' })

test('접혀 있거나 화면이 없으면 정밀 계산을 하지 않고, 펼치는 순간 센다', async ($, on) => {
  stopwatch(on)
  const n = counted(on)
  await start($)
  for (let i = 0; i < 3; i++) await bash($)
  await settle()
  expect(n.full).toBe(0)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await settle()
  expect(n.full).toBe(0)
  await $.ui.press({ plugin: 'context-card', key: 'toggle' })
  await settle()
  expect(n.full > 0).toBe(true)
  await ui.unmount()
  expect(await legend($)).toContain('MCP 23.9k') // 빠른 값 24.8k가 아니라 정밀 값
})

test('정밀 계산이 실패해도 일이 생길 때마다 다시 시도하지 않는다', async ($, on) => {
  stopwatch(on)
  const n = counted(on, () => { throw new Error('count_tokens unavailable') })
  await start($)
  expect(await legend($)).toContain('MCP 24.8k')
  await settle()
  const before = n.full
  for (let i = 0; i < 10; i++) { await bash($); await settle() }
  expect(n.full).toBe(before)
})

test('정밀 계산이 응답하지 않아도 모델을 바꾸면 새로 센다', async ($, on) => {
  stopwatch(on)
  let hang = true
  counted(on, () => (hang ? new Promise(() => {}) : FIXED))
  await start($)
  expect(await legend($)).toContain('MCP 24.8k')
  hang = false
  await switched($, 'claude-opus-5-5', 'claude-fable-5-2')
  await settle()
  expect(await legend($)).toContain('MCP 23.9k')
})

test('항목 id가 없는 환경에서도 남은 공간을 사용량으로 그리지 않는다', async ($, on) => {
  stopwatch(on)
  engine(on, () => {
    const b: any = breakdown(400000, 200000)
    b.categories = b.categories.map(({ id, ...c }: any) => c)
    return { context: { tokens: 200000, window: 400000, percent: 50, breakdown: b } }
  })
  await start($)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await $.ui.press({ plugin: 'context-card', key: 'toggle' })
  const texts = (await ui.findAll({ type: 'Text' })).map((t: any) => t.text).join(' | ')
  expect(texts).toContain('Messages 136.1k')
  expect(texts).toContain('여유분 33.0k')
  expect(texts.includes('Free space')).toBe(false)
  expect(texts.includes('deferred')).toBe(false)
  await ui.unmount()
})

test('하위 에이전트 대화를 볼 때 데스크톱 앱에서는 줄을 유지하고 터미널에서만 숨긴다', async ($, on) => {
  stopwatch(on)
  counted(on)
  await start($)
  const props = { ...BAND.props, view: { agentId: 'a1' } }
  for (const [surface, shown] of [['desktop', true], ['terminal', false]] as const) {
    const ui = await $.ui.mount({ ...BAND, props, surface })
    expect((await ui.findAll({ type: 'Text', text: /컨텍스트/ })).length > 0).toBe(shown)
    await ui.unmount()
  }
})

// 고정 항목과 정밀 계산의 응답을 시험 중에 바꿀 수 있는 엔진
function live(on: any) {
  const m: any = { fixed: FIXED, full: 0, summary: 0, answer: async () => m.fixed }
  engine(on, async (e: any) => {
    const isFull = e.breakdown === 'full'
    m[isFull ? 'full' : 'summary']++
    const f = isFull ? await m.answer() : rough(m.fixed)
    return { context: { tokens: 200000, window: 400000, percent: 50, breakdown: breakdown(400000, 200000, f) } }
  })
  return m
}
const MORE: Fixed = { ...FIXED, mcp_tools: 43900 }
const later = () => {
  let done: (v: any) => void = () => {}
  const wait = new Promise<any>(r => { done = r })
  return { wait, done }
}

test('정밀 계산이 느렸던 뒤에는 알아서 다시 세지 않고, 달라진 항목은 빠른 값으로 바로 보인다', async ($, on) => {
  stopwatch(on)
  const m = live(on)
  m.answer = async () => { now += 6000; return m.fixed } // 6초 걸린 계산
  await start($)
  expect(await legend($)).toContain('MCP 23.9k')
  await settle()
  const before = m.full
  m.fixed = MORE
  await bash($)
  await settle()
  expect(m.full).toBe(before)
  const texts = await legend($)
  expect(texts).toContain('MCP 44.8k') // 옛 정밀 값 23.9k가 남으면 안 된다
})

test('정밀 계산이 멈춰 있는 동안 늘어난 항목도 옛 값에 머물지 않는다', async ($, on) => {
  stopwatch(on)
  const m = live(on)
  await start($)
  expect(await legend($)).toContain('MCP 23.9k')
  m.answer = () => new Promise(() => {})
  m.fixed = MORE
  await bash($)
  await settle()
  expect(await legend($)).toContain('MCP 44.8k')
})

test('앞 모델의 느린 계산이 늦게 끝나도 새 모델의 자동 계산을 끄지 않는다', async ($, on) => {
  stopwatch(on)
  const m = live(on)
  await start($)
  await legend($)
  const slow = later()
  m.answer = () => slow.wait
  m.fixed = { ...FIXED, mcp_tools: 33900 }
  await bash($)
  await settle()
  m.answer = async () => m.fixed
  await switched($, 'claude-opus-5-5', 'claude-fable-5-2')
  await settle()
  now += 60000
  slow.done(FIXED)
  await settle()
  expect(await legend($)).toContain('MCP 33.9k') // 앞 모델로 센 23.9k가 섞이지 않는다
  const before = m.full
  m.fixed = MORE
  await bash($)
  await settle()
  expect(m.full).toBe(before + 1)
  expect(await legend($)).toContain('MCP 43.9k')
})

test('펼쳤다가 다시 접으면 항목이 달라져도 정밀 계산을 하지 않는다', async ($, on) => {
  stopwatch(on)
  const m = live(on)
  await start($)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await $.ui.press({ plugin: 'context-card', key: 'toggle' })
  await settle()
  await $.ui.press({ plugin: 'context-card', key: 'toggle' })
  await settle()
  const before = m.full
  m.fixed = MORE
  await bash($)
  await settle()
  expect(m.full).toBe(before)
  await ui.unmount()
})

test('버튼을 거의 동시에 두 번 눌러도 두 번 다 반영된다', async ($, on) => {
  stopwatch(on)
  live(on)
  await start($)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const press = () => $.ui.press({ plugin: 'context-card', key: 'toggle' })
  await Promise.all([press(), press()])
  await settle()
  expect(await ui.find({ type: 'Text', text: /압축 기준/ })).toBeUndefined()
  await ui.unmount()
})

test('막대 조각: 작은 항목도 1% 이상, 합은 100%를 넘지 않는다', async ($, on) => {
  stopwatch(on)
  let total = 80000
  engine(on, () => ({ context: { tokens: total, window: 400000, percent: 50, breakdown: breakdown(400000, total, { ...FIXED, memory_files: 800 }) } }))
  await start($)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await $.ui.press({ plugin: 'context-card', key: 'toggle' })
  for (total of [80000, 440000]) {
    await bash($)
    await settle()
    const widths = (await ui.findAll({ type: 'Box' }))
      .map((b: any) => b.props?.width)
      .filter((w: any) => typeof w === 'string')
      .map((w: string) => Number(w.replace('%', '')))
    if (total === 80000) expect(widths.length).toBe(8) // 0.2%인 메모리도 빠지지 않는다
    expect(widths.every((w: number) => w >= 1)).toBe(true)
    expect(widths.reduce((s: number, w: number) => s + w, 0) <= 100).toBe(true)
  }
  await ui.unmount()
})

test('설문이 뜨면 자리를 비켜 준다', async ($, on) => {
  stopwatch(on)
  live(on)
  await start($)
  const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, hasSurvey: true }, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /컨텍스트/ })).toBeUndefined()
  await ui.unmount()
})

test('끈 상태는 대화방과 함께 남도록 저장하고, 켜면 저장을 지운다', async ($, on) => {
  stopwatch(on)
  live(on)
  const writes: any[] = []
  on('state.set', { plugin: 'context-card', key: 'hidden' }, (_: any, e: any, next: any) => {
    writes.push([e.value, e.lasts])
    return next(e)
  })
  await start($)
  await ($.command.run as any)({ command: 'context-card', args: '' })
  await ($.command.run as any)({ command: 'context-card', args: '' })
  expect(JSON.stringify(writes)).toBe(JSON.stringify([[true, 'transcript'], [false, undefined]]))
})

test('답변이 끝나면 다시 읽고, 하위 에이전트의 답변에는 읽지 않는다', async ($, on) => {
  stopwatch(on)
  const m = live(on)
  on('turn.complete', () => ({ text: '' }) as any)
  await start($)
  const before = m.summary
  await ($ as any).turn.complete({ answer: '', agentId: 'a1' })
  await settle()
  expect(m.summary).toBe(before)
  await ($ as any).turn.complete({ answer: '' })
  await settle()
  expect(m.summary).toBe(before + 1)
})

test('대화방을 연 뒤 알림 없이 도구가 늦게 붙어도 한 번 더 읽어 맞춘다', async ($, on) => {
  const clock = mock.clock(on)
  const m = live(on)
  await start($)
  expect(await legend($)).toContain('MCP 23.9k')
  m.fixed = MORE
  await clock.advance(3000)
  await settle()
  expect(await legend($)).toContain('MCP 43.9k')
  const before = m.summary
  await clock.advance(3600000) // 그 뒤로는 혼자 돌지 않는다
  await settle()
  expect(m.summary).toBe(before)
})

// 무작위: 일이 뒤섞여 일어나도, 멎은 뒤에는 엔진의 지금 값과 같아야 한다
test('무작위로 뒤섞인 일이 끝나면 화면 값이 엔진 값과 같다', async ($, on) => {
  stopwatch(on)
  let seed = 20261217
  const rand = (n: number) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n
  const m = live(on)
  const held: Array<() => void> = []
  let step = 0 // 값이 서로 겹치지 않게
  m.answer = () => {
    const f = m.fixed
    const how = rand(5)
    if (how === 0) throw new Error('500')
    if (how === 1) { const l = later(); held.push(() => l.done(f)); return l.wait }
    if (how === 2) now += 7000
    return Promise.resolve(f)
  }
  await start($)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  for (let round = 0; round < 60; round++) {
    for (let i = 0; i < 6; i++) {
      const what = rand(6)
      if (what === 0) m.fixed = { ...FIXED, mcp_tools: 20000 + (step += 100) }
      else if (what === 1) void switched($, 'a', 'b')
      else if (what === 2) void $.ui.press({ plugin: 'context-card', key: 'toggle' })
      else if (what === 3) held.splice(0).forEach(f => f())
      else void bash($)
      if (rand(2)) await settle()
    }
    await bash($)
    await settle()
    if (!(await ui.find({ type: 'Text', text: /압축 기준/ }))) await $.ui.press({ plugin: 'context-card', key: 'toggle' })
    await settle()
    const texts = (await ui.findAll({ type: 'Text' })).map((t: any) => t.text).join(' | ')
    const k = (n: number) => `MCP ${(n / 1000).toFixed(1)}k`
    const right = texts.includes(k(m.fixed.mcp_tools)) || texts.includes(k(rough(m.fixed).mcp_tools))
    if (!right) throw new Error(`${round}번째: 엔진 ${m.fixed.mcp_tools}, 화면 ${texts}`)
  }
  await ui.unmount()
})

test('먼저 시작한 읽기가 늦게 끝나도 나중에 읽은 새 값을 옛 값으로 덮지 않는다', async ($, on) => {
  stopwatch(on)
  let total = 100000
  let holdNext = false
  let release = () => {}
  let finishFull = () => {}
  engine(on, async e => {
    const answer = { context: { tokens: total, window: 1000000, percent: 10, breakdown: breakdown(400000, total) } }
    if (e.breakdown === 'full') await new Promise<void>(r => (finishFull = r))
    else if (holdNext) {
      holdNext = false
      await new Promise<void>(r => (release = r))
    }
    return answer
  })
  await start($)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await $.ui.press({ plugin: 'context-card', key: 'toggle' }) // 정밀 계산 시작(아직 안 끝남)
  await settle()

  holdNext = true
  await ($.tool.call as any)({ tool: 'Bash', command: 'x' }) // 100.0k를 읽고 멈춘 그리기
  await settle()
  total = 200000
  finishFull() // 정밀 계산이 끝나며 200.0k로 그린다
  await settle()
  release() // 앞서 멈춘 100.0k가 뒤늦게 도착
  await settle()

  expect((await ui.find({ type: 'Text', text: /\/ 400\.0k/ }))?.text).toContain('200.0k')
  await ui.unmount()
})

test('저장하는 항목은 사용 중인 것과 여유분뿐이다 (남은 공간·아직 안 불러온 도구 제외)', async ($, on) => {
  stopwatch(on)
  engine(on, () => ({ context: { tokens: 100000, window: 1000000, percent: 10, breakdown: breakdown(400000, 100000) } }))
  const saved: any[] = []
  on('state.set', { plugin: 'context-card', key: 'ctx' } as any, async (_: any, e: any, next: any) => {
    saved.push(e.value)
    return next(e)
  })
  await start($)
  const text = JSON.stringify(saved)
  expect(text).toContain('autocompact_buffer')
  expect(text).not.toContain('free_space')
  expect(text).not.toContain('deferred')
})

// 정밀 계산이 바로 끝나지 않는 엔진: 시작한 계산을 finish()로 하나씩 끝낸다
function slowFull(on: any, fixedNow: () => Fixed = () => FIXED) {
  const waiting: (() => void)[] = []
  const count = { started: 0, finish: async () => { waiting.shift()?.(); await settle() } }
  engine(on, async e => {
    const answer = { context: { tokens: 100000, window: 1000000, percent: 10, breakdown: breakdown(400000, 100000, fixedNow()) } }
    if (e.breakdown === 'full') {
      count.started++
      await new Promise<void>(r => waiting.push(r))
    }
    return answer
  })
  return count
}

test('계산이 오래 걸려도 처음 펼칠 때 한 번만 세고, 그사이 도구가 끝나도 달라진 것이 없으면 또 세지 않는다', async ($, on) => {
  stopwatch(on)
  const full = slowFull(on)
  await start($)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await $.ui.press({ plugin: 'context-card', key: 'toggle' })
  await settle()
  await ($.tool.call as any)({ tool: 'Bash', command: 'x' })
  await settle()
  await full.finish()
  await full.finish()
  expect(full.started).toBe(1)
  await ui.unmount()
})

test('세는 동안 항목이 달라졌어도 이미 접었으면 이어서 세지 않고, 다시 펼치면 센다', async ($, on) => {
  stopwatch(on)
  let fixed = FIXED
  const full = slowFull(on, () => fixed)
  await start($)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await $.ui.press({ plugin: 'context-card', key: 'toggle' })
  await settle()
  fixed = { ...FIXED, system_tools: 25000 }
  await ($.tool.call as any)({ tool: 'ToolSearch', query: 'x' })
  await settle()
  await $.ui.press({ plugin: 'context-card', key: 'toggle' }) // 접기
  await full.finish()
  await full.finish()
  expect(full.started).toBe(1)
  await $.ui.press({ plugin: 'context-card', key: 'toggle' }) // 다시 펼치기
  await settle()
  expect(full.started).toBe(2)
  await ui.unmount()
})

test('세는 동안 항목이 달라졌고 펼쳐 둔 채면 한 번 더 센다', async ($, on) => {
  stopwatch(on)
  let fixed = FIXED
  const full = slowFull(on, () => fixed)
  await start($)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await $.ui.press({ plugin: 'context-card', key: 'toggle' })
  await settle()
  fixed = { ...FIXED, system_tools: 25000 }
  await ($.tool.call as any)({ tool: 'ToolSearch', query: 'x' })
  await settle()
  await full.finish()
  await full.finish()
  expect(full.started).toBe(2)
  await ui.unmount()
})

test('세는 도중 모델을 바꾸면 앞 모델의 예약분은 버리고 새 모델만 한 번 센다', async ($, on) => {
  stopwatch(on)
  const full = slowFull(on)
  await start($)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await $.ui.press({ plugin: 'context-card', key: 'toggle' })
  await settle()
  await ($.tool.call as any)({ tool: 'Bash', command: 'x' })
  await settle()
  await switched($, 'claude-fable-5-2', 'claude-opus-5-5')
  await settle()
  for (let i = 0; i < 4; i++) await full.finish()
  expect(full.started).toBe(2) // 앞 모델 1번 + 새 모델 1번
  await ui.unmount()
})
