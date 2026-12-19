/** localStorage 兜底：房间码、昵称、上局快照。Trystero 本身无持久存储。 */
const K = { code: 'fhl.code', name: 'fhl.name', snap: 'fhl.snapshot' };
export const local = {
  getCode: () => localStorage.getItem(K.code) || '',
  setCode: (v: string) => localStorage.setItem(K.code, v),
  getName: () => localStorage.getItem(K.name) || '',
  setName: (v: string) => localStorage.setItem(K.name, v),
  getSnapshot: <T,>(): T | null => { try { return JSON.parse(localStorage.getItem(K.snap) || 'null'); } catch { return null; } },
  setSnapshot: (v: unknown) => localStorage.setItem(K.snap, JSON.stringify(v)),
  clearRoom: () => localStorage.removeItem(K.code),
};
