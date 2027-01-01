/* Midad — SPDX-License-Identifier: GPL-3.0-only */
/* Transactional document storage; legacy bytes remain archived before activation. */
'use strict';
(() => {
  const unique = () => globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2);
  const copy = value => typeof structuredClone === 'function' ? structuredClone(value) : JSON.parse(JSON.stringify(value));
  function createStore({ legacy = globalThis.MidadStorage, storage = globalThis.localStorage, indexedDB = globalThis.indexedDB,
    name = legacy.KEY.includes('.global.') ? 'midad-global-documents-v1' : 'midad-arabic-documents-v1' } = {}) {
    const key = legacy.KEY, signalKey = key + '.change';
    let opening, db, backend = 'legacy', expected = null, marker = null, revision = 0, token = null, recovery = null, legacyRecoveryRaw = null, hasOriginal = false;
    const listeners = new Set();
    let channel = null;
    try { if (typeof window !== 'undefined' && globalThis.BroadcastChannel) channel = new BroadcastChannel(signalKey); } catch {}
    const external = message => {
      if (backend === 'indexeddb' && message?.token === token && Number.isSafeInteger(message.revision) && message.revision > revision) for (const listener of listeners) listener();
    };
    if (channel) channel.onmessage = event => external(event.data);
    function storageChanged(event) {
      if (event.key === key && event.newValue !== expected) for (const listener of listeners) listener();
      else if (event.key === signalKey) { try { external(JSON.parse(event.newValue)); } catch {} }
      else if (event.key === null) for (const listener of listeners) listener();
    }
    globalThis.window?.addEventListener?.('storage', storageChanged);
    function openDatabase() {
      if (!indexedDB) return Promise.reject(Error('IndexedDB unavailable'));
      if (!opening) opening = new Promise((resolve, reject) => {
        const request = indexedDB.open(name, 1);
        request.onupgradeneeded = () => {
          for (const store of ['documents', 'history', 'meta', 'legacy', 'quarantine']) request.result.createObjectStore(store);
        };
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(Error('Document database blocked'));
        request.onsuccess = () => {
          db = request.result;
          db.onversionchange = () => { db.close(); opening = null; for (const listener of listeners) listener(); };
          resolve(db);
        };
      }).catch(error => { opening = null; throw error; });
      return opening;
    }
    function tx(stores, mode, work) {
      return new Promise((resolve, reject) => {
        let transaction;
        try { transaction = db.transaction(stores, mode, mode === 'readwrite' ? { durability: 'strict' } : {}); }
        catch { transaction = db.transaction(stores, mode); }
        const result = {};
        transaction.oncomplete = () => resolve(result.value);
        transaction.onabort = () => reject(result.error || transaction.error || Error('Document transaction aborted'));
        transaction.onerror = () => {};
        try { work(transaction, result); } catch (error) { result.error = error; transaction.abort(); }
      });
    }
    function pointer(raw) {
      try { const value = JSON.parse(raw); return value?.version === 3 && value.kind === 'midad-document-store' && value.database === name && typeof value.token === 'string' ? value : null; }
      catch { return null; }
    }
    function snapshot(state, changedIds) {
      const ids = [...state.docs, ...state.trash].map(doc => doc.id);
      if (!state.docs.length || new Set(ids).size !== ids.length || !state.docs.some(doc => doc.id === state.currentId)) throw Error('Invalid document index');
      const changed = changedIds == null ? new Set(ids) : new Set(changedIds);
      const rows = new Map();
      for (const doc of [...state.docs, ...state.trash]) {
        if (!legacy.validDoc(doc)) throw Error('Invalid document');
        if (changed.has(doc.id)) rows.set(doc.id, copy(doc));
      }
      return { docs: state.docs.map(doc => doc.id), trash: state.trash.map(doc => doc.id), currentId: state.currentId, rows };
    }
    async function read() {
      const bundle = await tx(['documents', 'meta'], 'readonly', (transaction, result) => {
        const meta = transaction.objectStore('meta').get('head');
        const documents = transaction.objectStore('documents').getAll();
        result.value = { history: [] };
        meta.onsuccess = () => { result.value.head = meta.result; };
        documents.onsuccess = () => { result.value.documents = documents.result; };
      });
      const valid = new Set(bundle.documents.filter(doc => legacy.validDoc(doc)).map(doc => doc.id));
      const missing = [...(bundle.head?.docs || []), ...(bundle.head?.trash || [])].filter(id => !valid.has(id));
      if (missing.length) bundle.history = await tx(['history'], 'readonly', (transaction, result) => {
        result.value = [];
        for (const id of missing) { const query = transaction.objectStore('history').get(id); query.onsuccess = () => { if (query.result) result.value.push(query.result); }; }
      });
      return bundle;
    }
    function restoreView(bundle, makeDoc) {
      const head = bundle.head;
      if (!head || head.schema !== 1 || !Number.isSafeInteger(head.revision) || head.revision < 1 || !Array.isArray(head.docs) || !Array.isArray(head.trash)) throw Error('Invalid document database index');
      const rows = new Map(bundle.documents.filter(doc => legacy.validDoc(doc)).map(doc => [doc.id, doc]));
      const previous = new Map(bundle.history.filter(doc => legacy.validDoc(doc)).map(doc => [doc.id, doc]));
      let damaged = false;
      const get = id => {
        if (rows.has(id)) return rows.get(id);
        damaged = true;
        if (previous.has(id)) return previous.get(id);
        // Keep the missing identifier so an explicit recovery cannot silently delete it.
        return { ...makeDoc(), id, title: 'مستند تعذرت قراءته', text: '', notes: [], recoveryMissing: true };
      };
      const state = { version: 2, docs: head.docs.map(get), trash: head.trash.map(get), currentId: head.currentId };
      snapshot(state, []);
      return { state, damaged };
    }
    function adopt(head, raw) { backend = 'indexeddb'; revision = head.revision; token = head.token; marker = raw; expected = raw; hasOriginal = !!head.hasOriginal; }
    function legacyOpen(makeDoc) {
      backend = 'legacy';
      const opened = legacy.open(storage, makeDoc);
      expected = opened.expected === undefined ? opened.raw : opened.expected;
      legacyRecoveryRaw = opened.mode === 'recovery' ? opened.raw : null;
      return { ...opened, backend };
    }
    async function activate(state, raw, previousRaw, originalRaw = raw) {
      const captured = snapshot(state);
      const nextToken = unique();
      const staged = await tx(['documents', 'history', 'meta', 'legacy'], 'readwrite', (transaction, result) => {
        const meta = transaction.objectStore('meta'), query = meta.get('head');
        query.onsuccess = () => {
          const old = query.result;
          if (old) { result.value = old; return; }
          const stage = () => {
            const documents = transaction.objectStore('documents'); documents.clear(); transaction.objectStore('history').clear();
            for (const [id, doc] of captured.rows) documents.put(doc, id);
            const head = { schema: 1, token: nextToken, revision: 1, docs: captured.docs, trash: captured.trash, currentId: captured.currentId, activated: false, hasOriginal: originalRaw !== null };
            meta.put(head, 'head');
            transaction.objectStore('legacy').put({ primary: originalRaw, previous: previousRaw, capturedAt: Date.now() }, nextToken);
            result.value = head;
          };
          stage();
        };
      });
      if (staged.revision > 1) return { existing: true };
      if (storage.getItem(key) !== raw) return { retry: true };
      const nextMarker = JSON.stringify({ version: 3, kind: 'midad-document-store', database: name, token: staged.token });
      // This small pointer also makes already-open older releases stop their legacy autosave.
      storage.setItem(key, nextMarker);
      // Keep a frozen, readable fallback for an unavailable database or an older cached release.
      // Its previous contents were already archived byte-for-byte in the transaction above.
      if (originalRaw !== null) { try { storage.setItem(legacy.PREVIOUS, originalRaw); } catch {} }
      adopt(staged, nextMarker);
      const stored = await read();
      adopt(stored.head, nextMarker);
      return { state: restoreView(stored, () => { throw Error('Invalid staged document'); }).state, mode: 'normal', raw: nextMarker, backend, migrated: true };
    }
    async function open(makeDoc) {
      let raw;
      try { raw = storage.getItem(key); } catch { return legacyOpen(makeDoc); }
      const target = pointer(raw);
      try { await openDatabase(); } catch (error) {
        const fallback = legacyOpen(makeDoc);
        return { ...fallback, databaseUnavailable: !!target, error: String(error) };
      }
      const bundle = await read();
      if (target) {
        if (!bundle.head || bundle.head.token !== target.token) {
          const fallback = legacyOpen(makeDoc);
          return { ...fallback, databaseUnavailable: true };
        }
        adopt(bundle.head, raw);
        const view = restoreView(bundle, makeDoc);
        if (view.damaged) recovery = { kind: 'damaged', bundle: copy(bundle), raw };
        return { ...view, mode: view.damaged ? 'recovery' : 'normal', backend, raw: view.damaged ? JSON.stringify(bundle) : raw, hasPrevious: view.damaged, databaseDamaged: view.damaged };
      }
      const old = legacyOpen(makeDoc);
      if (old.mode !== 'normal') return old;
      let originalRaw = null;
      if (bundle.head) originalRaw = await tx(['legacy'], 'readonly', (transaction, result) => {
        const query = transaction.objectStore('legacy').get(bundle.head.token);
        query.onsuccess = () => { result.value = query.result?.primary ?? null; };
      });
      if (bundle.head && (bundle.head.revision > 1 || originalRaw !== raw)) {
        const view = restoreView(bundle, makeDoc); adopt(bundle.head, JSON.stringify({ version: 3, kind: 'midad-document-store', database: name, token: bundle.head.token }));
        expected = raw;
        recovery = { kind: 'legacy-conflict', bundle: copy(bundle), raw, incoming: old.state };
        return { state: view.state, mode: 'recovery', raw, backend, hasPrevious: true, legacyConflict: true };
      }
      try {
        const result = await activate(old.state, raw, storage.getItem(legacy.PREVIOUS));
        if (result.retry || result.existing) return open(makeDoc);
        return result;
      } catch (error) {
        const fallback = legacyOpen(makeDoc);
        return { ...fallback, migrationDeferred: true, error: String(error) };
      }
    }
    function notify() {
      const message = { token, revision };
      try { storage.setItem(signalKey, JSON.stringify(message)); } catch {}
      try { channel?.postMessage(message); } catch {}
    }
    async function commitInternal(state, { changedIds, recoveryData } = {}) {
      if (backend === 'legacy') {
        const result = legacy.commit(storage, state, expected);
        if (result.ok) expected = result.raw;
        return result;
      }
      let captured;
      try { captured = snapshot(state, changedIds); } catch (error) { return { ok: false, error: String(error) }; }
      const wanted = revision;
      try {
        if (storage.getItem(key) !== expected) return { ok: false, conflict: true };
        const updated = await tx(['documents', 'history', 'meta', 'quarantine'], 'readwrite', (transaction, result) => {
          const meta = transaction.objectStore('meta'), query = meta.get('head');
          query.onsuccess = () => {
            const old = query.result;
            if (!old || old.token !== token || old.revision !== wanted) { result.error = Object.assign(Error('Document revision conflict'), { conflict: true }); transaction.abort(); return; }
            if (recoveryData) transaction.objectStore('quarantine').put(copy(recoveryData), unique());
            const ids = new Set([...captured.docs, ...captured.trash]);
            const documents = transaction.objectStore('documents'), history = transaction.objectStore('history');
            for (const id of [...old.docs, ...old.trash]) if (!ids.has(id)) { documents.delete(id); history.delete(id); }
            const previousIds = new Set([...old.docs, ...old.trash]);
            for (const id of ids) if (!previousIds.has(id) && !captured.rows.has(id)) { result.error = Error('Missing new document'); transaction.abort(); return; }
            for (const [id, doc] of captured.rows) {
              const previous = documents.get(id);
              previous.onsuccess = () => { if (legacy.validDoc(previous.result)) history.put(previous.result, id); documents.put(doc, id); };
            }
            const head = { schema: 1, token, revision: wanted + 1, docs: captured.docs, trash: captured.trash, currentId: captured.currentId, activated: true, hasOriginal: !!old.hasOriginal };
            meta.put(old, 'previous-head'); meta.put(head, 'head'); result.value = head;
          };
        });
        revision = updated.revision; notify();
        return { ok: true, raw: marker, revision, writtenDocuments: captured.rows.size };
      } catch (error) { return { ok: false, conflict: !!error.conflict, error: String(error) }; }
    }
    function commit(state, options) {
      if (recovery) return Promise.resolve({ ok: false, recoveryRequired: true });
      return commitInternal(state, options);
    }
    async function recover(state) {
      if (backend === 'legacy') {
        const result = legacy.recover(storage, state, expected, legacyRecoveryRaw);
        if (result.ok) expected = result.raw;
        return result;
      }
      if (!recovery) return { ok: false, error: 'No recovery pending' };
      const candidate = legacy.normalize(state);
      let merged = 0;
      if (recovery.kind === 'legacy-conflict') {
        const all = [...candidate.docs, ...candidate.trash], existing = new Map(all.map(doc => [doc.id, doc]));
        const contents = doc => doc && JSON.stringify([doc.title, doc.text, doc.notes, doc.deletedAt ?? null]);
        for (const [bucket, rows] of [['docs', recovery.incoming.docs], ['trash', recovery.incoming.trash]]) for (const doc of rows) {
          if (contents(existing.get(doc.id)) === contents(doc) || all.some(saved => saved.recoveredFromLegacy === doc.id && contents(saved) === contents(doc))) continue;
          const recovered = { ...copy(doc), id: unique(), recoveredFromLegacy: doc.id };
          candidate[bucket].push(recovered); all.push(recovered); merged++;
        }
      }
      try {
        if (storage.getItem(key) !== expected) return { ok: false, conflict: true };
        const result = await commitInternal(candidate, { recoveryData: recovery });
        if (!result.ok) return result;
        if (recovery.kind === 'legacy-conflict') {
          if (storage.getItem(key) !== expected) return { ok: false, conflict: true };
          storage.setItem(key, marker); expected = marker;
        }
        recovery = null;
        return { ...result, state: candidate, merged };
      } catch (error) { return { ok: false, conflict: !!error.conflict, error: String(error) }; }
    }
    async function original() {
      if (backend !== 'indexeddb') return null;
      return tx(['legacy'], 'readonly', (transaction, result) => {
        const query = transaction.objectStore('legacy').get(token);
        query.onsuccess = () => { result.value = query.result?.primary ?? null; };
      });
    }
    return Object.freeze({ open, commit, recover, original, onExternalChange: listener => listeners.add(listener),
      close() { channel?.close(); db?.close(); globalThis.window?.removeEventListener?.('storage', storageChanged); },
      get backend() { return backend; }, get revision() { return revision; }, get expected() { return expected; }, get database() { return db; },
      get hasOriginal() { return hasOriginal; },
      databaseName: name, signalKey, legacyKey: key });
  }
  globalThis.MidadDocuments = Object.freeze({ createStore });
})();
