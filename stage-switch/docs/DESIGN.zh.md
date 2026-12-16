# Agent Note: 阶段切换协作状态

Status: implemented

> 本设计决策记录是在 DeepSeek Harness 工作区中开发该插件时撰写的，保留于此以说明出处。它不存在于官方 deepseek-harness 仓库中。

[English](DESIGN.md) | 中文

## 问题

长周期工作需要显式的阶段边界：规划阶段、实现阶段、验证阶段。没有机制时，模型会在一次对话中在任务之间漂移，用户没有结构化的决策点，已结束阶段累积的历史会在其余工作中持续消耗上下文 token。

[计划模式](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/plan/plan-mode/README.md) 用一个持久的 `plan/mode` 状态、一个经评审的退出工具和步骤边界应用解决了一次转变（规划 → 执行）。通用的阶段切换需要同样的骨架——记录到日志的状态、稳定的切换工具、用户评审、边界应用——外加计划模式刻意没有的两样东西：*解耦的触发条件*（谁判定当前阶段已完成）和*上下文重置*（已结束阶段的历史不应再消耗 token）。

## 决策

### 本包：`@ai4rpg/dsh-stage-switch`

本包独立开发与发布，构建与发布均针对 npm 上的 `@deepseek-ai/dsh-*` 包：与 plan mode 一样，是通过 session、prompt、tool 与 interaction seam 贡献的、记录到日志的按 agent 协作状态。持久事实是每次进入都会追加的阶段提示消息——`Current stage: <name>` 或交接提示 `Stage switched to <name>` 两种 `user/message`，其 `source.summary` 由 `foldStage(events)` 折叠，空日志值取配置的 `initial` 阶段。记录的 source 为生产者自有（`kind: 'stage-switch'`、`notice` 形态）；更早版本写入的记录经 harness 的 V3→V4 会话转换后以 `plugin:stage-switch` 返回，`foldStage` 同时接受两种 kind，因此旧会话 resume 仍落在其记录的阶段上。`ctx.stage.current(session)` 读取当前状态——经由会话投影 seam，绝不扫描日志（见下节）。

### 读取经由会话投影 seam

服务在 `ctx.sessionProjections`（必需注入）上注册唯一一个投影单元（`key: 'stage'`）。框架的 eager 驱动对每个已提交事件施加与 `foldStage` 相同的逐事件记录逻辑，外加边界机制与客户端计时所需的状态：最后一个 `request/header` 处的阶段（叙述判定）、开回合标志（空闲提交 vs 排队提交）、开回合的活跃时间窗口（在阶段记录处切分，因此回合中途切换只把记录之后的份额归给新阶段）、日志是否已携带阶段提示（仅一次的初始注入），以及表面头节点的种类——node 0 是否为完整切换替换必须跳过的受保护 `system/message`。初始化在 `[Service.init]()` 中等待 `register()`，持有 `ProjectionHandle<StageProjectionState>` 后才注册工具、命令、pre-step 监听与提示回调。Host 状态类型留在定义内，只有客户端值增广 `SessionProjectionMap`。Handle 读取（`stateOf`）只推进新增事件，且 base bundle 的投影缓存会做检查点，因此 resume 的会话至多重折叠一个尾部。harness 已废弃同步的全日志读取器（`Session.snapshotEvents()` 等），因为存储方向不再在内存中保留完整事件序列；投影 seam 是官方认可的替代。该单元的 host 状态驱动服务读取；它的 `wire` view 发布客户端可见的阶段值——带 instruction 与可选显示别名的配置目录、已记录的旅程、每阶段的消息/工具/token/错误计数、每段访问的持久活跃回合毫秒数，以及当前未闭合回合的窗口。projection key 是 runtime 全局的（从 agent 预设挂载本插件会让 key 对整个 runtime 可见），因此侧栏阶段标签页以会话自身的持久阶段记录作为激活门槛：有记录时优先用该值，否则保留自己的事件窗口折叠回退（其他预设的会话，或尚未到第一个被接受 step 的会话），零 RPC 路径在没有按会话激活时仍然可用。未初始化与已卸载的服务引用会大声失败，绝不静默取默认值；框架设计上 handle 释放后仍可读取，但服务会清空自己的引用并拒绝后续操作。注册以 effect 作用域挂在服务的 fiber 上，因此最后一个 owner 释放会从实时快照中移除该 key；尚有存活 owner 时继续共享注册。

### 解耦的判定器 seam

