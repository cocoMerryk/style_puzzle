import {startRehearsal, revealArtwork} from './rehearsal.js';
import {loadSession, saveSession, loadWork, saveWork} from './storage.js';
import {DIMENSIONS, emptyPuzzle, migrateDraft, attachMaterial, detachMaterial, removeMaterial, connectedIds, validatePuzzle, pieceWeight} from './puzzle-model.js';

const $ = selector => document.querySelector(selector);
const colors = ['#82b8e1', '#b0a4df', '#7fc7ce', '#d7afd0', '#a0bddc', '#b8cba1'];
const icons = {
  palette: '<circle cx="9" cy="9" r="6"/><circle cx="7" cy="7" r="1"/><circle cx="11" cy="6" r="1"/><path d="M10 15c-3-4 6-2 5-6"/>',
  texture: '<path d="m4 14 9-10 3 3-10 9H3v-3M10 7l3 3"/>',
  form: '<path d="m9 2 7 4v8l-7 4-7-4V6zM2 6l7 4 7-4M9 10v8"/>',
  composition: '<rect x="2" y="3" width="14" height="12" rx="1"/><path d="M7 3v12M2 9h14"/>',
  lighting: '<circle cx="9" cy="9" r="3"/><path d="M9 1v2M9 15v2M1 9h2M15 9h2M3 3l1 1M14 14l1 1M3 15l1-1M14 4l1-1"/>',
};
const piecePath = 'M12 7 H77 C72 -6 103 -6 98 7 H187 Q193 7 193 13 V48 C179 42 179 72 193 66 V119 Q193 125 187 125 H112 C118 111 88 111 94 125 H12 Q6 125 6 119 V82 C20 88 20 58 6 64 V13 Q6 7 12 7 Z';
let state = {topic: '', puzzle: emptyPuzzle(), keep: '', note: ''};
let sourceName = '';
let library = {materials: [], categories: [], migrated: false};
let history = [];
let current = null;
let selectedMaterial = null;
let ready = false;
let working = false;
let dirty = false;
let saveTimer;
let saveQueue = Promise.resolve();
let editingId = null;
let reference = null;
let drag = null;
let swallowClick = false;
let lastFocus;
let uploadSlot = null;
let importing = false;
let categoryFilter = "*";
let pieceGesture = null;
const pieceHomes = new Map();
for (const [key] of DIMENSIONS) { const host = document.querySelector(`[data-slot="${key}"]`); const marker = document.createComment(key + '-home'); host.before(marker); pieceHomes.set(key, marker); }

