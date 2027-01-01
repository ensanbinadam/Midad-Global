/* Midad — SPDX-License-Identifier: GPL-3.0-only */
/* Local PCM16 journal. Stored Blob parts avoid retaining a whole Float32 recording. */
'use strict';
(() => {
  const RATE = 16000;
  const DB_NAME = globalThis.MidadStorage?.KEY === 'midad.documents.v1' ? 'midad-arabic-recordings-v1' : 'midad-global-recordings-v1';
  const id = () => globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2);

  function pcm16(samples) {
    const bytes = new Uint8Array(samples.length * 2);
    const view = new DataView(bytes.buffer);
    for (let i = 0; i < samples.length; i++) {
      const value = Number.isFinite(samples[i]) ? Math.max(-1, Math.min(1, samples[i])) : 0;
      view.setInt16(i * 2, Math.round(value * 32767), true);
    }
    return bytes;
  }

  function waveHeader(samples) {
    const size = samples * 2;
    // RF64 preserves sizes beyond the RIFF 4 GiB boundary without truncating audio.
    const large = size > 0xffffffff - 36;
    const bytes = new Uint8Array(large ? 80 : 44);
    const view = new DataView(bytes.buffer);
    const text = (offset, value) => [...value].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
    text(0, large ? 'RF64' : 'RIFF');
    view.setUint32(4, large ? 0xffffffff : size + 36, true);
    text(8, 'WAVE');
    let offset = 12;
    if (large) {
      text(offset, 'ds64'); view.setUint32(offset + 4, 28, true);
      view.setBigUint64(offset + 8, BigInt(size + 72), true);
      view.setBigUint64(offset + 16, BigInt(size), true);
      view.setBigUint64(offset + 24, BigInt(samples), true);
      offset += 36;
    }
    text(offset, 'fmt '); view.setUint32(offset + 4, 16, true);
    view.setUint16(offset + 8, 1, true); view.setUint16(offset + 10, 1, true);
    view.setUint32(offset + 12, RATE, true); view.setUint32(offset + 16, RATE * 2, true);
    view.setUint16(offset + 20, 2, true); view.setUint16(offset + 22, 16, true);
    text(offset + 24, 'data'); view.setUint32(offset + 28, large ? 0xffffffff : size, true);
    return bytes;
  }

  function createStore({ indexedDB = globalThis.indexedDB, keyRange = globalThis.IDBKeyRange, locks = globalThis.navigator?.locks, name = DB_NAME } = {}) {
    let opening;
    const active = new Map();
    function open() {
      if (!indexedDB) return Promise.reject(Error('IndexedDB unavailable'));
      if (!opening) opening = new Promise((resolve, reject) => {
        const request = indexedDB.open(name, 1);
        request.onupgradeneeded = () => {
          const db = request.result;
          db.createObjectStore('sessions', { keyPath: 'id' });
          db.createObjectStore('chunks', { keyPath: ['sessionId', 'index'] });
        };
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(Error('Recording database blocked'));
        request.onsuccess = () => {
          const db = request.result;
          db.onversionchange = () => { db.close(); opening = null; };
          resolve(db);
        };
      }).catch(error => { opening = null; throw error; });
      return opening;
    }
    function transaction(db, stores, mode, work) {
      return new Promise((resolve, reject) => {
        const tx = db.transaction(stores, mode);
        let result;
        tx.oncomplete = () => resolve(result?.result);
        tx.onabort = () => reject(tx.error || Error('Recording transaction aborted'));
        tx.onerror = () => {}; // onabort reports the final transaction result.
        try { result = work(tx); } catch (error) { tx.abort(); reject(error); }
      });
    }
    const range = sessionId => keyRange.bound([sessionId, 0], [sessionId, Number.MAX_SAFE_INTEGER]);
    const lockName = sessionId => DB_NAME + ':' + sessionId;
    async function hold(sessionId) {
      if (!locks) return () => {};
      let release;
      await new Promise((resolve, reject) => {
        locks.request(lockName(sessionId), () => new Promise(done => { release = done; resolve(); })).catch(reject);
      });
      return () => release();
    }
    async function storedRecording(sessionId) {
      const db = await open();
      return transaction(db, ['sessions', 'chunks'], 'readonly', tx => {
        const result = {};
        const meta = tx.objectStore('sessions').get(sessionId);
        const chunks = tx.objectStore('chunks').getAll(range(sessionId));
        meta.onsuccess = () => { result.meta = meta.result; };
        chunks.onsuccess = () => { result.parts = chunks.result; };
        return { result };
      });
    }

    class Recording {
      constructor(meta, db, onError, initialError, release) {
        this.meta = meta; this.db = db; this.onError = onError; this.error = initialError || null;
        this.samples = 0; this.index = 0; this.parts = []; this.buffered = 0;
        this.pendingBytes = 0; this.memoryBytes = 0; this.unsaved = [];
        this.chain = Promise.resolve(); this.finished = null; this.closed = false; this.release = release;
      }
      get persistent() { return !!this.db && !this.error; }
      append(samples) {
        if (this.closed) throw Error('Recording already finished');
        if (!(samples instanceof Float32Array)) throw Error('Invalid recording samples');
        this.parts.push(pcm16(samples)); this.samples += samples.length; this.buffered += samples.length;
        if (this.buffered >= RATE) this.checkpoint();
      }
      checkpoint() {
        if (!this.buffered) return this.chain;
        const part = { sessionId: this.meta.id, index: this.index++, blob: new Blob(this.parts), samples: this.buffered };
        const total = this.samples;
        this.parts = []; this.buffered = 0; this.pendingBytes += part.blob.size;
        this.chain = this.chain.then(async () => {
          try {
            if (!this.db || this.error) throw this.error || Error('IndexedDB unavailable');
            await transaction(this.db, ['sessions', 'chunks'], 'readwrite', tx => {
              tx.objectStore('chunks').put(part);
              tx.objectStore('sessions').put({ ...this.meta, samples: total, chunks: part.index + 1 });
            });
          } catch (error) {
            this.unsaved.push(part); this.memoryBytes += part.blob.size;
            const firstFailure = this.db && !this.error;
            this.error = error;
            if (firstFailure) { try { this.onError?.(error); } catch {} }
          } finally { this.pendingBytes -= part.blob.size; }
        });
        return this.chain;
      }
      finish(outcome = 'complete') {
        if (this.finished) return this.finished;
        this.closed = true;
        this.finished = (async () => {
          this.checkpoint(); await this.chain;
          this.meta = { ...this.meta, samples: this.samples, chunks: this.index, outcome, endedAt: Date.now() };
          if (this.persistent) {
            try { await transaction(this.db, ['sessions'], 'readwrite', tx => tx.objectStore('sessions').put(this.meta)); }
            catch (error) { this.error = error; }
          }
          const blob = await blobFor(this.meta.id);
          // A persisted session can be reopened from IndexedDB; release its live wrapper.
          if (this.persistent) active.delete(this.meta.id);
          return blob;
        })().finally(() => this.release());
        return this.finished;
      }
    }

    async function start(metadata = {}, { onError } = {}) {
      const meta = { ...metadata, id: id(), createdAt: Date.now(), samples: 0, chunks: 0, outcome: 'interrupted' };
      const release = await hold(meta.id);
      let db, error;
      try {
        db = await open();
        await transaction(db, ['sessions'], 'readwrite', tx => tx.objectStore('sessions').add(meta));
      } catch (reason) { db = null; error = reason; }
      const recording = new Recording(meta, db, onError, error, release);
      active.set(meta.id, recording);
      return recording;
    }
    async function list() {
      let stored = [];
      try { const db = await open(); stored = await transaction(db, ['sessions'], 'readonly', tx => tx.objectStore('sessions').getAll()); }
      catch (error) { if (!active.size) throw error; }
      const sessions = new Map(stored.map(meta => [meta.id, { ...meta, persistent: true }]));
      for (const recording of active.values()) sessions.set(recording.meta.id, {
        ...recording.meta, samples: recording.samples, persistent: recording.persistent
      });
      let held = new Set();
      try { if (locks) held = new Set((await locks.query()).held.map(lock => lock.name)); } catch {}
      return [...sessions.values()].filter(meta => meta.samples > 0).map(meta => ({
        ...meta, active: held.has(lockName(meta.id)) || !!(active.get(meta.id) && !active.get(meta.id).closed)
      })).sort((a, b) => b.createdAt - a.createdAt);
    }
    async function blobFor(sessionId) {
      const recording = active.get(sessionId);
      if (recording) { recording.checkpoint(); await recording.chain; }
      let parts = [], expectedSamples = recording?.samples;
      // Failure to read persisted parts must never yield a deceptively successful partial WAV.
      if (!recording || recording.db) {
        const stored = await storedRecording(sessionId);
        if (!stored.meta) throw Error('Recording not found');
        parts = stored.parts;
        if (!recording) expectedSamples = stored.meta.samples;
      }
      if (recording) parts.push(...recording.unsaved);
      parts.sort((a, b) => a.index - b.index);
      const samples = parts.reduce((sum, part) => sum + part.samples, 0);
      if (samples !== expectedSamples || parts.some((part, index) => part.index !== index || part.blob.size !== part.samples * 2)) {
        throw Error('Recording parts are incomplete');
      }
      return new Blob([waveHeader(samples), ...parts.map(part => part.blob)], { type: 'audio/wav' });
    }
    async function removeUnlocked(sessionId) {
      const recording = active.get(sessionId);
      if (recording && !recording.closed) throw Error('Recording still active');
      if (!recording || recording.db) {
        const db = await open();
        await transaction(db, ['sessions', 'chunks'], 'readwrite', tx => {
          tx.objectStore('sessions').delete(sessionId);
          tx.objectStore('chunks').delete(range(sessionId));
        });
      }
      active.delete(sessionId);
    }
    async function remove(sessionId) {
      if (!locks) return removeUnlocked(sessionId);
      return locks.request(lockName(sessionId), { ifAvailable: true }, lock => {
        if (!lock) throw Error('Recording still active in another tab');
        return removeUnlocked(sessionId);
      });
    }
    return Object.freeze({ start, list, blob: blobFor, remove });
  }
  globalThis.MidadRecordings = Object.freeze({ ...createStore(), createStore, pcm16, waveHeader, RATE, DB_NAME });
})();
