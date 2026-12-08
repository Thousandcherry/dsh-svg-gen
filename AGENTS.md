# dsh-svg-gen 插件开发规则

本文件是本插件的开发约定。修改代码前先读，提交前按此自查。

## 语言要求

- 思考过程和结果统一使用中文显示（推理过程、解释说明、总结汇报等）。
- 代码、变量名、文件名、注释中的技术术语与英文标识符保持英文，不翻译。
- 命令输出、测试结果等原始信息保持原样，仅用中文进行说明和总结。

## Git 约定

- 不要自动提交 git（`git commit`）。代码改动完成后不主动执行 `git add` / `git commit`；是否提交、何时提交、提交信息均由用户决定。
- 如判断需要提交，先询问用户确认，获得明确同意后再执行。

## 项目定位

这是一个 DSH bundle：Host 半（`index.js` + `src/`）注册工具与 HTTP 路由；Client 半（`client.js`）在右侧栏注册「图标库」Tab。只生成 SVG，用当前会话的模型画图标，不调用任何生图模型。

最高优先级：**同一套图标风格统一**，包括后续往同一个库追加图标。约束写进校验、不写死在模板里。

## 目录与职责

- `index.js`：Host 入口，`ctx.tools.register` 两个工具（`svg_gen`、`svg_gen_ai`），`ctx.inject(['webServer'])` 注册路由。
- `src/tokens.js`：风格参数唯一来源（grid / strokeWidth / radius / palette 等），遵循 iconfont 规范。
- `src/ai-draw.js`：`begin` 生成契约、`commit` 校验 SVG。校验失败要列出全部问题。
- `src/library-ops.js` / `src/library-actions.js`：图标库的读写、增删改、重命名、配色更新。
- `src/routes.js`：面板用的 HTTP 路由，全部 `sameOrigin` + `chooseRoot` + 工作区范围检查。
- `src/export-pack.js` / `src/zip.js`：详情页的“导出 iconfont”——按时间打包成 zip（内置 deflate ZIP，无额外依赖），尺寸/颜色只作用于包内 SVG 副本，不改原图标。
- `src/fsx.js`：所有文件操作必须经过的工作区安全层（`workspacePath` / `containsPath` / `ensureInsideWorkspace`）。
- `client.js`：Client 半，两个视图（图标库卡片列表 / 工作台）与图标详情。
- `icon-panel-design/`：设计工作台原型，仅作设计参考；实际产品 UI 在 `client.js`。

## 不可妥协的约束

1. **风格统一**：单图标只能改配色，不能改 grid / strokeWidth / radius；改库级参数时，模型绘制的图标标记 `stale`，不静默重画。契约提示词按库的 `iconSpec` 折叠主流规范（antd/lucide/fontawesome/material/heroicons），统一要求单一可复用轮廓派生三种风格；duotone 中文标签为「双色」，用主色(primary)+辅色(secondary)两色。
   - **风格数量按形状决定**：只有线性轮廓含大面积闭合形状（实体三角/方/圆等）才生成 outline+filled+duotone；纯开放线条符号（加号/箭头/叉）只生成 outline，契约提示词已写明 STYLE SELECTION。
   - **面性细节可见**：模型须把有意义的细节画成闭合形状（如感叹号点用小闭合圆，不用零长度开放线）。`validateIconSvg` 会把 circle/rect/line/polyline 等元素转成闭合 path 收集（`shapeToPath`），不再只收 path。渲染器 `icon-style.js` 的 filled 分支：**第一个 part 是外轮廓填 body 色**；后面的 part 由渲染器按包围盒自动判定——完全位于外轮廓内的**闭合细节**用 hole 色挖空（填充+描边都反转），其余当作**轮廓元素**用 body 色描边叠加；绝不填充整个 squircle 方块。
   - **面性外轮廓保留描边**：闭合形状在填充后必须保留外轮廓描边（与填充同色、同 strokeWidth、同 round join），否则 filled 会比 outline 视觉偏小且丢失外圆角。渲染器 filled 分支给第一个 part 同时加 `fill` 和 `stroke`（body 色）；契约 `ai-draw.js` 写明 FILLED OUTER CONTOUR 规范，`tool-ai.js` 的 commit VISUAL CHECK 要求逐风格核对。修改此规则必须同步更新契约文本、渲染器、测试。
   - **第一个 shape 必须是闭合外轮廓**：开放线或小细节放首位会让 filled 把真实主体当洞挖空。契约 `ai-draw.js` 写明 FIRST SHAPE = OUTER CONTOUR，模型须按「外轮廓→轮廓元素→内部细节」顺序画。
   - **内部细节居中**：闭合主体内的细节（闪电、点、斜线）必须视觉居中于主体（包围盒中心对齐），不能明显偏一侧。契约写明 INNER DETAIL CENTRING。
   - **轮廓元素叠加而非镂空**：构成图标轮廓、位于主体边缘或伸出主体的元素（电池头、插脚、天线、把手）在 filled 下必须用 body 色与主体叠加显示，不能挖空；只有完全在主体内的装饰细节才镂空。渲染器按包围盒+开放线自动判定，契约写明 SILHOUETTE PARTS OVERLAY。
   - **线性风格用主色**：`DEFAULT_TOKENS.outline.color` 与库 token 的 `outline.color` 默认 `primary`（不是 `ink`），三种风格统一用库配色，缩略图不再黑白。修改此值需同步重渲染已有 outline 文件。
   - **镂空开关与叠加底色**：库 token `knockout`（默认 true）控制面性内部细节是否挖空；关闭时用 `palette.base`（默认白色）作为细节叠加色，不镂空底板。工作台尺寸参数卡有 switch，颜色设置卡有「叠加底色」色块。渲染器 `icon-style.js` 按 `knockout` 选 hole 色或 base 色。
   - **居中与安全边距**：契约写明 CENTRE AND SAFE AREA（主体填满 activeArea 且居中）；`validateIconSvg` 对包围盒偏离中心或覆盖不足只给 warning（不拒绝），帮助模型发现 share-b 这类偏下问题。