function message(text = '') { $('#message').textContent = text; }
function material(id) { return state.puzzle.materials.find(item => item.id === id) || library.materials.find(item => item.id === id); }
function color(id) { return colors[Math.max(0, library.materials.findIndex(item => item.id === id)) % colors.length]; }
function snapshot() { return {draft: structuredClone(state), sourceName, selectedId: current?.id || null, updatedAt: new Date().toISOString()}; }
function queue(task) {
  $('#save-status').textContent = '保存中…';
  const next = saveQueue.catch(() => {}).then(task);
  saveQueue = next;
  next.then(() => {
    if (saveQueue === next && !saveTimer) { dirty = false; $('#save-status').textContent = '已保存'; }
  }).catch(() => { $('#save-status').textContent = '保存失败'; message('本地保存失败，请先下载作品和拼图记录。'); });
  return next;
}
function flush() {
  clearTimeout(saveTimer); saveTimer = null;
  if (!ready) return Promise.resolve();
  const value = snapshot();
  const materials = structuredClone(library);
  return queue(() => saveSession(value, materials));
}
function changed() {
  if (!ready) return;
  dirty = true;
  clearTimeout(saveTimer);
  $('#save-status').textContent = '保存中…';
  saveTimer = setTimeout(() => { flush().catch(() => {}); }, 250);
  updateActions();
}
function updateActions() {
  let valid = false;
  try { validatePuzzle(state.puzzle); valid = !!state.topic.trim(); } catch {}
  $('#generate').disabled = !ready || working || !valid;
  $('#generate').title = valid ? '按当前拼图生成作品' : '填写主题，将至少两个拼图块放入主画面';
  $('#inspect').disabled = !ready || !valid;
  $('#new-work').disabled = !ready || working || importing;
  $('#import-work').disabled = !ready || working || importing;
  $('#add-material').disabled = !ready || importing;
  $('#upload-material').disabled = !ready || importing;
  $('#compare-image').hidden = !current;
  $('#compare-image').disabled = working;
  $('#download-image').hidden = !current;
  $('#download-image').disabled = working;
  $('#download-record').hidden = !current;
  $('#history-count').textContent = history.length || '';
}
function slotAria(key, label) {
  const slot = state.puzzle.slots[key];
  const names = slot.ids.map(id => material(id)?.name).join('、');
  return `${label}拼图${names ? '：' + names : '：未接入素材'}`;
}
function renderSlots() {
  for (const [key, label] of DIMENSIONS) {
    const host = document.querySelector(`[data-slot="${key}"]`);
    const slot = state.puzzle.slots[key];
    placePiece(host, slot);
    host.classList.toggle('occupied', slot.ids.length > 0);
    host.classList.toggle('mixed', slot.ids.length === 2);
    host.classList.toggle('selected-target', !!selectedMaterial && !slot.ids.includes(selectedMaterial) && slot.ids.length < 2);
    host.innerHTML = `<svg class="piece-shape" viewBox="0 0 200 132" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="glass-${key}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff" stop-opacity=".94"/><stop offset=".16" stop-color="#ffffff" stop-opacity=".5"/><stop offset=".4" stop-color="#ffffff" stop-opacity=".08"/><stop offset=".72" stop-color="#ffffff" stop-opacity=".03"/><stop offset=".94" stop-color="#ffffff" stop-opacity=".42"/><stop offset="1" stop-color="#ffffff" stop-opacity=".8"/></linearGradient><linearGradient id="rim-${key}" x1="0" y1="0" x2=".7" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".28" stop-color="#ffffff" stop-opacity=".9"/><stop offset=".48" stop-color="#b5c1c2" stop-opacity=".2"/><stop offset=".7" stop-color="#ffffff" stop-opacity=".9"/><stop offset=".86" stop-color="#bac5c6" stop-opacity=".16"/><stop offset="1" stop-color="#ffffff" stop-opacity=".9"/></linearGradient></defs><path class="glass-body" d="${piecePath}" fill="url(#glass-${key})" stroke="url(#rim-${key})"/><path class="glass-rim" d="${piecePath}"/></svg><div class="piece-heading"><h2><svg viewBox="0 0 18 18" aria-hidden="true">${icons[key]}</svg>${label}</h2><span>${slot.ids.length}/2</span></div>`;
    const action = document.createElement('button');
    action.type = 'button';
    action.className = 'empty-slot';
    action.setAttribute('aria-label', `向${label}拼图接入素材`);
    action.innerHTML = slot.ids.length ? '<span>＋</span>叠入素材' : '<span>＋</span>拼入素材';
    action.onclick = () => dropInto(key);
    if (!slot.ids.length) { action.innerHTML = selectedMaterial ? '<span>＋</span>拼入素材' : '<span>＋</span>上传本地图片'; host.append(action); }
    else {
      const chips = document.createElement('div'); chips.className = 'slot-materials';
      for (const id of slot.ids) {
        const chip = document.createElement('div'); chip.className = 'slot-material';
        const dot = document.createElement('i'); dot.style.background = color(id);
        const name = document.createElement('span'); name.textContent = material(id)?.name; name.title = name.textContent;
        const remove = document.createElement('button'); remove.type = 'button'; remove.textContent = '×';
        remove.setAttribute('aria-label', `从${label}移除${name.textContent}`);
        remove.onclick = () => { detachMaterial(state.puzzle, key, id); renderMaterials(); renderSlots(); changed(); };
        chip.append(dot, name, remove); chips.append(chip);
      }
      host.append(chips);
      if (slot.ids.length === 1) {
        action.className = 'slot-mono'; action.innerHTML = '＋ 叠入另一种素材'; host.append(action);
      } else {
        const blend = document.createElement('div'); blend.className = 'mix-control'; blend.tabIndex = 0;
        blend.setAttribute('role', 'slider'); blend.setAttribute('aria-label', `${label}融合接缝`);
        blend.setAttribute('aria-valuemin', '0'); blend.setAttribute('aria-valuemax', '100');
        const first = document.createElement('div'), second = document.createElement('div'), knob = document.createElement('i');
        first.className = second.className = 'mix-half'; knob.className = 'mix-knob';
        first.style.background = color(slot.ids[0]); second.style.background = color(slot.ids[1]);
        blend.append(first, second, knob);
        const labels = document.createElement('div'); labels.className = 'mix-values'; labels.append(document.createElement('span'), document.createElement('span'));
        const update = value => {
          slot.mix = Math.max(0, Math.min(100, Math.round(value)));
          first.style.width = `${100 - slot.mix}%`; second.style.width = `${slot.mix}%`; knob.style.left = `${100 - slot.mix}%`;
          labels.children[0].textContent = 100 - slot.mix; labels.children[1].textContent = slot.mix;
          blend.setAttribute('aria-valuenow', String(100 - slot.mix));
          blend.setAttribute('aria-valuetext', `${material(slot.ids[0]).name} ${100 - slot.mix}，${material(slot.ids[1]).name} ${slot.mix}`);
        };
        update(slot.mix);
        let resizing = false;
        const move = event => { const rect = blend.getBoundingClientRect(); update(100 - (event.clientX - rect.left) / rect.width * 100); };
        blend.onpointerdown = event => { if (event.button !== 0) return; event.preventDefault(); resizing = true; blend.setPointerCapture(event.pointerId); move(event); };
        blend.onpointermove = event => { if (resizing) move(event); };
        blend.onpointerup = () => { if (resizing) { resizing = false; changed(); } };
        blend.onpointercancel = () => { resizing = false; changed(); };
        blend.onkeydown = event => {
          const delta = {ArrowLeft: 5, ArrowRight: -5, ArrowUp: 5, ArrowDown: -5}[event.key];
          if (delta || event.key === 'Home' || event.key === 'End') {
            event.preventDefault(); update(event.key === 'Home' ? 100 : event.key === 'End' ? 0 : slot.mix + delta); changed();
          }
        };
        host.append(blend, labels);
      }
    }
    const upload = document.createElement('button'); upload.type = 'button'; upload.className = 'slot-upload';
    upload.innerHTML = '<svg viewBox="0 0 18 18" aria-hidden="true"><path d="M9 12V3M6 6l3-3 3 3M3 11v4h12v-4"/></svg>';
    upload.setAttribute('aria-label', `从本地上传${label}素材`); upload.title = '从本地上传图片';
    upload.disabled = importing || slot.ids.length >= 2;
    upload.onclick = () => chooseLocal(key); host.querySelector('.piece-heading').append(upload);
    installFileDrop(host, files => importMaterials(files, key));
    installPieceControls(host, key, label);
    host.setAttribute('role', 'group'); host.setAttribute('aria-label', slotAria(key, label));
  }
}
function dropInto(key, id = selectedMaterial) {
  if (!id) { chooseLocal(key); return; }
  try {
    if (!state.puzzle.materials.some(item => item.id === id)) {
      const item = library.materials.find(item => item.id === id);
      if (!item) throw Error('素材不存在，请重新选择');
      state.puzzle.materials.push(structuredClone(item));
    }
    if (!attachMaterial(state.puzzle, key, id)) return;
    selectedMaterial = null;
    renderMaterials(); renderSlots(); changed(); message();
    const target = document.querySelector(`[data-slot="${key}"]`);
    target.classList.remove('slot-bump'); void target.offsetWidth; target.classList.add('slot-bump');
  } catch (error) { message(error.message); }
}
function chooseMaterial(id) {
  selectedMaterial = selectedMaterial === id ? null : id;
  renderMaterials(); renderSlots();
  $('#gesture-hint').textContent = selectedMaterial ? '点击碎片接入' : '';
}
function categories() {
  return [...new Set([...library.categories, ...library.materials.map(item => item.category)].filter(value => typeof value === 'string' && value.trim()))];
}
function renderCategories() {
  const names = categories();
  if (categoryFilter !== '*' && categoryFilter !== '' && !names.includes(categoryFilter)) categoryFilter = '*';
  const opened = categoryFilter !== '*';
  $('#category-back').hidden = !opened;
  $('#category-current').hidden = !opened;
  $('#category-current').textContent = categoryFilter || '未分类';
  const folders = $('#category-folders');
  folders.hidden = opened;
  folders.replaceChildren();
  $('#materials').hidden = !opened;
  const groups = [...names];
  if (library.materials.some(item => !item.category)) groups.push('');
  for (const name of groups) {
    const items = library.materials.filter(item => (item.category || '') === name);
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'category-folder';
    button.setAttribute('aria-label', '打开分类：' + (name || '未分类'));
    const previews = document.createElement('span'); previews.className = 'folder-previews';
    for (const item of items.filter(item => item.image).slice(0, 3)) {
      const image = document.createElement('img'); image.src = item.image; image.alt = ''; previews.append(image);
    }
    const label = document.createElement('strong'); label.textContent = name || '未分类';
    const count = document.createElement('small'); count.textContent = items.length + ' 张素材';
    button.append(previews, label, count);
    button.onclick = () => { categoryFilter = name; renderMaterials(); };
    folders.append(button);
  }
  $('#category-options').replaceChildren();
  for (const name of names) { const option = document.createElement('option'); option.value = name; $('#category-options').append(option); }
}
$('#category-back').onclick = () => { categoryFilter = '*'; renderMaterials(); };
$('#add-category').onclick = () => { $('#category-name').value = ''; $('#category-dialog').showModal(); $('#category-name').focus(); };
$('#close-category').onclick = () => $('#category-dialog').close();
$('#category-form').onsubmit = event => {
  event.preventDefault();
  const name = $('#category-name').value.trim();
  if (!name) return;
  library.categories = [...new Set([...categories(), name])];
  categoryFilter = name; $('#category-dialog').close(); renderMaterials(); changed();
};
function renderMaterials() {
  renderCategories();
  $('#gesture-hint').textContent = selectedMaterial ? '点击碎片接入' : '';
  $('#materials').replaceChildren();
  library.materials.forEach((item, index) => {
    if (categoryFilter !== '*' && (item.category || '') !== categoryFilter) return;
    const card = document.createElement('div'); card.className = 'material-card';
    card.dataset.material = item.id; card.setAttribute('role', 'group'); card.setAttribute('aria-label', item.name + '素材卡');
    const select = document.createElement('button'); select.type = 'button'; select.className = 'material-select';
    select.setAttribute('aria-label', '选取素材：' + item.name); select.setAttribute('aria-pressed', String(selectedMaterial === item.id));
    card.style.setProperty('--tilt', `${index % 2 ? 1.5 : -1.5}deg`);
    const swatch = document.createElement('span'); swatch.className = 'material-swatch'; swatch.style.background = color(item.id);
    if (item.image) { const image = document.createElement('img'); image.src = item.image; image.alt = ''; swatch.append(image); }
    else swatch.textContent = String.fromCharCode(65 + index);
    const copy = document.createElement('span'); copy.className = 'material-copy';
    const name = document.createElement('strong'); name.textContent = item.name;
    const count = DIMENSIONS.filter(([key]) => state.puzzle.slots[key].ids.includes(item.id)).length;
    const detail = document.createElement('small'); detail.textContent = [item.category, count ? `已拼入 ${count} 个维度` : '拖动或点选'].filter(Boolean).join(' · ');
    copy.append(name, detail);
    const edit = document.createElement('button'); edit.className = 'material-edit'; edit.textContent = '···'; edit.type = 'button'; edit.setAttribute('aria-label', '编辑素材：' + item.name);
    edit.onclick = event => { event.stopPropagation(); openMaterial(item.id); };
    select.append(swatch, copy); card.append(select, edit);
    card.onclick = event => { if (!swallowClick && !event.target.closest('.material-edit')) chooseMaterial(item.id); };
    card.onpointerdown = event => beginDrag(event, card, item.id);
    $('#materials').append(card);
  });
}
function beginDrag(event, card, id) {
  if (event.button !== 0 || event.target.closest('.material-edit')) return;
  drag = {id, card, pointer: event.pointerId, x: event.clientX, y: event.clientY, ghost: null, target: null};
  card.setPointerCapture(event.pointerId);
  card.onpointermove = moveDrag;
  card.onpointerup = endDrag;
  card.onpointercancel = () => cancelDrag();
}
function moveDrag(event) {
  if (!drag || event.pointerId !== drag.pointer) return;
  if (!drag.ghost && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6) return;
  event.preventDefault();
  if (!drag.ghost) {
    drag.ghost = drag.card.cloneNode(true); drag.ghost.classList.add('drag-ghost'); drag.ghost.removeAttribute('tabindex'); drag.ghost.setAttribute('aria-hidden', 'true'); drag.ghost.style.width = drag.card.offsetWidth + 'px';
    document.body.append(drag.ghost); drag.card.classList.add('drag-origin');
  }
  drag.ghost.style.left = event.clientX - 55 + 'px'; drag.ghost.style.top = event.clientY - 28 + 'px';
  const target = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-slot]');
  if (target !== drag.target) {
    drag.target?.classList.remove('drop-target'); drag.target = target;
    if (target) target.classList.add('drop-target');
  }
}
function cancelDrag() {
  if (!drag) return;
  drag.ghost?.remove(); drag.target?.classList.remove('drop-target'); drag.card.classList.remove('drag-origin'); drag = null;
}
function endDrag(event) {
  if (!drag || event.pointerId !== drag.pointer) return;
  const moved = !!drag.ghost, key = drag.target?.dataset.slot, id = drag.id;
  cancelDrag();
  if (moved) { swallowClick = true; setTimeout(() => { swallowClick = false; }, 0); if (key) dropInto(key, id); }
}
function openMaterial(id = null) {
  editingId = id;
  const item = library.materials.find(item => item.id === id);
  reference = item?.image || null;
  $('#material-name').value = item?.name || '';
  $('#material-category').value = item?.category || (categoryFilter !== '*' ? categoryFilter : '');
  $('#material-features').value = item?.features || '';
  $('#delete-material').hidden = !item;
  updateReference();
  $('#material-dialog').showModal();
  $('#material-name').focus();
}
function updateReference() {
  $('#material-reference').hidden = !reference;
  $('#remove-reference').hidden = !reference;
  if (reference) $('#material-reference').src = reference;
  else $('#material-reference').removeAttribute('src');
}
$('#add-material').onclick = () => openMaterial();
$('#close-material').onclick = () => $('#material-dialog').close();
$('#material-form').onsubmit = event => {
  event.preventDefault();
  const name = $('#material-name').value.trim(); if (!name) return;
  const item = {id: editingId || crypto.randomUUID(), name, category: $('#material-category').value.trim(), features: $('#material-features').value, ...(reference ? {image: reference} : {})};
  if (editingId) library.materials.splice(library.materials.findIndex(value => value.id === editingId), 1, item);
  else library.materials.push(item);
  const draftIndex = state.puzzle.materials.findIndex(value => value.id === item.id);
  if (draftIndex >= 0) state.puzzle.materials[draftIndex] = structuredClone(item);
  if (item.category) library.categories = [...new Set([...categories(), item.category])];
  categoryFilter = item.category || '';
  selectedMaterial = item.id;
  $('#material-dialog').close(); renderMaterials(); renderSlots(); changed();
};
$('#delete-material').onclick = () => { library.materials = library.materials.filter(item => item.id !== editingId); removeMaterial(state.puzzle, editingId); selectedMaterial = null; $('#material-dialog').close(); renderMaterials(); renderSlots(); changed(); };
$('#choose-reference').onclick = () => $('#reference').click();
$('#remove-reference').onclick = () => { reference = null; updateReference(); };
async function readImage(file, resize = false) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 18 * 1024 * 1024) throw Error('请选择18MB以内的PNG、JPEG或WebP图片');
  const data = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(Error('图片读取失败')); reader.readAsDataURL(file); });
  const image = new Image(); image.src = data; await image.decode();
  if (!resize) return data;
  const canvas = document.createElement('canvas'), scale = Math.min(1, 1400 / Math.max(image.naturalWidth, image.naturalHeight));
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale)); canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const ctx = canvas.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', .86);
}
$('#reference').onchange = async event => {
  const file = event.target.files[0]; if (!file) return;
  try { reference = await readImage(file, true); updateReference(); } catch (error) { message(error.message); }
  event.target.value = '';
};
function chooseLocal(key = null) {
  if (importing) return;
  if (key && state.puzzle.slots[key].ids.length >= 2) { message('这块拼图已叠合两种素材，请先移除其中一种。'); return; }
  uploadSlot = key; $('#local-material').value = ''; $('#local-material').click();
}
function installFileDrop(host, accept) {
  host.ondragover = event => {
    if (![...(event.dataTransfer?.types || [])].includes('Files')) return;
    event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = 'copy'; host.classList.add('file-drop-target');
  };
  host.ondragleave = event => { if (!host.contains(event.relatedTarget)) host.classList.remove('file-drop-target'); };
  host.ondrop = event => {
    if (!event.dataTransfer?.files.length) return;
    event.preventDefault(); event.stopPropagation(); host.classList.remove('file-drop-target');
    accept([...event.dataTransfer.files]).catch(error => message(error.message));
  };
}
async function importMaterials(files, key = null) {
  if (!files.length || importing) return;
  const capacity = key ? 2 - state.puzzle.slots[key].ids.length : Infinity;
  if (files.length > capacity) { message(key ? `这块拼图还可接入${capacity}张图片，请重新选择。` : `台面还可添加${capacity}种素材，请重新选择。`); return; }
  importing = true; updateActions();
  try {
    const targetPuzzle = state.puzzle;
    const additions = await Promise.all(files.map(async file => ({id: crypto.randomUUID(), name: file.name.replace(/\.[^.]+$/, '').trim().slice(0, 100) || '本地图片', features: '', category: categoryFilter === '*' ? '' : categoryFilter, image: await readImage(file, true)})));
    if (state.puzzle !== targetPuzzle) throw Error('创作已切换，请重新上传图片');
    const remaining = key ? 2 - state.puzzle.slots[key].ids.length : Infinity;
    if (additions.length > remaining) throw Error('素材位置已发生变化，请重新上传');
    library.materials.push(...additions);
    for (const item of additions) { if (key) { state.puzzle.materials.push(structuredClone(item)); attachMaterial(state.puzzle, key, item.id); } }
    if (categoryFilter === '*') categoryFilter = ''; 
    selectedMaterial = key ? null : additions.at(-1).id;
    renderMaterials(); renderSlots(); changed(); message();
    if (key) { const target = document.querySelector(`[data-slot="${key}"]`); target.classList.remove('slot-bump'); void target.offsetWidth; target.classList.add('slot-bump'); }
  } finally { importing = false; renderSlots(); updateActions(); }
}
$('#local-material').onchange = event => { const files = [...event.target.files]; const key = uploadSlot; event.target.value = ''; importMaterials(files, key).catch(error => message(error.message)); };
$('#upload-material').onclick = () => chooseLocal();
installFileDrop($('#materials'), files => importMaterials(files));
installFileDrop($('.material-shelf'), files => importMaterials(files));
async function importSource(files) {
  if (files.length !== 1) throw Error('参考原图请选择一张图片');
  const file = files[0], image = await readImage(file);
  state.image = image; sourceName = file.name; renderSource(); changed(); message();
}

