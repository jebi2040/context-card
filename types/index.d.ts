export type CtxRow = { id?: string; name: string; kind: 'used' | 'buffer'; tokens: number }

export type Ctx = {
  /** 마지막 응답 기준 사용률(0~100), 첫 응답 전에는 없음 */
  percent?: number
  /** 사용 중인 입력 토큰 */
  tokens?: number
  /** 모델의 컨텍스트 창 크기 */
  window: number
  /** 자동 압축 기준 토큰 */
  autoCompactAt?: number
  /** 항목별 내역 (고정 항목은 정밀 계산 값, 없으면 PC 안 추정) */
  rows: CtxRow[]
}

declare module 'claude-code' {
  interface PluginState {
    'context-card': { ctx: Shaped<Ctx | null>; hidden: boolean; expanded: boolean }
  }
}
