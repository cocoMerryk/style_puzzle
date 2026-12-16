export const DIMENSIONS = [
  ['palette', '色彩'], ['texture', '笔触'], ['form', '造型'],
  ['composition', '构图'], ['lighting', '光影'],
];
export function pieceWeight(slot) { return slot.placement?.active ? Math.round(slot.placement.size * slot.placement.size * 100) : 0; }
export function activeSlots(puzzle) { return DIMENSIONS.filter(([key]) => puzzle.slots[key]?.ids.length && puzzle.slots[key].placement?.active); }
export function emptyPuzzle() {
  return {version: 1, materials: [], slots: Object.fromEntries(DIMENSIONS.map(([key]) => [key, {ids: [], mix: 50, placement: {active: false, x: .5, y: .5, size: 1}}]))};
}
export function migrateDraft(draft = {}) {
  if (draft.puzzle) {
    const next = structuredClone(draft);
    DIMENSIONS.forEach(([key], index) => { const slot = next.puzzle.slots[key]; if (slot && !slot.placement) slot.placement = {active: slot.ids.length > 0, x: .25 + (index % 3) * .25, y: .3 + Math.floor(index / 3) * .4, size: 1}; });
    return next;
  }
  const puzzle = emptyPuzzle();
  for (const side of ['a', 'b']) {
    if (draft[side]?.name?.trim()) puzzle.materials.push({id: side, name: draft[side].name, features: draft[side].features || ''});
  }
  for (const [key] of DIMENSIONS) puzzle.slots[key] = {ids: puzzle.materials.map(item => item.id), mix: draft.params?.[key] ?? 50, placement: {active: puzzle.materials.length > 0, x: .5, y: .5, size: 1}};
  return {topic: draft.topic || '', puzzle, keep: draft.keep || '', note: draft.note || '', ...(draft.image ? {image: draft.image} : {})};
}
export function attachMaterial(puzzle, key, id) {
  const slot = puzzle.slots[key];
  if (!slot || !puzzle.materials.some(item => item.id === id)) return false;
  if (slot.ids.includes(id)) return false;
  if (slot.ids.length === 2) throw Error('每块拼图最多叠合两种素材，请先移除其中一种');
  slot.ids.push(id);
  slot.mix = 50;
  return true;
}
export function detachMaterial(puzzle, key, id) {
  puzzle.slots[key].ids = puzzle.slots[key].ids.filter(value => value !== id);
}
export function removeMaterial(puzzle, id) {
  puzzle.materials = puzzle.materials.filter(item => item.id !== id);
  for (const [key] of DIMENSIONS) detachMaterial(puzzle, key, id);
}
export function connectedIds(puzzle) {
  return [...new Set(DIMENSIONS.flatMap(([key]) => puzzle.slots[key]?.placement && !puzzle.slots[key].placement.active ? [] : puzzle.slots[key]?.ids || []))];
}
export function validatePuzzle(puzzle) {
  if (!puzzle || puzzle.version !== 1 || !Array.isArray(puzzle.materials) || !puzzle.slots) throw Error('拼图结构无效');
  const ids = new Set();
  for (const material of puzzle.materials) {
    if (typeof material.id !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(material.id) || ids.has(material.id)) throw Error('素材编号无效或重复');
    if (typeof material.name !== 'string' || !material.name.trim() || material.name.length > 100 || typeof material.features !== 'string' || material.features.length > 500) throw Error('请填写素材名称，视觉特征限500字');
    if (material.image != null && typeof material.image !== 'string') throw Error('参考作品格式无效');
    ids.add(material.id);
  }
  for (const [key] of DIMENSIONS) {
    const slot = puzzle.slots[key];
    if (!slot || !Array.isArray(slot.ids) || slot.ids.length > 2 || new Set(slot.ids).size !== slot.ids.length || slot.ids.some(id => !ids.has(id)) || !Number.isFinite(slot.mix) || slot.mix < 0 || slot.mix > 100) throw Error('拼图连接或融合倾向无效');
  }
  for (const [key] of DIMENSIONS) {
    const p = puzzle.slots[key].placement;
    if (p && (typeof p.active !== 'boolean' || ![p.x,p.y,p.size].every(Number.isFinite) || p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1 || p.size < .65 || p.size > 1.5)) throw Error('拼图位置或大小无效');
  }
  if (DIMENSIONS.filter(([key]) => puzzle.slots[key].ids.length > 0 && (!puzzle.slots[key].placement || puzzle.slots[key].placement.active)).length < 2) throw Error('请将至少两个已填素材的拼图块放入主画面');
  return puzzle;
}