installFileDrop($('#attach'), importSource);
function renderSource() {
  const ambient = $('#ambient-image');
  ambient.hidden = !state.image;
  if (state.image) ambient.src = state.image; else ambient.removeAttribute('src');
  document.body.classList.toggle('has-base-image', !!state.image);
  $('#source-preview').hidden = !state.image;
  $('#attach').textContent = state.image ? '更换底图' : '＋ 上传底图';
  if (state.image) { $('#source-img').src = state.image; $('#source-name').textContent = sourceName || '底图'; }
  else $('#source-img').removeAttribute('src');
  $('#source-on-paper').hidden = !state.image || !!current;
  if (state.image) $('#source-on-paper').src = state.image; else $('#source-on-paper').removeAttribute('src');
  $('#empty').hidden = !!state.image || !!current;
}
$('#attach').onclick = () => $('#source').click();
$('#source').onchange = async event => {
  const file = event.target.files[0]; if (!file) return;
  try { await importSource([file]); } catch (error) { message(error.message); }
  event.target.value = '';
};
$('#remove-source').onclick = () => { delete state.image; sourceName = ''; renderSource(); changed(); };
$('#topic').oninput = () => { state.topic = $('#topic').value; changed(); };
$('#edit-brief').onclick = () => $('#brief-dialog').showModal();
$('#close-brief').onclick = $('#done-brief').onclick = () => $('#brief-dialog').close();
for (const key of ['keep', 'note']) $('#' + key).oninput = () => { state[key] = $('#' + key).value; changed(); };
function renderDraft() {
  $('#topic').value = state.topic || '';
  $('#keep').value = state.keep || ''; $('#note').value = state.note || '';
  renderMaterials(); renderSlots(); renderSource(); updateActions();
}
function display(work) {
  current = work || null;
  document.body.classList.toggle("has-result", !!current);
  $("#result-pieces").hidden = !current;
  renderSlots();
  $('#empty').hidden = !!work; $('#artwork').hidden = !work;
  if (work) {
    $('#artwork').src = work.image; $('#result-title').textContent = work.settings.topic;
    $('#result-meta').textContent = `${work.model} · ${work.seconds} 秒`;
  } else { $('#artwork').removeAttribute('src'); $('#result-title').textContent = '作品'; $('#result-meta').textContent = ''; }
  renderSource(); updateActions(); renderHistory();
}
function renderHistory() {
  $('#history').replaceChildren(); $('#history-empty').hidden = history.length > 0;
  for (const item of history) {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'history-item';
    button.setAttribute('aria-label', '回看作品：' + item.title); button.setAttribute('aria-pressed', String(current?.id === item.id)); button.disabled = working;
    const image = document.createElement('img'); image.src = item.thumbnail; image.alt = ''; image.loading = 'lazy';
    const copy = document.createElement('span'), title = document.createElement('strong'), date = document.createElement('small');
    title.textContent = item.title; date.textContent = new Date(item.createdAt).toLocaleString('zh-CN', {month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'}); copy.append(title, date); button.append(image, copy);
    button.onclick = async () => {
      if (working) return;
      try { await flush(); const work = await loadWork(item.id); if (!work) throw Error('作品读取失败'); state = migrateDraft(work.settings); sourceName = work.sourceName || ''; selectedMaterial = null; renderDraft(); display(work); setHistory(false); message(); await flush(); }
      catch (error) { message(error.message); }
    };
    $('#history').append(button);
  }
}
function setHistory(open) {
  if (open) lastFocus = document.activeElement;
  $('#history-panel').hidden = !open; $('#history-scrim').hidden = !open;
  $('#toggle-history').setAttribute('aria-expanded', String(open));
  $('#workbench').inert = open; $('.topbar').inert = open;
  if (open) $('#close-history').focus(); else lastFocus?.focus();
}
$('#toggle-history').onclick = () => setHistory(true);
$('#close-history').onclick = $('#history-scrim').onclick = () => setHistory(false);
$('#history-panel').onkeydown = event => {
  if (event.key === 'Escape') setHistory(false);
  if (event.key === 'Tab') {
    const controls = [...$('#history-panel').querySelectorAll('button')].filter(item => !item.disabled);
    if (event.shiftKey && document.activeElement === controls[0]) { event.preventDefault(); controls.at(-1).focus(); }
    else if (!event.shiftKey && document.activeElement === controls.at(-1)) { event.preventDefault(); controls[0].focus(); }
  }
};
$('#new-work').onclick = () => { if (working) return; state = {topic: '', puzzle: emptyPuzzle(), keep: '', note: ''}; sourceName = ''; selectedMaterial = null; renderDraft(); display(null); message(); changed(); $('#topic').focus(); };
async function api(path, data) {
  const response = await fetch(path, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(data)});
  const result = await response.json(); if (!response.ok) throw Error(result.error || '请求失败'); return result;
}
$('#inspect').onclick = async () => {
  $('#inspect').disabled = true;
  try { const result = await api('/api/prompt', state); $('#prompt-text').textContent = result.prompt; $('#prompt-dialog').showModal(); }
  catch (error) { message(error.message); } finally { updateActions(); }
};
$('#close-dialog').onclick = () => $('#prompt-dialog').close();
$('#copy-prompt').onclick = async () => { try { await navigator.clipboard.writeText($('#prompt-text').textContent); $('#copy-prompt').textContent = '已复制'; setTimeout(() => { $('#copy-prompt').textContent = '复制'; }, 1500); } catch { $('#copy-prompt').textContent = '请手动复制'; } };
async function thumbnail(url) {
  const image = new Image(); image.src = url; await image.decode(); const canvas = document.createElement('canvas');
  const scale = Math.min(1, 160 / Math.max(image.naturalWidth, image.naturalHeight)); canvas.width = Math.max(1, Math.round(image.naturalWidth * scale)); canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height); return canvas.toDataURL('image/jpeg', .8);
}
$('#generate').onclick = async () => {
  if (working || !ready) return;
  const settings = structuredClone(state), requestSourceName = sourceName;
  working = true; updateActions(); renderHistory(); message();
  $('#empty').hidden = true; $('#artwork').hidden = true;
  $('#source-on-paper').hidden = !settings.image;
  if (settings.image) $('#source-on-paper').src = settings.image;
  $('#loading').hidden = false; $('#elapsed').textContent = '0秒';
  const started = Date.now();
  const stop = startRehearsal($('#stage'), {image: settings.image, onStage: label => { $('#result-state').textContent = label; }});
  const tick = setInterval(() => { $('#elapsed').textContent = `${Math.floor((Date.now() - started) / 1000)}秒`; }, 1000);
  try {
    await flush(); const result = await api('/api/generate', settings);
    const work = {...result, id: crypto.randomUUID(), settings, sourceName: requestSourceName, sourceImageUsed: !!settings.image};
    await revealArtwork($('#artwork'), work.image, stop); display(work);
    const summary = {id: work.id, title: settings.topic, createdAt: work.createdAt, thumbnail: await thumbnail(work.image)};
    history.unshift(summary); renderHistory(); clearTimeout(saveTimer); saveTimer = null; dirty = true;
    const saved = snapshot();
    try { await queue(() => saveWork(work, summary, saved, structuredClone(library))); } catch {}
  } catch (error) { message(error.message + '。未自动重试。'); display(current); }
  finally { stop(); clearInterval(tick); $('#loading').hidden = true; working = false; updateActions(); renderHistory(); }
};
function download(blob, name) {
  const anchor = document.createElement('a'); anchor.href = URL.createObjectURL(blob); anchor.download = name; document.body.append(anchor); anchor.click(); anchor.remove(); setTimeout(() => URL.revokeObjectURL(anchor.href), 10000);
}
async function saveCurrentImage() {
  if (!current) return;
  try {
    const response = await fetch(current.image);
    if (!response.ok) throw Error('图片读取失败');
    const blob = await response.blob();
    const extension = blob.type.includes('png') ? '.png' : blob.type.includes('webp') ? '.webp' : '.jpg';
    download(blob, '风格拼图-' + current.id.slice(0, 8) + extension);
  } catch { message('图片下载失败，请重试'); }
}
$('#download-image').onclick = saveCurrentImage;
$('#save-comparison-result').onclick = saveCurrentImage;
$('#compare-image').onclick = () => {
  if (!current || working) return;
  const source = current.settings?.image;
  $('#compare-source').hidden = !source;
  $('#compare-empty').hidden = !!source;
  if (source) $('#compare-source').src = source;
  else $('#compare-source').removeAttribute('src');
  $('#compare-result').src = current.image;
  $('#compare-dialog').showModal();
};
$('#close-compare').onclick = () => $('#compare-dialog').close();
$('#download-record').onclick = () => {
  if (!current) return;
  // Include the material references so the puzzle can be inspected completely.
  const {image, ...record} = current;
  download(new Blob([JSON.stringify({...record, interface: '风格拼图', controlMeaning: '槽内接缝控制两种风格的提示词倾向，不代表实测风格占比'}, null, 2)], {type: 'application/json'}), '风格拼图记录.json');
};
window.addEventListener('beforeunload', event => { if (working || dirty) { event.preventDefault(); event.returnValue = ''; } });
window.addEventListener('blur', cancelDrag);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { cancelDrag(); if (dirty) flush().catch(() => {}); } });
document.addEventListener('keydown', event => { if (event.key === 'Escape' && selectedMaterial) { selectedMaterial = null; renderMaterials(); renderSlots(); } });
async function initialize() {
  try {
    const saved = await loadSession(); history = saved.history;
    library = saved.library || {materials: [], categories: [], migrated: false};
    if (!library.migrated) {
      const drafts = [...(saved.works || []).map(work => work.settings), saved.session?.draft].filter(Boolean);
      const items = new Map(library.materials.map(item => [item.id, item]));
      const names = new Set(library.categories);
      for (const draft of drafts) {
        const puzzle = migrateDraft(draft).puzzle;
        for (const item of puzzle.materials) items.set(item.id, structuredClone(item));
        for (const name of puzzle.categories || []) names.add(name);
        for (const item of puzzle.materials) if (item.category) names.add(item.category);
      }
      library = {materials: [...items.values()], categories: [...names], migrated: true};
    }
    state = migrateDraft(saved.session?.draft || {}); sourceName = saved.session?.sourceName || '';
    if (saved.session?.selectedId) current = await loadWork(saved.session.selectedId);
    $('#save-status').textContent = '自动保存';
  } catch { message('本地历史读取失败，当前创作仍可使用。'); $('#save-status').textContent = '保存不可用'; }
  ready = true; renderDraft(); display(current);
  await flush().catch(() => {});
  fetch('/api/status').then(response => response.json()).then(status => { if (!status.ready) message('FLUX密钥未配置，请查看启动说明。'); }).catch(() => message('生成服务未连接'));
}
initialize();

