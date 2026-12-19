/** 共享状态模型（与 Trystero makeState / makeUserState 映射一一对应） */
export type Phase = 'waiting' | 'playing' | 'over';
export type Mode = '1v1' | '2v2' | '3v3';
export type Team = 'A' | 'B';

export interface Profile {
  name: string;
  team: Team | null;
  ready: boolean;
}

export interface RoomState {
  code: string;
  hostId: string;
  phase: Phase;
  mode: Mode;
  token: string;              // 本局令字（房主自动出题）
  usedLines: string[];        // 已出句文本，用于判重
  turn: { team: Team; userId: string; deadline: number } | null;
  scores: { A: number; B: number };
  round: number;
  maxRounds: number;
  result: string | null;
}

/** 瞬时事件（makeAction） */
export interface SubmitIntent { type: 'submit'; line: string; }
export interface StartIntent { type: 'start'; }
export interface TickIntent { type: 'tick'; now: number; }
export interface HostGoneIntent { type: 'hostGone'; }
export type Intent = SubmitIntent | StartIntent | TickIntent | HostGoneIntent;

/** 词库静态数据结构 */
export interface PoemMeta {
  app: string;
  source: string;
  license: string;
  pipeline: string;
  tokens: { char: string; count: number; file: string }[];
  totalLines: number;
  indexedEntries: number;
  totalWorks: number;
  workShards: number;
  dynasties: string[];
  note: string;
  boundary: string;
  generated: string;
}
/** [句文本, 作品分片号, 分片内作品索引] */
export type LineRow = [string, number, number];
/** [作者, 篇名, 朝代, 全文] */
export type WorkRow = [string, string, string, string];

export const MODE_CAPACITY: Record<Mode, number> = { '1v1': 2, '2v2': 4, '3v3': 6 };
export const TEAM_CAPACITY: Record<Mode, number> = { '1v1': 1, '2v2': 2, '3v3': 3 };
