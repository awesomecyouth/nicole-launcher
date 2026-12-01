/**
 * 米哈游接口常量:DS 盐值、UA、app_id、错误码
 * 全部值经 runtime 值容器(可被 mihoyo-constants.json 配置覆盖),更换盐值/UA 无需发版
 * 来源:内置默认值取自 Snap.Hutao Remastered(HoyolabOptions/SaltConstants,2026-11 版本)
 */
import { load, type Store } from '@tauri-apps/plugin-store'

/** 可配置常量的键(与配置文件中的键一一对应) */
export interface MihoyoConstants {
  /** DS 盐值:Gen1(K2/LK2,签到/祈愿)、Gen2(X4/X6/PROD,便笺) */
  LK2: string
  K2: string
  X4: string
  X6: string
  PROD: string
  /** Passport 盐(Gen2 + 6 位字符 r;国服统一换票 ma-cn-session/app/exchange 用) */
  PASSPORT: string
  OSX4: string
  OSX6: string
  /** 米游社国服版本(x-rpc-app_version 与 UA 共用) */
  bbsAppVersion: string
  /** 米游社国际服版本(UA 用) */
  bbsAppVersionOs: string
  /** HoyoPlay 容器 UA */
  hypUa: string
}

/** 内置默认值(随米游社版本漂移时发版更新;用户可经配置文件先行覆盖) */
const DEFAULTS: MihoyoConstants = {
  LK2: '8fb73233f73e200aa1f818b5705d4442',
  K2: '24cf11fb14a84f0683e7cadf7c788ba2',
  X4: 'xV8v4Qu54lUKrEYFZkJhB8cuOh9Asafs',
  X6: 't0qEgfub6cvueAPgR5m9aQWWVciEer7v',
  PROD: 't0qEgfub6cvueAPgR5m9aQWWVciEer7v',
  PASSPORT: 'JwYDpKvLj6MrMqqYU6jTKF17KNO2PXoS',
  OSX4: 'h4c1d6ywfq5bsbnbhm1bzq7bxzzv6srt',
  OSX6: 'okr4obncj8bw5a65hbnn5oo6ixjc3l9w',
  bbsAppVersion: '2.119.0',
  bbsAppVersionOs: '4.20.0',
  hypUa: 'HYPContainer/1.1.4.133',
}

/** 运行时值:默认值 + 配置文件覆盖(headers 等模块直接读) */
export const values: MihoyoConstants = { ...DEFAULTS }

export type SaltName = 'LK2' | 'K2' | 'X4' | 'X6' | 'PROD' | 'PASSPORT' | 'OSX4' | 'OSX6'

/** 当前盐值(DS 签名用) */
export function salt(name: SaltName): string {
  return values[name]
}

export const HYP_APP_ID = { cn: 'ddxf5dufpuyo', os: 'ddxf6vlr1reo' } as const

/** 米游社 BBS UA(签到 / 便笺 / 角色列表;版本可配置) */
export function bbsUa(isOversea = false): string {
  return isOversea
    ? `Mozilla/5.0 (Windows NT 10.0; Win64; x64) miHoYoBBSOversea/${values.bbsAppVersionOs}`
    : `Mozilla/5.0 (Windows NT 10.0; Win64; x64) miHoYoBBS/${values.bbsAppVersion}`
}

/**
 * 从配置文件加载覆盖(mihoyo-constants.json,与 users.json 同目录);
 * 仅覆盖文件中出现的键,其余保持内置默认;非 Tauri 环境静默跳过。
 * main.ts 启动时调用一次;文件改动由用户手动改 + 重启生效(低频操作)
 */
export async function loadConstants(): Promise<void> {
  if (!('__TAURI_INTERNALS__' in window)) return
  try {
    const store: Store = await load('mihoyo-constants.json', { autoSave: true })
    const overrides = (await store.get<Partial<MihoyoConstants>>('constants')) ?? {}
    Object.assign(values, overrides)
    console.info('[constants] loaded from mihoyo-constants.json:', overrides)
  } catch {
    // 配置文件不可用:静默使用内置默认值
  }
}

/** 米哈游通用响应已知错误码 */
export const RETCODE = {
  /** 扫码登录二维码过期 */
  QR_EXPIRED: -3501,
  /** 风控,需要验证(geetest) */
  RISK_VERIFY: 1034,
  /** Cookie 失效 */
  COOKIE_INVALID: -3201,
  /** 今日已签到 */
  ALREADY_SIGNED: -5003,
  /** 补签次数用尽 */
  RESIGN_EXHAUSTED: -5005,
} as const

/** 通用响应包装 {retcode, message, data} */
export interface MiHoYoResponse<T> {
  retcode: number
  message: string
  data: T
}