`registerEligibility(predicate)` 注册同步的 `(agent) => boolean` 判定器；只要任一判定器返回 true，`stage:policy` 切换引导上下文就贡献，没有任何注册时永不贡献。同步是契约：运行时上下文快照同步组装。需要异步信号的部署方在自己的代码中预计算一个同步标志。

### 阶段提示是对话消息，绝不是提示词 section

当前阶段永不在系统提示词中：新会话在第一个被接受的 step 收到初始阶段提示，每次切换把新阶段的提示（`Current stage: <name>` 加上该阶段的 `instruction`）作为对话消息追加——仅对最后一个请求头描述另一阶段的用户驱动切换加前置的用户切换通知。子代会话跳过初始阶段提示：父会话已经派发了任务，注入配置的初始阶段（通常是 `route`，其指令让模型调用 `goto_stage`）会让子代死锁——`goto_stage` 的评审在子代上下文里没有用户可应答。因此切换不改变任何请求前缀，永不使 provider 的缓存前缀失效；阶段提示是普通的只追加对话增长。这与 plan mode 形成对比：其 `plan:policy` 是提示词 section，因为 plan 的布尔状态翻转很罕见，而阶段切换按设计会反复发生，所以反复发生的变化属于对话尾部。`stage:policy` 引导是运行时上下文贡献而非提示词 section；其模板可引用 `{{stage_current}}`/`{{stage_targets}}`，因为运行时上下文投影仅在其渲染文本变化时追加快照。

**瞬态访问**是让误切换不进入模型上下文的例外。直接用户切换仍会立即提交（标签页与投影无需等待回合就能看到新阶段），其阶段提示就是持久记录。如果在那次访问产生任何消息、工具调用、token、错误或已结算的活跃回合时长之前又发生一次切换，下一条提示会通过对话尾部的一次 `surfaceOp: 'replace'` 范围替换 surface 尾部的瞬态提示串（通常只有一条），而不是追加在它们旁边。被放弃的指令因此不会进入下一次请求；append-only 日志仍保留中间记录，所以切换仍可审计，侧栏也仍把每次访问显示为独立的历史行。重写刻意收窄：只针对轻量记录（`Current stage:`，不是完整切换的 `Stage switched to` 通知）、没有未闭合回合、且提示仍构成 surface 尾部。有实际活动的访问、交接通知，或其提示后面还有其他 surface 节点的访问，都走正常追加路径。替换不会触碰受保护的 head，因为目标是尾部；提示已不在 surface 或不再是尾部时，代码回退到追加，而不是把指令移到更早的位置或遮蔽无关的 surface 内容。

### `goto_stage` 工具与经评审的切换

`goto_stage` 在每个阶段都保持注册，保证跨切换的请求工具目录稳定。其执行路径校验调用 agent、已配置的目标阶段与交接内容（需要时），在评审前通过 `ctx.fs` 写入交接文档，并通过 user-questions seam 提交评审——问题携带 `stage-review` 问题 id；完整切换还携带 `detail`（交接文档）与官方 `plan-review` 意图（`approve` 指向批准选项标签），支持审批卡片的 UI 会渲染审批卡片，其它 UI 回退到通用选项流程。轻量切换保持不带 intent/detail 的通用问题。只有恰好一个不带自定义文本的 `Approve` 选择才算同意；任何其他回答都是携带反馈的失败调用，被放弃的评审点名用户接手。批准记录一个静默的 pending 切换，在下一个被接受的 in-turn pre-step 应用，因此当前工具批次保持其阶段上下文，切换由工具结果叙述。

### 按 token 阈值区分完整与轻量切换

`minHandoffTokens`（可选）通过 `ctx.tokenMeter` 表面测量选择切换形态。达到或超过阈值时，切换是**完整**的：交接必填、写入文档、归档历史。低于阈值时，切换是**轻量**的：交接可选、不写文件、不归档——切换只改变阶段，其追加的阶段提示告诉模型下一阶段要做什么。配置了阈值时组合中需要 token-meter 服务，缺失时 `goto_stage` 调用大声失败。

模型从不自行判断形态：它无法测量 token，若 schema 写"完整切换必填"，它就会在每次调用时都起草交接——轻量切换上纯属浪费。因此工具 schema 只携带交接指导的索引（`handoff` 可选，且说明"除非工具要求否则省略"），由插件在调用时实测决定。完整切换缺 `handoff` 会被拒绝，拒绝信息给出要遵循的交接模板——这是渐进式披露点，模板借鉴压缩引擎的 checkpoint 结构（固定小节、简洁 bullet、空节写 "(none)"、保留精确路径/命令/标识符、用户纠正），但面向目标阶段前瞻，并带一条规则：交接只包含目标阶段所需，不复述整个对话、不复制已落盘内容（精确路径已由保真规则保证，因此引用既有文档就是给出其路径）——模型随后带文档重试；于是交接总是在看到模板之后才写，而轻量切换永不索取，模型多写的 handoff 会被静默忽略。拒绝发生在评审之前，失败调用无用户可见副作用。

