// Smooths tracking measurements while keeping fast movements responsive.
// 1€ Filter: Géry Casiez, Nicolas Roussel and Daniel Vogel, CHI 2012.
// https://gery.casiez.net/1euro/
// TypeScript reference: Alix Goguey and Géry Casiez.
// https://github.com/casiez/OneEuroFilter/blob/main/typescript/src/OneEuroFilter.ts
/*!
 * Copyright 2019 Inria
 * BSD-3-Clause: https://opensource.org/licenses/BSD-3-Clause
 *
 * Redistribution and use in source and binary forms, with or without
 * modification, are permitted provided that the following conditions are met:
 *
 * 1. Redistributions of source code must retain the above copyright notice, this list of conditions
 * and the following disclaimer.
 * 2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions
 * and the following disclaimer in the documentation and/or other materials provided with the distribution.
 * 3. Neither the name of the copyright holder nor the names of its contributors may be used to endorse or
 * promote products derived from this software without specific prior written permission.
 *
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES,
 * INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
 * DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
 * SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
 * LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN
 * CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
 * SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
 */

// Filters one scalar signal with a cutoff that increases as the measured motion speeds up.
export class OneEuroFilter {
  private value = 0;
  private previous = 0;
  private derivative = 0;
  private time = -Infinity;

  // Cutoffs are in hertz. Beta controls how strongly speed raises the signal cutoff.
  constructor(
    private minCutoff = 8,
    private beta = 30,
    private derivativeCutoff = 1,
  ) {}

  // Filters a sample at a millisecond timestamp, restarting after a tracking interruption.
  update(value: number, time: number, reset = false): number {
    const dt = (time - this.time) / 1000;
    if (reset || !Number.isFinite(dt) || dt <= 0 || dt > 0.25) {
      this.value = this.previous = value;
      this.derivative = 0;
    } else {
      // Smooth the measured speed before using it to choose the signal's responsiveness.
      const alpha = (cutoff: number) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));
      this.derivative +=
        alpha(this.derivativeCutoff) * ((value - this.previous) / dt - this.derivative);
      // Blend the sample with the previous output using the speed-adjusted cutoff.
      this.value +=
        alpha(this.minCutoff + this.beta * Math.abs(this.derivative)) * (value - this.value);
      this.previous = value;
    }
    this.time = time;
    return this.value;
  }
}
