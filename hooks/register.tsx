import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Ctx, CtxRow } from '../types'

// 컨텍스트 카드: 입력창 위에 /context와 같은 컨텍스트 사용량을 늘 보여 준다.
// AI(모델) 호출 없음. 'full'은 /context와 같은 토큰 계산 요청(무료)을, 'summary'는 PC 안 추정을 쓴다.

const ctx = atom({ plugin: 'context-card', key: 'ctx' } as const, null, {
  shape: 'ctx-3',
})
const hidden = atom({ plugin: 'context-card', key: 'hidden' } as const, false)
const expanded = atom({ plugin: 'context-card', key: 'expanded' } as const, false)

const k = (n?: number) =>
  n === undefined ? '-' : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n)

// 입력창 위 줄에서 쓰는 짧은 이름
const SHORT: Record<string, string> = {
  messages: '대화',
  mcp_tools: 'MCP',
  system_tools: '도구',
  system_prompt: '프롬프트',
  skills: '스킬',
  mcp_instructions: 'MCP안내',
  memory_files: '메모리',
  custom_agents: '에이전트',
}

// 막대 색: 앱의 /context "컨텍스트 창" 카드처럼 큰 항목부터 차례로 파랑·주황·청록·노랑, 그다음은 회색
const PALETTE = ['#2B7DE9', '#F07B3F', '#1DB38A', '#F2A900']
const SEG_REST = '#8C8C8C' // 회색: 스킬·MCP 안내문·메모리 등
const SEG_BUFFER = '#C4C4C4' // 연회색: 압축 여유분
const TRACK = 'rgba(128,128,128,0.15)'

// 세는 규칙은 하나: 일이 생기면(도구·답변·명령·압축·연결 변경) 빠르게 읽고, 고정 항목이 달라졌을 때만 정밀하게 센다.
// 정밀 값은 펼친 내역에만 쓰므로, 내역을 펼쳐 보고 있을 때만 센다(접혀 있거나 화면이 없는 claude -p에서는 안 센다).
//   빠른 값 'summary' = PC 안 추정. 창 크기·압축 기준은 정밀 값과 같고, 바뀐 것이 없으면 값도 그대로다.
//   정밀 값 'full'    = /context처럼 토큰 계산 요청으로 센다(무료, AI 호출 아님). 뒤에서 돌려 화면을 막지 않는다.
type Exact = { estimate: number; tokens: number }
let exact = new Map<string, Exact>() // 고정 항목의 정밀 값과, 그 값을 셀 때의 빠른 값
let estimates = new Map<string, number>() // 마지막으로 읽은 고정 항목의 빠른 값
let model = 0 // 모델이 바뀐 횟수: 앞 모델로 세던 결과를 버리는 데 쓴다
// 정밀 계산이 끝나지 않으면 엔진이 다음 메시지를 시작하지 않고 기다린다. 그래서 한 번 느렸으면
// 그 뒤로는 알아서 세지 않고 빠른 값을 쓴다(계산 서버가 응답하지 않을 때 매번 멈추는 것을 막는다)
const SLOW_MS = 5000
let slow = false
let detailsShown = false // 펼친 내역이 화면에 그려진 적이 있는지
let seq = 0 // 겹쳐 실행된 그리기 중 가장 나중에 시작한 것만 반영

// 화면에 쓰는 항목만: 사용 중인 것(used)과 압축 여유분(buffer). 남은 공간과 아직 불러오지 않은 도구는 뺀다
const usedCats = (b: any): CtxRow[] =>
  (b?.categories ?? []).filter((c: any) => c.tokens > 0 && (c.kind === 'used' || c.kind === 'buffer'))
// 고정 항목: 대화 중에 변하지 않는 도구·MCP·프롬프트 등
const isFixed = (c: CtxRow) => c.kind === 'used' && c.id !== undefined && c.id !== 'messages'

// 실행 중에 또 부르면 겹쳐 돌리지 않고, 끝난 뒤 한 번만 더 한다
type Turn = { running: boolean; again: boolean }
async function once(turn: Turn, work: () => Promise<void>) {
  turn.again = true
  if (turn.running) return
  turn.running = true
  try {
    while (turn.again) {
      turn.again = false
      await work()
    }
  } finally {
    turn.running = false
  }
}

// 모든 이벤트가 부르는 함수
const drawing: Turn = { running: false, again: false }
async function refresh($: any) {
  await once(drawing, async () => {
    try {
      if (await read($, hidden)) return // 줄을 꺼 두면 세지 않는다. 다시 켤 때 새로 읽는다
      if ((await draw($)) && detailsShown && !slow && (await read($, expanded))) void countFixed($)
    } catch {
      // 대화방이 닫히는 중이면 건너뛴다
    }
  })
}