### 边界冲刷归档模型可见表面

下一个被接受的 in-turn pre-step 会追加新阶段的提示消息（其 notice summary 即已提交的阶段记录）；完整形态下，它先用 `surfaceOp: { op: 'replace', startSeq, endSeq }` 把会话系统提示之后的模型可见 surface 替换为一条携带交接指针与新阶段提示的消息——与 compaction checkpoint 使用相同的 surface 替换。若这次轻量用户切换结束的是一个瞬态访问，同一个操作会替换对话尾部的那一条瞬态提示，而不是追加在它之后（见上文「瞬态访问」）。harness 保护 surface 第 0 号节点上的 `system/message`，只允许恰好覆盖该节点的 `system/message` 重写它，因此覆盖该节点的范围会抛错、切换永远落不了地；head 是会话提示而非已归档历史，所以保留它、只遮蔽正文。surface 只剩 head 时改为追加提示。append-only 日志为人类转录保留已归档历史；只有派生的模型历史被遮蔽，本次 step 自身的用户消息落在提示之后。替换先于记录消息的 append，因此替换失败时已记录的阶段与 pending 切换都保持不变——观察不到半应用的切换。

### 持久化的 full-transition 标记（`output.presentationMeta`）

工具的规范 `value` 刻意不从 `tool/result` 事件中持久化（事件只携带渲染后的 `content` 与工具私有 `meta`），因此下游相位机无法仅凭事件区分完整与轻量切换。`goto_stage` 的 output 因此把一个 `presentationMeta` 投影到持久化的 `tool/result` 事件上：被批准的**完整**切换（value 携带 `handoffPath`）戳记 `meta: { fullTransition: true }`，**轻量**切换（无 `handoffPath`）戳记为无损 JSON 的空操作 `meta: null`，而被拒绝/取消的评审走 isError 分支、永远不到达成功路径，不带任何 `meta`。相位机以 `meta?.fullTransition === true` 为键（`null` 或缺失字段都不满足），这样不需耦合渲染文案或单独的事件，就能把下一个请求降为极简目录一轮——即携带 notice 的请求。`null` 是无损 JSON 空操作，因为 `presentationMeta` 在每个成功的顶层调用上都运行且必须返回无损 JSON（`undefined` 不是无损）；消费方永远不读轻量标记。

### `/stage` 命令对标 plan mode 的直接入口

组合了 `ctx.commands` 时，本包注册 `/stage [stage|message]`。裸 `/stage` 读取当前阶段与阶段列表，不触碰状态。`/stage <name>` 是直接的用户切换：校验目标后，在空闲会话上立即应用，或在轮次中排队到下一个被接受的 in-turn pre-step（同一个 `pendingTransitions` 边界）；仅当最后一个请求头描述的是另一阶段时才叙述切换。若这次切换结束的是一个未使用的瞬态访问，新提示会替换该访问的模型可见提示，而不是追加在它之后。阶段名之后的后缀会作为普通用户消息送入切换后阶段的上下文，对标 `/plan <message>`。手动切换按定义就是轻量切换——用户拥有这次变更，因此不写交接文档、不归档历史——这正是命令完全跳过评审、而不是委托给 `goto_stage` 的原因。

### 提示词文案单一 JSON 事实源，承载格式留在代码

本包自带的用户可见文案--`goto_stage` 工具描述与参数提示、评审对话框(问题、标签、选项描述)、工具结果与呈现卡片文案、边界/交接 notice、`/stage` 命令文案、失败信息--都集中在 `src/prompts.json`,即唯一可编辑事实源。`src/prompts.ts` 在模块加载时读取它,并叠加在嵌入兜底(`src/prompts.defaults.ts`,由 JSON 重新生成)之上,因此没有 JSON 的过期安装会回退到与包历代完全一致的文案。`{name}` 占位符由 `formatPrompt` 插值。承载格式刻意留在代码,因为 fold 与提示注入路径要解析它们:阶段提示正文前缀(`Current stage: <name>`)、`source.summary` 的 notice 形态(`Current stage: <name>` / `Stage switched to <name>`)、`stage-review` 问题 id。文案直接在 `src/prompts.json` 里改；`prebuild`/`pretest` 钩子会跑 `scripts/sync-prompts.mjs` 重生成嵌入兜底；手工只改其一而不重新生成，会被"加载的 JSON 叠加必须等于嵌入兜底"的包测试抓住。行为测试从不内嵌文案：期望一律从生效提示词（`stageSwitchPrompts` + `formatPrompt`）推导，因此改文案只改 prompts——测试继续钉住接线，即配置的文案确实到达工具 schema、评审对话框、notice 与命令输出。

