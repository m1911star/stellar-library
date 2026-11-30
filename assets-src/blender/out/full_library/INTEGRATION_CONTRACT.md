# Stellar Library 3D 资产接入契约 (`assets-src/blender/out/full_library/`)

本目录包含由本地 **Blender 5.2.2 LTS** 生成的整馆 3 层连通科幻图书馆资产包（Y-up 米制坐标系，1 unit = 1m，Draco 压缩）。

---

## 1. 导出文件清单

| 文件 | 大小/用途 |
| --- | --- |
| `library_architecture.glb` | 3 层连通建筑主体（1F 迎宾门厅与中庭、2F 环形书廊与跨中庭玻璃桥、3F 穹顶观星静读区、两段可走折返楼梯、电梯井道、3F 隐藏密室） |
| `library_collision.glb` | 干净低面数碰撞网格（含楼梯平滑斜坡 `Coll_Stair_*`、各层楼板、护栏外墙与密室墙体），直接喂给 `three-mesh-bvh` 做第一人称胶囊体碰撞 |
| `library_props_full.glb` | 全馆实例化/模块化道具合集（中央全息星核 `Mod_AtriumHoloCore`、电梯轿厢 `Mod_ElevatorCabin`、10 组 `Mod_SciFi_Bookshelf`、4 组 `Mod_ReadingDeskSet`、4 组 `Mod_QuietPod`、3 组 `Mod_HoloArchiveKiosk`、3F 隐藏门 `Mod_SecretVaultDoor`） |
| `anchors.json` | 精确 3D 锚点清单（出生点、楼层高度、电梯停靠坐标、密室门节点、书架/阅览桌/静读舱/全息终端的精确位置与朝向） |

---

## 2. 关键交互节点与运行时控制约定

### A. 第一人称出生点与碰撞
- **出生点**：读取 `anchors.json` 的 `spawn.position`（`[0, 0, 15.6]`，位于 1F 迎宾过渡门厅出口），朝向 `spawn.lookAt`（`[0, 2.2, 0]`，正对中央全息星核中庭）。
- **碰撞加载**：加载 `library_collision.glb` 后合并几何体构建 `MeshBVH`，隐藏不渲染（`visible = false`）；`Coll_Stair_1F_2F_*` 与 `Coll_Stair_2F_3F_*` 已将台阶转换为平滑斜坡，胶囊体可直接顺滑走上 2F 与 3F。

### B. 透明观光电梯 (`Mod_ElevatorCabin`)
- 井道中心：`anchors.json` → `elevator.shaftCenter`（`[0, 0, -10.8]`），入口朝向 `+Z`。
- 停靠层高：`1F = 0.0`、`2F = 4.5`、`3F = 9.0`。
- 运行时交互：玩家进入轿厢或按楼层按钮（`Elev_Btn_0/1/2`）后，平滑插值移动 `Mod_ElevatorCabin.position.y`，同时将玩家胶囊体 Y 坐标同步加上同一帧 `deltaY`（保证电梯升降时不穿底）。

### C. 3F 隐藏密室门 (`Mod_SecretVaultDoor`)
- 门位置：`[0, 9.0, -15.6]`，密室中心：`[0, 9.0, -20.5]`。
- 动画节点：`Door_Leaf_Left` 与 `Door_Leaf_Right` 为独立子网格；解锁交互后分别沿 X 轴 `-1.15m` / `+1.15m` 平滑滑开，同时关闭/移开门洞处的碰撞拦截体。

### D. 个人书库实体上架 (`anchors.json` → `bookshelves`)
- 2F 环形书廊共预置 10 组 `Mod_SciFi_Bookshelf`（`shelf_2f_00` ~ `shelf_2f_09`），每组高 2.95m、宽 2.60m，面向中庭圆心。
- 建议前端将 `/api/books` 按 `collection` 分组映射到这 10 个书架槽位，并用 `CanvasTexture` 动态绘制书架顶部的全息分类铭牌（`Shelf_HoloBanner`）及可抽取的真实书籍实体（点击/准星按 `E` 直接打开现有 `reader.ts` 3D PDF 阅读器）。

### E. 阅览桌入座 & 全息终端
- `readingDesks`（1F 四组，含 `seatWorldPos` 入座相机锚点）与 `quietPods`（3F 穹顶四组）：准星对准按 `E` 后，镜头平滑过渡至坐姿视角并打开阅读器。
- `kiosks`（1F 两组 + 2F 连廊中心一组）：准星对准按 `E` 唤出书库检索层，选定书籍后可在地面点亮通往对应 `shelf_2f_XX` 的导航光带。

---

## 3. 前端加载注意事项
- 由于 GLB 使用 Draco 压缩，Three.js 侧需配置 `DRACOLoader`（可使用 `three/examples/jsm/libs/draco/` 静态资源）。
- 建议直接将 `assets-src/blender/out/full_library/*.glb` 与 `anchors.json` 复制或软链到 `public/models/` 下按需加载。