function placePiece(host, slot) {
  const active = !!slot.placement?.active;
  host.classList.toggle('on-picture', active);
  const home = pieceHomes.get(host.dataset.slot);
  host.classList.toggle('in-result-tray', active && !!current);
  if (active) {
    const destination = current ? $('#result-piece-tray') : $('#piece-layer');
    if (host.parentElement !== destination) destination.append(host);
  }
  else if (host.previousSibling !== home) home.after(host);
  if (active) {
    host.style.left = slot.placement.x * 100 + '%';
    host.style.top = slot.placement.y * 100 + '%';
    host.style.setProperty('--piece-scale', slot.placement.size);
  } else { host.style.removeProperty('left'); host.style.removeProperty('top'); host.style.removeProperty('--piece-scale'); }
}
function putPiece(key) {
  const slot = state.puzzle.slots[key];
  const index = DIMENSIONS.findIndex(([id]) => id === key);
  slot.placement = {...(slot.placement || {}), active: true, x: .22 + index % 3 * .28, y: .3 + Math.floor(index / 3) * .4, size: slot.placement?.size || 1};
  renderSlots(); changed();
}
function installPieceControls(host, key, label) {
  const slot = state.puzzle.slots[key], heading = host.querySelector('.piece-heading');
  heading.classList.add('piece-grip'); heading.title = '拖入主画面；拖动位置只用于摆放';
  host.onpointerdown = event => {
    if (event.button !== 0 || event.target.closest('button, [role="slider"], input, textarea')) return;
    event.preventDefault();
    const origin = {...slot.placement};
    const rect = host.getBoundingClientRect();
    const gesture = {key, origin, startX: event.clientX, startY: event.clientY, ghost: null};
    pieceGesture = gesture;
    host.setPointerCapture(event.pointerId);
    const move = e => {
      if (pieceGesture !== gesture) return;
      if (!gesture.ghost && Math.hypot(e.clientX - gesture.startX, e.clientY - gesture.startY) < 4) return;
      if (!gesture.ghost) {
        const ghost = host.cloneNode(true);
        ghost.classList.remove('on-picture', 'slot-bump');
        ghost.classList.add('piece-drag-ghost');
        ghost.setAttribute('aria-hidden', 'true'); ghost.inert = true;
        ghost.style.cssText = `left:${rect.left}px;top:${rect.top}px;width:${rect.width}px;height:${rect.height}px;--piece-fill:var(--drag-fill);`;
        // Reuse the original gradients; do not duplicate SVG ids in the document.
        ghost.querySelector('defs')?.remove();
        ghost.style.setProperty('--piece-fill', `url(#glass-${key})`);
        ghost.style.setProperty('--piece-rim', `url(#rim-${key})`);
        document.body.append(ghost); gesture.ghost = ghost;
        host.classList.add('piece-drag-origin');
      }
      gesture.ghost.style.transform = `translate(${e.clientX - gesture.startX}px,${e.clientY - gesture.startY}px)`;
      const area = (current ? $('#result-pieces') : $('#stage')).getBoundingClientRect();
      const inside = e.clientX >= area.left && e.clientX <= area.right && e.clientY >= area.top && e.clientY <= area.bottom;
      $('#stage').classList.toggle('piece-drop-ready', inside);
      $('#fragment-box').classList.toggle('piece-return-ready', !inside);
    };
    const finish = e => {
      if (pieceGesture !== gesture) return;
      const area = (current ? $('#result-pieces') : $('#stage')).getBoundingClientRect();
      const inside = e.clientX >= area.left && e.clientX <= area.right && e.clientY >= area.top && e.clientY <= area.bottom;
      if (e.type !== 'pointercancel' && gesture.ghost) {
        if (inside) {
          const marginX = Math.min(.5, rect.width / 2 / area.width);
          const marginY = Math.min(.5, rect.height / 2 / area.height);
          slot.placement = {...origin, active: true,
            x: Math.max(marginX, Math.min(1 - marginX, (e.clientX - area.left) / area.width)),
            y: Math.max(marginY, Math.min(1 - marginY, (e.clientY - area.top) / area.height))};
        } else slot.placement = {...origin, active: false};
      }
      gesture.ghost?.remove(); host.classList.remove('piece-drag-origin');
      $('#stage').classList.remove('piece-drop-ready'); $('#fragment-box').classList.remove('piece-return-ready');
      pieceGesture = null;
      host.onpointermove = host.onpointerup = host.onpointercancel = null;
      renderSlots(); changed();
    };
    host.onpointermove = move; host.onpointerup = finish; host.onpointercancel = finish;
  };
  const toggle=document.createElement('button'); toggle.type='button';toggle.className='piece-toggle';
  toggle.textContent=slot.placement?.active?'移出':'放入';toggle.setAttribute('aria-label',`${slot.placement?.active?'移出':'放入'}${label}拼图`);
  toggle.onclick=()=>{if(slot.placement?.active){slot.placement.active=false;renderSlots();changed();}else putPiece(key);};
  host.append(toggle);
  if(slot.placement?.active){
    const weight=document.createElement('span');weight.className='piece-weight';weight.textContent='权重 '+pieceWeight(slot);host.append(weight);
    const handle=document.createElement('button');handle.type='button';handle.className='piece-resize';handle.textContent='↘';handle.setAttribute('aria-label',`缩放${label}拼图`);handle.title='拖动改变全局权重；方向键也可调整';
    const resize=value=>{slot.placement.size=Math.max(.65,Math.min(1.5,value));placePiece(host,slot);weight.textContent='权重 '+pieceWeight(slot);};
    handle.onpointerdown=e=>{e.preventDefault();e.stopPropagation();const x=e.clientX,y=e.clientY,initial=slot.placement.size;handle.setPointerCapture(e.pointerId);handle.onpointermove=m=>resize(initial+((m.clientX-x)+(m.clientY-y))/240);handle.onpointerup=()=>{handle.onpointermove=null;changed();};handle.onpointercancel=()=>{handle.onpointermove=null;changed();};};
    handle.onkeydown=e=>{if(['ArrowUp','ArrowRight','ArrowDown','ArrowLeft'].includes(e.key)){e.preventDefault();resize(slot.placement.size+(['ArrowUp','ArrowRight'].includes(e.key)?.05:-.05));changed();}};
    host.append(handle);
  }
}