// 정밀하게 센 뒤로 달라진 고정 항목이 있는지
const outdated = (fixed: Map<string, number>) => [...fixed].some(([id, tokens]) => exact.get(id)?.estimate !== tokens)
const isOpen = async ($: any) => {
  try {
    return await read($, expanded)
  } catch {
    return false // 대화방이 닫히는 중
  }
}

// 고정 항목을 정밀하게 세어 기억하고 다시 그린다
let counting: Turn = { running: false, again: false }
async function countFixed($: any) {
  const turn = counting
  let first = true
  await once(turn, async () => {
    // 세는 동안 또 불렸으면, 여전히 펼쳐져 있고 그사이 달라진 항목이 있을 때만 한 번 더 센다
    if (!first && !(turn === counting && outdated(estimates) && (await isOpen($)))) return
    first = false
    const counted = estimates
    const myModel = model
    let startedAt = 0
    try {
      startedAt = await $.clock.now()
      const b = (await $.session.usage({ breakdown: 'full', columns: 40 })).context?.breakdown
      if (!b || myModel !== model) return
      const full = new Map(usedCats(b).map(c => [c.id, c.tokens]))
      exact = new Map([...counted].map(([id, estimate]) => [id, { estimate, tokens: full.get(id) ?? estimate }]))
      await draw($)
    } catch {
      // 토큰 계산 요청이 막힌 환경(오프라인, 일부 제공사 등)이면 빠른 값을 그대로 쓴다.
      // 일이 생길 때마다 다시 시도하지 않고, 항목이 달라지거나 내역을 다시 펼칠 때 센다
      if (myModel === model) exact = new Map([...counted].map(([id, estimate]) => [id, { estimate, tokens: estimate }]))
    } finally {
      // 모델이 바뀌기 전에 시작한 계산이면 새 모델의 판단에 끼어들지 않는다
      if (turn === counting) {
        slow = startedAt > 0 && (await $.clock.now()) - startedAt > SLOW_MS
        if (slow) turn.again = false // 기다리는 동안 예약된 계산도 이어서 돌리지 않는다
      }
    }
  })
}

// 빠른 값으로 화면을 갱신한다. 정밀하게 다시 셀 고정 항목이 있으면 true
async function draw($: any): Promise<boolean> {
  const my = ++seq
  let changed = false
  try {
    const context = (await $.session.usage({ breakdown: 'summary', columns: 40 })).context
    if (!context) return false
    const b = context.breakdown
    let cats = usedCats(b)
    const fixed = new Map(cats.filter(isFixed).map(c => [c.id!, c.tokens]))
    changed = outdated(fixed)
    if (my !== seq) return changed
    estimates = fixed
    if (exact.size > 0 && b) {
      // 고정 항목은 정밀 값, 대화 내용은 전체 합에서 나머지를 뺀 값.
      // 정밀하게 센 뒤로 달라진 항목은 다시 셀 때까지 빠른 값을 쓴다(옛 정밀 값이 남지 않게)
      cats = cats.map(c => {
        const known = exact.get(c.id ?? '')
        return known?.estimate === c.tokens ? { ...c, tokens: known.tokens } : c
      })
      const others = cats
        .filter(c => c.kind === 'used' && c.id !== 'messages')
        .reduce((sum, c) => sum + c.tokens, 0)
      cats = cats.map(c => (c.id === 'messages' ? { ...c, tokens: Math.max(0, b.totalTokens - others) } : c))
    }
    const rows: CtxRow[] = cats.map(c => ({ id: c.id, name: c.name, kind: c.kind, tokens: c.tokens }))
    // /context와 같은 기준: 모델 최대치(context.window, 예 1000k)가 아니라
    // 실제로 재는 창(breakdown.rawMaxTokens, 예 400k)과 그 대비 사용률을 쓴다
    const fresh: Ctx = {
      percent: b?.percentage ?? context.percent,
      tokens: b?.totalTokens ?? context.tokens,
      window: b?.rawMaxTokens ?? context.window,
      autoCompactAt: b?.autoCompactThreshold,
      rows,
    }
    // 값이 그대로면 쓰지 않는다: 쓸 때마다 화면을 다시 그린다
    const before = await read($, ctx)
    // 처음 그릴 때와 /clear 뒤(상태가 모두 비워진다)에는 저장해 둔 펼침 상태부터 되돌린다
    if (before === null) await restoreExpanded($)
    if (JSON.stringify(before) !== JSON.stringify(fresh)) await update($, ctx, () => fresh)
  } catch {
    // 세션이 아직 준비되지 않았거나 값 모양이 다르면 이번 갱신만 건너뛴다(마지막 값 유지)
  }
  return changed
}

