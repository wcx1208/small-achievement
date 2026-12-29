/**
 * 0-KB 离线 Web Audio API 专注白噪音与颂钵完成音引擎：
 * - 零外部音频文件，100% 离线可用
 * - 严格在用户手势触发后创建/唤醒 AudioContext，不支持时静默降级
 */

export type SoundscapeType = 'off' | 'rain' | 'pink' | 'wind'

export const SOUNDSCAPE_OPTIONS: { id: SoundscapeType; label: string; desc: string }[] = [
  { id: 'off', label: '静音', desc: '安静专注' },
  { id: 'rain', label: '微雨', desc: '细腻雨声' },
  { id: 'pink', label: '暖噪', desc: '柔和粉红噪音' },
  { id: 'wind', label: '松风', desc: '轻柔林间风声' },
]

class SoundscapeEngine {
  private ctx: AudioContext | null = null
  private activeSource: AudioBufferSourceNode | null = null
  private activeLfo: OscillatorNode | null = null
  private masterGain: GainNode | null = null
  private current: SoundscapeType = 'off'

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return null
    try {
      if (!this.ctx) this.ctx = new AudioCtx()
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume()
      }
      return this.ctx
    } catch {
      return null
    }
  }

  private createNoiseBuffer(ctx: AudioContext, kind: 'pink' | 'brown'): AudioBuffer {
    const sampleRate = ctx.sampleRate
    const length = sampleRate * 4
    const buffer = ctx.createBuffer(1, length, sampleRate)
    const data = buffer.getChannelData(0)

    if (kind === 'pink') {
      let b0 = 0
      let b1 = 0
      let b2 = 0
      let b3 = 0
      let b4 = 0
      let b5 = 0
      let b6 = 0
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1
        b0 = 0.99886 * b0 + white * 0.0555179
        b1 = 0.99332 * b1 + white * 0.0750759
        b2 = 0.96900 * b2 + white * 0.1538520
        b3 = 0.86650 * b3 + white * 0.3104856
        b4 = 0.55000 * b4 + white * 0.5329522
        b5 = -0.7616 * b5 - white * 0.0168980
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.04
        b6 = white * 0.115926
      }
    } else {
      let lastOut = 0
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1
        lastOut = (lastOut + 0.02 * white) / 1.02
        data[i] = lastOut * 0.28
      }
    }
    return buffer
  }

  public stop(): void {
    this.current = 'off'
    try {
      if (this.masterGain && this.ctx) {
        const now = this.ctx.currentTime
        this.masterGain.gain.cancelScheduledValues(now)
        this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now)
        this.masterGain.gain.linearRampToValueAtTime(0.0001, now + 0.15)
      }
      const src = this.activeSource
      const lfo = this.activeLfo
      this.activeSource = null
      this.activeLfo = null
      this.masterGain = null
      window.setTimeout(() => {
        try {
          src?.stop()
          src?.disconnect()
          lfo?.stop()
          lfo?.disconnect()
        } catch {
          /* ignore */
        }
      }, 170)
    } catch {
      this.activeSource = null
      this.activeLfo = null
      this.masterGain = null
    }
  }

  public setSound(type: SoundscapeType): SoundscapeType {
    if (type === this.current) return this.current
    this.stop()
    if (type === 'off') return 'off'

    const ctx = this.ensureContext()
    if (!ctx) return 'off'

    try {
      const source = ctx.createBufferSource()
      source.buffer = this.createNoiseBuffer(ctx, type === 'wind' ? 'brown' : 'pink')
      source.loop = true

      const gain = ctx.createGain()
      const now = ctx.currentTime
      gain.gain.setValueAtTime(0.0001, now)
      gain.gain.linearRampToValueAtTime(type === 'rain' ? 0.34 : type === 'pink' ? 0.24 : 0.38, now + 0.4)

      if (type === 'rain') {
        const highpass = ctx.createBiquadFilter()
        highpass.type = 'highpass'
        highpass.frequency.value = 320
        const lowpass = ctx.createBiquadFilter()
        lowpass.type = 'lowpass'
        lowpass.frequency.value = 2600
        source.connect(highpass)
        highpass.connect(lowpass)
        lowpass.connect(gain)
      } else if (type === 'wind') {
        const filter = ctx.createBiquadFilter()
        filter.type = 'lowpass'
        filter.frequency.value = 420
        filter.Q.value = 1.8
        const lfo = ctx.createOscillator()
        const lfoGain = ctx.createGain()
        lfo.frequency.value = 0.12
        lfoGain.gain.value = 180
        lfo.connect(lfoGain)
        lfoGain.connect(filter.frequency)
        lfo.start()
        this.activeLfo = lfo
        source.connect(filter)
        filter.connect(gain)
      } else {
        const lowpass = ctx.createBiquadFilter()
        lowpass.type = 'lowpass'
        lowpass.frequency.value = 1400
        source.connect(lowpass)
        lowpass.connect(gain)
      }

      gain.connect(ctx.destination)
      source.start()
      this.activeSource = source
      this.masterGain = gain
      this.current = type
      return type
    } catch {
      this.stop()
      return 'off'
    }
  }

  public getCurrent(): SoundscapeType {
    return this.current
  }

  /** 专注完成的温和颂钵余韵提示音 */
  public playChime(): void {
    const ctx = this.ensureContext()
    if (!ctx) return
    try {
      const now = ctx.currentTime
      const freqs = [528, 1056, 1584]
      const vols = [0.16, 0.06, 0.025]
      freqs.forEach((f, idx) => {
        const osc = ctx.createOscillator()
        const gain = ctx.createGain()
        osc.type = 'sine'
        osc.frequency.setValueAtTime(f, now)
        gain.gain.setValueAtTime(0.0001, now)
        gain.gain.exponentialRampToValueAtTime(vols[idx], now + 0.03)
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.2)
        osc.connect(gain)
        gain.connect(ctx.destination)
        osc.start(now)
        osc.stop(now + 2.3)
      })
    } catch {
      /* ignore */
    }
  }
}

export const soundscape = new SoundscapeEngine()