额外的中文评审弹窗覆盖层通过 `src/prompts.zh.json` 提供（仅 `review.*` 8 条键值）。这是 sync-prompts 脚本不处理的第二事实源，且在运行时被读取：当插件行配置声明 `language: zh` 时，服务在构造时经 `resolveStageSwitchPrompts` 解析它，把中文文案深度合并到已加载文案之上。部署声明式路径使源树保持英文（上述钉住测试仍然成立），并把语言选择放进组合——挂载本插件的同一份 patch——因此它在 `file:`、npm 和 GitHub release 安装时均有效，且无需安装后步骤。`scripts/apply-zh.mjs` 仍作为文件级替代保留（安装后将同一份覆盖层深度合并进已装 `src/prompts.json`，重装/升级后需重跑），供无法编辑组合的部署使用；dsh 0.2.0 没有 Host 侧词典服务，因此插件自身配置是 host 组装文案的官方 seam。

### 与 plan mode 共享的边界语义

用户的 `/stage` 选择在空闲会话上立即提交，在轮次中冲刷到下一个被接受的 in-turn pre-step，对标 plan mode 的 `set()`；经评审的 `goto_stage` 切换总是源于 turn 内部并以相同方式冲刷。在 turn 的最后一次被接受的 pre-step 之后选择的变更（切换）是进程局部的，若进程在另一次被接受的 in-turn pre-step 之前退出则会丢失——plan mode 记录了同样的限制。

## 备选方案

**通用命名模式注册表被否决**，理由与简化 plan mode 时相同：每个包只有一个已交付的协作状态，第二个消费者应该从两个具体案例建立共享 seam，而不是从臆测出发。

**按阶段过滤工具或在循环中强制阶段边界被否决：** 阶段提示词是引导。沙箱模式与审批策略独立强制限制，且都不读写阶段状态。

**为下一阶段 fork 一个新 session 被否决：** agent 在创建时绑定其 session，对话中途切换需要核心循环改动；surface 替换已经在不改变身份的情况下把已结束历史移出模型视野。

**只把交接存为 session 事件被否决：** 交接必须作为用户与模型都能打开的可读工件存续；通过 `ctx.fs` 写入的工作区文件就是那个工件。

**通过审批 seam 或散文评审被否决**，理由与 plan mode 相同：切换不是权限决策，需要精确的交接工件与修正性自由文本，并且必须有一个记录到日志的工具调用作为其结构化转换。

## 验证

- 单元测试（手搭的 `ctx.plugin(...)` 套件）覆盖配置校验、阶段折叠（notice summary 及其优先级）——如今所有服务行为都经由注册的投影单元——提示词文案单一事实源钉住、策略上下文渲染与变量、判定器注册与移除、`goto_stage` schema 与校验链、持久化 full-transition 标记、瞬态访问的 surface 遮蔽、评审回答规则与失败模式、呈现、token 阈值决策、交接路径按会话隔离与 sandbox policy 戳记、归档形态，以及 fiber 移除时 `stage:policy` 的清理。
- 真实 Loader 组合套件通过 `@deepseek-ai/cordis-plugin-loader` 启动测试专用的 `cordis.yml`——只 mock 文件系统后端与评审回答——钉住产品可见接线：三注册表贡献（service、tool、command）、仅一次的初始阶段提示注入、存活的 `stage` 投影状态及其在卸载时的移除、从交接写入经评审与边界冲刷到持久化 `Stage switched to <stage>` notice 的完整 `goto_stage` 切换、`/stage` 空闲提交、瞬态空闲切换在保留日志记录的同时遮蔽模型表面、侧栏计时读取的每段访问活跃时长与未闭合回合窗口，以及干净卸载。
- 评审弧与 surface 替换用真实 `Session` 与内存文件系统后端做包级测试；组装应用转录属于延后工作。完整评审携带官方 `plan-review` 意图，支持的 UI 会渲染审批卡片；轻量评审保持通用确认。

## 后果

阶段切换保持软性引导与人工评审的转换：模型提议、用户同意、已结束历史在下一边界停止消耗 token。判定是部署方拥有的 seam，而非内置策略。实现复用了 plan mode 的边界机制但不共享其状态；两个包仍是独立插件。