// 모델이 바뀌면 토큰 세는 기준도 달라지므로 기억해 둔 정밀 값을 버리고, 앞 모델로 세던 것도 기다리지 않는다
async function modelSwitched($: any) {
  model++
  exact = new Map()
  counting = { running: false, again: false }
  await refresh($)
}

// 압축이 끝난 순간에는 엔진이 아직 압축 전 값을 줄 때가 있어, 잠시 뒤 한 번 더 읽는다
const COMPACT_SETTLE_MS = 1000
function compacted($: any) {
  void refresh($)
  $.clock.after(COMPACT_SETTLE_MS, () => void refresh($))
}

// 대화방을 연 직후에는 엔진이 알리지 않고 내장 도구를 더 붙일 때가 있어(약 1~2초), 3초 뒤 딱 한 번 더 읽는다
const START_SETTLE_MS = 3000
function started($: any) {
  void refresh($)
  $.clock.after(START_SETTLE_MS, () => void refresh($))
}

// MCP 서버 여러 개가 한꺼번에 연결될 때 매번 세지 않고, 변화가 멎은 뒤 한 번만 센다
const SERVERS_SETTLE_MS = 1000
let serversTimer: { cancel: () => void } | undefined
function serversChanged($: any) {
  serversTimer?.cancel()
  serversTimer = $.clock.after(SERVERS_SETTLE_MS, () => void refresh($))
}

// 펼침/접힘은 보는 취향이라 모든 대화방이 함께 쓴다: 마지막 선택을 저장해 두고 대화방을 열 때 적용한다
async function toggleExpanded($: any) {
  const open = await update($, expanded, was => !was)
  if (open) void countFixed($) // 직접 펼쳤을 때는 느렸던 적이 있어도 다시 센다
  try {
    await $.store.set('expanded', open)
  } catch {
    // 저장하지 못해도 이 대화방에서는 그대로 동작한다
  }
}
async function restoreExpanded($: any) {
  try {
    const saved = await $.store.get('expanded')
    if (typeof saved === 'boolean') await update($, expanded, () => saved)
  } catch {
    // 읽지 못하면 접힌 상태로 시작한다
  }
}

