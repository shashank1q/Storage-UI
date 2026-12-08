/**
 * Incremental SHA-256 (browser-friendly, no dependencies).
 * Used for large download verification without holding the full file in RAM.
 */

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
  0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
])

export class Sha256Stream {
  private h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c,
    0x1f83d9ab, 0x5be0cd19,
  ])
  private buffer = new Uint8Array(64)
  private bufferLength = 0
  private bytesHashed = 0
  private finalized = false

  update(data: ArrayBuffer | Uint8Array): void {
    if (this.finalized) throw new Error('Hasher already finalized')
    const input =
      data instanceof Uint8Array
        ? data
        : new Uint8Array(data)

    this.bytesHashed += input.length
    let offset = 0

    if (this.bufferLength > 0) {
      const need = 64 - this.bufferLength
      const take = Math.min(need, input.length)
      this.buffer.set(input.subarray(0, take), this.bufferLength)
      this.bufferLength += take
      offset = take
      if (this.bufferLength === 64) {
        this.compress(this.buffer)
        this.bufferLength = 0
      }
    }

    while (offset + 64 <= input.length) {
      this.compress(input.subarray(offset, offset + 64))
      offset += 64
    }

    if (offset < input.length) {
      this.buffer.set(input.subarray(offset))
      this.bufferLength = input.length - offset
    }
  }

  digestHex(): string {
    if (!this.finalized) {
      const bitLenHi = Math.floor(this.bytesHashed / 0x20000000)
      const bitLenLo = (this.bytesHashed << 3) >>> 0

      this.buffer[this.bufferLength++] = 0x80
      if (this.bufferLength > 56) {
        while (this.bufferLength < 64) this.buffer[this.bufferLength++] = 0
        this.compress(this.buffer)
        this.bufferLength = 0
      }
      while (this.bufferLength < 56) this.buffer[this.bufferLength++] = 0

      const view = new DataView(this.buffer.buffer, this.buffer.byteOffset, 64)
      view.setUint32(56, bitLenHi)
      view.setUint32(60, bitLenLo)
      this.compress(this.buffer)
      this.finalized = true
    }

    return Array.from(this.h)
      .map((w) => w.toString(16).padStart(8, '0'))
      .join('')
  }

  private w = new Uint32Array(64)

  private compress(chunk: Uint8Array): void {
    const w = this.w
    const hs = this.h
    for (let i = 0; i < 16; i++) {
      const j = i * 4
      w[i] =
        (chunk[j]! << 24) | (chunk[j + 1]! << 16) | (chunk[j + 2]! << 8) | chunk[j + 3]!
    }
    for (let i = 16; i < 64; i++) {
      const x = w[i - 15]!
      const y = w[i - 2]!
      const s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3)
      const s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10)
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) | 0
    }

    let a = hs[0]!
    let b = hs[1]!
    let c = hs[2]!
    let d = hs[3]!
    let e = hs[4]!
    let f = hs[5]!
    let g = hs[6]!
    let h = hs[7]!
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))
      const ch = (e & f) ^ (~e & g)
      const temp1 = (h + S1 + ch + K[i]! + w[i]!) | 0
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))
      const maj = (a & b) ^ (a & c) ^ (b & c)
      const temp2 = (S0 + maj) | 0
      h = g
      g = f
      f = e
      e = (d + temp1) | 0
      d = c
      c = b
      b = a
      a = (temp1 + temp2) | 0
    }

    hs[0] = (hs[0]! + a) >>> 0
    hs[1] = (hs[1]! + b) >>> 0
    hs[2] = (hs[2]! + c) >>> 0
    hs[3] = (hs[3]! + d) >>> 0
    hs[4] = (hs[4]! + e) >>> 0
    hs[5] = (hs[5]! + f) >>> 0
    hs[6] = (hs[6]! + g) >>> 0
    hs[7] = (hs[7]! + h) >>> 0
  }
}
