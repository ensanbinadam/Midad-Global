/* Midad — SPDX-License-Identifier: GPL-3.0-only */
'use strict';
(() => {
  function words(text) { const pattern = /\S+/gu; let count = 0; while (pattern.exec(text)) count++; return count; }
  class TextMetrics {
    constructor(text = '') { this.reset(text); }
    reset(text) { this.source = text; this.words = words(text); return this.words; }
    replace(source, start, end, replacement, next) {
      if (this.source !== source) this.reset(source);
      // One unchanged character on each side preserves token connectivity,
      // including scripts and long identifiers without spaces.
      const left = Math.max(0, start - 1), right = Math.min(source.length, end + 1);
      this.words += words(source.slice(left, start) + replacement + source.slice(end, right)) - words(source.slice(left, right));
      this.source = next === undefined ? source.slice(0, start) + replacement + source.slice(end) : next;
      return this.words;
    }
  }
  globalThis.MidadTextMetrics = Object.freeze({ TextMetrics, words });
})();