2. **AI 绘制流程**：`begin` → 模型画 SVG → `commit` 校验 → **暂存到 `<library>/pending/`**（不直接入库）→ 用户在面板点「加入图标库」/「丢弃」决定。禁止 `ctx.llm.stream()`（会绕过会话模型选择）。pending 由 `/pending` 路由 GET 列表、POST 加入、DELETE 丢弃；`acceptPendingIcon` 才真正 `addAiIcon`。
3. **路径安全**：任何删改都要经过 `fsx.js` 的 containment 检查，拒绝越界路径。
4. **主题令牌**：填充面文字必须成对使用 `--dsw-alias-button-primary-fill` + `--dsw-alias-label-primary-foreground`；状态色作正文对比度不足，用状态色圆点 + `label-primary` 文字。
5. **会话投递**：面板用 `inputActions.setDraft()` + `submit()` 把提示词投进当前会话；忙碌或草稿非空时明确拒绝，不静默假装完成。

## 面板导航

- 默认进入「图标库」卡片列表；点卡片进详情；点「编辑」或「工作台」Tab 进工作台。
- 详情页支持单个 / 批量删除图标；列表页支持库的新增 / 重命名 / 复制 / 删除。
- 工作台显示风格参数、颜色设置、提示词、参考图上传、AI 绘制、思考动效、iconfont 导出与图标网格。
- 选中图标后可改提示词并重绘；单图标配色不改几何。
- 导航状态（view / active / editingIcon / viewStyle）写入 `sessionStorage`（key `dsh-svg-gen/nav`），切到别的插件/窗口再回来要停留在原视图，不回列表首页。
- 参考图附件可移除（`.dspg-att-remove`），移除时释放 object URL；工作台输入框 placeholder 给出三种用法示例。
- 详情页「导出 iconfont」打开参数弹窗（尺寸 16–512、颜色 hex、风格多选 outline/filled/duotone 默认全选），走 `/export-pack`：字体与按所选风格、重着色/重尺寸的 SVG 副本打包成按时间命名的 zip，写到 `<library>/iconfont/exports/`，不改原图标；zip 经 `/file` 下载（DOWNLOAD_TYPES 含 `.zip`）。模态窗右上角取消用 X（`miniIcon('close')`），不用垃圾桶。
- 参考图移除按钮 `.dspg-att-remove` 必须与 `.dspg-drop` 是兄弟节点，不能嵌套——嵌套 button 的点击会冒泡到 drop 区重新打开文件选择窗。

## 测试与验证

```bash
node --test test/svg-gen.test.js test/iconfont.test.js test/ai-draw.test.js test/client.test.js test/library-actions.test.js test/export-pack.test.js
```

- 改动 Host 代码后需卸载并重装 bundle；Client 改动走 HMR，刷新页面即可。
- 面板改动用设计工作台 `check_design` 检查深浅两色，修到 0 问题。
- `package.json` / JS 文件不得含 UTF-8 BOM。