// Import full records supplied with the classroom example into this browser.
$('#import-work').onclick = () => $('#work-files').click();
$('#work-files').onchange = async event => {
  const files = [...event.target.files]; event.target.value = '';
  if (working || importing || !files.length) return;
  importing = true; updateActions();
  try {
    await flush();
    for (const file of files) {
      if (file.size > 30 * 1024 * 1024) throw Error('单份作品记录不能超过30MB');
      const work = JSON.parse(await file.text());
      if (!work.settings || typeof work.image !== 'string' || !/^data:image\/(png|jpeg|webp);base64,/.test(work.image)) throw Error('请选择包含图片的完整作品记录（G01-work.json 等）');
      work.settings = migrateDraft(work.settings);
      validatePuzzle(work.settings.puzzle);
      work.id = typeof work.id === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(work.id) ? work.id : crypto.randomUUID();
      work.createdAt = Number.isFinite(Date.parse(work.createdAt)) ? new Date(work.createdAt).toISOString() : new Date().toISOString();
      const items = new Map(library.materials.map(item => [item.id, item]));
      for (const item of work.settings.puzzle.materials) if (!items.has(item.id)) items.set(item.id, structuredClone(item));
      library.materials = [...items.values()];
      library.categories = [...new Set([...library.categories, ...work.settings.puzzle.materials.map(item => item.category).filter(Boolean)])];
      state = structuredClone(work.settings); sourceName = work.sourceName || ''; selectedMaterial = null;
      current = work;
      const summary = {id:work.id,title:state.topic,createdAt:work.createdAt,thumbnail:await thumbnail(work.image)};
      const saved = snapshot(), materials = structuredClone(library);
      await queue(() => saveWork(work,summary,saved,materials));
      history = [summary,...history.filter(item => item.id !== work.id)];
    }
    categoryFilter = '*'; renderDraft(); display(current); message('作品与参考素材已导入');
  } catch (error) { renderDraft(); display(current); message('导入未完成：' + error.message); }
  finally { importing = false; renderSlots(); updateActions(); }
};
