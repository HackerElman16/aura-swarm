import { EventEmitter } from 'eventemitter3';
import type { SessionStore, ToolCallRow, SessionRow } from '../storage/SessionStore.js';

/**
 * DVR-style replay of a recorded session. Re-emits the recorded tool calls
 * with their original inter-event spacing (scaled by playback speed), so the
 * same UI components that render live data can render history unchanged.
 */

export type PlaybackSpeed = 0.25 | 0.5 | 1 | 2 | 4;

export interface ReplayProgress {
  current: number;
  total: number;
  elapsed: number;
  durationMs: number;
  playing: boolean;
  speed: PlaybackSpeed;
}

export interface SessionReplayEvents {
  loaded: (session: SessionRow, total: number) => void;
  call: (row: ToolCallRow, index: number) => void;
  progress: (progress: ReplayProgress) => void;
  play: () => void;
  pause: () => void;
  ended: () => void;
  seeked: (index: number) => void;
}

export class SessionReplay extends EventEmitter<SessionReplayEvents> {
  private session: SessionRow | null = null;
  private calls: ToolCallRow[] = [];
  private index = 0;
  private playing = false;
  private speed: PlaybackSpeed = 1;
  private timer: NodeJS.Timeout | null = null;
  private baseTimestamp = 0;
  private durationMs = 0;

  constructor(private readonly store: SessionStore) {
    super();
  }

  load(sessionId: string): void {
    const session = this.store.getSession(sessionId);
    if (session === null) {
      throw new Error(`session not found: ${sessionId}`);
    }
    this.stopTimer();
    this.session = session;
    this.calls = this.store.getToolCalls(sessionId);
    this.index = 0;
    this.playing = false;
    this.baseTimestamp = this.calls[0]?.timestamp ?? session.startedAt;
    const last = this.calls[this.calls.length - 1];
    this.durationMs = last !== undefined ? last.timestamp - this.baseTimestamp : 0;
    this.emit('loaded', session, this.calls.length);
    this.emitProgress();
  }

  play(): void {
    if (this.session === null || this.playing) return;
    if (this.index >= this.calls.length) this.index = 0;
    this.playing = true;
    this.emit('play');
    this.scheduleNext();
  }

  pause(): void {
    if (!this.playing) return;
    this.playing = false;
    this.stopTimer();
    this.emit('pause');
    this.emitProgress();
  }

  toggle(): void {
    if (this.playing) this.pause();
    else this.play();
  }

  /** Emits exactly one call and advances. */
  step(): void {
    if (this.session === null) return;
    this.pause();
    this.emitCurrentAndAdvance();
  }

  setSpeed(speed: PlaybackSpeed): void {
    this.speed = speed;
    this.emitProgress();
    if (this.playing) {
      this.stopTimer();
      this.scheduleNext();
    }
  }

  getSpeed(): PlaybackSpeed {
    return this.speed;
  }

  /** Seeks to the first call at/after `timestamp` (absolute epoch ms). */
  seek(timestamp: number): void {
    if (this.session === null) return;
    let target = this.calls.findIndex((c) => c.timestamp >= timestamp);
    if (target === -1) target = this.calls.length;
    this.index = target;
    this.emit('seeked', target);
    this.emitProgress();
  }

  /** Seeks to a fractional position 0..1 of the timeline. */
  seekFraction(fraction: number): void {
    if (this.session === null || this.calls.length === 0) return;
    const clamped = Math.min(1, Math.max(0, fraction));
    const idx = Math.round(clamped * (this.calls.length - 1));
    this.index = idx;
    this.emit('seeked', idx);
    this.emitProgress();
  }

  getProgress(): ReplayProgress {
    return {
      current: this.index,
      total: this.calls.length,
      elapsed: this.elapsedMs(),
      durationMs: this.durationMs,
      playing: this.playing,
      speed: this.speed,
    };
  }

  getSession(): SessionRow | null {
    return this.session;
  }

  getCalls(): readonly ToolCallRow[] {
    return this.calls;
  }

  getCurrentCall(): ToolCallRow | null {
    return this.calls[Math.min(this.index, this.calls.length - 1)] ?? null;
  }

  private scheduleNext(): void {
    if (!this.playing || this.session === null) return;
    if (this.index >= this.calls.length) {
      this.finish();
      return;
    }
    const current = this.calls[this.index];
    const next = this.calls[this.index + 1];
    this.emitCurrentAndAdvance();

    if (next === undefined || current === undefined) {
      this.finish();
      return;
    }
    const gap = Math.max(0, next.timestamp - current.timestamp);
    const delay = Math.min(5000, gap / this.speed);
    this.timer = setTimeout(() => this.scheduleNext(), delay);
  }

  private emitCurrentAndAdvance(): void {
    const row = this.calls[this.index];
    if (row === undefined) return;
    this.emit('call', row, this.index);
    this.index++;
    this.emitProgress();
  }

  private finish(): void {
    this.playing = false;
    this.stopTimer();
    this.emit('ended');
    this.emitProgress();
  }

  private elapsedMs(): number {
    const cur = this.calls[Math.min(this.index, this.calls.length - 1)];
    if (cur === undefined) return 0;
    return Math.max(0, cur.timestamp - this.baseTimestamp);
  }

  private emitProgress(): void {
    this.emit('progress', this.getProgress());
  }

  private stopTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  dispose(): void {
    this.stopTimer();
    this.removeAllListeners();
  }
}
