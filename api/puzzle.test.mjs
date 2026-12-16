import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyPuzzle,attachMaterial,detachMaterial,removeMaterial,validatePuzzle,migrateDraft,pieceWeight} from '../public/puzzle-model.js';
import {compilePuzzle} from './fusion.mjs';
const data=()=>{const puzzle=emptyPuzzle();for(const slot of Object.values(puzzle.slots))slot.placement.active=true;puzzle.materials=[{id:'one',name:'风格甲',features:'厚重笔触'},{id:'two',name:'风格乙',features:'几何造型'},{id:'three',name:'未接入素材',features:'不该影响结果'}];return {topic:'山间小屋',puzzle,keep:'一间小屋',note:''};};
test('素材接入、去重、双素材上限与拆开',()=>{const {puzzle}=data();assert.ok(attachMaterial(puzzle,'palette','one'));assert.equal(attachMaterial(puzzle,'palette','one'),false);attachMaterial(puzzle,'palette','two');assert.throws(()=>attachMaterial(puzzle,'palette','three'));detachMaterial(puzzle,'palette','one');assert.deepEqual(puzzle.slots.palette.ids,['two']);});
test('移除素材同步断开所有槽位，其他素材保持',()=>{const {puzzle}=data();attachMaterial(puzzle,'palette','one');attachMaterial(puzzle,'palette','two');attachMaterial(puzzle,'texture','one');removeMaterial(puzzle,'one');assert.deepEqual(puzzle.slots.palette.ids,['two']);assert.deepEqual(puzzle.slots.texture.ids,[]);});
test('拼图的视觉维度和接缝直接编译为生成指令',()=>{const d=data();attachMaterial(d.puzzle,'palette','one');attachMaterial(d.puzzle,'palette','two');d.puzzle.slots.palette.mix=20;attachMaterial(d.puzzle,'form','two');const {prompt}=compilePuzzle(d);assert.match(prompt,/色彩：融合「风格甲」与「风格乙」，语义控制倾向分别为80与20/);assert.match(prompt,/造型：采用「风格乙」/);assert.match(prompt,/笔触：未接入/);assert.doesNotMatch(prompt,/未接入素材|不该影响结果/);assert.match(prompt,/不绘制拼图块/);});
test('拼图结构拒绝悬空连接、越界权重和不足两个块',()=>{const d=data();attachMaterial(d.puzzle,'palette','one');assert.throws(()=>validatePuzzle(d.puzzle));attachMaterial(d.puzzle,'texture','two');d.puzzle.slots.texture.mix=101;assert.throws(()=>validatePuzzle(d.puzzle));d.puzzle.slots.texture={ids:['missing'],mix:50};assert.throws(()=>validatePuzzle(d.puzzle));});
test('旧版双风格草稿迁移为五块拼图，无损保留偏向',()=>{const old={topic:'旧创作',a:{name:'甲',features:'a'},b:{name:'乙',features:'b'},params:{palette:25,texture:60,form:10,composition:50,lighting:90},keep:'保持'};const next=migrateDraft(old);assert.equal(next.puzzle.slots.palette.mix,25);assert.deepEqual(next.puzzle.slots.form.ids,['a','b']);assert.equal(next.topic,'旧创作');assert.equal(next.keep,'保持');});
test('参考作品按连接顺序传给FLUX，原图占第一张',()=>{const d=data(),image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aDioAAAAASUVORK5CYII=';d.image=image;d.puzzle.materials[0].image=image;attachMaterial(d.puzzle,'palette','one');attachMaterial(d.puzzle,'form','two');const r=compilePuzzle(d);assert.equal(r.input.image,image);assert.deepEqual(r.input.references,[image]);assert.match(r.prompt,/<ref_image_1>/);assert.match(r.prompt,/仅提取其绘画语言/);});
test('拼图刷新状态可完整序列化，不依赖DOM位置',()=>{const d=data();attachMaterial(d.puzzle,'texture','one');attachMaterial(d.puzzle,'form','two');const restored=JSON.parse(JSON.stringify(d));assert.deepEqual(migrateDraft(restored),restored);assert.doesNotThrow(()=>validatePuzzle(restored.puzzle));});

test('两个已填拼图即可生成，其余三个保持空白',()=>{const d=data();attachMaterial(d.puzzle,'palette','one');attachMaterial(d.puzzle,'texture','two');assert.doesNotThrow(()=>validatePuzzle(d.puzzle));const r=compilePuzzle(d);assert.match(r.prompt,/造型：未接入/);assert.match(r.prompt,/构图：未接入/);assert.match(r.prompt,/光影：未接入/);});
test('同一素材可复用到两个拼图，单块叠两张不计作两个拼图',()=>{const d=data();attachMaterial(d.puzzle,'palette','one');attachMaterial(d.puzzle,'palette','two');assert.throws(()=>validatePuzzle(d.puzzle),/至少两个已填素材的拼图块/);detachMaterial(d.puzzle,'palette','two');attachMaterial(d.puzzle,'lighting','one');assert.doesNotThrow(()=>validatePuzzle(d.puzzle));assert.doesNotThrow(()=>compilePuzzle(d));});

test('台边素材不参与生成，两个已填拼图须放入主画面',()=>{const d=data();attachMaterial(d.puzzle,'palette','one');attachMaterial(d.puzzle,'form','two');d.puzzle.slots.form.placement.active=false;assert.throws(()=>compilePuzzle(d),/放入主画面/);d.puzzle.slots.form.placement.active=true;assert.doesNotThrow(()=>compilePuzzle(d));});
test('缩放面积控制全局权重，位置不改变生成指令',()=>{const d=data();attachMaterial(d.puzzle,'palette','one');attachMaterial(d.puzzle,'form','two');d.puzzle.slots.palette.placement.size=1.5;assert.equal(pieceWeight(d.puzzle.slots.palette),225);const first=compilePuzzle(d).prompt;assert.match(first,/色彩全局权重：225/);d.puzzle.slots.palette.placement.x=.9;d.puzzle.slots.palette.placement.y=.1;assert.equal(compilePuzzle(d).prompt,first);});

test('超过六张素材仍可生成，仅发送接入的参考作品',()=>{
 const d=data();
 for(let i=0;i<12;i++)d.puzzle.materials.push({id:'extra-'+i,name:'备用'+i,features:''});
 attachMaterial(d.puzzle,'palette','one');attachMaterial(d.puzzle,'form','two');
 assert.doesNotThrow(()=>validatePuzzle(d.puzzle));
 assert.doesNotMatch(compilePuzzle(d).prompt,/备用/);
});