// 막대 조각 너비: 앱은 정수 퍼센트만 받는다. 작은 조각도 최소 1%로 보이되, 합이 100%를 넘지 않게.
function widths(tokens: number[], window: number): string[] {
  let left = 100
  return tokens.map(n => {
    const want = window > 0 && n > 0 ? Math.max(1, Math.round((n / window) * 100)) : 0
    const got = Math.max(0, Math.min(left, want))
    left -= got
    return `${got}%`
  })
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'context-card',
      description: '입력창 위 컨텍스트 줄 켜기/끄기',
    })
    started($)
    return next(e)
  })

  // /context-card → 입력창 위 줄 켜기/끄기
  on('command.run', { command: 'context-card' }, async $ => {
    const nowHidden = !(await read($, hidden))
    // 끈 상태는 이 대화방에 저장해 앱을 다시 실행해도 유지한다. 켜면 저장을 지운다(기본이 켜짐)
    if (nowHidden) await update($, hidden, () => true, { lasts: 'transcript' })
    else await update($, hidden, () => false)
    if (!nowHidden) void refresh($)
    return { text: nowHidden ? '컨텍스트 줄을 껐습니다. 다시 켜려면 /context-card' : '컨텍스트 줄을 켰습니다.' }
  })

  // 도구 실행이 끝날 때마다(작업 중간), 턴이 끝날 때 숫자를 다시 읽는다
  on('tool.call', async ($, e, next) => {
    const r = await next(e)
    if (!e.agentId) void refresh($) // 하위 에이전트의 도구는 이 대화방 컨텍스트와 무관하다
    return r
  })

  on('turn.complete', async ($, e, next) => {
    const r = await next(e)
    if (!e.agentId) void refresh($)
    return r
  })

  // 모델이 바뀐 직후(모델 메뉴, /model, 자동 전환). 데스크톱 앱의 모델 변경은 command.run으로 오지 않는다.
  on('classic.PostModelSwitch', async ($, e, next) => {
    const r = await next(e)
    void modelSwitched($)
    return r
  })

  // MCP 서버가 연결되거나 끊긴 뒤
  on('state.set', { plugin: 'engine', key: 'servers' }, async ($, e, next) => {
    const r = await next(e)
    serversChanged($)
    return r
  })

  // 대화가 바뀐 뒤: 이어 열기, 되감기, 분기, /clear
  on('session.load', async ($, e, next) => {
    const r = await next(e)
    void refresh($)
    return r
  })

  // 슬래시 명령(/autocompact 등)이 끝난 뒤에도 다시 읽는다: 창 크기가 바뀔 수 있다
  on('command.run', async ($, e, next) => {
    const r = await next(e)
    if (e.command !== 'context-card') void refresh($)
    return r
  })

  on('session.compact', async ($, e, next) => {
    const r = await next(e)
    // precompute는 요약을 미리 만들어 둘 뿐 대화를 바꾸지 않는다
    if (!e.agentId && e.trigger !== 'precompute') compacted($)
    return r
  })

  // 입력창 바로 위 한 줄: 오른쪽 패널(사용량·환경)을 가리지 않고 항상 보인다.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    // 터미널에서는 하위 에이전트 대화가 메인 대화 자리를 대신하므로 그리지 않는다(값은 메인 대화의 것).
    // 데스크톱 앱에서는 옆 패널에 열리고 메인 대화가 그대로 보이므로 계속 그린다
    if (e.surface === 'terminal' && e.props.view?.agentId) return next(e)
    const c = await read($, ctx)
    if (e.props.hasSurvey || !c || c.percent === undefined || (await read($, hidden))) return next(e)
    const { Box, Text, Button } = $.ui.resolve(e)
    const pct = c.percent
    const open = await read($, expanded)
    if (open && !detailsShown) {
      detailsShown = true
      void refresh($)
    }
    const used = c.rows.filter(r => r.kind === 'used').sort((a, b) => b.tokens - a.tokens)

    // 펼치면 /context와 같은 순서(큰 것부터)·색으로 나눈 막대와 압축 여유분, 접으면 사용량 한 색 막대
    const buffer = c.rows.find(r => r.kind === 'buffer')
    const segs = open
      ? used.map((r, i) => ({
          key: r.id || r.name,
          name: (r.id && SHORT[r.id]) || r.name,
          tokens: r.tokens,
          color: PALETTE[i] ?? SEG_REST,
        }))
      : [{ key: 'used', name: '사용', tokens: c.tokens ?? 0, color: PALETTE[0]! }]
    const bufSeg = open && buffer ? [{ key: 'buffer', name: '여유분', tokens: buffer.tokens, color: SEG_BUFFER }] : []
    const barSegs = [...segs, ...bufSeg]
    const barW = widths(barSegs.map(s => s.tokens), c.window)

    return (
      <Box flexDirection="column">
        <Box flexDirection="row" alignItems="center">
          <Box flexShrink={0} paddingRight={1}>
            <Text bold>컨텍스트 {pct}%</Text>
          </Box>
          {/* 막대: 회색 바탕 위에 색 조각 */}
          <Box flexGrow={1} flexDirection="row" height={1} backgroundColor={TRACK}>
            {/* /context 막대처럼: 사용 구간, 바로 뒤에 압축 여유분 */}
            {barSegs.map((s, i) =>
              barW[i] === '0%' ? null : <Box key={s.key} width={barW[i]} height={1} backgroundColor={s.color} />,
            )}
          </Box>
          <Box flexShrink={0} paddingLeft={1} paddingRight={1}>
            <Text dimColor>
              {k(c.tokens)} / {k(c.window)}
            </Text>
          </Box>
          <Button key="toggle" label={open ? '접기' : '내역'} onPress={() => toggleExpanded($)} />
        </Box>
        {/* 범례: 막대 색과 같은 점 + 이름 + 토큰, 끝에 압축 기준 */}
        {open && (
          <Box flexDirection="row" flexWrap="wrap">
            {barSegs.map(s => (
              <Box key={s.key} paddingRight={2} flexShrink={0}>
                <Text>
                  <Text color={s.color}>●</Text> {s.name} <Text dimColor>{k(s.tokens)}</Text>
                </Text>
              </Box>
            ))}
            {c.autoCompactAt !== undefined && (
              <Box flexShrink={0}>
                <Text dimColor>압축 기준 {k(c.autoCompactAt)}</Text>
              </Box>
            )}
          </Box>
        )}
      </Box>
    )
  })
}
